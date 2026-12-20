import { afterEach, describe, expect, test } from "bun:test";
import { withApi } from "../auth/guard";
import { SESSION_COOKIE, createSession } from "../auth/session";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { encryptToken } from "../lib/token-crypto";
import { handleListBusinesses } from "./businesses";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  db.delete(businesses).run();
});

function mockFetch(fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>) {
  globalThis.fetch = fn as typeof fetch;
}

describe("GET /api/businesses", () => {
  test(
    "checks all businesses in parallel under 11s, returns ok/rejected/unreachable in createdAt order, and never leaks tokens",
    async () => {
      db.delete(businesses).run();

      const okToken = "EAAokSystemUserToken_secret_1234";
      const rejectedToken = "EAArejectedSystemUserToken_secret_5678";
      const hangingToken = "EAAhangingSystemUserToken_secret_9012";

      // Insert out of createdAt order so the test proves ascending createdAt ordering.
      const insertedHanging = db
        .insert(businesses)
        .values({
          name: "KampusOne",
          tokenCiphertext: encryptToken(hangingToken),
          tokenHash: sha256Hex(hangingToken),
          tokenEnding: "9012",
          shieldColour: "#6B3F8F",
          createdAt: 3_000,
        })
        .returning()
        .get();

      const insertedOk = db
        .insert(businesses)
        .values({
          name: "Irixsoft",
          tokenCiphertext: encryptToken(okToken),
          tokenHash: sha256Hex(okToken),
          tokenEnding: "1234",
          shieldColour: "#2A4B9B",
          createdAt: 1_000,
        })
        .returning()
        .get();

      const insertedRejected = db
        .insert(businesses)
        .values({
          name: "Emiritrips",
          tokenCiphertext: encryptToken(rejectedToken),
          tokenHash: sha256Hex(rejectedToken),
          tokenEnding: "5678",
          shieldColour: "#2F7D55",
          createdAt: 2_000,
        })
        .returning()
        .get();

      mockFetch((input, init) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const token = url.searchParams.get("access_token");

        if (token === okToken) {
          return Promise.resolve(
            Response.json({
              data: [
                {
                  id: "page_1",
                  name: "Irixsoft",
                  access_token: "EAAPageTokenSecret_1",
                  instagram_business_account: { id: "ig_1", username: "irixsoft" },
                },
                {
                  id: "page_2",
                  name: "Irixsoft Labs",
                  access_token: "EAAPageTokenSecret_2",
                },
              ],
            }),
          );
        }

        if (token === rejectedToken) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  message: "(#190) Invalid OAuth access token",
                  code: 190,
                },
              }),
              { status: 400, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        if (token === hangingToken) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"));
            });
          });
        }

        return Promise.reject(new Error(`Unexpected token: ${token}`));
      });

      const { token: sessionToken } = createSession();
      const handler = withApi(() => handleListBusinesses());

      const startedAt = performance.now();
      const response = await handler(
        new Request("https://iherald.test/api/businesses", {
          method: "GET",
          headers: { cookie: `${SESSION_COOKIE}=${sessionToken}` },
        }),
      );
      const elapsedMs = performance.now() - startedAt;

      expect(elapsedMs).toBeLessThan(11_000);
      expect(response.status).toBe(200);

      const rawText = await response.text();
      expect(rawText).not.toContain(okToken);
      expect(rawText).not.toContain(rejectedToken);
      expect(rawText).not.toContain(hangingToken);
      expect(rawText).not.toContain("EAAPageTokenSecret_1");
      expect(rawText).not.toContain("EAAPageTokenSecret_2");

      const body = JSON.parse(rawText);
      expect(body).toEqual([
        {
          id: insertedOk.id,
          name: "Irixsoft",
          token_ending: "1234",
          shield_colour: "#2A4B9B",
          status: {
            state: "ok",
            pages: [
              { id: "page_1", name: "Irixsoft", instagram_username: "irixsoft" },
              { id: "page_2", name: "Irixsoft Labs", instagram_username: null },
            ],
          },
        },
        {
          id: insertedRejected.id,
          name: "Emiritrips",
          token_ending: "5678",
          shield_colour: "#2F7D55",
          status: {
            state: "rejected",
            message: "(#190) Invalid OAuth access token",
          },
        },
        {
          id: insertedHanging.id,
          name: "KampusOne",
          token_ending: "9012",
          shield_colour: "#6B3F8F",
          status: {
            state: "unreachable",
          },
        },
      ]);
    },
    15_000,
  );
});
