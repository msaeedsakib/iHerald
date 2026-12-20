import { afterEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { withApi } from "../auth/guard";
import { SESSION_COOKIE, createSession } from "../auth/session";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { decryptToken, encryptToken } from "../lib/token-crypto";
import { cacheGeneration, dropPageCache, resolvePage } from "../meta/page-cache";
import {
  handleCreateBusiness,
  handleDeleteBusiness,
  handleListBusinesses,
  handleRenameBusiness,
  handleReplaceBusinessToken,
} from "./businesses";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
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

describe("PATCH /api/businesses/:id", () => {
  function patchBusiness(sessionToken: string, id: number, payload: unknown): Promise<Response> {
    const handler = withApi((request) => handleRenameBusiness(request, String(id)));
    return handler(
      new Request(`https://iherald.test/api/businesses/${id}`, {
        method: "PATCH",
        headers: {
          cookie: `${SESSION_COOKIE}=${sessionToken}`,
          origin: "https://iherald.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      }),
    );
  }

  test("renaming to a new 60-character name keeps shieldColour, tokenCiphertext and createdAt, while an empty name, a 61-character name and another business's name in different case are refused, and the business's own name in different case is accepted", async () => {
    const { token: sessionToken } = createSession();
    const tokenA = "EAAirixsoftToken_1111";
    const tokenB = "EAAemiritripsToken_2222";
    const ciphertextA = encryptToken(tokenA);
    const createdAtA = 1_700_000_000_000;

    const irixsoft = db
      .insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: ciphertextA,
        tokenHash: sha256Hex(tokenA),
        tokenEnding: "1111",
        shieldColour: "#2F7D55",
        createdAt: createdAtA,
      })
      .returning()
      .get();

    db.insert(businesses)
      .values({
        name: "Emiritrips",
        tokenCiphertext: encryptToken(tokenB),
        tokenHash: sha256Hex(tokenB),
        tokenEnding: "2222",
        shieldColour: "#6B3F8F",
        createdAt: createdAtA + 1_000,
      })
      .run();

    const sixtyChars = "N".repeat(60);
    const okRes = await patchBusiness(sessionToken, irixsoft.id, { name: sixtyChars });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ id: irixsoft.id, name: sixtyChars });

    const afterRename = db.select().from(businesses).where(eq(businesses.id, irixsoft.id)).get();
    expect(afterRename?.name).toBe(sixtyChars);
    expect(afterRename?.shieldColour).toBe("#2F7D55");
    expect(afterRename?.tokenCiphertext).toBe(ciphertextA);
    expect(afterRename?.createdAt).toBe(createdAtA);

    const emptyRes = await patchBusiness(sessionToken, irixsoft.id, { name: "" });
    expect(emptyRes.status).toBe(400);
    expect(await emptyRes.json()).toEqual({ error: "invalid_name" });

    const tooLongRes = await patchBusiness(sessionToken, irixsoft.id, { name: "x".repeat(61) });
    expect(tooLongRes.status).toBe(400);
    expect(await tooLongRes.json()).toEqual({ error: "invalid_name" });

    const duplicateOtherRes = await patchBusiness(sessionToken, irixsoft.id, {
      name: "EMIRITRIPS",
    });
    expect(duplicateOtherRes.status).toBe(400);
    expect(await duplicateOtherRes.json()).toEqual({ error: "duplicate_name" });

    const unchanged = db.select().from(businesses).where(eq(businesses.id, irixsoft.id)).get();
    expect(unchanged?.name).toBe(sixtyChars);

    const ownCaseRes = await patchBusiness(sessionToken, irixsoft.id, {
      name: "n".repeat(60),
    });
    expect(ownCaseRes.status).toBe(200);
    expect(await ownCaseRes.json()).toEqual({ id: irixsoft.id, name: "n".repeat(60) });

    const afterOwnCase = db.select().from(businesses).where(eq(businesses.id, irixsoft.id)).get();
    expect(afterOwnCase?.name).toBe("n".repeat(60));
    expect(afterOwnCase?.shieldColour).toBe("#2F7D55");
    expect(afterOwnCase?.tokenCiphertext).toBe(ciphertextA);
    expect(afterOwnCase?.createdAt).toBe(createdAtA);
  });
});

