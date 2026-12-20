import { describe, expect, test } from "bun:test";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
  VerifiedRegistrationResponse,
} from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { createPasskeyLink } from "../cli/passkey-link";
import { db } from "../db/client";
import { passkeyLinks, passkeys, sessions } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import {
  handleRegisterOptions,
  handleRegisterStatus,
  handleRegisterVerify,
} from "./register";

const TEST_ORIGIN = "https://iherald.test";

function makeJsonPost(path: string, body: unknown, origin: string = TEST_ORIGIN): Request {
  return new Request(`${TEST_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
    },
    body: JSON.stringify(body),
  });
}

function makeFakeRegistrationResponse(credentialId: string): RegistrationResponseJSON {
  return {
    id: credentialId,
    rawId: credentialId,
    type: "public-key",
    response: {
      clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0",
      attestationObject: "o2NmbXRkbm9uZQ",
      transports: ["internal", "hybrid"],
    },
    clientExtensionResults: {},
  };
}

describe("passkey registration endpoints", () => {
  test("refuses a link when unknown, when usedAt is set, and at exactly its expiresAt, and accepts one second before expiresAt", async () => {
    const createdAt = new Date("2026-12-20T19:42:00.000Z");
    const expiresAt = new Date("2026-12-20T19:57:00.000Z");
    const oneSecondBefore = new Date("2026-12-20T19:56:59.000Z");

    const unknownStatus = handleRegisterStatus("unknownToken12345678901234567890", {
      now: () => createdAt,
    });
    expect(await unknownStatus.json()).toEqual({ valid: false });

    const unknownOptions = await handleRegisterOptions(
      makeJsonPost("/auth/register/options", { token: "unknownToken12345678901234567890" }),
      { now: () => createdAt },
    );
    expect(unknownOptions.status).toBe(410);
    expect(await unknownOptions.json()).toEqual({ error: "link expired" });

    const { token } = await createPasskeyLink(createdAt);

    const beforeExpiryStatus = handleRegisterStatus(token, { now: () => oneSecondBefore });
    expect(await beforeExpiryStatus.json()).toEqual({ valid: true });

    const beforeExpiryOptions = await handleRegisterOptions(
      makeJsonPost("/auth/register/options", { token }),
      { now: () => oneSecondBefore },
    );
    expect(beforeExpiryOptions.status).toBe(200);

    const atExpiryStatus = handleRegisterStatus(token, { now: () => expiresAt });
    expect(await atExpiryStatus.json()).toEqual({ valid: false });

    const atExpiryOptions = await handleRegisterOptions(
      makeJsonPost("/auth/register/options", { token }),
      { now: () => expiresAt },
    );
    expect(atExpiryOptions.status).toBe(410);
    expect(await atExpiryOptions.json()).toEqual({ error: "link expired" });

    db.update(passkeyLinks)
      .set({ usedAt: createdAt.getTime() + 1000 })
      .where(eq(passkeyLinks.tokenHash, sha256Hex(token)))
      .run();

    const usedStatus = handleRegisterStatus(token, { now: () => oneSecondBefore });
    expect(await usedStatus.json()).toEqual({ valid: false });

    const usedOptions = await handleRegisterOptions(
      makeJsonPost("/auth/register/options", { token }),
      { now: () => oneSecondBefore },
    );
    expect(usedOptions.status).toBe(410);
    expect(await usedOptions.json()).toEqual({ error: "link expired" });
  });

  test("saves the passkey, sets usedAt and answers with an iherald_session cookie on verified registration", async () => {
    const createdAt = new Date("2026-12-20T19:42:00.000Z");
    const verifyAt = new Date("2026-12-20T19:45:00.000Z");
    const { token } = await createPasskeyLink(createdAt);

    const optionsRes = await handleRegisterOptions(
      makeJsonPost("/auth/register/options", { token }),
      { now: () => verifyAt },
    );
    expect(optionsRes.status).toBe(200);
    const optionsBody: PublicKeyCredentialCreationOptionsJSON = await optionsRes.json();
    expect(optionsBody.rp.id).toBe("iherald.test");
    expect(optionsBody.authenticatorSelection?.residentKey).toBe("required");
    expect(optionsBody.authenticatorSelection?.userVerification).toBe("required");

    const credentialId = "cred_verified_123";
    const publicKeyBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const verifiedResult: VerifiedRegistrationResponse = {
      verified: true,
      registrationInfo: {
        fmt: "none",
        aaguid: "00000000-0000-0000-0000-000000000000",
        credential: {
          id: credentialId,
          publicKey: publicKeyBytes,
          counter: 7,
          transports: ["internal", "hybrid"],
        },
        credentialType: "public-key",
        attestationObject: new Uint8Array([1]),
        userVerified: true,
        credentialDeviceType: "multiDevice",
        credentialBackedUp: true,
        origin: TEST_ORIGIN,
        rpID: "iherald.test",
      },
    };

    let receivedChallenge: string | undefined;
    const verifyRes = await handleRegisterVerify(
      makeJsonPost("/auth/register/verify", {
        token,
        response: makeFakeRegistrationResponse(credentialId),
      }),
      {
        now: () => verifyAt,
        verifyRegistration: async (opts) => {
          receivedChallenge =
            typeof opts.expectedChallenge === "string" ? opts.expectedChallenge : undefined;
          expect(opts.expectedOrigin).toBe(TEST_ORIGIN);
          expect(opts.expectedRPID).toBe("iherald.test");
          expect(opts.requireUserVerification).toBe(true);
          return verifiedResult;
        },
      },
    );

    expect(receivedChallenge).toBe(optionsBody.challenge);
    expect(verifyRes.status).toBe(200);

    const setCookie = verifyRes.headers.get("set-cookie");
    expect(setCookie).toMatch(
      /^iherald_session=[0-9A-Za-z]{32}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=2592000$/,
    );

    const savedPasskeys = db
      .select()
      .from(passkeys)
      .where(eq(passkeys.credentialId, credentialId))
      .all();
    expect(savedPasskeys).toHaveLength(1);
    expect(savedPasskeys[0]?.signCount).toBe(7);
    expect(savedPasskeys[0]?.transports).toEqual(["internal", "hybrid"]);
    expect(Uint8Array.from(savedPasskeys[0]!.publicKey)).toEqual(publicKeyBytes);
    expect(savedPasskeys[0]?.createdAt).toBe(verifyAt.getTime());

    const linkRows = db
      .select()
      .from(passkeyLinks)
      .where(eq(passkeyLinks.tokenHash, sha256Hex(token)))
      .all();
    expect(linkRows[0]?.usedAt).toBe(verifyAt.getTime());

    const sessionToken = setCookie!.slice("iherald_session=".length).split(";")[0]!;
    const sessionRows = db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, sha256Hex(sessionToken)))
      .all();
    expect(sessionRows).toHaveLength(1);
  });

  test("saves no passkey, leaves usedAt empty and sets no cookie on failed verification", async () => {
    const createdAt = new Date("2026-12-20T19:42:00.000Z");
    const verifyAt = new Date("2026-12-20T19:45:00.000Z");
    const { token } = await createPasskeyLink(createdAt);

    const optionsRes = await handleRegisterOptions(
      makeJsonPost("/auth/register/options", { token }),
      { now: () => verifyAt },
    );
    expect(optionsRes.status).toBe(200);

    const passkeyCountBefore = db.select().from(passkeys).all().length;
    const sessionCountBefore = db.select().from(sessions).all().length;

    const verifyRes = await handleRegisterVerify(
      makeJsonPost("/auth/register/verify", {
        token,
        response: makeFakeRegistrationResponse("cred_failed_456"),
      }),
      {
        now: () => verifyAt,
        verifyRegistration: async () => ({ verified: false }),
      },
    );

    expect(verifyRes.status).toBe(400);
    expect(verifyRes.headers.get("set-cookie")).toBeNull();
    expect(db.select().from(passkeys).all().length).toBe(passkeyCountBefore);
    expect(db.select().from(sessions).all().length).toBe(sessionCountBefore);

    const linkRows = db
      .select()
      .from(passkeyLinks)
      .where(eq(passkeyLinks.tokenHash, sha256Hex(token)))
      .all();
    expect(linkRows[0]?.usedAt).toBeNull();
  });
});
