import { useEffect, useState } from "react";
import { ApiError, api } from "../api";
import { Banner, Button, Dialog } from "../components/ui";
import type { BusinessItem } from "./Businesses";

export type RemoveBusinessDialogProps = {
  business: BusinessItem | null;
  onClose: () => void;
  onRemoved: () => void;
};

export function RemoveBusinessDialog({
  business,
  onClose,
  onRemoved,
}: RemoveBusinessDialogProps) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (business) {
      setRemoving(false);
      setError(null);
    }
  }, [business]);

  async function handleConfirm(): Promise<void> {
    if (!business || removing) {
      return;
    }

    setRemoving(true);
    setError(null);

    try {
      await api<{ ok: boolean }>(`/api/businesses/${business.id}`, {
        method: "DELETE",
      });
      onClose();
      onRemoved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return;
      }
      setError("Could not remove business. Try again.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Dialog
      open={business !== null}
      title={business ? `Remove ${business.name}?` : ""}
      onClose={removing ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" disabled={removing} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={removing} onClick={() => void handleConfirm()}>
            Remove
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-muted">
        This removes the business and its token from iHerald. Nothing changes at Meta, and scheduled
        posts still go out.
      </p>

      {error ? (
        <Banner variant="error" className="mt-3.5">
          {error}
        </Banner>
      ) : null}
    </Dialog>
  );
}

export default RemoveBusinessDialog;
