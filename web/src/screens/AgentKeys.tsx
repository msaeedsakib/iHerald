import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api";
import { Banner, Button, Dialog, Mono } from "../components/ui";
import { formatDay, formatLastUsed } from "../lib/dates";

type AccessKeyItem = {
  id: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
};

type ListKeysResponse = {
  mcp_url: string;
  keys: AccessKeyItem[];
};

type CreateKeyResponse = {
  id: number;
  name: string;
  key: string;
};

type CopyTarget = "mcp" | "key" | "command";

const MAX_NAME_LENGTH = 60;
const COPIED_RESET_MS = 2000;

async function copyToClipboard(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function AgentKeys() {
  const [mcpUrl, setMcpUrl] = useState<string>("");
  const [keys, setKeys] = useState<AccessKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [createdKey, setCreatedKey] = useState<string | null>(null);

  const [keyToRevoke, setKeyToRevoke] = useState<AccessKeyItem | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  const [copiedTarget, setCopiedTarget] = useState<CopyTarget | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const clearCopyFeedback = useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedTarget(null);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setLoadError(false);

    try {
      const data = await api<ListKeysResponse>("/api/keys");
      setMcpUrl(data.mcp_url);
      setKeys(data.keys);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  async function handleCopy(target: CopyTarget, value: string): Promise<void> {
    const copied = await copyToClipboard(value);
    if (!copied) {
      return;
    }

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedTarget(target);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedTarget(null);
      copyTimerRef.current = null;
    }, COPIED_RESET_MS);
  }

  function openCreateDialog(): void {
    setKeyName("");
    setCreateError(null);
    setCreateOpen(true);
  }

  function closeCreateDialog(): void {
    if (creating) {
      return;
    }
    setCreateOpen(false);
    setKeyName("");
    setCreateError(null);
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (creating) {
      return;
    }

    const trimmed = keyName.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) {
      setCreateError("Enter a name up to 60 characters.");
      return;
    }

    setCreating(true);
    setCreateError(null);

    try {
      const created = await api<CreateKeyResponse>("/api/keys", {
        method: "POST",
        body: { name: trimmed },
      });
      setCreateOpen(false);
      setKeyName("");
      setCreateError(null);
      clearCopyFeedback();
      setCreatedKey(created.key);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      if (error instanceof ApiError && error.status === 400) {
        setCreateError("Enter a name up to 60 characters.");
      } else {
        setCreateError("Could not create key. Try again.");
      }
    } finally {
      setCreating(false);
    }
  }

  function handleCreatedDone(): void {
    clearCopyFeedback();
    setCreatedKey(null);
    void loadKeys();
  }

  function openRevokeDialog(item: AccessKeyItem): void {
    setRevokeError(null);
    setKeyToRevoke(item);
  }

  function closeRevokeDialog(): void {
    if (revoking) {
      return;
    }
    setKeyToRevoke(null);
    setRevokeError(null);
  }

  async function handleConfirmRevoke(): Promise<void> {
    if (!keyToRevoke || revoking) {
      return;
    }

    setRevoking(true);
    setRevokeError(null);

    try {
      await api<{ ok: boolean }>(`/api/keys/${keyToRevoke.id}`, {
        method: "DELETE",
      });
      setKeyToRevoke(null);
      setRevokeError(null);
      void loadKeys();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      setRevokeError("Could not revoke key. Try again.");
    } finally {
      setRevoking(false);
    }
  }

  const effectiveMcpUrl = mcpUrl || `${window.location.origin}/mcp`;
  const claudeCommand =
    createdKey !== null
      ? `claude mcp add --transport http iherald ${effectiveMcpUrl} --header "Authorization: Bearer ${createdKey}"`
      : "";

  return (
    <main className="px-1 py-1.5 text-ink">
      <div className="mb-3 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">Agent keys</h1>
          <p className="mt-1 text-sm text-muted">Agents use this address with an access key.</p>
        </div>
        <Button variant="primary" onClick={openCreateDialog}>
          Create key
        </Button>
      </div>

      {loadError ? (
        <div className="rounded-[14px] border border-rule bg-panel p-6">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-danger">Could not load agent keys.</p>
            <Button variant="secondary" onClick={() => void loadKeys()}>
              Retry
            </Button>
          </div>
        </div>
      ) : loading ? (
        <div className="rounded-[14px] border border-rule bg-panel p-6">
          <p className="text-sm text-muted">Loading…</p>
        </div>
      ) : (
        <div className="rounded-[14px] border border-rule bg-panel">
          <div className="flex items-center justify-between gap-3 border-b border-rule px-[18px] py-3.5">
            <Mono className="text-[12.5px] break-all select-all text-ink">{effectiveMcpUrl}</Mono>
            <button
              type="button"
              onClick={() => void handleCopy("mcp", effectiveMcpUrl)}
              className="shrink-0 cursor-pointer text-sm font-medium text-primary hover:underline"
            >
              {copiedTarget === "mcp" ? "Copied" : "Copy"}
            </button>
          </div>

          {keys.length === 0 ? (
            <div className="px-[18px] py-6">
              <p className="mb-3.5 max-w-[46ch] text-sm text-muted">
                No agent keys yet. Create a key to connect Claude Code, T3 or another MCP client.
              </p>
              <Button variant="primary" onClick={openCreateDialog}>
                Create key
              </Button>
            </div>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <th className="px-[18px] pt-2.5 pb-1.5 text-left text-[13px] font-medium text-muted">
                    Key
                  </th>
                  <th className="px-[18px] pt-2.5 pb-1.5 text-left text-[13px] font-medium text-muted">
                    Created
                  </th>
                  <th className="px-[18px] pt-2.5 pb-1.5 text-left text-[13px] font-medium text-muted">
                    Last used
                  </th>
                  <th className="px-[18px] pt-2.5 pb-1.5 text-right text-[13px] font-medium text-muted" />
                </tr>
              </thead>
              <tbody>
                {keys.map((item) => (
                  <tr key={item.id} className="border-t border-rule">
                    <td className="px-[18px] py-2.5 text-ink">{item.name}</td>
                    <td className="px-[18px] py-2.5 text-ink">{formatDay(item.created_at)}</td>
                    <td className="px-[18px] py-2.5 text-ink">
                      {formatLastUsed(item.last_used_at)}
                    </td>
                    <td className="px-[18px] py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openRevokeDialog(item)}
                        className="cursor-pointer text-[13px] font-medium text-danger hover:underline"
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <Dialog
        open={createOpen}
        title="Create key"
        onClose={closeCreateDialog}
        footer={
          <>
            <Button variant="secondary" disabled={creating} onClick={closeCreateDialog}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="create-key-form" disabled={creating}>
              Create key
            </Button>
          </>
        }
      >
        <form id="create-key-form" onSubmit={(event) => void handleCreateSubmit(event)}>
          <label htmlFor="agent-key-name" className="block text-sm font-medium text-ink">
            Name
          </label>
          <input
            id="agent-key-name"
            type="text"
            autoFocus
            placeholder="Claude Code on MacBook"
            value={keyName}
            disabled={creating}
            onChange={(event) => {
              setKeyName(event.target.value);
              if (createError) {
                setCreateError(null);
              }
            }}
            className="mt-1.5 w-full rounded-[7px] border border-rule bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-primary focus:outline-2 focus:outline-offset-1 focus:outline-primary"
          />
          {createError ? (
            <Banner variant="error" className="mt-3.5">
              {createError}
            </Banner>
          ) : null}
        </form>
      </Dialog>

      <Dialog
        open={createdKey !== null}
        title="Key created"
        footer={
          <Button variant="primary" onClick={handleCreatedDone}>
            Done
          </Button>
        }
      >
        <p className="text-[13px] text-muted">Copy it now. It won&apos;t be shown again.</p>

        <div className="mt-3 flex items-start gap-2">
          <Mono block className="min-w-0 flex-1 select-all">
            {createdKey ?? ""}
          </Mono>
          <Button
            variant="secondary"
            className="shrink-0 px-3 py-2 text-xs"
            onClick={() => {
              if (createdKey !== null) {
                void handleCopy("key", createdKey);
              }
            }}
          >
            {copiedTarget === "key" ? "Copied" : "Copy"}
          </Button>
        </div>

        <p className="mt-4 text-sm font-medium text-ink">Add it to Claude Code</p>

        <div className="mt-1.5 flex items-start gap-2">
          <Mono block className="min-w-0 flex-1 select-all">
            {claudeCommand}
          </Mono>
          <Button
            variant="secondary"
            className="shrink-0 px-3 py-2 text-xs"
            onClick={() => void handleCopy("command", claudeCommand)}
          >
            {copiedTarget === "command" ? "Copied" : "Copy"}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={keyToRevoke !== null}
        title={keyToRevoke ? `Revoke ${keyToRevoke.name}?` : ""}
        onClose={closeRevokeDialog}
        footer={
          <>
            <Button variant="secondary" disabled={revoking} onClick={closeRevokeDialog}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={revoking}
              onClick={() => void handleConfirmRevoke()}
            >
              Revoke
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          Agents using this key will lose access immediately. Revoked keys disappear from the list.
        </p>
        {revokeError ? (
          <Banner variant="error" className="mt-3.5">
            {revokeError}
          </Banner>
        ) : null}
      </Dialog>
    </main>
  );
}
