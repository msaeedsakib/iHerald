import { type FormEvent, useEffect, useId, useState } from "react";
import { ApiError, api } from "../api";
import { Banner, Button, Dialog, Mono } from "../components/ui";
import type { BusinessItem } from "./Businesses";

export type ReplaceTokenDialogProps = {
  business: BusinessItem | null;
  onClose: () => void;
  onSaved: () => void;
};

const EMPTY_TOKEN_ERROR = "Paste a system user token.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function ReplaceTokenDialog({ business, onClose, onSaved }: ReplaceTokenDialogProps) {
  const formId = useId();
  const tokenInputId = useId();

  const [token, setToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (business) {
      setToken("");
      setSubmitting(false);
      setError(null);
    }
  }, [business]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!business || submitting) {
      return;
    }

    const trimmedToken = token.trim();
    if (trimmedToken.length === 0) {
      setError(EMPTY_TOKEN_ERROR);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await api<{ id: number; token_ending: string }>(`/api/businesses/${business.id}/token`, {
        method: "PUT",
        body: { token: trimmedToken },
      });
      onClose();
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          return;
        }
        const body = isRecord(err.body) ? err.body : null;
        const code = body && typeof body.error === "string" ? body.error : null;

        if (code === "empty_token") {
          setError(EMPTY_TOKEN_ERROR);
          return;
        }
        if (code === "duplicate_token" && body && typeof body.name === "string") {
          setError(`This token is already saved as ${body.name}`);
          return;
        }
        if (code === "meta_rejected" && body && typeof body.message === "string") {
          setError(
            `Meta rejected this token: ${body.message}. Generate a new one and paste it again.`,
          );
          return;
        }
        if (code === "unreachable") {
          setError("Could not reach Meta");
          return;
        }
      }
      setError("Could not reach Meta");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={business !== null}
      title="Replace token"
      onClose={submitting ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={submitting}>
            Check and save
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate>
        {business ? (
          <p className="text-sm leading-relaxed text-muted">
            Replace the system user token for {business.name} (currently ends{" "}
            <Mono>{business.token_ending}</Mono>).
          </p>
        ) : null}

        <div className="mt-3.5">
          <label htmlFor={tokenInputId} className="mb-1.5 block text-sm font-medium text-ink">
            System user token
          </label>
          <input
            id={tokenInputId}
            type="text"
            value={token}
            onChange={(event) => {
              setToken(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            disabled={submitting}
            autoComplete="off"
            autoFocus
            spellCheck={false}
            className="w-full rounded-[7px] border border-rule bg-panel px-[11px] py-[9px] font-mono text-[12.5px] text-ink focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-primary disabled:bg-bg disabled:text-muted"
          />
          <p className="mt-1.5 text-[13px] text-muted">
            Business settings › Users › System users › Generate token.
          </p>
        </div>

        {error ? (
          <Banner variant="error" className="mt-3.5">
            {error}
          </Banner>
        ) : null}
      </form>
    </Dialog>
  );
}

export default ReplaceTokenDialog;
