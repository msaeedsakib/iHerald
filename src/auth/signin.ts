import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/client";
import { passkeys } from "../db/schema";
import { getEnv } from "../env";
import { randomBase62 } from "../lib/crypto";
import { createSession } from "./session";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const verifyBodySchema = z.object({
  challenge_id: z.string().min(1),
  response: z.object({
    id: z.string().min(1),
    rawId: z.string().min(1),
    type: z.literal("public-key"),
    response: z.object({
      clientDataJSON: z.string(),
      authenticatorData: z.string(),
      signature: z.string(),
      userHandle: z.string().optional(),
    }),
    authenticatorAttachment: z.enum(["cross-platform", "platform"]).optional(),
    clientExtensionResults: z
      .object({
        appid: z.boolean().optional(),
        credProps: z.object({ rk: z.boolean().optional() }).optional(),
        hmacCreateSecret: z.boolean().optional(),
      })
      .optional()
      .default({}),
  }),
});

type PendingChallenge = {
  challenge: string;
  expiresAt: number;
};

type SignInDeps = {
  generate?: typeof generateAuthenticationOptions;
  verify?: typeof verifyAuthenticationResponse;
  now?: () => number;
};

function hasValidOrigin(request: Request, expectedOrigin: string): boolean {
  return request.headers.get("origin") === expectedOrigin;
}

function invalidOriginResponse(): Response {
  return Response.json({ error: "invalid origin" }, { status: 403 });
}

function signInFailedResponse(): Response {
  return Response.json({ error: "sign-in failed" }, { status: 401 });
}

export function createSignInHandlers(deps: SignInDeps = {}) {
  const generate = deps.generate ?? generateAuthenticationOptions;
  const verify = deps.verify ?? verifyAuthenticationResponse;
  const now = deps.now ?? Date.now;
  const challenges = new Map<string, PendingChallenge>();

  function pruneExpired(currentTime: number): void {
    for (const [id, entry] of challenges) {
      if (entry.expiresAt <= currentTime) {
        challenges.delete(id);
      }
    }
  }

  async function handleOptions(request: Request): Promise<Response> {
    const env = getEnv();
    if (!hasValidOrigin(request, env.publicUrl)) {
      return invalidOriginResponse();
    }

    const currentTime = now();
    pruneExpired(currentTime);

    const options = await generate({
      rpID: env.publicHost,
      userVerification: "required",
      allowCredentials: [],
    });

    const challengeId = randomBase62(32);
    challenges.set(challengeId, {
      challenge: options.challenge,
      expiresAt: currentTime + CHALLENGE_TTL_MS,
    });

    return Response.json({ challenge_id: challengeId, options });
  }

  async function handleVerify(request: Request): Promise<Response> {
    const env = getEnv();
    if (!hasValidOrigin(request, env.publicUrl)) {
      return invalidOriginResponse();
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return signInFailedResponse();
    }

    const parsed = verifyBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return signInFailedResponse();
    }

    const currentTime = now();
    pruneExpired(currentTime);

    const pending = challenges.get(parsed.data.challenge_id);
    challenges.delete(parsed.data.challenge_id);
    if (!pending || pending.expiresAt <= currentTime) {
      return signInFailedResponse();
    }

    const passkey = db
      .select()
      .from(passkeys)
      .where(eq(passkeys.credentialId, parsed.data.response.id))
      .get();
    if (!passkey) {
      return signInFailedResponse();
    }

    let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verification = await verify({
        response: parsed.data.response,
        expectedChallenge: pending.challenge,
        expectedOrigin: env.publicUrl,
        expectedRPID: env.publicHost,
        credential: {
          id: passkey.credentialId,
          publicKey: Uint8Array.from(passkey.publicKey),
          counter: passkey.signCount,
          transports: passkey.transports ?? undefined,
        },
        requireUserVerification: true,
      });
    } catch {
      return signInFailedResponse();
    }

    if (!verification.verified) {
      return signInFailedResponse();
    }

    db.update(passkeys)
      .set({ signCount: verification.authenticationInfo.newCounter })
      .where(eq(passkeys.credentialId, passkey.credentialId))
      .run();

    const { cookie } = createSession(new Date(currentTime));
    return Response.json(
      { ok: true },
      {
        status: 200,
        headers: { "Set-Cookie": cookie },
      },
    );
  }

  return { handleOptions, handleVerify };
}

const defaultHandlers = createSignInHandlers();

export const handleSignInOptions = defaultHandlers.handleOptions;
export const handleSignInVerify = defaultHandlers.handleVerify;
