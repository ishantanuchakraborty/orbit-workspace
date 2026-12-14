import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Kanban, List, Pencil, Plus, Trash2, UserPlus, X } from "lucide-react";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import EmployeeFormModal from "../components/EmployeeFormModal";
import FormsAdmin from "../components/FormsAdmin";
import LeadBoard from "../components/LeadBoard";
import { KiteLeadHandoff } from "../components/OrbitIntegrations";
import MeetingsPanel from "../components/MeetingsPanel";
import { fmtDay, pbToDate, todayLocal } from "../lib/dates";
import {
  LEAD_CATEGORY_LABELS,
  LEAD_SERVICE_LABELS,
  LEAD_SERVICES,
  LEAD_STAGE_LABELS,
  LEAD_STAGE_ORDER,
} from "../lib/types";
import type { LeadCategory, LeadRecord, LeadService, LeadStage, UserRecord } from "../lib/types";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-neutral-50";

const STAGE_STYLE: Record<LeadStage, string> = {
  new: "bg-neutral-100 text-neutral-600",
  contacted: "bg-blue-100 text-blue-700",
  qualified: "bg-violet-100 text-violet-700",
  proposal: "bg-amber-100 text-amber-700",
  won: "bg-green-100 text-green-700",
  lost: "bg-red-100 text-red-700",
};

