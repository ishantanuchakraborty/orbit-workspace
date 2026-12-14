import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarOff, Pencil, Plus, Trash2, X } from "lucide-react";
import { ACTIVE_POST } from "../lib/archive";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import { dateToPb, fmtDay, pbToDate, todayLocal } from "../lib/dates";
import EmployeeFormModal from "../components/EmployeeFormModal";
import TeamContentWorkload from "../components/TeamContentWorkload";
import TeamReviewWhatsApp from "../components/TeamReviewWhatsApp";
import {
  ROLE_LABELS,
  type ContentItemRecord,
  type ProjectTaskRecord,
  type TimeOffRecord,
  type UserRecord,
} from "../lib/types";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

function LeaveModal({
  members,
  onClose,
  onSaved,
}: {
  members: UserRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const canPickAnyone = hasRole(user, "admin", "manager");
  const [who, setWho] = useState(user?.id ?? "");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!start || !end || end < start) {
      setError("Pick a valid date range.");
      return;
    }
    setBusy(true);
    try {
      await pb.collection("time_off").create({
        user: who,
        start_date: `${start} 00:00:00.000Z`,
        end_date: `${end} 00:00:00.000Z`,
        reason: reason.trim(),
      });
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the leave."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-24">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Add leave</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Who</label>
          <select value={who} onChange={(e) => setWho(e.target.value)} disabled={!canPickAnyone} className={inputCls}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-sm font-medium">From</label>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">To</label>
            <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} min={start} className={inputCls} />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Reason</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" className={inputCls} />
        </div>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
            {busy ? "Saving…" : "Add leave"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Team() {
  const { user } = useAuth();
  const isAdmin = hasRole(user, "admin");
  const canManageLeave = hasRole(user, "admin", "manager");
  const [members, setMembers] = useState<UserRecord[]>([]);
  const [openItems, setOpenItems] = useState<ContentItemRecord[]>([]);
  const [openTasks, setOpenTasks] = useState<ProjectTaskRecord[]>([]);
  const [leave, setLeave] = useState<TimeOffRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<{ open: boolean; existing?: UserRecord }>({ open: false });
  const [leaveOpen, setLeaveOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const today = dateToPb(todayLocal());
      const [users, items, tasks, timeOff] = await Promise.all([
        pb.collection("users").getFullList<UserRecord>({ sort: "full_name" }),
        pb.collection("content_items").getFullList<ContentItemRecord>({
          filter: `${ACTIVE_POST} && assignee != "" && stage != "published"`,
          fields: "id,assignee,stage",
        }),
        pb.collection("project_tasks").getFullList<ProjectTaskRecord>({
          filter: 'assignee != "" && status != "done"',
          fields: "id,assignee,status",
        }),
        pb.collection("time_off").getFullList<TimeOffRecord>({
          filter: `end_date >= "${today}"`,
          sort: "start_date",
          expand: "user",
        }),
      ]);
      setMembers(users);
      setOpenItems(items);
      setOpenTasks(tasks);
      setLeave(timeOff);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const removeLeave = async (entry: TimeOffRecord) => {
    if (!confirm(`Remove leave for ${entry.expand?.user?.full_name}?`)) return;
    try {
      await pb.collection("time_off").delete(entry.id);
      load();
    } catch {
      /* not permitted */
    }
  };

  const today = todayLocal();
  const workload = (id: string) =>
    openItems.filter((i) => i.assignee === id).length + openTasks.filter((t) => t.assignee === id).length;
  const onLeaveNow = (id: string) =>
    leave.some((l) => l.user === id && pbToDate(l.start_date) <= today && pbToDate(l.end_date) >= today);

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold">Team</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {members.length} member{members.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setLeaveOpen(true)}
            className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50"
          >
            <CalendarOff className="size-4" /> Add leave
          </button>
          {isAdmin && (
            <button
              onClick={() => setModal({ open: true })}
              className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
            >
              <Plus className="size-4" /> Add employee
            </button>
          )}
        </div>
      </div>

      <TeamReviewWhatsApp members={members} />

      {canManageLeave && !loading && <TeamContentWorkload members={members} />}

      <div className="mt-5 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-2.5">Member</th>
              <th className="px-4 py-2.5">Roles</th>
              <th className="px-4 py-2.5">All open assignments</th>
              <th className="px-4 py-2.5">WhatsApp</th>
              <th className="px-4 py-2.5">Status</th>
              {isAdmin && <th className="w-12 px-4 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  Loading…
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id} className="border-b border-neutral-100 last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">
                        {m.full_name?.[0]?.toUpperCase()}
                      </div>
                      <div>
                        <div className="font-medium">{m.full_name}</div>
                        <div className="text-xs text-neutral-400">
                          @{m.username}
                          {m.position ? ` · ${m.position}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {m.roles?.map((r) => (
                        <span key={r} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">
                          {ROLE_LABELS[r] ?? r}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        workload(m.id) > 0 ? "bg-brand-50 text-brand-700" : "bg-neutral-100 text-neutral-400"
                      }`}
                    >
                      {workload(m.id)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-neutral-500">{m.whatsapp_number || "—"}</td>
                  <td className="px-4 py-3">
                    {onLeaveNow(m.id) ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">On leave</span>
                    ) : (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          m.active ? "bg-green-100 text-green-700" : "bg-neutral-200 text-neutral-500"
                        }`}
                      >
                        {m.active ? "Active" : "Inactive"}
                      </span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setModal({ open: true, existing: m })}
                        title="Edit"
                        className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                      >
                        <Pencil className="size-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* leave calendar */}
      <div className="mt-5 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
        <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
          Current & upcoming leave ({leave.length})
        </div>
        {leave.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-neutral-400">Nobody is scheduled to be away.</p>
        ) : (
          <div className="divide-y divide-neutral-100">
            {leave.map((entry) => {
              const active = pbToDate(entry.start_date) <= today && pbToDate(entry.end_date) >= today;
              const canRemove = canManageLeave || entry.user === user?.id;
              return (
                <div key={entry.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                    {entry.expand?.user?.full_name?.[0]?.toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-sm font-medium">{entry.expand?.user?.full_name}</span>
                    {entry.reason && <span className="ml-2 text-xs text-neutral-400">{entry.reason}</span>}
                  </div>
                  <span className="text-xs text-neutral-500">
                    {fmtDay(entry.start_date)} → {fmtDay(entry.end_date)}
                  </span>
                  {active && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">now</span>
                  )}
                  {canRemove && (
                    <button
                      onClick={() => removeLeave(entry)}
                      title="Remove"
                      className="rounded-md p-1 text-neutral-300 hover:bg-red-50 hover:text-danger"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {modal.open && (
        <EmployeeFormModal
          existing={modal.existing}
          onClose={() => setModal({ open: false })}
          onSaved={() => {
            setModal({ open: false });
            load();
          }}
        />
      )}
      {leaveOpen && (
        <LeaveModal
          members={members.filter((m) => m.active)}
          onClose={() => setLeaveOpen(false)}
          onSaved={() => {
            setLeaveOpen(false);
            load();
          }}
        />
      )}
    </div>
  );
}
