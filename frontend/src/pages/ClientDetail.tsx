import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarPlus, CornerUpRight, Pencil, Plus, RefreshCw, Shuffle, Trash2, X } from "lucide-react";
import { format } from "date-fns";
import { setArchive } from "../lib/archive";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import { fmtDay, pbToDate } from "../lib/dates";
import {
  carryForwardTarget,
  countInCycle,
  currentWindow,
  generateCycle,
  isCarryable,
  moveItemsToCycle,
  nextWindow,
  redistributeCycle,
  repairCurrentCycle,
} from "../lib/cycles";
import { STAGE_CHIP } from "../lib/stages";
import QuotaBadge from "../components/QuotaBadge";
import ClientEditModal from "../components/ClientEditModal";
import MeetingsPanel from "../components/MeetingsPanel";
import ClientPortalCard from "../components/ClientPortalCard";
import {
  CYCLE_TYPE_LABELS,
  ENGAGEMENT_LABELS,
  STAGE_LABELS,
  type ClientRecord,
  type ContentItemRecord,
  type CycleRecord,
  type CycleType,
  type DeliverableRecord,
  type PostTypeRecord,
} from "../lib/types";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

function AddPostModal({
  client,
  cycle,
  overQuota,
  onClose,
  onSaved,
}: {
  client: ClientRecord;
  cycle: CycleRecord;
  overQuota: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [postTypes, setPostTypes] = useState<PostTypeRecord[]>([]);
  const [postType, setPostType] = useState("");
  const [publishDate, setPublishDate] = useState("");
  const [concept, setConcept] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pb.collection("post_types")
      .getFullList<PostTypeRecord>({ filter: "active = true", sort: "name" })
      .then((types) => {
        setPostTypes(types);
        if (types.length > 0) setPostType(types[0].id);
      });
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await pb.collection("content_items").create({
        client: client.id,
        cycle: cycle.id,
        post_type: postType,
        post_concept: concept.trim(),
        stage: "concept",
        publish_date: publishDate ? `${publishDate} 00:00:00.000Z` : null,
        is_extra: overQuota, // beyond the quota → the over-servicing flag
      });
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not add the post."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-24">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Add post — {cycle.label}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        {overQuota && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            The quota for this cycle is already met — this post will be flagged as extra (over quota).
          </p>
        )}
        <div>
          <label className="mb-1 block text-sm font-medium">Post type</label>
          <select value={postType} onChange={(e) => setPostType(e.target.value)} className={inputCls}>
            {postTypes.map((pt) => (
              <option key={pt.id} value={pt.id}>
                {pt.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Publish date</label>
          <input
            type="date"
            value={publishDate}
            onChange={(e) => setPublishDate(e.target.value)}
            min={cycle.start_date.slice(0, 10)}
            max={cycle.end_date.slice(0, 10)}
            className={inputCls}
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Concept</label>
          <input value={concept} onChange={(e) => setConcept(e.target.value)} placeholder="One-liner idea" className={inputCls} />
        </div>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50">
            Cancel
          </button>
          <button type="submit" disabled={busy || !postType} className="rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
            {busy ? "Adding…" : "Add post"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const [client, setClient] = useState<ClientRecord | null>(null);
  const canManageArchive = hasRole(user, "admin", "manager");
  const archivedClient = Boolean(client?.archived_at);
  const canManage = canManageArchive && !archivedClient;
  const canAddPost = !archivedClient && hasRole(user, "admin", "manager", "smm", "copywriter");
  const canReschedule = !archivedClient && hasRole(user, "admin", "manager", "smm");
  const [deliverables, setDeliverables] = useState<DeliverableRecord[]>([]);
  const [cycles, setCycles] = useState<CycleRecord[]>([]);
  const [selectedCycleId, setSelectedCycleId] = useState(params.get("cycle") ?? "");
  const [items, setItems] = useState<ContentItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [flash, setFlash] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [c, d, cy] = await Promise.all([
        pb.collection("clients").getOne<ClientRecord>(id, { expand: "account_owner,assigned_team" }),
        pb.collection("client_deliverables").getFullList<DeliverableRecord>({
          filter: `client = "${id}"`,
          expand: "post_type",
        }),
        pb.collection("cycles").getFullList<CycleRecord>({ filter: `client = "${id}"`, sort: "-start_date" }),
      ]);
      setClient(c);
      setDeliverables(d);
      setCycles(cy);
      const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
      const actual = cy.find((x) => {
        const end = x.end_date.slice(0, 10);
        return x.start_date.slice(0, 10) <= today && (c.cycle_type === "calendar_monthly" ? today <= end : today < end);
      });
      setSelectedCycleId((prev) =>
        prev && cy.some((x) => x.id === prev) ? prev : (actual ?? cy.find((x) => x.status === "active") ?? cy[0])?.id ?? "",
      );
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedCycle = cycles.find((c) => c.id === selectedCycleId);

  const loadItems = useCallback(async () => {
    if (!selectedCycleId) {
      setItems([]);
      return;
    }
    const list = await pb.collection("content_items").getFullList<ContentItemRecord>({
      filter: `cycle = "${selectedCycleId}"`,
      sort: "publish_date",
      expand: "post_type,assignee",
    });
    setItems(list);
  }, [selectedCycleId]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const published = useMemo(() => items.filter((i) => i.stage === "published").length, [items]);

  const runRedistribute = async () => {
    if (!selectedCycle) return;
    setBusyAction("redistribute");
    try {
      const moved = await redistributeCycle(selectedCycle, items.filter((item) => !item.archived_at));
      await loadItems();
      setFlash(moved > 0 ? `Re-spaced ${moved} item${moved === 1 ? "" : "s"}.` : "Nothing to redistribute.");
    } catch (err) {
      setFlash(pbErrorMessage(err, "Redistribute failed."));
    } finally {
      setBusyAction("");
    }
  };

  // Anything unfinished when a cycle ends is otherwise stranded there: the
  // nightly job closes the cycle around it and it disappears from "Current
  // cycle". This walks it forward into the cycle that's actually running.
  const carryable = useMemo(() => items.filter((item) => !item.archived_at && isCarryable(item)), [items]);
  const carryTarget = useMemo(
    () => (selectedCycle ? carryForwardTarget(cycles, selectedCycle) : null),
    [cycles, selectedCycle],
  );

  const runCarryForward = async () => {
    if (!selectedCycle || !carryTarget || carryable.length === 0) return;
    const n = carryable.length;
    if (
      !confirm(
        `Move ${n} unfinished post${n === 1 ? "" : "s"} from "${selectedCycle.label}" into "${carryTarget.label}"?\n\n` +
          `Anything past that cycle's quota of ${carryTarget.quota_total} will be flagged EXTRA, and publish dates outside its window move into it.`,
      )
    )
      return;
    setBusyAction("carry-forward");
    try {
      const existing = await countInCycle(carryTarget.id);
      const { moved, extras } = await moveItemsToCycle(carryable, carryTarget, existing);
      setSelectedCycleId(carryTarget.id);
      await load();
      setFlash(
        `Moved ${moved} post${moved === 1 ? "" : "s"} into ${carryTarget.label}` +
          (extras > 0 ? ` — ${extras} flagged EXTRA (over quota).` : ".") +
          // they all land on the same day; the existing button spreads them
          (moved > 1 ? " Redistribute to spread the dates." : ""),
      );
    } catch (err) {
      setFlash(pbErrorMessage(err, "Could not carry the posts forward."));
    } finally {
      setBusyAction("");
    }
  };

  const runDeleteCycle = async () => {
    if (!selectedCycle) return;
    if (items.some((item) => item.archived_at)) { setFlash("This cycle includes archived posts. Keep the cycle to preserve their history."); return; }
    const n = items.length;
    if (!confirm(`Delete cycle "${selectedCycle.label}" and its ${n} post${n === 1 ? "" : "s"}? This can't be undone.`)) return;
    setBusyAction("delete-cycle");
    try {
      if (items.length > 0) {
        const batch = pb.createBatch();
        for (const it of items) batch.collection("content_items").delete(it.id);
        await batch.send();
      }
      await pb.collection("cycles").delete(selectedCycle.id);
      const remaining = cycles.filter((c) => c.id !== selectedCycle.id);
      setSelectedCycleId(remaining[0]?.id ?? "");
      await load();
      setFlash(`Cycle "${selectedCycle.label}" deleted.`);
    } catch (err) {
      setFlash(pbErrorMessage(err, "Could not delete the cycle."));
    } finally {
      setBusyAction("");
    }
  };

  const runRepairCurrent = async () => {
    if (!client || busyAction) return;
    if (!confirm(`Repair the current cycle for "${client.brand_name}"? Orbit will activate the correct period and fill missing slots from the deliverables plan. Existing posts will not be moved or changed.`)) return;
    setBusyAction("repair-cycle");
    setFlash("");
    try {
      const result = await repairCurrentCycle(client.id);
      await load();
      if (selectedCycleId === result.id) await loadItems();
      else setSelectedCycleId(result.id);
      setFlash(result.added
        ? `${result.label} is active with ${result.added} new post slots.`
        : `${result.label} is active. ${result.planned} existing post slots were kept.`);
    } catch (err) {
      setFlash(err instanceof Error ? err.message : "Could not repair this cycle.");
    } finally {
      setBusyAction("");
    }
  };

  const runNextCycle = async () => {
    if (!client) return;
    const cycleType = (client.cycle_type as CycleType) || "calendar_monthly";
    const latest = cycles[0];
    const win = latest ? nextWindow(cycleType, client.cycle_anchor_day, latest) : currentWindow(cycleType, client.cycle_anchor_day);
    if (!win) {
      // only `project_based` has no window — and a client can end up there by
      // being converted from project work to a retainer. Say so; the button
      // used to just do nothing.
      setFlash(
        cycleType === "project_based"
          ? "This client's cycle type is still Project based, so there's no cycle window. Edit the client and pick a cycle type."
          : "Couldn't work out a cycle window for this client — check the cycle type.",
      );
      return;
    }
    if (deliverables.length === 0) {
      setFlash("No deliverables set for this client — add them under Edit before generating a cycle.");
      return;
    }
    if (!confirm(`Generate cycle "${win.label}" with ${deliverables.reduce((s, d) => s + d.quantity, 0)} auto-distributed slots?`)) return;
    setBusyAction("next-cycle");
    try {
      const created = await generateCycle(client, deliverables, win);
      await load();
      setSelectedCycleId(created.id);
      setFlash(`Cycle ${created.label} generated.`);
    } catch (err) {
      setFlash(pbErrorMessage(err, "Could not generate the cycle."));
    } finally {
      setBusyAction("");
    }
  };

  if (loading && !client) return <div className="text-sm text-neutral-400">Loading…</div>;
  if (notFound || !client)
    return (
      <div className="text-sm text-neutral-500">
        Client not found or you don't have access.{" "}
        <Link to="/clients" className="text-brand-700 hover:underline">
          Back to clients
        </Link>
      </div>
    );

  const isRetainer = client.engagement_type !== "project";
  const archivePath = "/archive?tab=posts&client=" + encodeURIComponent(client.id);
  const visibleItems = items.filter((item) => archivedClient || !item.archived_at);
  const hasArchivedPosts = items.some((item) => item.archived_at);
  async function toggleClientArchive(target: ClientRecord) {
    if (!canManageArchive || busyAction) return;
    if (!target.archived_at && !window.confirm("Archive " + target.brand_name + "? Their posts leave active Content. All history, files and reviews are kept.")) return;
    setBusyAction("archive-client");
    setFlash("");
    try {
      const result = await setArchive("clients", target.id, !target.archived_at);
      setClient({ ...target, archived_at: result.archived_at });
      setFlash(result.archived_at ? "Client archived. Their posts are in Archive." : "Client restored. Individually archived posts stay in Archive.");
    } catch (e) {
      setFlash(e instanceof Error ? e.message : "Could not change the client archive.");
    } finally { setBusyAction(""); }
  }
  const grouped = visibleItems.reduce<Record<string, ContentItemRecord[]>>((acc, item) => {
    const key = item.publish_date ? item.publish_date.slice(0, 10) : "unscheduled";
    (acc[key] ??= []).push(item);
    return acc;
  }, {});

  return (
    <div>
      <Link to={archivedClient ? "/archive" : "/clients"} className="flex w-fit items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
        <ArrowLeft className="size-4" /> {archivedClient ? "Back to archive" : "Clients"}
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">{client.brand_name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-neutral-500">
            <span>{ENGAGEMENT_LABELS[client.engagement_type]}</span>
            {isRetainer && client.cycle_type && (
              <>
                <span>·</span>
                <span>
                  {CYCLE_TYPE_LABELS[client.cycle_type as CycleType]}
                  {client.cycle_type === "date_to_date" && client.cycle_anchor_day
                    ? ` (${client.cycle_anchor_day}th-to-${client.cycle_anchor_day}th)`
                    : ""}
                </span>
              </>
            )}
            <span>·</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                client.status === "active"
                  ? "bg-green-100 text-green-700"
                  : client.status === "paused"
                    ? "bg-amber-100 text-amber-700"
                    : "bg-neutral-200 text-neutral-500"
              }`}
            >
              {archivedClient ? "Archived · was " + client.status : client.status}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
        {canManage && (
          <button
            onClick={() => setEditOpen(true)}
            className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50"
          >
            <Pencil className="size-4" /> Edit
          </button>
        )}
        {canManageArchive && <button type="button" disabled={!!busyAction} onClick={() => void toggleClientArchive(client)} className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50">{archivedClient ? "Restore client" : "Archive client"}</button>}
        </div>
      </div>

      {archivedClient && <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">This client and their posts are outside active work. Their history remains available. <Link to={archivePath} className="font-medium underline">View all archived posts</Link>.</p>}
      {!archivedClient && hasArchivedPosts && <p className="mt-3 text-sm text-neutral-600">This cycle includes archived posts that are still counted in historical totals. <Link to={archivePath} className="font-medium underline">View archived posts</Link>.</p>}

      {flash && (
        <p className="mt-3 rounded-md bg-brand-50 px-3 py-2 text-sm text-brand-800" onAnimationEnd={() => setFlash("")}>
          {flash}
        </p>
      )}

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* ------- main column: cycles + schedule ------- */}
        <div className="lg:col-span-2">
          {isRetainer ? (
            <div className="rounded-xl border border-neutral-200 bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3">
                <div className="flex items-center gap-2">
                  <select
                    value={selectedCycleId}
                    onChange={(e) => {
                        const value = e.target.value;
                        setSelectedCycleId(value);
                        setParams((prev) => { const next = new URLSearchParams(prev); next.set("cycle", value); return next; }, { replace: true });
                      }}
                    className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm font-medium outline-none focus:border-brand-500"
                  >
                    {cycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.status})
                      </option>
                    ))}
                    {cycles.length === 0 && <option value="">No cycles</option>}
                  </select>
                  {selectedCycle && <QuotaBadge planned={items.length} quota={selectedCycle.quota_total} />}
                </div>
                <div className="flex items-center gap-1.5">
                  {canAddPost && selectedCycle && (
                    <button
                      onClick={() => setAddOpen(true)}
                      className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-50"
                    >
                      <Plus className="size-3.5" /> Add post
                    </button>
                  )}
                  {canManage && selectedCycle && (
                    <button
                      onClick={runRedistribute}
                      disabled={busyAction !== ""}
                      className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <Shuffle className="size-3.5" /> {busyAction === "redistribute" ? "Working…" : "Redistribute"}
                    </button>
                  )}
                  {canManage && selectedCycle && carryTarget && carryable.length > 0 && (
                    <button
                      onClick={runCarryForward}
                      disabled={busyAction !== ""}
                      title={`Move ${carryable.length} unfinished post${carryable.length === 1 ? "" : "s"} into ${carryTarget.label}`}
                      className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <CornerUpRight className="size-3.5" />
                      {busyAction === "carry-forward" ? "Moving…" : `Carry forward (${carryable.length})`}
                    </button>
                  )}
                  {canManage && client.status === "active" && client.cycle_type && client.cycle_type !== "project_based" && (
                    <button
                      type="button"
                      onClick={runRepairCurrent}
                      disabled={busyAction !== ""}
                      title="Activate the current period and fill missing scheduled slots"
                      className="flex items-center gap-1 rounded-md border border-brand-300 bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 disabled:opacity-50"
                    >
                      <RefreshCw className="size-3.5" />
                      {busyAction === "repair-cycle" ? "Repairing…" : "Repair current cycle"}
                    </button>
                  )}
                  {canManage && (
                    <button
                      onClick={runNextCycle}
                      disabled={busyAction !== "" || deliverables.length === 0}
                      title={deliverables.length === 0 ? "Set deliverables first" : ""}
                      className="flex items-center gap-1 rounded-md bg-brand-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                    >
                      <CalendarPlus className="size-3.5" />
                      {busyAction === "next-cycle" ? "Generating…" : cycles.length === 0 ? "Generate cycle" : "Next cycle"}
                    </button>
                  )}
                  {canManage && selectedCycle && !hasArchivedPosts && (
                    <button
                      onClick={runDeleteCycle}
                      disabled={busyAction !== ""}
                      title="Delete this cycle and its posts"
                      className="flex items-center gap-1 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" /> {busyAction === "delete-cycle" ? "Deleting…" : "Delete cycle"}
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-neutral-100">
                {visibleItems.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-neutral-400">
                    {cycles.length === 0 ? "No cycles yet — generate the first one." : hasArchivedPosts && !archivedClient ? "No active content in this cycle." : "No content in this cycle."}
                  </p>
                ) : (
                  Object.entries(grouped).map(([day, dayItems]) => (
                    <div key={day} className="flex gap-4 px-4 py-2.5">
                      <div className="w-16 shrink-0 pt-0.5 text-xs font-semibold text-neutral-500">
                        {day === "unscheduled" ? "No date" : format(pbToDate(day), "EEE d MMM")}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {dayItems.map((item) => (
                          <div key={item.id} className="flex items-center gap-2">
                            <Link
                              to={`/content/${item.id}`}
                              state={{ returnViaHistory: true, backTo: `/clients/${id}?cycle=${encodeURIComponent(selectedCycleId)}` }}
                              className="flex min-w-0 flex-1 flex-wrap items-center gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-neutral-50"
                            >
                              <span className="font-medium">{item.expand?.post_type?.name ?? "Post"}</span>
                              {item.post_concept && <span className="truncate text-neutral-500">— {item.post_concept}</span>}
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STAGE_CHIP[item.stage]}`}>
                                {STAGE_LABELS[item.stage]}
                              </span>
                              {item.is_extra && (
                                <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                  EXTRA
                                </span>
                              )}
                              {item.expand?.assignee && (
                                <span className="text-xs text-neutral-400">→ {item.expand.assignee.full_name}</span>
                              )}
                            </Link>
                            {canReschedule && (
                              // auto-distribution is a suggestion, not a lock —
                              // nudge any slot to a specific date (festivals etc.)
                              <input
                                type="date"
                                value={item.publish_date ? item.publish_date.slice(0, 10) : ""}
                                onChange={async (e) => {
                                  const v = e.target.value;
                                  await pb.collection("content_items").update(item.id, {
                                    publish_date: v ? `${v} 00:00:00.000Z` : null,
                                  });
                                  loadItems();
                                }}
                                title="Change publish date"
                                className="shrink-0 rounded-md border border-neutral-200 px-1.5 py-0.5 text-xs text-neutral-500 outline-none hover:border-neutral-300 focus:border-brand-500"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-8 text-center text-sm text-neutral-400">
              Project engagement — manage the work in{" "}
              <Link to="/projects" className="font-medium text-brand-700 hover:underline">
                Projects
              </Link>
              .
            </div>
          )}
        </div>

        {/* ------- side column ------- */}
        <div className="space-y-5">
          {isRetainer && selectedCycle && (
            <div className="rounded-xl border border-neutral-200 bg-surface p-4">
              <h3 className="text-sm font-semibold">Burn-down · {selectedCycle.label}</h3>
              <div className="mt-3 flex items-end justify-between">
                <div className="font-display text-2xl font-semibold">
                  {published}
                  <span className="text-base text-neutral-400">/{selectedCycle.quota_total}</span>
                </div>
                <span className="text-xs text-neutral-500">published</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all"
                  style={{ width: `${Math.min(100, (published / Math.max(1, selectedCycle.quota_total)) * 100)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-neutral-500">
                <span>
                  {items.length} planned · {fmtDay(selectedCycle.start_date)} – {fmtDay(selectedCycle.end_date)}
                </span>
                {items.length > selectedCycle.quota_total && (
                  <span className="font-semibold text-danger">OVER QUOTA</span>
                )}
              </div>
            </div>
          )}

          {isRetainer && (
            <div className="rounded-xl border border-neutral-200 bg-surface p-4">
              <h3 className="text-sm font-semibold">Deliverables / cycle</h3>
              <div className="mt-2 space-y-1">
                {deliverables.length === 0 && <p className="text-sm text-neutral-400">None set.</p>}
                {deliverables.map((d) => (
                  <div key={d.id} className="flex items-center justify-between text-sm">
                    <span className="text-neutral-600">{d.expand?.post_type?.name}</span>
                    <span className="font-semibold">{d.quantity}</span>
                  </div>
                ))}
                {deliverables.length > 0 && (
                  <div className="mt-1 flex items-center justify-between border-t border-neutral-100 pt-1.5 text-sm font-semibold">
                    <span>Total</span>
                    <span>{deliverables.reduce((s, d) => s + d.quantity, 0)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <MeetingsPanel clientId={client.id} />

          <div className="rounded-xl border border-neutral-200 bg-surface p-4">
            <h3 className="text-sm font-semibold">Team</h3>
            <div className="mt-2 space-y-2">
              {client.expand?.account_owner && (
                <div className="flex items-center gap-2 text-sm">
                  <div className="flex size-7 items-center justify-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                    {client.expand.account_owner.full_name?.[0]?.toUpperCase()}
                  </div>
                  <span className="font-medium">{client.expand.account_owner.full_name}</span>
                  <span className="text-xs text-neutral-400">Account owner</span>
                </div>
              )}
              {(client.expand?.assigned_team ?? []).map((m) => (
                <div key={m.id} className="flex items-center gap-2 text-sm">
                  <div className="flex size-7 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                    {m.full_name?.[0]?.toUpperCase()}
                  </div>
                  <span>{m.full_name}</span>
                  {m.position && <span className="text-xs text-neutral-400">{m.position}</span>}
                </div>
              ))}
              {(client.expand?.assigned_team?.length ?? 0) === 0 && !client.expand?.account_owner && (
                <p className="text-sm text-neutral-400">Nobody assigned yet.</p>
              )}
            </div>
          </div>

          {hasRole(user, "admin", "manager") && <ClientPortalCard clientId={client.id} />}

          {client.notes && (
            <div className="rounded-xl border border-neutral-200 bg-surface p-4">
              <h3 className="text-sm font-semibold">Notes</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-600">{client.notes}</p>
            </div>
          )}
        </div>
      </div>

      {editOpen && (
        <ClientEditModal
          client={client}
          deliverables={deliverables}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            load();
          }}
        />
      )}
      {addOpen && selectedCycle && (
        <AddPostModal
          client={client}
          cycle={selectedCycle}
          overQuota={items.length >= selectedCycle.quota_total}
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false);
            loadItems();
          }}
        />
      )}
    </div>
  );
}
