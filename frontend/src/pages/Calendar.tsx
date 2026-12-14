import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Lock, Plus, Trash2, Users as UsersIcon, X } from "lucide-react";
import {
  addDays,
  addMonths,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ACTIVE_CLIENT, ACTIVE_CLIENT_REL } from "../lib/archive";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import { todayLocal } from "../lib/dates";
import { MEETING_TYPE_STYLE as TYPE_STYLE, meetingWith } from "../lib/meetings";
import {
  MEETING_TYPE_LABELS,
  type ClientRecord,
  type LeadRecord,
  type MeetingRecord,
  type MeetingType,
  type UserRecord,
} from "../lib/types";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

// datetime-local <-> PocketBase ISO
const toLocalInput = (iso: string) => (iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : "");
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function MeetingModal({
  existing,
  defaultDay,
  people,
  clients,
  leads,
  selfId,
  canDelete,
  onClose,
  onSaved,
}: {
  existing?: MeetingRecord;
  defaultDay?: Date;
  people: UserRecord[];
  clients: ClientRecord[];
  leads: LeadRecord[];
  selfId: string;
  canDelete: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(existing?.title ?? "");
  const [type, setType] = useState<MeetingType>(existing?.meeting_type ?? "client");
  const [withName, setWithName] = useState(existing?.with_name ?? "");
  const [clientId, setClientId] = useState(existing?.client ?? "");
  const [leadId, setLeadId] = useState(existing?.lead ?? "");
  const [start, setStart] = useState(
    existing ? toLocalInput(existing.start) : defaultDay ? format(defaultDay, "yyyy-MM-dd'T'10:00") : "",
  );
  const [end, setEnd] = useState(existing?.end ? toLocalInput(existing.end) : "");
  const [location, setLocation] = useState(existing?.location ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [shared, setShared] = useState<string[]>(existing?.shared_with ?? []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);

  const toggleShare = (id: string) =>
    setShared((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!title.trim() || !start) {
      setError("Title and start time are required.");
      return;
    }
    setBusy(true);
    try {
      const data = {
        title: title.trim(),
        meeting_type: type,
        // only the relation matching the type is kept — switching type clears the other
        client: type === "client" ? clientId || null : null,
        lead: type === "lead" ? leadId || null : null,
        with_name: type === "client" || type === "lead" ? "" : withName.trim(),
        start: fromLocalInput(start),
        end: fromLocalInput(end),
        location: location.trim(),
        notes: notes.trim(),
        shared_with: shared,
      };
      if (existing) await pb.collection("meetings").update(existing.id, data);
      else await pb.collection("meetings").create({ ...data, owner: selfId });
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the meeting."));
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
      await pb.collection("meetings").delete(existing.id);
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not delete."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-12">
      <form onSubmit={onSubmit} className="w-full max-w-lg space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">{existing ? "Edit meeting" : "New meeting"}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Title *</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="Discovery call" className={inputCls} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">Type</label>
            <select value={type} onChange={(e) => setType(e.target.value as MeetingType)} className={inputCls}>
              {(Object.keys(MEETING_TYPE_LABELS) as MeetingType[]).map((t) => (
                <option key={t} value={t}>
                  {MEETING_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">With</label>
            {type === "client" ? (
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputCls}>
                <option value="">— pick a client —</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.brand_name}
                  </option>
                ))}
              </select>
            ) : type === "lead" ? (
              <select value={leadId} onChange={(e) => setLeadId(e.target.value)} className={inputCls}>
                <option value="">— pick a lead —</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            ) : (
              <input value={withName} onChange={(e) => setWithName(e.target.value)} placeholder="Person / company" className={inputCls} />
            )}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Starts *</label>
            <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Ends</label>
            <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} min={start} className={inputCls} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Location / link</label>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Office, or a meet link" className={inputCls} />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Notes</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={inputCls} />
          {/^Orbit Production \/ Shoots: \/production\?client=[a-z0-9]{15}&shoot=[a-z0-9]{15}$/.test(existing?.notes || "") &&
            <a href={existing!.notes.slice("Orbit Production / Shoots: ".length)} className="mt-1 inline-block text-sm text-primary underline">Open shoot in Production</a>}
        </div>

        <div>
          <span className="mb-1 block text-sm font-medium">Share with</span>
          <p className="mb-2 text-xs text-neutral-500">
            Private by default — nobody else can see this meeting. Anyone you pick can view and edit it.
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {people.map((p) => (
              <label
                key={p.id}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                  shared.includes(p.id)
                    ? "border-brand-300 bg-brand-50 text-brand-800"
                    : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <input type="checkbox" checked={shared.includes(p.id)} onChange={() => toggleShare(p.id)} className="accent-brand-500" />
                {p.full_name}
              </label>
            ))}
          </div>
        </div>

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

export default function Calendar() {
  const { user } = useAuth();
  const canCreate = hasRole(user, "admin", "manager");
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [people, setPeople] = useState<UserRecord[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [month, setMonth] = useState(() => startOfMonth(todayLocal()));
  const [view, setView] = useState<"month" | "week">("month");
  const [weekStart, setWeekStart] = useState(() => startOfWeek(todayLocal(), { weekStartsOn: 1 }));
  const [modal, setModal] = useState<{ open: boolean; existing?: MeetingRecord; day?: Date }>({ open: false });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // API rules already scope this to owned + shared meetings
      const list = await pb.collection("meetings").getFullList<MeetingRecord>({
        filter: `(client = "" || ${ACTIVE_CLIENT_REL})`,
        sort: "start",
        expand: "owner,shared_with,client,lead",
      });
      setMeetings(list);
      if (canCreate) {
        const [us, cs, ls] = await Promise.all([
          pb.collection("users").getFullList<UserRecord>({ filter: "active = true", sort: "full_name" }),
          pb.collection("clients").getFullList<ClientRecord>({ filter: ACTIVE_CLIENT, sort: "brand_name" }),
          pb.collection("leads").getFullList<LeadRecord>({ sort: "name" }).catch(() => []),
        ]);
        setPeople(us.filter((u) => u.id !== user?.id));
        setClients(cs);
        setLeads(ls);
      }
    } finally {
      setLoading(false);
    }
  }, [canCreate, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const days = useMemo(() => {
    const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
    return Array.from({ length: 42 }, (_, i) => addDays(first, i));
  }, [month]);

  const byDay = useMemo(() => {
    const map: Record<string, MeetingRecord[]> = {};
    for (const m of meetings) {
      if (!m.start) continue;
      const key = format(new Date(m.start), "yyyy-MM-dd");
      (map[key] ??= []).push(m);
    }
    return map;
  }, [meetings]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const upcoming = useMemo(() => {
    const now = new Date();
    return meetings.filter((m) => new Date(m.start) >= now).slice(0, 8);
  }, [meetings]);

  const isShared = (m: MeetingRecord) => (m.shared_with?.length ?? 0) > 0;
  const canDelete = (m: MeetingRecord) => hasRole(user, "admin") || m.owner === user?.id;
  // admin/manager see the whole team's calendar, so label whose a meeting is
  const otherOwner = (m: MeetingRecord) =>
    m.owner !== user?.id ? m.expand?.owner?.full_name ?? "" : "";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Calendar</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {canCreate
              ? "Every meeting across the team — yours stay private to staff unless you share them."
              : "Meetings shared with you."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-neutral-200 bg-surface p-0.5">
            {(["month", "week"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                  view === v ? "bg-brand-500 text-white" : "text-neutral-600 hover:bg-neutral-100"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-surface p-0.5">
            <button
              onClick={() =>
                view === "month" ? setMonth((m) => addMonths(m, -1)) : setWeekStart((w) => addDays(w, -7))
              }
              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-32 text-center text-sm font-semibold">
              {view === "month"
                ? format(month, "MMMM yyyy")
                : `${format(weekStart, "d MMM")} – ${format(addDays(weekStart, 6), "d MMM")}`}
            </span>
            <button
              onClick={() =>
                view === "month" ? setMonth((m) => addMonths(m, 1)) : setWeekStart((w) => addDays(w, 7))
              }
              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          {canCreate && (
            <button
              onClick={() => setModal({ open: true, day: todayLocal() })}
              className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
            >
              <Plus className="size-4" /> New meeting
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-4">
        {/* month / week grid */}
        <div className="lg:col-span-3">
          {view === "week" ? (
            <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
              <div className="grid min-w-[700px] grid-cols-7">
                {weekDays.map((day) => {
                  const key = format(day, "yyyy-MM-dd");
                  const dayMeetings = byDay[key] ?? [];
                  const isToday = isSameDay(day, todayLocal());
                  return (
                    <div
                      key={key}
                      onClick={() => canCreate && setModal({ open: true, day })}
                      className={`min-h-[22rem] border-r border-neutral-200 p-1.5 last:border-r-0 ${
                        canCreate ? "cursor-pointer hover:bg-brand-50/30" : ""
                      }`}
                    >
                      <div className="mb-2 flex items-center gap-1.5 border-b border-neutral-100 pb-1.5">
                        <span className="text-[11px] font-semibold uppercase text-neutral-400">
                          {format(day, "EEE")}
                        </span>
                        <span
                          className={`flex size-5 items-center justify-center rounded-full text-[11px] ${
                            isToday ? "bg-brand-500 font-semibold text-white" : "text-neutral-600"
                          }`}
                        >
                          {day.getDate()}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {dayMeetings.map((m) => (
                          <button
                            key={m.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setModal({ open: true, existing: m });
                            }}
                            className={`w-full rounded-md px-2 py-1.5 text-left ${TYPE_STYLE[m.meeting_type]}`}
                          >
                            <div className="flex items-center gap-1 text-[11px] font-semibold">
                              {isShared(m) ? <UsersIcon className="size-2.5 shrink-0" /> : <Lock className="size-2.5 shrink-0" />}
                              {format(new Date(m.start), "HH:mm")}
                            </div>
                            <div className="truncate text-xs font-medium">{m.title}</div>
                            {meetingWith(m) && <div className="truncate text-[11px] opacity-80">{meetingWith(m)}</div>}
                            {otherOwner(m) && (
                              <div className="truncate text-[10px] opacity-70">{otherOwner(m)}'s</div>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
            <div className="grid min-w-[640px] grid-cols-7 border-b border-neutral-200 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d} className="py-1.5">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid min-w-[640px] grid-cols-7">
              {days.map((day) => {
                const key = format(day, "yyyy-MM-dd");
                const dayMeetings = byDay[key] ?? [];
                const inMonth = isSameMonth(day, month);
                const isToday = isSameDay(day, todayLocal());
                return (
                  <div
                    key={key}
                    onClick={() => canCreate && setModal({ open: true, day })}
                    className={`min-h-24 border-b border-r border-neutral-200 p-1 ${inMonth ? "bg-surface" : "bg-neutral-50"} ${
                      canCreate ? "cursor-pointer hover:bg-brand-50/40" : ""
                    }`}
                  >
                    <div
                      className={`mb-1 flex size-5 items-center justify-center rounded-full text-[11px] ${
                        isToday ? "bg-brand-500 font-semibold text-white" : inMonth ? "text-neutral-600" : "text-neutral-300"
                      }`}
                    >
                      {day.getDate()}
                    </div>
                    <div className="space-y-0.5">
                      {dayMeetings.map((m) => (
                        <button
                          key={m.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            setModal({ open: true, existing: m });
                          }}
                          title={`${m.title}${meetingWith(m) ? " · " + meetingWith(m) : ""}`}
                          className={`flex w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium ${TYPE_STYLE[m.meeting_type]}`}
                        >
                          {isShared(m) ? <UsersIcon className="size-2.5 shrink-0" /> : <Lock className="size-2.5 shrink-0" />}
                          <span className="truncate">
                            {format(new Date(m.start), "HH:mm")} {m.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          )}
        </div>

        {/* upcoming */}
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Upcoming</h2>
          <div className="mt-2 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
            {loading ? (
              <p className="px-4 py-6 text-center text-sm text-neutral-400">Loading…</p>
            ) : upcoming.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-neutral-400">Nothing scheduled.</p>
            ) : (
              <div className="divide-y divide-neutral-100">
                {upcoming.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setModal({ open: true, existing: m })}
                    className="block w-full px-3 py-2.5 text-left hover:bg-neutral-50"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`rounded-full px-1.5 py-px text-[10px] font-medium ${TYPE_STYLE[m.meeting_type]}`}>
                        {MEETING_TYPE_LABELS[m.meeting_type]}
                      </span>
                      {isShared(m) ? (
                        <UsersIcon className="size-3 text-neutral-400" />
                      ) : (
                        <Lock className="size-3 text-neutral-300" />
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-sm font-medium">{m.title}</div>
                    <div className="truncate text-xs text-neutral-400">
                      {format(new Date(m.start), "EEE d MMM, HH:mm")}
                      {meetingWith(m) ? ` · ${meetingWith(m)}` : ""}
                      {otherOwner(m) ? ` · ${otherOwner(m)}'s` : ""}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="mt-2 text-xs text-neutral-400">🔒 private · 👥 shared with someone.</p>
        </div>
      </div>

      {modal.open && user && (
        <MeetingModal
          existing={modal.existing}
          defaultDay={modal.day}
          people={people}
          clients={clients}
          leads={leads}
          selfId={user.id}
          canDelete={modal.existing ? canDelete(modal.existing) : false}
          onClose={() => setModal({ open: false })}
          onSaved={() => {
            setModal({ open: false });
            load();
          }}
        />
      )}
    </div>
  );
}
