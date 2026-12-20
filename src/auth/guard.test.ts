import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { eq } from "drizzle-orm";
import { handleSignOut } from "../api/session";
import { db } from "../db/client";
import { sessions } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { withApi } from "./guard";
import { SESSION_COOKIE, createSession } from "./session";

afterEach(() => {
  setSystemTime();
});

const okHandler = withApi(() => Response.json({ ok: true }));

describe("withApi", () => {
  test("accepts a session one second before expiresAt without extending it and refuses at exactly expiresAt", async () => {
    const createdAt = new Date("2026-12-20T19:45:00.000Z");
    const expiresAtMs = new Date("2027-01-19T19:45:00.000Z").getTime();
    const { token } = createSession(createdAt);
    const tokenHash = sha256Hex(token);

    setSystemTime(new Date(expiresAtMs - 1000));
    const beforeExpiry = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE}=${token}` },
      }),
    );
    expect(beforeExpiry.status).toBe(200);
    expect(await beforeExpiry.json()).toEqual({ ok: true });

    const stored = db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).get();
    expect(stored?.expiresAt).toBe(expiresAtMs);

    setSystemTime(new Date(expiresAtMs));
    const atExpiry = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE}=${token}` },
      }),
    );
    expect(atExpiry.status).toBe(401);
    expect(await atExpiry.json()).toEqual({ error: "unauthenticated" });
  });

  test("refuses GET to /api/* with no cookie or an unknown token with 401", async () => {
    const noCookie = await okHandler(new Request("https://iherald.test/api/test", { method: "GET" }));
    expect(noCookie.status).toBe(401);
    expect(await noCookie.json()).toEqual({ error: "unauthenticated" });

    const unknownToken = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE}=unknown0000000000000000000000000` },
      }),
    );
    expect(unknownToken.status).toBe(401);
    expect(await unknownToken.json()).toEqual({ error: "unauthenticated" });
  });

  test("enforces JSON and PUBLIC_URL Origin on mutating methods while allowing GET with no Origin", async () => {
    const { token } = createSession();
    const cookie = `${SESSION_COOKIE}=${token}`;

    const wrongOrigin = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(wrongOrigin.status).toBe(403);
    expect(await wrongOrigin.json()).toEqual({ error: "invalid origin" });

    const noOrigin = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(noOrigin.status).toBe(403);
    expect(await noOrigin.json()).toEqual({ error: "invalid origin" });

    const nonJson = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://iherald.test",
          "content-type": "text/plain",
        },
        body: "hello",
      }),
    );
    expect(nonJson.status).toBe(403);
    expect(await nonJson.json()).toEqual({ error: "invalid origin" });

    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      const badMutating = await okHandler(
        new Request("https://iherald.test/api/test", {
          method,
          headers: {
            cookie,
            origin: "https://evil.example",
            "content-type": "application/json",
          },
          body: "{}",
        }),
      );
      expect(badMutating.status).toBe(403);
      expect(await badMutating.json()).toEqual({ error: "invalid origin" });
    }

    const validPost = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://iherald.test",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(validPost.status).toBe(200);
    expect(await validPost.json()).toEqual({ ok: true });

    const getWithoutOrigin = await okHandler(
      new Request("https://iherald.test/api/test", {
        method: "GET",
        headers: { cookie },
      }),
    );
    expect(getWithoutOrigin.status).toBe(200);
    expect(await getWithoutOrigin.json()).toEqual({ ok: true });
  });
});

describe("sign out", () => {
  test("deletes only the signing-out browser's session and leaves other sessions active", async () => {
    const first = createSession();
    const second = createSession();
    const signOutHandler = withApi(handleSignOut);

    const response = await signOutHandler(
      new Request("https://iherald.test/api/session/sign-out", {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=${first.token}`,
          origin: "https://iherald.test",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBe(
      "iherald_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0",
    );

    const firstRow = db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, sha256Hex(first.token)))
      .get();
    expect(firstRow).toBeUndefined();

    const secondRow = db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, sha256Hex(second.token)))
      .get();
    expect(secondRow).toBeDefined();

    const firstCheck = await okHandler(
      new Request("https://iherald.test/api/session", {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE}=${first.token}` },
      }),
    );
    expect(firstCheck.status).toBe(401);

    const secondCheck = await okHandler(
      new Request("https://iherald.test/api/session", {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE}=${second.token}` },
      }),
    );
    expect(secondCheck.status).toBe(200);
  });
});