function LeadModal({
  existing,
  owners,
  canReassign,
  selfId,
  defaultCategory,
  onClose,
  onSaved,
  onDeleted,
}: {
  existing?: LeadRecord;
  owners: UserRecord[];
  canReassign: boolean;
  selfId: string;
  defaultCategory: LeadCategory;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [owner, setOwner] = useState(existing?.owner ?? selfId);
  const [contact, setContact] = useState(existing?.contact ?? "");
  const [interest, setInterest] = useState<LeadService[]>(existing?.interest ?? []);
  const [category, setCategory] = useState<LeadCategory>((existing?.category || defaultCategory) as LeadCategory);
  const [stage, setStage] = useState<LeadStage>(existing?.stage ?? "new");
  const [followUp, setFollowUp] = useState(existing?.follow_up_date?.slice(0, 10) ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);

  const canDelete = canReassign; // admin/manager only

  const toggleInterest = (s: LeadService) =>
    setInterest((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Lead name is required.");
      return;
    }
    setBusy(true);
    try {
      const data = {
        name: name.trim(),
        // admin/manager may leave a lead unassigned; crm users always own theirs
        owner: owner || (canReassign ? null : selfId),
        contact: contact.trim(),
        interest: category === "crm" ? interest : [],
        category,
        stage,
        follow_up_date: followUp ? `${followUp} 00:00:00.000Z` : null,
        notes: notes.trim(),
      };
      if (existing) await pb.collection("leads").update(existing.id, data);
      else await pb.collection("leads").create(data);
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the lead."));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      window.setTimeout(() => setDeleteArmed(false), 4000);
      return;
    }
    setBusy(true);
    try {
      await pb.collection("leads").delete(existing.id);
      onDeleted();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not delete."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-12">
      <form onSubmit={onSubmit} className="w-full max-w-lg space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">{existing ? "Edit lead" : "New lead"}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-sm font-medium">Lead name *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus className={inputCls} placeholder="Person or company" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Contact</label>
            <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Phone / email" className={inputCls} />
          </div>
          {canReassign && (
            <div>
              <label className="mb-1 block text-sm font-medium">Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as LeadCategory)} className={inputCls}>
                {(Object.keys(LEAD_CATEGORY_LABELS) as LeadCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {LEAD_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-sm font-medium">Owner</label>
            <select value={owner} onChange={(e) => setOwner(e.target.value)} disabled={!canReassign} className={inputCls}>
              {canReassign && <option value="">— unassigned —</option>}
              {owners.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
              {owners.length === 0 && !canReassign && <option value={selfId}>Me</option>}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Stage</label>
            <select value={stage} onChange={(e) => setStage(e.target.value as LeadStage)} className={inputCls}>
              {LEAD_STAGE_ORDER.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STAGE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Follow-up date</label>
            <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} className={inputCls} />
            <p className="mt-1 text-xs text-neutral-400">A WhatsApp reminder pings the owner that morning.</p>
          </div>
        </div>

        <div className={category === "crm" ? "" : "hidden"}>
          <span className="mb-1.5 block text-sm font-medium">Interested in / pitched</span>
          <div className="grid grid-cols-2 gap-1.5">
            {LEAD_SERVICES.map((s) => (
              <label
                key={s}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                  interest.includes(s)
                    ? "border-brand-300 bg-brand-50 text-brand-800"
                    : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <input type="checkbox" checked={interest.includes(s)} onChange={() => toggleInterest(s)} className="accent-brand-500" />
                {LEAD_SERVICE_LABELS[s]}
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Notes</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} className={inputCls} placeholder="Conversations, next steps, context…" />
        </div>

        {existing && canReassign && (existing.category || "crm") === "crm" && <KiteLeadHandoff key={existing.id} leadId={existing.id} />}

        {existing && (
          <div className="border-t border-neutral-200 pt-4">
            <MeetingsPanel leadId={existing.id} compact />
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex items-center justify-between border-t border-neutral-200 pt-4">
          {existing && canDelete ? (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className={`flex items-center gap-1 rounded-md px-2.5 py-2 text-sm font-medium ${
                deleteArmed ? "bg-red-600 text-white hover:bg-[#a61126]" : "text-danger hover:bg-red-50"
              }`}
            >
              <Trash2 className="size-4" /> {deleteArmed ? "Tap to confirm" : "Delete"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

type CrmTab = "leads" | "acs" | "wubble" | "forms";

// the lead category each tab shows (forms tab has none). "Leads" holds all CRM
// leads — manual and form-sourced together (form ones show a "via <form>" tag).
const TAB_CATEGORY: Record<Exclude<CrmTab, "forms">, LeadCategory> = {
  leads: "crm",
  acs: "acs",
  wubble: "wubble",
};

export default function Crm() {
  const { user } = useAuth();
  const canReassign = hasRole(user, "admin", "manager"); // see all + assign owner + delete
  const [searchParams, setSearchParams] = useSearchParams();
  // "form-leads" was an old tab (and lives in old notification links) — fold it into "leads"
  const initialTab = searchParams.get("tab");
  const [tab, setTab] = useState<CrmTab>(
    initialTab === "form-leads" ? "leads" : (initialTab as CrmTab) || "leads",
  );
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [owners, setOwners] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [stageFilter, setStageFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [view, setView] = useState<"table" | "board">("table");
  const [modal, setModal] = useState<{ open: boolean; existing?: LeadRecord }>({ open: false });
  const [salespeople, setSalespeople] = useState<UserRecord[]>([]);
  const [staffModal, setStaffModal] = useState<{ open: boolean; existing?: UserRecord }>({ open: false });
  const [managePeople, setManagePeople] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await pb.collection("leads").getFullList<LeadRecord>({
        sort: "follow_up_date",
        expand: "owner,source_form",
      });
      setLeads(list);
      // admin/manager can list users (for owner assignment / filter)
      if (canReassign) {
        const us = await pb.collection("users").getFullList<UserRecord>({
          filter: 'active = true && roles ~ "crm"',
          sort: "full_name",
        });
        // include internal managers/admins too as possible owners
        const staff = await pb.collection("users").getFullList<UserRecord>({
          filter: 'active = true && (roles ~ "admin" || roles ~ "manager")',
          sort: "full_name",
        });
        const merged = [...us, ...staff].filter((u, i, a) => a.findIndex((x) => x.id === u.id) === i);
        setOwners(merged);
        setSalespeople(us);
      } else if (user) {
        setOwners([user]);
      }
    } finally {
      setLoading(false);
    }
  }, [canReassign, user]);

  useEffect(() => {
    load();
  }, [load]);

  // deep-link from a follow-up notification: ?lead=<id>
  useEffect(() => {
    const id = searchParams.get("lead");
    if (id && leads.length > 0) {
      const found = leads.find((l) => l.id === id);
      if (found) {
        setModal({ open: true, existing: found });
        setSearchParams((p) => {
          p.delete("lead");
          return p;
        }, { replace: true });
      }
    }
  }, [searchParams, leads, setSearchParams]);

  // treat a blank category as "crm" (pre-migration / manual leads)
  const catOf = (l: LeadRecord): LeadCategory => (l.category || "crm") as LeadCategory;

  const filtered = useMemo(
    () =>
      leads.filter((l) => {
        // admin/manager get one tab per category; salespeople see all their own leads.
        if (canReassign && tab !== "forms") {
          if (catOf(l) !== TAB_CATEGORY[tab]) return false;
        }
        return (!stageFilter || l.stage === stageFilter) && (!ownerFilter || l.owner === ownerFilter);
      }),
    [leads, stageFilter, ownerFilter, tab, canReassign],
  );

  const activeCategory: LeadCategory = tab === "forms" ? "crm" : TAB_CATEGORY[tab];

  const switchTab = (t: CrmTab) => {
    setTab(t);
    setSearchParams((p) => {
      p.set("tab", t);
      return p;
    }, { replace: true });
  };

  const today = todayLocal();

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">CRM</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {leads.length} lead{leads.length === 1 ? "" : "s"}
            {!canReassign && " · yours"}
          </p>
        </div>
        <div className="flex gap-2">
          {canReassign && (
            <button
              onClick={() => setManagePeople((v) => !v)}
              className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50"
            >
              <UserPlus className="size-4" /> Salespeople
            </button>
          )}
          {tab !== "forms" && (
            <button
              onClick={() => setModal({ open: true })}
              className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
            >
              <Plus className="size-4" /> New lead
            </button>
          )}
        </div>
      </div>

      {/* sub-sections — admin/manager only; salespeople just get their leads */}
      {canReassign && (
        <div className="mt-4 flex w-fit flex-wrap rounded-lg border border-neutral-200 bg-surface p-0.5">
          {(
            [
              ["leads", `Leads (${leads.filter((l) => catOf(l) === "crm").length})`],
              ["acs", `ACS (${leads.filter((l) => catOf(l) === "acs").length})`],
              ["wubble", `Wubble (${leads.filter((l) => catOf(l) === "wubble").length})`],
              ["forms", "Forms"],
            ] as [CrmTab, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              onClick={() => switchTab(t)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                tab === t ? "bg-brand-500 text-white" : "text-neutral-600 hover:bg-neutral-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* salespeople management — admin/manager only */}
      {canReassign && managePeople && (
        <div className="mt-4 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
          <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-4 py-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              CRM salespeople ({salespeople.length})
            </span>
            <button
              onClick={() => setStaffModal({ open: true })}
              className="flex items-center gap-1 rounded-md bg-brand-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-600"
            >
              <Plus className="size-3.5" /> Add salesperson
            </button>
          </div>
          {salespeople.length === 0 ? (
            <p className="px-4 py-5 text-center text-sm text-neutral-400">No salespeople yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {salespeople.map((s) => (
                <div key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                    {s.full_name?.[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-sm font-medium">{s.full_name}</span>
                    <span className="ml-2 text-xs text-neutral-400">@{s.username}</span>
                  </div>
                  <span className="text-xs text-neutral-500">{s.whatsapp_number || "no WhatsApp"}</span>
                  {!s.active && <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-xs text-neutral-500">Inactive</span>}
                  <button
                    onClick={() => setStaffModal({ open: true, existing: s })}
                    title="Edit"
                    className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                  >
                    <Pencil className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {canReassign && tab === "forms" ? (
        <div className="mt-4">
          <FormsAdmin />
        </div>
      ) : (
        <>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {view === "table" && (
            <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500">
              <option value="">All stages</option>
              {LEAD_STAGE_ORDER.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STAGE_LABELS[s]}
                </option>
              ))}
            </select>
          )}
          {canReassign && (
            <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500">
              <option value="">All owners</option>
              {owners.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex rounded-lg border border-neutral-200 bg-surface p-0.5">
          <button
            onClick={() => setView("table")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              view === "table" ? "bg-brand-500 text-white" : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            <List className="size-4" /> Table
          </button>
          <button
            onClick={() => setView("board")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              view === "board" ? "bg-brand-500 text-white" : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            <Kanban className="size-4" /> Board
          </button>
        </div>
      </div>

      {view === "board" ? (
        <div className="mt-4">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-10 text-center text-sm text-neutral-400">
              {leads.length === 0 ? "No leads yet." : "Nothing matches the filters."}
            </div>
          ) : (
            <LeadBoard
              leads={filtered}
              showOwner={canReassign}
              onLeadClick={(id) => {
                const found = leads.find((l) => l.id === id);
                if (found) setModal({ open: true, existing: found });
              }}
              onChanged={load}
            />
          )}
        </div>
      ) : (

      <div className="mt-4 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-2.5">Lead</th>
              <th className="px-4 py-2.5">Contact</th>
              <th className="px-4 py-2.5">Interested in</th>
              <th className="px-4 py-2.5">Stage</th>
              {canReassign && <th className="px-4 py-2.5">Owner</th>}
              <th className="px-4 py-2.5">Follow-up</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  Loading…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  {leads.length === 0 ? "No leads yet — add your first one." : "Nothing matches the filters."}
                </td>
              </tr>
            ) : (
              filtered.map((l) => {
                const dueSoon =
                  !!l.follow_up_date &&
                  pbToDate(l.follow_up_date) <= today &&
                  l.stage !== "won" &&
                  l.stage !== "lost";
                return (
                  <tr
                    key={l.id}
                    onClick={() => setModal({ open: true, existing: l })}
                    className="cursor-pointer border-b border-neutral-100 last:border-0 hover:bg-neutral-50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{l.name}</div>
                      {l.expand?.source_form && (
                        <div className="text-xs text-neutral-400">via {l.expand.source_form.title}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-neutral-500">{l.contact || "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(l.interest ?? []).slice(0, 3).map((s) => (
                          <span key={s} className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-600">
                            {LEAD_SERVICE_LABELS[s]}
                          </span>
                        ))}
                        {(l.interest?.length ?? 0) > 3 && (
                          <span className="text-[11px] text-neutral-400">+{l.interest.length - 3}</span>
                        )}
                        {(l.interest?.length ?? 0) === 0 && <span className="text-neutral-400">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_STYLE[l.stage]}`}>
                        {LEAD_STAGE_LABELS[l.stage]}
                      </span>
                    </td>
                    {canReassign && <td className="px-4 py-3 text-neutral-600">{l.expand?.owner?.full_name ?? "—"}</td>}
                    <td className={`px-4 py-3 ${dueSoon ? "font-semibold text-danger" : "text-neutral-500"}`}>
                      {l.follow_up_date ? fmtDay(l.follow_up_date) : "—"}
                      {dueSoon && " ⚠"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
        </>
      )}

      {modal.open && user && (
        <LeadModal
          existing={modal.existing}
          owners={owners}
          canReassign={canReassign}
          selfId={user.id}
          defaultCategory={activeCategory}
          onClose={() => setModal({ open: false })}
          onSaved={() => {
            setModal({ open: false });
            load();
          }}
          onDeleted={() => {
            setModal({ open: false });
            load();
          }}
        />
      )}

      {staffModal.open && (
        <EmployeeFormModal
          existing={staffModal.existing}
          lockCrm
          onClose={() => setStaffModal({ open: false })}
          onSaved={() => {
            setStaffModal({ open: false });
            load();
          }}
        />
      )}
    </div>
  );
}
