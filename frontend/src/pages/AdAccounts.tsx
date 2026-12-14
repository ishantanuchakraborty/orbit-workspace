import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, RefreshCw, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import type { AdAccountRecord } from "../lib/types";

// ---- derived metrics (computed at read time, never stored) — brief §6 ------
const isDead = (a: AdAccountRecord) =>
  a.account_status && a.account_status !== "ACTIVE"; // DISABLED / CLOSED …

// PocketBase coerces null numbers to 0, so we can't use null to mean "no data".
// Presence signals instead: manual is set iff manual_balance_at exists (even if
// the value is 0 — an admin can legitimately type 0). Meta's api_balance and
// spend_cap are only meaningful when > 0 (0 = "no cap" / no usable figure, per §2).
function effectiveBalance(a: AdAccountRecord): { value: number | null; source: string; at: string } {
  const hasManual = !!a.manual_balance_at;
  const manualFresh =
    hasManual && (!a.last_synced_at || new Date(a.manual_balance_at) >= new Date(a.last_synced_at));
  if (manualFresh) return { value: a.manual_balance, source: "manual", at: a.manual_balance_at };
  if (a.api_balance > 0) return { value: a.api_balance, source: "API", at: a.last_synced_at };
  if (hasManual) return { value: a.manual_balance, source: "manual", at: a.manual_balance_at };
  if (a.spend_cap > 0) return { value: a.spend_cap - a.amount_spent, source: "cap−spent", at: a.last_synced_at };
  return { value: null, source: "none", at: "" };
}

// Phase 1 has no daily stats yet, so avg daily spend isn't computable from
// history — runway shows Unknown until Phase 2. effectiveBalance still drives
// the balance column + source/age. (kept as a hook point for Phase 2)
function runwayDays(_a: AdAccountRecord): number | null {
  return null; // Phase 2 fills this from ad_account_daily_stats
}

type Chip = "Healthy" | "Low" | "Critical" | "Unknown";
function statusChip(runway: number | null): Chip {
  if (runway == null) return "Unknown";
  if (runway < 3) return "Critical";
  if (runway <= 7) return "Low";
  return "Healthy";
}
const CHIP_STYLE: Record<Chip, string> = {
  Healthy: "bg-green-100 text-green-700",
  Low: "bg-amber-100 text-amber-700",
  Critical: "bg-red-100 text-red-700",
  Unknown: "bg-neutral-200 text-neutral-500",
};

function money(minor: number | null, currency: string): string {
  if (minor == null) return "—";
  const major = minor / 100;
  return `${currency || ""} ${major.toLocaleString(undefined, { maximumFractionDigits: 0 })}`.trim();
}

const ago = (iso: string) => (iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : "never");

