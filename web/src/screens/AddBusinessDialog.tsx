import { type FormEvent, useEffect, useId, useState } from "react";
import { ApiError, api } from "../api";
import { Banner, Button, Dialog } from "../components/ui";

export type AddBusinessPage = {
  name: string;
  instagram_username: string | null;
};

type CreateBusinessResult = {
  id: number;
  name: string;
  pages: AddBusinessPage[];
};

export type AddBusinessDialogProps = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
};

const EMPTY_FIELD_ERROR = "Enter a business name (up to 60 characters) and a system user token.";

export function formatAddBusinessBanner(pages: AddBusinessPage[]): string {
  if (pages.length === 0) {
    return "Token works. No Pages found for this token.";
  }

  const formatted = pages.map((page) =>
    page.instagram_username
      ? `${page.name} (Instagram @${page.instagram_username})`
      : `${page.name} (No Instagram linked)`,
  );

  return `Token works. Found ${pages.length} Page(s): ${formatted.join(", ")}.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function AddBusinessDialog({ open, onClose, onSaved }: AddBusinessDialogProps) {
  const formId = useId();
  const nameInputId = useId();
  const tokenInputId = useId();

  const [name, setName] = useState("");
  const [token, setToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setToken("");
      setSubmitting(false);
      setError(null);
      setSavedBanner(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting || savedBanner !== null) {
      return;
    }

    const trimmedName = name.trim();
    const trimmedToken = token.trim();

    if (trimmedName.length === 0 || trimmedName.length > 60 || trimmedToken.length === 0) {
      setError(EMPTY_FIELD_ERROR);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const created = await api<CreateBusinessResult>("/api/businesses", {
        method: "POST",
        body: { name: trimmedName, token: trimmedToken },
      });
      setSavedBanner(formatAddBusinessBanner(created.pages));
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          return;
        }
        const body = isRecord(err.body) ? err.body : null;
        const code = body && typeof body.error === "string" ? body.error : null;

        if (code === "invalid_name") {
          setError(EMPTY_FIELD_ERROR);
          return;
        }
        if (code === "duplicate_name") {
          setError(`A business named ${trimmedName} already exists.`);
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

  const inputsDisabled = submitting || savedBanner !== null;

  return (
    <Dialog
      open={open}
      title="Add business"
      onClose={submitting ? undefined : onClose}
      footer={
        savedBanner !== null ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="secondary" disabled={submitting} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form={formId} disabled={submitting}>
              Check and save
            </Button>
          </>
        )
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor={nameInputId} className="mb-1.5 block text-sm font-medium text-ink">
            Name
          </label>
          <input
            id={nameInputId}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={inputsDisabled}
            autoComplete="off"
            autoFocus
            className="w-full rounded-[7px] border border-rule bg-panel px-[11px] py-[9px] text-sm text-ink focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-primary disabled:bg-bg disabled:text-muted"
          />
        </div>

        <div className="mt-3.5">
          <label htmlFor={tokenInputId} className="mb-1.5 block text-sm font-medium text-ink">
            System user token
          </label>
          <input
            id={tokenInputId}
            type="text"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            disabled={inputsDisabled}
            autoComplete="off"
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

        {savedBanner ? (
          <Banner variant="ok" className="mt-3.5">
            {savedBanner}
          </Banner>
        ) : null}
      </form>
    </Dialog>
  );
}

export default AddBusinessDialog;
