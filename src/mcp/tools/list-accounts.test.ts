import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache, resolvePage } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
  db.delete(businesses).run();
  db.delete(accessKeys).run();
});

function mockFetch(
  fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  globalThis.fetch = fn as typeof fetch;
}

async function callListAccountsViaMcp(): Promise<{
  rawResponseText: string;
  isError?: boolean;
  data: unknown;
}> {
  const key = "ihk_ListAccountsTestKey000000001";
  db.insert(accessKeys)
    .values({
      name: "Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

  const response = await handleMcpRequest(
    new Request("https://iherald.test/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_accounts", arguments: {} },
      }),
    }),
  );

  expect(response.status).toBe(200);
  const rawResponseText = await response.text();
  const dataLines = rawResponseText
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .filter((line) => line.length > 0);
  const rpc = JSON.parse(dataLines[dataLines.length - 1]!) as {
    result: {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
  };

  return {
    rawResponseText,
    isError: rpc.result.isError,
    data: JSON.parse(rpc.result.content[0]!.text),
  };
}

describe("list_accounts", () => {
  test("with three businesses where the second's read is rejected, lists all three in createdAt order with pages: [] and Meta error on the second and Pages with no error on the others", async () => {
    const firstToken = "EAAFirstSystemUserToken_secret_1111";
    const secondToken = "EAASecondSystemUserToken_secret_2222";
    const thirdToken = "EAAThirdSystemUserToken_secret_3333";

    // Insert out of createdAt order to verify ascending createdAt ordering.
    db.insert(businesses)
      .values([
        {
          name: "KampusOne",
          tokenCiphertext: encryptToken(thirdToken),
          tokenHash: sha256Hex(thirdToken),
          tokenEnding: "3333",
          shieldColour: "#6B3F8F",
          createdAt: 3_000,
        },
        {
          name: "Irixsoft",
          tokenCiphertext: encryptToken(firstToken),
          tokenHash: sha256Hex(firstToken),
          tokenEnding: "1111",
          shieldColour: "#2A4B9B",
          createdAt: 1_000,
        },
        {
          name: "Emiritrips",
          tokenCiphertext: encryptToken(secondToken),
          tokenHash: sha256Hex(secondToken),
          tokenEnding: "2222",
          shieldColour: "#2F7D55",
          createdAt: 2_000,
        },
      ])
      .run();

    mockFetch((input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const token = url.searchParams.get("access_token");

      if (token === firstToken) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                id: "page_1",
                name: "Irixsoft",
                access_token: "EAAPageTokenSecret_1",
                instagram_business_account: { id: "ig_1", username: "irixsoft" },
              },
            ],
          }),
        );
      }

      if (token === secondToken) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                message: "(#190) Invalid OAuth access token",
                code: 190,
                error_subcode: 463,
              },
            }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          ),
        );
      }

      if (token === thirdToken) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                id: "page_3",
                name: "KampusOne",
                access_token: "EAAPageTokenSecret_3",
                instagram_business_account: { id: "ig_3", username: "kampusone" },
              },
            ],
          }),
        );
      }

      return Promise.reject(new Error(`Unexpected token: ${token}`));
    });

    const { rawResponseText, isError, data } = await callListAccountsViaMcp();
    expect(isError).toBeUndefined();
    expect(rawResponseText).not.toContain(firstToken);
    expect(rawResponseText).not.toContain(secondToken);
    expect(rawResponseText).not.toContain(thirdToken);
    expect(rawResponseText).not.toContain("EAAPageTokenSecret_1");
    expect(rawResponseText).not.toContain("EAAPageTokenSecret_3");

    expect(data).toEqual({
      businesses: [
        {
          name: "Irixsoft",
          pages: [
            {
              id: "page_1",
              name: "Irixsoft",
              instagram: { id: "ig_1", username: "irixsoft" },
            },
          ],
        },
        {
          name: "Emiritrips",
          pages: [],
          error: "Meta rejected the token: (#190) Invalid OAuth access token",
        },
        {
          name: "KampusOne",
          pages: [
            {
              id: "page_3",
              name: "KampusOne",
              instagram: { id: "ig_3", username: "kampusone" },
            },
          ],
        },
      ],
    });

    const typed = data as { businesses: Array<Record<string, unknown>> };
    expect("error" in typed.businesses[0]!).toBe(false);
    expect("error" in typed.businesses[2]!).toBe(false);
  });

  test("returns instagram: null for a Page with no instagram_business_account", async () => {
    const token = "EAANoInstagramToken_secret_4444";
    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(token),
        tokenHash: sha256Hex(token),
        tokenEnding: "4444",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .run();

    mockFetch(() =>
      Promise.resolve(
        Response.json({
          data: [
            {
              id: "page_no_ig",
              name: "Irixsoft Labs",
              access_token: "EAAPageTokenSecret_no_ig",
            },
          ],
        }),
      ),
    );

    const { isError, data } = await callListAccountsViaMcp();
    expect(isError).toBeUndefined();
    expect(data).toEqual({
      businesses: [
        {
          name: "Irixsoft",
          pages: [
            {
              id: "page_no_ig",
              name: "Irixsoft Labs",
              instagram: null,
            },
          ],
        },
      ],
    });
  });

  test("after list_accounts, resolving one of the returned Page ids makes no me/accounts call", async () => {
    const token = "EAAListAccountsCacheToken_5555";
    const inserted = db
      .insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(token),
        tokenHash: sha256Hex(token),
        tokenEnding: "5555",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .returning({ id: businesses.id })
      .get();

    let fetchCount = 0;
    mockFetch(async () => {
      fetchCount += 1;
      return Response.json({
        data: [
          {
            id: "page_cached_by_list",
            name: "Irixsoft",
            access_token: "EAAPageToken_cached",
          },
        ],
      });
    });

    const { isError } = await callListAccountsViaMcp();
    expect(isError).toBeUndefined();
    expect(fetchCount).toBe(1);

    const resolved = await resolvePage("page_cached_by_list");
    expect(resolved).toEqual({
      businessId: inserted.id,
      pageId: "page_cached_by_list",
      pageToken: "EAAPageToken_cached",
    });
    expect(fetchCount).toBe(1);
  });
});
