import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Plug, Plus, Trash2, TriangleAlert } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { apiUrl, pb } from "../lib/pb";
import { useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";

interface TokenRecord {
  id: string;
  name: string;
  user: string;
  enabled: boolean;
  read_only: boolean;
  last_used: string;
  use_count: number;
  created: string;
}

/**
 * Connections that let an assistant work in Orbit on your behalf.
 *
 * The token is shown once, on creation, and never again — only its hash is
 * stored. That's deliberate: a list you can re-read is a list worth stealing.
 */
export default function McpConnections() {
  const { user } = useAuth();
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [name, setName] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const [minted, setMinted] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const list = await pb.collection("mcp_tokens").getFullList<TokenRecord>({ sort: "-created" });
    setTokens(list);
  }, []);

  useEffect(() => {
    load().catch(() => setTokens([]));
  }, [load]);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/orbit/mcp/tokens"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify({ name: name.trim(), read_only: readOnly }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "Could not create the connection.");
      setMinted({ name: data.name, token: data.token });
      setName("");
      setReadOnly(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : pbErrorMessage(err, "Could not create the connection."));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (t: TokenRecord) => {
    if (!window.confirm(`Revoke "${t.name}"? Anything using it stops working immediately.`)) return;
    try {
      await pb.collection("mcp_tokens").delete(t.id);
      await load();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not revoke that connection."));
    }
  };

  const copy = async () => {
    if (!minted) return;
    await navigator.clipboard.writeText(minted.token);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="rounded-xl border border-neutral-200 bg-surface p-4">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        <Plug className="size-4 text-neutral-400" /> Assistant connections
      </h2>
      <p className="mt-1 text-xs text-neutral-500">
        Let ChatGPT or Claude work in Orbit as you — read the pipeline, write copy into a brief, pull
        reports. It can only do what you can do.
      </p>

      {error && <p className="mt-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{error}</p>}

      {/* shown once; there is no way back to it */}
      {minted && (
        <div className="mt-3 rounded-lg border border-brand-200 bg-brand-50 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-900">
            <TriangleAlert className="size-3.5" /> Copy this now — it won't be shown again
          </p>
          <div className="mt-2 flex items-center gap-2 rounded-md border border-brand-200 bg-surface px-2.5 py-2">
            <code className="min-w-0 flex-1 truncate text-xs">{minted.token}</code>
            <button onClick={copy} className="shrink-0 text-neutral-400 hover:text-neutral-700" title="Copy">
              {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
            </button>
          </div>
          <button
            onClick={() => setMinted(null)}
            className="mt-2 text-xs font-medium text-brand-700 hover:underline"
          >
            I've saved it
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
          placeholder={`e.g. ${user?.full_name?.split(" ")[0] ?? "My"}'s ChatGPT`}
          className="min-w-48 flex-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500"
        />
        <label className="flex items-center gap-1.5 text-xs text-neutral-600">
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} className="accent-brand-500" />
          Read-only
        </label>
        <button
          onClick={create}
          disabled={busy || !name.trim()}
          className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
        >
          <Plus className="size-4" /> {busy ? "Creating…" : "Create"}
        </button>
      </div>

      {tokens.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-2.5 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {t.name}
                  {t.read_only && (
                    <span className="ml-1.5 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-normal text-neutral-500">
                      read-only
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-neutral-400">
                  {t.last_used
                    ? `Last used ${formatDistanceToNow(new Date(t.last_used), { addSuffix: true })} · ${t.use_count} calls`
                    : "Never used"}
                </div>
              </div>
              <button
                onClick={() => revoke(t)}
                title="Revoke"
                className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-danger"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
