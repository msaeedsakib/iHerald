import { beforeEach, describe, expect, test } from "bun:test";
import type {
  AuthenticationResponseJSON,
  VerifyAuthenticationResponseOpts,
} from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client";
import { passkeys, sessions } from "../db/schema";
import { getEnv } from "../env";
import { sha256Hex } from "../lib/crypto";
import { createSignInHandlers } from "./signin";

const optionsPayloadSchema = z.object({
  challenge_id: z.string().min(1),
  options: z.object({
    challenge: z.string().min(1),
    rpId: z.string().optional(),
    userVerification: z.string().optional(),
    allowCredentials: z.array(z.unknown()).optional(),
  }),
});

function makeAssertion(credentialId: string): AuthenticationResponseJSON {
  return {
    id: credentialId,
    rawId: credentialId,
    type: "public-key",
    response: {
      clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0",
      authenticatorData: "SZYN5YgOjGh0NBcPZHZgW4_krrmihjLHmVzzuoMdl2MFAAAAAA",
      signature: "MEUCIQDKtestSignature",
    },
    clientExtensionResults: {},
  };
}

function makeOptionsRequest(origin: string): Request {
  return new Request(`${origin}/auth/signin/options`, {
    method: "POST",
    headers: { Origin: origin },
  });
}