describe("PUT /api/businesses/:id/token", () => {
  function putToken(sessionToken: string, id: number, payload: unknown): Promise<Response> {
    const handler = withApi((request) => handleReplaceBusinessToken(request, String(id)));
    return handler(
      new Request(`https://iherald.test/api/businesses/${id}/token`, {
        method: "PUT",
        headers: {
          cookie: `${SESSION_COOKIE}=${sessionToken}`,
          origin: "https://iherald.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      }),
    );
  }

  test("replacing with the business's own current token is accepted and saved, and a successful replace changes tokenEnding and calls dropPageCache", async () => {
    const { token: sessionToken } = createSession();
    const originalToken = "EAAoriginalToken_a91F";
    const replacementToken = "EAAreplacementToken_z88K";

    const inserted = db
      .insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(originalToken),
        tokenHash: sha256Hex(originalToken),
        tokenEnding: "a91F",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .returning()
      .get();

    let metaCalls = 0;
    mockFetch((input) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());
      const token = url.searchParams.get("access_token");
      if (token === originalToken) {
        return Promise.resolve(
          Response.json({
            data: [{ id: "page_1", name: "Irixsoft", access_token: "EAAPageToken_old" }],
          }),
        );
      }
      return Promise.resolve(Response.json({ data: [] }));
    });

    const cached = await resolvePage("page_1");
    expect(cached.pageToken).toBe("EAAPageToken_old");
    expect(metaCalls).toBe(1);

    const genBeforeSame = cacheGeneration();
    const sameRes = await putToken(sessionToken, inserted.id, { token: originalToken });
    expect(sameRes.status).toBe(200);
    expect(await sameRes.json()).toEqual({ id: inserted.id, token_ending: "a91F" });
    expect(metaCalls).toBe(2);
    expect(cacheGeneration()).toBeGreaterThan(genBeforeSame);

    const cachedAgain = await resolvePage("page_1");
    expect(cachedAgain.pageToken).toBe("EAAPageToken_old");
    expect(metaCalls).toBe(3);

    const genBeforeNew = cacheGeneration();
    const newRes = await putToken(sessionToken, inserted.id, { token: replacementToken });
    expect(newRes.status).toBe(200);
    expect(await newRes.json()).toEqual({ id: inserted.id, token_ending: "z88K" });
    expect(metaCalls).toBe(4);
    expect(cacheGeneration()).toBeGreaterThan(genBeforeNew);

    const updated = db.select().from(businesses).where(eq(businesses.id, inserted.id)).get();
    expect(updated?.tokenEnding).toBe("z88K");
    expect(updated?.tokenHash).toBe(sha256Hex(replacementToken));
    expect(decryptToken(updated!.tokenCiphertext)).toBe(replacementToken);

    await expect(resolvePage("page_1")).rejects.toThrow("No business reaches page_1");
    expect(metaCalls).toBe(5);
  });

  test("a token saved on another business is refused with duplicate_token and that business's name, with no Meta call and the old token kept", async () => {
    const { token: sessionToken } = createSession();
    const tokenA = "EAAirixsoftToken_1111";
    const tokenB = "EAAemiritripsToken_2222";
    const ciphertextB = encryptToken(tokenB);

    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(tokenA),
        tokenHash: sha256Hex(tokenA),
        tokenEnding: "1111",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .run();

    const emiritrips = db
      .insert(businesses)
      .values({
        name: "Emiritrips",
        tokenCiphertext: ciphertextB,
        tokenHash: sha256Hex(tokenB),
        tokenEnding: "2222",
        shieldColour: "#2F7D55",
        createdAt: 2_000,
      })
      .returning()
      .get();

    let metaCalls = 0;
    mockFetch(() => {
      metaCalls += 1;
      return Promise.resolve(Response.json({ data: [] }));
    });

    const genBefore = cacheGeneration();
    const res = await putToken(sessionToken, emiritrips.id, { token: tokenA });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "duplicate_token", name: "Irixsoft" });
    expect(metaCalls).toBe(0);
    expect(cacheGeneration()).toBe(genBefore);

    const unchanged = db.select().from(businesses).where(eq(businesses.id, emiritrips.id)).get();
    expect(unchanged?.tokenCiphertext).toBe(ciphertextB);
    expect(unchanged?.tokenHash).toBe(sha256Hex(tokenB));
    expect(unchanged?.tokenEnding).toBe("2222");
  });

  test("when Meta rejects or does not answer, the old ciphertext, hash and ending stay unchanged", async () => {
    const { token: sessionToken } = createSession();
    const originalToken = "EAAkeepMeToken_a91F";
    const originalCiphertext = encryptToken(originalToken);
    const originalHash = sha256Hex(originalToken);

    const inserted = db
      .insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: originalCiphertext,
        tokenHash: originalHash,
        tokenEnding: "a91F",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .returning()
      .get();

    let metaCalls = 0;
    mockFetch(() => {
      metaCalls += 1;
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
    });

    const emptyRes = await putToken(sessionToken, inserted.id, { token: "" });
    expect(emptyRes.status).toBe(400);
    expect(await emptyRes.json()).toEqual({ error: "empty_token" });
    expect(metaCalls).toBe(0);

    const genBefore = cacheGeneration();
    const rejectedRes = await putToken(sessionToken, inserted.id, { token: "EAAbadToken_0000" });
    expect(rejectedRes.status).toBe(422);
    expect(await rejectedRes.json()).toEqual({
      error: "meta_rejected",
      message: "(#190) Invalid OAuth access token",
    });
    expect(cacheGeneration()).toBe(genBefore);

    const afterReject = db.select().from(businesses).where(eq(businesses.id, inserted.id)).get();
    expect(afterReject?.tokenCiphertext).toBe(originalCiphertext);
    expect(afterReject?.tokenHash).toBe(originalHash);
    expect(afterReject?.tokenEnding).toBe("a91F");

    mockFetch(() => Promise.reject(new TypeError("fetch failed")));

    const unreachableRes = await putToken(sessionToken, inserted.id, {
      token: "EAAofflineToken_9999",
    });
    expect(unreachableRes.status).toBe(502);
    expect(await unreachableRes.json()).toEqual({ error: "unreachable" });
    expect(cacheGeneration()).toBe(genBefore);

    const afterUnreachable = db
      .select()
      .from(businesses)
      .where(eq(businesses.id, inserted.id))
      .get();
    expect(afterUnreachable?.tokenCiphertext).toBe(originalCiphertext);
    expect(afterUnreachable?.tokenHash).toBe(originalHash);
    expect(afterUnreachable?.tokenEnding).toBe("a91F");
  });
});

