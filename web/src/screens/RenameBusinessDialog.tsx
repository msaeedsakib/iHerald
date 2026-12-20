import { type FormEvent, useEffect, useId, useState } from "react";
import { ApiError, api } from "../api";
import { Banner, Button, Dialog } from "../components/ui";
import type { BusinessItem } from "./Businesses";

export type RenameBusinessDialogProps = {
  business: BusinessItem | null;
  onClose: () => void;
  onSaved: () => void;
};

const INVALID_NAME_ERROR = "Enter a name up to 60 characters.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function RenameBusinessDialog({ business, onClose, onSaved }: RenameBusinessDialogProps) {
  const formId = useId();
  const nameInputId = useId();

  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (business) {
      setName(business.name);
      setSubmitting(false);
      setError(null);
    }
  }, [business]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!business || submitting) {
      return;
    }

    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 60) {
      setError(INVALID_NAME_ERROR);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await api<{ id: number; name: string }>(`/api/businesses/${business.id}`, {
        method: "PATCH",
        body: { name: trimmed },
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

        if (code === "invalid_name") {
          setError(INVALID_NAME_ERROR);
          return;
        }
        if (code === "duplicate_name") {
          setError(`A business named ${trimmed} already exists.`);
          return;
        }
      }
      setError("Could not save the new name. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={business !== null}
      title="Rename business"
      onClose={submitting ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={submitting}>
            Save
          </Button>
        </>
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
            onChange={(event) => {
              setName(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            disabled={submitting}
            autoComplete="off"
            autoFocus
            className="w-full rounded-[7px] border border-rule bg-panel px-[11px] py-[9px] text-sm text-ink focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-primary disabled:bg-bg disabled:text-muted"
          />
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

export default RenameBusinessDialog;