function makeVerifyRequest(origin: string, body: unknown): Request {
  return new Request(`${origin}/auth/signin/verify`, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function readOptionsPayload(response: Response) {
  return optionsPayloadSchema.parse(await response.json());
}

describe("passkey sign-in", () => {
  beforeEach(() => {
    db.delete(passkeys).run();
    db.delete(sessions).run();
  });

  test("stores the new sign count and answers with an iherald_session cookie on a verified assertion", async () => {
    const env = getEnv();
    const credentialId = "cred-valid-1";
    const publicKey = Buffer.from([1, 2, 3, 4, 5, 6]);

    db.insert(passkeys)
      .values({
        credentialId,
        publicKey,
        signCount: 3,
        transports: ["internal"],
        createdAt: Date.UTC(2026, 11, 20, 19, 42, 0),
      })
      .run();

    const verifyCalls: VerifyAuthenticationResponseOpts[] = [];
    const handlers = createSignInHandlers({
      verify: async (opts) => {
        verifyCalls.push(opts);
        return {
          verified: true,
          authenticationInfo: {
            credentialID: credentialId,
            newCounter: 4,
            userVerified: true,
            credentialDeviceType: "multiDevice",
            credentialBackedUp: true,
            origin: env.publicUrl,
            rpID: env.publicHost,
          },
        };
      },
    });

    const optionsRes = await handlers.handleOptions(makeOptionsRequest(env.publicUrl));
    expect(optionsRes.status).toBe(200);
    const { challenge_id, options } = await readOptionsPayload(optionsRes);
    expect(options.rpId).toBe(env.publicHost);
    expect(options.userVerification).toBe("required");
    expect(options.allowCredentials).toEqual([]);

    const verifyRes = await handlers.handleVerify(
      makeVerifyRequest(env.publicUrl, {
        challenge_id,
        response: makeAssertion(credentialId),
      }),
    );

    expect(verifyRes.status).toBe(200);

    const verifyCall = verifyCalls[0];
    expect(verifyCall).toBeDefined();
    if (!verifyCall) {
      throw new Error("Expected verifyAuthenticationResponse to be called");
    }
    expect(verifyCall.expectedChallenge).toBe(options.challenge);
    expect(verifyCall.expectedOrigin).toBe(env.publicUrl);
    expect(verifyCall.expectedRPID).toBe(env.publicHost);
    expect(verifyCall.requireUserVerification).toBe(true);
    expect(verifyCall.credential.id).toBe(credentialId);
    expect(verifyCall.credential.counter).toBe(3);
    expect(Array.from(verifyCall.credential.publicKey)).toEqual([1, 2, 3, 4, 5, 6]);

    const setCookie = verifyRes.headers.get("set-cookie");
    expect(setCookie).not.toBeNull();
    if (!setCookie) {
      throw new Error("Expected Set-Cookie header");
    }
    const tokenMatch = /^iherald_session=([0-9A-Za-z]{32});/.exec(setCookie);
    expect(tokenMatch?.[1]).toBeDefined();
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");

    const updatedPasskey = db
      .select()
      .from(passkeys)
      .where(eq(passkeys.credentialId, credentialId))
      .get();
    expect(updatedPasskey?.signCount).toBe(4);

    const storedSessions = db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, sha256Hex(tokenMatch?.[1] ?? "")))
      .all();
    expect(storedSessions).toHaveLength(1);
  });

  test("answers 401 and creates no session row for an unknown credential id or failed verification", async () => {
    const env = getEnv();
    const knownCredentialId = "cred-known-1";

    db.insert(passkeys)
      .values({
        credentialId: knownCredentialId,
        publicKey: Buffer.from([9, 8, 7]),
        signCount: 5,
        transports: ["internal"],
        createdAt: Date.UTC(2026, 11, 20, 19, 42, 0),
      })
      .run();

    let verifyMode: "false" | "throw" = "false";
    const handlers = createSignInHandlers({
      verify: async () => {
        if (verifyMode === "throw") {
          throw new Error("Invalid signature");
        }
        return {
          verified: false,
          authenticationInfo: {
            credentialID: knownCredentialId,
            newCounter: 6,
            userVerified: false,
            credentialDeviceType: "singleDevice",
            credentialBackedUp: false,
            origin: env.publicUrl,
            rpID: env.publicHost,
          },
        };
      },
    });

    const unknownOptionsRes = await handlers.handleOptions(makeOptionsRequest(env.publicUrl));
    const unknownOptions = await readOptionsPayload(unknownOptionsRes);
    const unknownRes = await handlers.handleVerify(
      makeVerifyRequest(env.publicUrl, {
        challenge_id: unknownOptions.challenge_id,
        response: makeAssertion("cred-does-not-exist"),
      }),
    );
    expect(unknownRes.status).toBe(401);
    expect(await unknownRes.json()).toEqual({ error: "sign-in failed" });
    expect(unknownRes.headers.get("set-cookie")).toBeNull();
    expect(db.select().from(sessions).all()).toHaveLength(0);

    const falseOptionsRes = await handlers.handleOptions(makeOptionsRequest(env.publicUrl));
    const falseOptions = await readOptionsPayload(falseOptionsRes);
    const falseRes = await handlers.handleVerify(
      makeVerifyRequest(env.publicUrl, {
        challenge_id: falseOptions.challenge_id,
        response: makeAssertion(knownCredentialId),
      }),
    );
    expect(falseRes.status).toBe(401);
    expect(await falseRes.json()).toEqual({ error: "sign-in failed" });
    expect(falseRes.headers.get("set-cookie")).toBeNull();
    expect(db.select().from(sessions).all()).toHaveLength(0);

    verifyMode = "throw";
    const throwOptionsRes = await handlers.handleOptions(makeOptionsRequest(env.publicUrl));
    const throwOptions = await readOptionsPayload(throwOptionsRes);
    const throwRes = await handlers.handleVerify(
      makeVerifyRequest(env.publicUrl, {
        challenge_id: throwOptions.challenge_id,
        response: makeAssertion(knownCredentialId),
      }),
    );
    expect(throwRes.status).toBe(401);
    expect(await throwRes.json()).toEqual({ error: "sign-in failed" });
    expect(throwRes.headers.get("set-cookie")).toBeNull();
    expect(db.select().from(sessions).all()).toHaveLength(0);

    const passkeyRow = db
      .select()
      .from(passkeys)
      .where(eq(passkeys.credentialId, knownCredentialId))
      .get();
    expect(passkeyRow?.signCount).toBe(5);
  });
});