describe("DELETE /api/businesses/:id", () => {
  function deleteBusiness(sessionToken: string, id: number): Promise<Response> {
    const handler = withApi(() => handleDeleteBusiness(String(id)));
    return handler(
      new Request(`https://iherald.test/api/businesses/${id}`, {
        method: "DELETE",
        headers: {
          cookie: `${SESSION_COOKIE}=${sessionToken}`,
          origin: "https://iherald.test",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
  }

  test("removing a business deletes its row and calls dropPageCache, and makes no Meta call", async () => {
    const { token: sessionToken } = createSession();
    const token = "EAAremovableToken_3333";

    const inserted = db
      .insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(token),
        tokenHash: sha256Hex(token),
        tokenEnding: "3333",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .returning()
      .get();

    let metaCalls = 0;
    mockFetch(() => {
      metaCalls += 1;
      return Promise.resolve(
        Response.json({
          data: [{ id: "page_1", name: "Irixsoft", access_token: "EAAPageToken_1" }],
        }),
      );
    });

    const cached = await resolvePage("page_1");
    expect(cached.pageToken).toBe("EAAPageToken_1");
    expect(metaCalls).toBe(1);

    const genBefore = cacheGeneration();
    const res = await deleteBusiness(sessionToken, inserted.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    expect(metaCalls).toBe(1);
    expect(cacheGeneration()).toBeGreaterThan(genBefore);
    expect(db.select().from(businesses).where(eq(businesses.id, inserted.id)).get()).toBeUndefined();

    await expect(resolvePage("page_1")).rejects.toThrow("No business reaches page_1");
    expect(metaCalls).toBe(1);
  });
});
