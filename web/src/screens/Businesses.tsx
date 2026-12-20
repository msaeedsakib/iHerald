import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { Shield } from "../components/Shield";
import { Banner, Button, Mono } from "../components/ui";
import { AddBusinessDialog } from "./AddBusinessDialog";
import { RemoveBusinessDialog } from "./RemoveBusinessDialog";
import { RenameBusinessDialog } from "./RenameBusinessDialog";
import { ReplaceTokenDialog } from "./ReplaceTokenDialog";

export type BusinessPage = {
  id: string;
  name: string;
  instagram_username: string | null;
};

export type BusinessStatus =
  | { state: "ok"; pages: BusinessPage[] }
  | { state: "rejected"; message: string }
  | { state: "unreachable" };

export type BusinessItem = {
  id: number;
  name: string;
  token_ending: string;
  shield_colour: string;
  status: BusinessStatus;
};

type LoadState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; businesses: BusinessItem[] };

export default function Businesses() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [addOpen, setAddOpen] = useState(false);
  const [businessToRename, setBusinessToRename] = useState<BusinessItem | null>(null);
  const [businessToReplaceToken, setBusinessToReplaceToken] = useState<BusinessItem | null>(null);
  const [businessToRemove, setBusinessToRemove] = useState<BusinessItem | null>(null);
  const requestIdRef = useRef(0);

  const loadBusinesses = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setState({ kind: "loading" });

    try {
      const items = await api<BusinessItem[]>("/api/businesses");
      if (requestIdRef.current === requestId) {
        setState({ kind: "ready", businesses: items });
      }
    } catch (error) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      setState({ kind: "error" });
    }
  }, []);

  useEffect(() => {
    void loadBusinesses();
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadBusinesses]);

  return (
    <main className="min-w-0 text-ink">
      <div className="mx-1 mt-1.5 mb-3 flex items-center justify-between gap-4">
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">Businesses</h1>
        <Button
          variant="primary"
          className="rounded-full px-4 font-semibold"
          onClick={() => setAddOpen(true)}
        >
          Add business
        </Button>
      </div>

      <section className="rounded-[14px] border border-rule bg-panel">
        {state.kind === "loading" ? (
          <div className="px-4 py-6">
            <p className="text-sm text-muted">Checking tokens with Meta…</p>
          </div>
        ) : null}

        {state.kind === "error" ? (
          <div className="flex items-center justify-between gap-4 px-4 py-4">
            <Banner variant="error" className="flex-1">
              Could not load businesses.
            </Banner>
            <Button
              variant="secondary"
              onClick={() => {
                void loadBusinesses();
              }}
            >
              Retry
            </Button>
          </div>
        ) : null}

        {state.kind === "ready" && state.businesses.length === 0 ? (
          <div className="px-[18px] py-[26px]">
            <p className="mb-3.5 max-w-[46ch] text-sm leading-relaxed text-muted">
              No businesses yet. Add one with a system user token from Meta Business settings, and
              its Pages and Instagram accounts will appear here.
            </p>
            <Button
              variant="primary"
              className="rounded-full px-4 font-semibold"
              onClick={() => setAddOpen(true)}
            >
              Add business
            </Button>
          </div>
        ) : null}

        {state.kind === "ready" && state.businesses.length > 0 ? (
          <div>
            {state.businesses.map((business) => (
              <div
                key={business.id}
                className="grid grid-cols-[30px_1fr_auto] gap-3 border-t border-rule px-4 py-3.5 first:border-t-0"
              >
                <Shield name={business.name} colour={business.shield_colour} />

                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-[14.5px] font-semibold text-ink">{business.name}</span>

                    {business.status.state === "ok" ? (
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-normal text-muted">
                        <span
                          className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-ok"
                          aria-hidden="true"
                        />
                        <span>
                          Token works · ends <Mono>{business.token_ending}</Mono>
                        </span>
                      </span>
                    ) : null}

                    {business.status.state === "rejected" ? (
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-normal text-muted">
                        <span
                          className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-danger"
                          aria-hidden="true"
                        />
                        <span>Meta rejected the token: {business.status.message}</span>
                      </span>
                    ) : null}

                    {business.status.state === "unreachable" ? (
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-normal text-muted">
                        <span
                          className="inline-block h-[7px] w-[7px] shrink-0 rounded-full bg-danger"
                          aria-hidden="true"
                        />
                        <span>Could not reach Meta</span>
                      </span>
                    ) : null}
                  </div>

                  {business.status.state === "ok" ? (
                    business.status.pages.length === 0 ? (
                      <p className="mt-1.5 text-[13.5px] text-muted">
                        No Pages found for this token
                      </p>
                    ) : (
                      <ul className="mt-1.5 grid gap-[3px] text-[13.5px]">
                        {business.status.pages.map((page) => (
                          <li key={page.id}>
                            <span className="text-ink">{page.name}</span>
                            <span className="ml-2 text-muted">
                              {page.instagram_username
                                ? `Instagram @${page.instagram_username}`
                                : "No Instagram linked"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : null}
                </div>

                <div className="flex items-start gap-3 text-[12.5px] font-medium">
                  <button
                    type="button"
                    onClick={() => setBusinessToRename(business)}
                    className="cursor-pointer text-primary hover:underline"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => setBusinessToReplaceToken(business)}
                    className="cursor-pointer text-primary hover:underline"
                  >
                    Replace token
                  </button>
                  <button
                    type="button"
                    onClick={() => setBusinessToRemove(business)}
                    className="cursor-pointer text-danger hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <AddBusinessDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSaved={() => {
          void loadBusinesses();
        }}
      />

      <RenameBusinessDialog
        business={businessToRename}
        onClose={() => setBusinessToRename(null)}
        onSaved={() => {
          void loadBusinesses();
        }}
      />

      <ReplaceTokenDialog
        business={businessToReplaceToken}
        onClose={() => setBusinessToReplaceToken(null)}
        onSaved={() => {
          void loadBusinesses();
        }}
      />

      <RemoveBusinessDialog
        business={businessToRemove}
        onClose={() => setBusinessToRemove(null)}
        onRemoved={() => {
          void loadBusinesses();
        }}
      />
    </main>
  );
}
