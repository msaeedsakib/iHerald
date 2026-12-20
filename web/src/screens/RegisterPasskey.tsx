import {
  type PublicKeyCredentialCreationOptionsJSON,
  startRegistration,
} from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { navigate } from "../App";
import { Banner, Button, Mono } from "../components/ui";

export type RegisterPasskeyProps = {
  token: string;
};

type LinkState = "checking" | "ready" | "expired";

const REGISTER_ERROR = "Could not register passkey. Try again.";

export default function RegisterPasskey({ token }: RegisterPasskeyProps) {
  const [linkState, setLinkState] = useState<LinkState>("checking");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLinkState("checking");
    setError(null);

    fetch(`/auth/register/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        if (cancelled) {
          return;
        }
        if (response.status === 410) {
          setLinkState("expired");
          return;
        }
        if (!response.ok) {
          setLinkState("ready");
          setError(REGISTER_ERROR);
          return;
        }
        const data: unknown = await response.json();
        if (cancelled) {
          return;
        }
        if (typeof data === "object" && data !== null && "valid" in data && data.valid === true) {
          setLinkState("ready");
        } else {
          setLinkState("expired");
        }
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setLinkState("ready");
        setError(REGISTER_ERROR);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleRegister(): Promise<void> {
    setSubmitting(true);
    setError(null);

    try {
      const optionsResponse = await fetch("/auth/register/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      if (optionsResponse.status === 410) {
        setLinkState("expired");
        return;
      }
      if (!optionsResponse.ok) {
        setError(REGISTER_ERROR);
        return;
      }

      const optionsJSON: PublicKeyCredentialCreationOptionsJSON = await optionsResponse.json();
      const attestation = await startRegistration({ optionsJSON });

      const verifyResponse = await fetch("/auth/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, response: attestation }),
      });

      if (verifyResponse.status === 410) {
        setLinkState("expired");
        return;
      }
      if (!verifyResponse.ok) {
        setError(REGISTER_ERROR);
        return;
      }

      navigate("/");
    } catch {
      setError(REGISTER_ERROR);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-bg px-6 py-14 text-ink">
      <div className="mx-auto max-w-[340px]">
        <div className="mb-5 flex items-center gap-3 text-2xl font-bold tracking-[-0.01em] text-ink">
          <svg viewBox="0 0 24 29" aria-hidden="true" className="h-8 w-[26px] shrink-0">
            <path
              d="M1 1 H23 V12 C23 20 17 25 12 27.5 C7 25 1 20 1 12 Z"
              className="fill-gold"
            />
          </svg>
          <span>iHerald</span>
        </div>

        <h1 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">
          Register a passkey
        </h1>

        {linkState === "expired" ? (
          <div className="mt-2 space-y-5">
            <p className="text-sm leading-relaxed text-muted">
              This link has expired or was already used. Run <Mono>bun run passkey-link</Mono> on
              the server for a new one.
            </p>
            <a
              href="/sign-in"
              onClick={(event) => {
                event.preventDefault();
                navigate("/sign-in");
              }}
              className="inline-block text-sm font-medium text-primary hover:underline"
            >
              Back to sign in
            </a>
          </div>
        ) : null}

        {linkState === "ready" ? (
          <div className="mt-2 space-y-5">
            <p className="text-sm leading-relaxed text-muted">
              Create a passkey on this device to sign in to iHerald.
            </p>

            <Button
              variant="primary"
              className="w-full py-2.5 font-semibold"
              disabled={submitting}
              onClick={handleRegister}
            >
              Register passkey
            </Button>

            {error ? <Banner variant="error">{error}</Banner> : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}
