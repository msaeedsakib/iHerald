import {
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
} from "@simplewebauthn/browser";
import { useState } from "react";
import { navigate } from "../App";
import { Banner, Button, Mono } from "../components/ui";

type SignInOptionsResponse = {
  challenge_id: string;
  options: PublicKeyCredentialRequestOptionsJSON;
};

function isSignInOptionsResponse(value: unknown): value is SignInOptionsResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (!("challenge_id" in value) || !("options" in value)) {
    return false;
  }
  const { challenge_id, options } = value;
  return (
    typeof challenge_id === "string" &&
    typeof options === "object" &&
    options !== null &&
    "challenge" in options &&
    typeof options.challenge === "string"
  );
}

export default function SignIn() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleSignIn(): Promise<void> {
    if (busy) {
      return;
    }

    setBusy(true);
    setFailed(false);

    try {
      const optionsResponse = await fetch("/auth/signin/options", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!optionsResponse.ok) {
        throw new Error("Could not start sign-in");
      }

      const payload: unknown = await optionsResponse.json();
      if (!isSignInOptionsResponse(payload)) {
        throw new Error("Unexpected sign-in options");
      }

      const assertion = await startAuthentication({ optionsJSON: payload.options });

      const verifyResponse = await fetch("/auth/signin/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challenge_id: payload.challenge_id,
          response: assertion,
        }),
      });
      if (!verifyResponse.ok) {
        throw new Error("Sign-in verification failed");
      }

      navigate("/");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-6 py-16 text-ink">
      <div className="w-full max-w-[340px]">
        <div className="mb-[18px] flex items-center gap-3 text-2xl font-bold tracking-[-0.01em] text-ink">
          <svg viewBox="0 0 24 29" className="h-8 w-[26px] shrink-0" aria-hidden="true">
            <path
              d="M1 1 H23 V12 C23 20 17 25 12 27.5 C7 25 1 20 1 12 Z"
              className="fill-gold"
            />
          </svg>
          <h1>iHerald</h1>
        </div>

        <p className="mb-5 text-sm leading-relaxed text-muted">
          Sign in to manage your businesses and agent keys.
        </p>

        <Button
          variant="primary"
          className="w-full py-2.5 font-semibold"
          disabled={busy}
          onClick={handleSignIn}
        >
          Sign in with passkey
        </Button>

        {failed ? (
          <Banner variant="error" className="mt-4">
            Sign-in failed or was cancelled. Try again.
          </Banner>
        ) : null}

        <p className="mt-4 text-[13px] leading-relaxed text-muted">
          No passkey on this device? Run <Mono>bun run passkey-link</Mono> on the server and open
          the link it prints.
        </p>
      </div>
    </main>
  );
}