export default function AdAccounts() {
  const { user } = useAuth();
  const canEdit = hasRole(user, "admin"); // manual balance / tracked — admin only (§2)
  const [accounts, setAccounts] = useState<AdAccountRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [trackedOnly, setTrackedOnly] = useState(true);
  const [activeOnly, setActiveOnly] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [flash, setFlash] = useState("");
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await pb.collection("ad_accounts").getFullList<AdAccountRecord>({ expand: "client" });
      setAccounts(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => {
    const filtered = accounts.filter(
      (a) => (!trackedOnly || a.is_tracked) && (!activeOnly || !isDead(a)),
    );
    // default sort: runway ascending (about-to-die first); dead accounts last
    return filtered.sort((a, b) => {
      const da = isDead(a) ? 1 : 0;
      const db = isDead(b) ? 1 : 0;
      if (da !== db) return da - db;
      const ra = runwayDays(a);
      const rb = runwayDays(b);
      if (ra == null && rb == null) return 0;
      if (ra == null) return 1; // Unknown after known
      if (rb == null) return -1;
      return ra - rb;
    });
  }, [accounts, trackedOnly, activeOnly]);

  const displayName = (a: AdAccountRecord) =>
    a.name || a.expand?.client?.brand_name || a.meta_account_id;

  const syncNow = async () => {
    setSyncing(true);
    setFlash("");
    try {
      const res = (await pb.send("/api/orbit/ad-accounts/sync", { method: "POST" })) as {
        ok: boolean;
        reason?: string;
        synced?: number;
        created?: number;
        businesses?: number;
        note?: string;
      };
      if (res.ok) {
        const portfolios =
          res.businesses != null
            ? ` across ${res.businesses} portfolio${res.businesses === 1 ? "" : "s"}`
            : "";
        setFlash(
          `Synced ${res.synced} account${res.synced === 1 ? "" : "s"}${portfolios}` +
            `${res.created ? `, ${res.created} new` : ""}.` +
            // the usual reason only a couple of accounts turn up
            (res.note ? ` ${res.note}` : ""),
        );
        await load();
      } else {
        setFlash(`Sync unavailable — ${res.reason}.`);
      }
    } catch (err) {
      setFlash(pbErrorMessage(err, "Sync failed."));
    } finally {
      setSyncing(false);
    }
  };

  const saveManual = async (a: AdAccountRecord) => {
    if (!editing) return;
    const raw = editing.value.trim();
    setEditing(null);
    try {
      const payload =
        raw === ""
          ? { manual_balance: null, manual_balance_at: null }
          : { manual_balance: Math.round(Number(raw) * 100), manual_balance_at: new Date().toISOString() };
      if (raw !== "" && isNaN(Number(raw))) return;
      await pb.collection("ad_accounts").update(a.id, payload);
      await load();
    } catch (err) {
      setFlash(pbErrorMessage(err, "Could not save balance."));
    }
  };

  const tokenBanner = flash.startsWith("Sync unavailable");

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Ad accounts</h1>
          <p className="mt-1 text-sm text-neutral-500">Which client accounts are about to stop spending.</p>
        </div>
        <button
          onClick={syncNow}
          disabled={syncing}
          className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
        >
          <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} /> {syncing ? "Syncing…" : "Sync now"}
        </button>
      </div>

      {flash && (
        <div
          className={`mt-3 flex items-center gap-2 rounded-md px-3 py-2 text-sm ${
            tokenBanner ? "bg-amber-50 text-amber-800" : "bg-brand-50 text-brand-800"
          }`}
        >
          {tokenBanner && <AlertTriangle className="size-4 shrink-0" />}
          {flash}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={trackedOnly} onChange={(e) => setTrackedOnly(e.target.checked)} className="accent-brand-500" />
          Tracked only
        </label>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} className="accent-brand-500" />
          Active only
        </label>
        <span className="text-xs text-neutral-400">
          {rows.length} of {accounts.length} account{accounts.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <table className="w-full min-w-[840px] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-2.5">Client / account</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Spent</th>
              <th className="px-4 py-2.5">Balance</th>
              <th className="px-4 py-2.5">Runway</th>
              <th className="px-4 py-2.5">Synced</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  {accounts.length === 0 ? "No accounts synced yet — set META_ACCESS_TOKEN and hit Sync now." : "Nothing matches the filters."}
                </td>
              </tr>
            ) : (
              rows.map((a) => {
                const dead = isDead(a);
                const bal = effectiveBalance(a);
                const runway = runwayDays(a);
                const chip = statusChip(runway);
                return (
                  <tr key={a.id} className={`border-b border-neutral-100 last:border-0 ${dead ? "opacity-50" : "hover:bg-neutral-50"}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-medium">
                        {displayName(a)}
                        {!a.business_id && (
                          <span title="No owning Business Manager" className="rounded bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-700">
                            no BM
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-neutral-400">
                        {a.expand?.client?.brand_name ? `${a.expand.client.brand_name} · ` : ""}
                        {a.meta_account_id}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs text-neutral-600">{a.account_status || "—"}</span>
                      {a.disable_reason && <div className="text-[11px] text-neutral-400">{a.disable_reason}</div>}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">{money(a.amount_spent, a.currency)}</td>
                    <td className="px-4 py-3">
                      {editing?.id === a.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            autoFocus
                            value={editing.value}
                            onChange={(e) => setEditing({ id: a.id, value: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveManual(a);
                              if (e.key === "Escape") setEditing(null);
                            }}
                            placeholder={`balance (${a.currency || "major"})`}
                            className="w-28 rounded-md border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-brand-500"
                          />
                          <button onClick={() => saveManual(a)} className="rounded p-1 text-success hover:bg-green-50">
                            <Check className="size-4" />
                          </button>
                          <button onClick={() => setEditing(null)} className="rounded p-1 text-neutral-400 hover:bg-neutral-100">
                            <X className="size-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => canEdit && setEditing({ id: a.id, value: a.manual_balance != null ? String(a.manual_balance / 100) : "" })}
                          disabled={!canEdit}
                          title={canEdit ? "Edit manual balance" : "Admin only"}
                          className={`text-left ${canEdit ? "rounded hover:bg-neutral-100" : "cursor-default"} px-1 py-0.5`}
                        >
                          <div className="font-medium">{money(bal.value, a.currency)}</div>
                          <div className="text-[11px] text-neutral-400">
                            {bal.value == null ? "no data" : `${bal.source}${bal.at ? " · " + ago(bal.at) : ""}`}
                          </div>
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CHIP_STYLE[chip]}`}>{chip}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-400">{ago(a.last_synced_at)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-neutral-400">
        Money shown in each account's own currency. Meta's API balance is bill-amount-due, not a wallet figure — the
        manual balance (admin-entered) wins when it's fresher. Runway lands with daily-spend history in Phase 2.
      </p>
    </div>
  );
}
