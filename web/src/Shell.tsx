import { type ReactNode, useEffect, useState } from "react";
import { navigate } from "./App";
import { ApiError, api } from "./api";
import { Banner } from "./components/ui";

export type ShellProps = {
  active: "businesses" | "keys";
  children: ReactNode;
};

export function Shell({ active, children }: ShellProps) {
  const [sessionReady, setSessionReady] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    api<{ signed_in: boolean }>("/api/session")
      .then(() => {
        if (!cancelled) {
          setSessionReady(true);
        }
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          return;
        }
        setSessionReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSignOut(): Promise<void> {
    setSigningOut(true);
    setSignOutError(null);

    try {
      await api<{ ok: boolean }>("/api/session/sign-out", { method: "POST" });
      navigate("/sign-in");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      setSignOutError("Could not sign out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  if (!sessionReady) {
    return <div className="min-h-screen bg-bg" />;
  }

  const navButtonClass = (isActive: boolean) =>
    `grid h-[42px] w-[42px] place-items-center rounded-full cursor-pointer ${
      isActive ? "bg-primary text-white" : "text-[#9AA1AE] hover:text-white"
    }`;

  return (
    <div className="grid min-h-screen grid-cols-[64px_1fr] gap-3.5 bg-bg p-3.5 text-ink">
      <nav
        aria-label="Primary"
        className="sticky top-3.5 flex w-16 flex-col items-center gap-2 self-start rounded-[32px] bg-ink py-3 shadow-[0_6px_18px_rgba(28,31,38,0.18)]"
      >
        <svg
          className="mt-1 mb-2.5 h-[27px] w-[22px] text-gold"
          viewBox="0 0 24 29"
          role="img"
          aria-label="iHerald"
        >
          <path d="M1 1 H23 V12 C23 20 17 25 12 27.5 C7 25 1 20 1 12 Z" fill="currentColor" />
        </svg>

        <button
          type="button"
          title="Businesses"
          aria-label="Businesses"
          aria-current={active === "businesses" ? "page" : undefined}
          className={navButtonClass(active === "businesses")}
          onClick={() => {
            setSignOutError(null);
            navigate("/");
          }}
        >
          <svg
            className="h-[19px] w-[19px]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 20V8l8-4 8 4v12" />
            <path d="M9 20v-6h6v6" />
          </svg>
        </button>

        <button
          type="button"
          title="Agent keys"
          aria-label="Agent keys"
          aria-current={active === "keys" ? "page" : undefined}
          className={navButtonClass(active === "keys")}
          onClick={() => {
            setSignOutError(null);
            navigate("/keys");
          }}
        >
          <svg
            className="h-[19px] w-[19px]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="8" cy="15" r="4" />
            <path d="M11 12l8-8M16 7l2 2M14 9l2 2" />
          </svg>
        </button>

        <div className="h-[70px]" aria-hidden="true" />

        <button
          type="button"
          title="Sign out"
          aria-label="Sign out"
          disabled={signingOut}
          className="grid h-[42px] w-[42px] place-items-center rounded-full text-[#9AA1AE] cursor-pointer hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => {
            void handleSignOut();
          }}
        >
          <svg
            className="h-[19px] w-[19px]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M14 4h5v16h-5" />
            <path d="M10 8l-4 4 4 4M6 12h10" />
          </svg>
        </button>
      </nav>

      <div className="min-w-0">
        {signOutError ? (
          <Banner variant="error" className="mb-3.5">
            {signOutError}
          </Banner>
        ) : null}
        {children}
      </div>
    </div>
  );
}
