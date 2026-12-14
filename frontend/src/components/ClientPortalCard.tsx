import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Eye, Globe, RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { apiUrl, pb } from "../lib/pb";

interface Props {
  clientId: string;
}

interface PortalState {
  enabled: boolean;
  token?: string;
  last_viewed?: string;
  view_count?: number;
}

/**
 * The client's read-only link, managed from their record.
 *
 * `PORTAL_BASE` lets the link read as portal.aquilyn.in while the app itself
 * lives on orbit.aquilyn.in — both point at the same container, it's only the
 * hostname we hand the client that differs.
 */
const portalUrl = (token: string) =>
  `${import.meta.env.VITE_PORTAL_BASE || window.location.origin}/p/${token}`;

export default function ClientPortalCard({ clientId }: Props) {
  const [state, setState] = useState<PortalState | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [confirmRotate, setConfirmRotate] = useState(false);

  useEffect(() => {
    pb.collection("client_portals")
      .getFirstListItem(`client = "${clientId}"`)
      .then((r) =>
        setState({
          enabled: r.enabled,
          token: r.token,
          last_viewed: r.last_viewed,
          view_count: r.view_count,
        }),
      )
      .catch(() => setState({ enabled: false }));
  }, [clientId]);

  const manage = async (action: "enable" | "rotate" | "disable") => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl(`/api/orbit/portal/manage/${clientId}`), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "Could not update the portal.");
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the portal.");
    } finally {
      setBusy(false);
      setConfirmRotate(false);
    }
  };

  const copy = async () => {
    if (!state?.token) return;
    await navigator.clipboard.writeText(portalUrl(state.token));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  if (!state) return null;

  return (
    <div className="rounded-xl border border-neutral-200 bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Globe className="size-4 text-neutral-400" /> Client portal
        </h2>
        {state.enabled ? (
          <button
            onClick={() => manage("disable")}
            disabled={busy}
            className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
          >
            Switch off
          </button>
        ) : (
          <button
            onClick={() => manage("enable")}
            disabled={busy}
            className="rounded-md bg-brand-500 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
          >
            {busy ? "Creating…" : "Create link"}
          </button>
        )}
      </div>

      {error && <p className="mt-2 rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{error}</p>}

      {!state.enabled ? (
        <p className="mt-2 text-xs text-neutral-500">
          A read-only page showing this client their cycle — what's planned, what's live. No login;
          anyone with the link can open it.
        </p>
      ) : (
        <>
          <div className="mt-2 flex items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-2">
            <input
              readOnly
              value={portalUrl(state.token!)}
              className="min-w-0 flex-1 bg-transparent text-xs text-neutral-600 outline-none"
            />
            <button onClick={copy} className="shrink-0 text-neutral-400 hover:text-neutral-700" title="Copy">
              {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
            </button>
            <a
              href={portalUrl(state.token!)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 text-neutral-400 hover:text-neutral-700"
              title="Open"
            >
              <ExternalLink className="size-4" />
            </a>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-400">
            <span className="flex items-center gap-1">
              <Eye className="size-3" />
              {state.last_viewed
                ? `Opened ${formatDistanceToNow(new Date(state.last_viewed), { addSuffix: true })}`
                : "Not opened yet"}
              {state.view_count ? ` · ${state.view_count} views` : ""}
            </span>
            <button
              onClick={() => (confirmRotate ? manage("rotate") : setConfirmRotate(true))}
              disabled={busy}
              className={`ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
                confirmRotate ? "bg-red-600 text-white" : "hover:bg-neutral-100 hover:text-neutral-600"
              }`}
            >
              <RefreshCw className="size-3" />
              {confirmRotate ? "This breaks the old link — confirm" : "New link"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
