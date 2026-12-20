import {
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  type VerifiedRegistrationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db/client";
import { passkeyLinks, passkeys } from "../db/schema";
import { getEnv } from "../env";
import { sha256Hex } from "../lib/crypto";
import { createSession } from "./session";

const RP_NAME = "iHerald";
const OWNER_USER_ID = new TextEncoder().encode("iherald-owner");
const OWNER_USER_NAME = "Owner";
const OWNER_USER_DISPLAY_NAME = "iHerald Owner";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

type PendingChallenge = {
  challenge: string;
  expiresAt: number;
};

const pendingChallenges = new Map<string, PendingChallenge>();

export type RegisterDeps = {
  now?: () => Date;
  verifyRegistration?: typeof verifyRegistrationResponse;
};

function defaultNow(): Date {
  return new Date();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRegistrationResponse(value: unknown): value is RegistrationResponseJSON {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value.id !== "string" || typeof value.rawId !== "string") {
    return false;
  }
  if (value.type !== "public-key") {
    return false;
  }
  if (!isRecord(value.response)) {
    return false;
  }
  if (
    typeof value.response.clientDataJSON !== "string" ||
    typeof value.response.attestationObject !== "string"
  ) {
    return false;
  }
  if (!isRecord(value.clientExtensionResults)) {
    return false;
  }
  return true;
}

function hasValidOrigin(request: Request, publicUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return false;
  }
  return origin === new URL(publicUrl).origin;
}

function pruneExpiredChallenges(nowMs: number): void {
  for (const [key, entry] of pendingChallenges) {
    if (nowMs >= entry.expiresAt) {
      pendingChallenges.delete(key);
    }
  }
}

function isLinkValid(tokenHash: string, nowMs: number): boolean {
  const rows = db
    .select({
      usedAt: passkeyLinks.usedAt,
      expiresAt: passkeyLinks.expiresAt,
    })
    .from(passkeyLinks)
    .where(eq(passkeyLinks.tokenHash, tokenHash))
    .all();

  const row = rows[0];
  if (!row) {
    return false;
  }
  return row.usedAt === null && nowMs < row.expiresAt;
}

export function handleRegisterStatus(rawToken: string, deps: RegisterDeps = {}): Response {
  let token: string;
  try {
    token = decodeURIComponent(rawToken);
  } catch {
    return Response.json({ valid: false }, { headers: { "Cache-Control": "no-store" } });
  }

  const nowMs = (deps.now ?? defaultNow)().getTime();
  const valid = token.length > 0 && isLinkValid(sha256Hex(token), nowMs);
  return Response.json({ valid }, { headers: { "Cache-Control": "no-store" } });
}

export async function handleRegisterOptions(
  request: Request,
  deps: RegisterDeps = {},
): Promise<Response> {
  const env = getEnv();
  if (!hasValidOrigin(request, env.publicUrl)) {
    return Response.json({ error: "invalid origin" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid request" }, { status: 400 });
  }

  if (!isRecord(body) || typeof body.token !== "string") {
    return Response.json({ error: "invalid request" }, { status: 400 });
  }

  const nowMs = (deps.now ?? defaultNow)().getTime();
  const tokenHash = sha256Hex(body.token);
  if (!body.token || !isLinkValid(tokenHash, nowMs)) {
    return Response.json({ error: "link expired" }, { status: 410 });
  }

  const existingPasskeys = db.select().from(passkeys).all();
  const excludeCredentials = existingPasskeys.map((row) => ({
    id: row.credentialId,
    ...(row.transports ? { transports: row.transports } : {}),
  }));

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: env.publicHost,
    userID: OWNER_USER_ID,
    userName: OWNER_USER_NAME,
    userDisplayName: OWNER_USER_DISPLAY_NAME,
    excludeCredentials,
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
  });

  pruneExpiredChallenges(nowMs);
  pendingChallenges.set(tokenHash, {
    challenge: options.challenge,
    expiresAt: nowMs + CHALLENGE_TTL_MS,
  });

  return Response.json(options, { headers: { "Cache-Control": "no-store" } });
}

export async function handleRegisterVerify(
  request: Request,
  deps: RegisterDeps = {},
): Promise<Response> {
  const env = getEnv();
  if (!hasValidOrigin(request, env.publicUrl)) {
    return Response.json({ error: "invalid origin" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid request" }, { status: 400 });
  }

  if (!isRecord(body) || typeof body.token !== "string") {
    return Response.json({ error: "invalid request" }, { status: 400 });
  }

  const getNow = deps.now ?? defaultNow;
  const nowMs = getNow().getTime();
  const tokenHash = sha256Hex(body.token);
  if (!body.token || !isLinkValid(tokenHash, nowMs)) {
    return Response.json({ error: "link expired" }, { status: 410 });
  }

  const pending = pendingChallenges.get(tokenHash);
  pendingChallenges.delete(tokenHash);
  if (!pending || nowMs >= pending.expiresAt) {
    return Response.json({ error: "registration challenge expired" }, { status: 400 });
  }

  if (!isRegistrationResponse(body.response)) {
    return Response.json({ error: "invalid request" }, { status: 400 });
  }

  const verifyRegistration = deps.verifyRegistration ?? verifyRegistrationResponse;
  let verification: VerifiedRegistrationResponse;
  try {
    verification = await verifyRegistration({
      response: body.response,
      expectedChallenge: pending.challenge,
      expectedOrigin: new URL(env.publicUrl).origin,
      expectedRPID: env.publicHost,
      requireUserVerification: true,
    });
  } catch {
    return Response.json({ error: "registration verification failed" }, { status: 400 });
  }

  if (!verification.verified) {
    return Response.json({ error: "registration verification failed" }, { status: 400 });
  }

  const { credential } = verification.registrationInfo;
  const commitNow = getNow();
  const commitNowMs = commitNow.getTime();

  let outcome: "saved" | "expired";
  try {
    outcome = db.transaction((tx) => {
      const updated = tx
        .update(passkeyLinks)
        .set({ usedAt: commitNowMs })
        .where(
          and(
            eq(passkeyLinks.tokenHash, tokenHash),
            isNull(passkeyLinks.usedAt),
            gt(passkeyLinks.expiresAt, commitNowMs),
          ),
        )
        .returning({ tokenHash: passkeyLinks.tokenHash })
        .all();

      if (updated.length === 0) {
        return "expired";
      }

      tx.insert(passkeys)
        .values({
          credentialId: credential.id,
          publicKey: Buffer.from(credential.publicKey),
          signCount: credential.counter,
          transports: credential.transports ?? null,
          createdAt: commitNowMs,
        })
        .run();

      return "saved";
    });
  } catch {
    return Response.json({ error: "registration verification failed" }, { status: 400 });
  }

  if (outcome === "expired") {
    return Response.json({ error: "link expired" }, { status: 410 });
  }

  const session = createSession(commitNow);
  return Response.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": session.cookie,
      },
    },
  );
}
