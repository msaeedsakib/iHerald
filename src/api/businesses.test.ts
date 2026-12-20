import { afterEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { withApi } from "../auth/guard";
import { SESSION_COOKIE, createSession } from "../auth/session";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { decryptToken, encryptToken } from "../lib/token-crypto";
import { handleCreateBusiness, handleListBusinesses } from "./businesses";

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

describe("POST /api/businesses", () => {
  function postBusiness(sessionToken: string, payload: unknown): Promise<Response> {
    const handler = withApi((request) => handleCreateBusiness(request));
    return handler(
      new Request("https://iherald.test/api/businesses", {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=${sessionToken}`,
          origin: "https://iherald.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      }),
    );
  }

  test("accepts a 60-character name and refuses empty, 61-character, and case-insensitive duplicate names with no Meta call and no row", async () => {
    const { token: sessionToken } = createSession();
    let metaCalls = 0;

    mockFetch(() => {
      metaCalls += 1;
      return Promise.resolve(Response.json({ data: [] }));
    });

    const sixtyChars = "a".repeat(60);
    const okRes = await postBusiness(sessionToken, {
      name: sixtyChars,
      token: "EAAsixtyCharValidToken_1111",
    });
    expect(okRes.status).toBe(201);
    expect(metaCalls).toBe(1);
    expect(db.select().from(businesses).all()).toHaveLength(1);

    const emptyNameRes = await postBusiness(sessionToken, {
      name: "",
      token: "EAAemptyNameToken_2222",
    });
    expect(emptyNameRes.status).toBe(400);
    expect(await emptyNameRes.json()).toEqual({ error: "invalid_name" });
    expect(metaCalls).toBe(1);
    expect(db.select().from(businesses).all()).toHaveLength(1);

    const emptyTokenRes = await postBusiness(sessionToken, {
      name: "Valid Name",
      token: "",
    });
    expect(emptyTokenRes.status).toBe(400);
    expect(await emptyTokenRes.json()).toEqual({ error: "invalid_name" });
    expect(metaCalls).toBe(1);
    expect(db.select().from(businesses).all()).toHaveLength(1);

    const sixtyOneChars = "b".repeat(61);
    const tooLongRes = await postBusiness(sessionToken, {
      name: sixtyOneChars,
      token: "EAAtooLongNameToken_3333",
    });
    expect(tooLongRes.status).toBe(400);
    expect(await tooLongRes.json()).toEqual({ error: "invalid_name" });
    expect(metaCalls).toBe(1);
    expect(db.select().from(businesses).all()).toHaveLength(1);

    const irixsoftRes = await postBusiness(sessionToken, {
      name: "Irixsoft",
      token: "EAAirixsoftValidToken_4444",
    });
    expect(irixsoftRes.status).toBe(201);
    expect(metaCalls).toBe(2);
    expect(db.select().from(businesses).all()).toHaveLength(2);

    const duplicateCaseRes = await postBusiness(sessionToken, {
      name: "IRIXSOFT",
      token: "EAAanotherUniqueToken_5555",
    });
    expect(duplicateCaseRes.status).toBe(400);
    expect(await duplicateCaseRes.json()).toEqual({ error: "duplicate_name" });
    expect(metaCalls).toBe(2);
    expect(db.select().from(businesses).all()).toHaveLength(2);
  });

  test("refuses a token already saved under Irixsoft with duplicate_token and name Irixsoft without calling Meta", async () => {
    const { token: sessionToken } = createSession();
    const savedToken = "EAAsharedSystemUserToken_a91F";

    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(savedToken),
        tokenHash: sha256Hex(savedToken),
        tokenEnding: "a91F",
        shieldColour: "#2A4B9B",
        createdAt: Date.now(),
      })
      .run();

    let metaCalls = 0;
    mockFetch(() => {
      metaCalls += 1;
      return Promise.resolve(Response.json({ data: [] }));
    });

    const response = await postBusiness(sessionToken, {
      name: "Emiritrips",
      token: savedToken,
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "duplicate_token", name: "Irixsoft" });
    expect(metaCalls).toBe(0);
    expect(db.select().from(businesses).all()).toHaveLength(1);
  });

  test("saves nothing and returns meta_rejected with Meta's message or unreachable when Meta rejects or does not answer", async () => {
    const { token: sessionToken } = createSession();

    mockFetch(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              message: "(#190) Invalid OAuth access token",
              code: 190,
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const rejectedRes = await postBusiness(sessionToken, {
      name: "BadToken Co",
      token: "EAAbadSystemUserToken_0000",
    });
    expect(rejectedRes.status).toBe(422);
    expect(await rejectedRes.json()).toEqual({
      error: "meta_rejected",
      message: "(#190) Invalid OAuth access token",
    });
    expect(db.select().from(businesses).all()).toHaveLength(0);

    mockFetch(() => Promise.reject(new TypeError("fetch failed")));

    const unreachableRes = await postBusiness(sessionToken, {
      name: "Offline Co",
      token: "EAAofflineSystemUserToken_9999",
    });
    expect(unreachableRes.status).toBe(502);
    expect(await unreachableRes.json()).toEqual({ error: "unreachable" });
    expect(db.select().from(businesses).all()).toHaveLength(0);
  });

  test("saves an accepted token reaching no Page with AES-256-GCM ciphertext, SHA-256 tokenHash, and last 4 chars tokenEnding", async () => {
    const { token: sessionToken } = createSession();
    const rawToken = "EAAacceptedNoPagesToken_a91F";

    mockFetch(() => Promise.resolve(Response.json({ data: [] })));

    const response = await postBusiness(sessionToken, {
      name: "NoPages Co",
      token: rawToken,
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      id: number;
      name: string;
      pages: { name: string; instagram_username: string | null }[];
    };
    expect(body).toEqual({
      id: expect.any(Number),
      name: "NoPages Co",
      pages: [],
    });

    const saved = db.select().from(businesses).where(eq(businesses.id, body.id)).get();
    expect(saved).toBeDefined();
    expect(saved!.tokenCiphertext).not.toBe(rawToken);
    expect(decryptToken(saved!.tokenCiphertext)).toBe(rawToken);
    expect(saved!.tokenHash).toBe(sha256Hex(rawToken));
    expect(saved!.tokenEnding).toBe("a91F");
  });

  test("assigns #2F7D55 to business id 7 and gives the next added business after deleting the newest a new id and colour", async () => {
    const { token: sessionToken } = createSession();

    db.delete(businesses).run();
    db.run(sql`DELETE FROM sqlite_sequence WHERE name = 'businesses'`);

    mockFetch(() => Promise.resolve(Response.json({ data: [] })));

    let seventhId = 0;
    for (let i = 1; i <= 7; i += 1) {
      const res = await postBusiness(sessionToken, {
        name: `Business ${i}`,
        token: `EAAbusinessToken_${String(i).padStart(4, "0")}`,
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as { id: number };
      if (i === 7) {
        seventhId = body.id;
      }
    }

    expect(seventhId).toBe(7);
    const seventh = db.select().from(businesses).where(eq(businesses.id, 7)).get();
    expect(seventh?.shieldColour).toBe("#2F7D55");

    db.delete(businesses).where(eq(businesses.id, 7)).run();

    const nextRes = await postBusiness(sessionToken, {
      name: "Business 8",
      token: "EAAbusinessToken_0008",
    });
    expect(nextRes.status).toBe(201);
    const nextBody = (await nextRes.json()) as { id: number };
    expect(nextBody.id).toBe(8);

    const eighth = db.select().from(businesses).where(eq(businesses.id, 8)).get();
    expect(eighth?.shieldColour).toBe("#6B3F8F");
    expect(eighth?.shieldColour).not.toBe(seventh?.shieldColour);
  });
});
