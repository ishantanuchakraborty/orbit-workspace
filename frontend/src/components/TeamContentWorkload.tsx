import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { buildScopes, inScope } from "../lib/cycles";
import { dateToPb, fmtDay, todayLocal } from "../lib/dates";
import { pbErrorMessage } from "../lib/errors";
import { ACTIVE_CLIENT_REL, ACTIVE_POST } from "../lib/archive";
import { pb } from "../lib/pb";
import { STAGE_LABELS, type ContentItemRecord, type CycleRecord, type UserRecord } from "../lib/types";
import { classifyContentWork, type WorkQueue } from "../lib/team-workload";

const QUEUES: { id: WorkQueue; label: string; detail: string }[] = [
  { id: "unassigned", label: "Needs an owner", detail: "Includes unassigned planning slots" },
  { id: "production", label: "In production", detail: "Assigned concepts, copy or design" },
  { id: "review", label: "Awaiting approval", detail: "Copy and final review" },
];
const PAGE_SIZE = 12;

export default function TeamContentWorkload({ members }: { members: UserRecord[] }) {
  const [items, setItems] = useState<ContentItemRecord[]>([]);
  const [cycles, setCycles] = useState<CycleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [queue, setQueue] = useState<WorkQueue | "all">("all");
  const [assignee, setAssignee] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const today = dateToPb(todayLocal()).slice(0, 10);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError("");
    Promise.all([
      pb.collection("cycles").getFullList<CycleRecord>({
        filter: `${ACTIVE_CLIENT_REL} && status = "active"`,
        fields: "id,client,start_date,end_date,status,label,quota_total",
      }),
      pb.collection("content_items").getFullList<ContentItemRecord>({
        filter: `${ACTIVE_POST} && stage != "ready" && stage != "scheduled" && stage != "published"`,
        expand: "client,post_type",
        fields: "id,client,cycle,post_type,stage,assignee,post_concept,heading,due_date,publish_date,expand.client.id,expand.client.brand_name,expand.post_type.name",
      }),
    ]).then(([nextCycles, nextItems]) => {
      if (stale) return;
      setCycles(nextCycles);
      setItems(nextItems);
    }).catch((err: unknown) => {
      if (!stale) setError(pbErrorMessage(err, "Could not load content workload."));
    }).finally(() => {
      if (!stale) setLoading(false);
    });
    return () => { stale = true; };
  }, [attempt]);

  const membersById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const rows = useMemo(() => {
    // The status flag alone can leave an expired cycle on the current board.
    const current = cycles.filter((c) => c.start_date.slice(0, 10) <= today && c.end_date.slice(0, 10) >= today);
    const scope = buildScopes(current)[0];
    return items.flatMap((item) => {
      if (!inScope(item, scope)) return [];
      const owner = membersById.get(item.assignee);
      const work = classifyContentWork(item, owner?.active === true, today);
      return work ? [{ item, owner, ...work }] : [];
    }).sort((a, b) =>
      Number(b.late) - Number(a.late) ||
      (a.actionDate || "9999").localeCompare(b.actionDate || "9999") ||
      a.item.id.localeCompare(b.item.id),
    );
  }, [cycles, items, membersById, today]);

  const counts = rows.reduce<Record<WorkQueue, number>>((out, row) => {
    out[row.queue]++;
    return out;
  }, { unassigned: 0, production: 0, review: 0 });
  const visible = rows.filter((row) => (queue === "all" || queue === row.queue) &&
    (!assignee || row.owner?.id === assignee));
  const people = members.filter((m) => rows.some((r) => r.owner?.id === m.id));
  const assignedProduction = people.flatMap((person) => {
    const production = rows.filter((r) => r.queue === "production" && r.owner?.id === person.id);
    return production.length ? [{ person, count: production.length, late: production.filter((r) => r.late).length }] : [];
  }).sort((a, b) => b.late - a.late || b.count - a.count || a.person.full_name.localeCompare(b.person.full_name));

  return (
    <section aria-labelledby="content-workload" className="mt-5 rounded-xl border border-neutral-200 bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="content-workload" className="font-display text-base font-semibold">Content workload</h2>
          <p className="mt-1 text-sm text-neutral-500">Current client cycles only. Approvals aren’t charged to production.</p>
        </div>
        <Link className="text-sm font-semibold text-brand-700 hover:underline" to="/content">View content board</Link>
      </div>
      {loading ? <p role="status" className="mt-4 text-sm text-neutral-500">Loading workload…</p> : error ? (
        <div role="alert" className="mt-4 text-sm text-red-700">
          {error} <button className="ml-2 underline" type="button" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
        </div>
      ) : <>
        <div className="mt-4 grid gap-2 sm:grid-cols-3" aria-label="Filter by work queue">
          {QUEUES.map(({ id, label, detail }) => (
            <button key={id} type="button" aria-pressed={queue === id}
              onClick={() => { setQueue(queue === id ? "all" : id); setAssignee(""); setLimit(PAGE_SIZE); }}
              className="rounded-lg border border-neutral-200 p-3 text-left hover:bg-neutral-50 aria-pressed:border-brand-500 aria-pressed:bg-brand-50">
              <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                {label}<span className="text-lg tabular-nums">{counts[id]}</span>
              </span>
              <span className="text-xs text-neutral-500">{detail}</span>
            </button>
          ))}
        </div>
        {assignedProduction.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Production by owner">
            <span className="text-xs font-medium text-neutral-600">Production by owner:</span>
            {assignedProduction.map(({ person, count, late }) => (
              <button key={person.id} type="button" aria-pressed={queue === "production" && assignee === person.id}
                onClick={() => { setQueue("production"); setAssignee(person.id); setLimit(PAGE_SIZE); }}
                className="rounded-full border border-neutral-200 px-2.5 py-1 text-xs hover:bg-neutral-50 aria-pressed:border-brand-500">
                {person.full_name}: {count}{late > 0 && <span className="text-red-700"> ({late} late)</span>}
              </button>
            ))}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-neutral-600">{visible.length} posts · {visible.filter((r) => r.late).length} past a recorded date</p>
          <label className="flex items-center gap-2 text-sm text-neutral-600">
            Recorded owner
            <select value={assignee} onChange={(e) => { setAssignee(e.target.value); setLimit(PAGE_SIZE); }}
              className="max-w-44 rounded-md border border-neutral-300 px-2 py-1 text-sm">
              <option value="">All</option>
              {people.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
            </select>
          </label>
        </div>
        {visible.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500">No posts in this view.</p>
        ) : (
          <ul className="mt-2 divide-y divide-neutral-100">
            {visible.slice(0, limit).map(({ item, owner, queue: kind, late }) => (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
                <div className="min-w-0">
                  <Link to={"/content/" + item.id} className="break-words text-sm font-medium text-brand-700 hover:underline">
                    {item.post_concept || item.heading || (item.expand?.post_type?.name ?? "Post") + " slot"}
                  </Link>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    {item.expand?.client?.brand_name ?? "Client"} · {STAGE_LABELS[item.stage]}
                    {kind === "review" ? " · Review queue" :
                      owner?.active ? " · " + owner.full_name :
                        owner ? " · " + owner.full_name + " (inactive)" : " · Needs an owner"}
                  </p>
                </div>
                <p className={late ? "text-xs font-medium text-red-700" : "text-xs text-neutral-500"}>
                  {item.due_date ? "Due " + fmtDay(item.due_date) : "No internal due date"}
                  {item.publish_date ? " · Publish " + fmtDay(item.publish_date) : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
        {limit < visible.length && (
          <button className="mt-2 text-sm font-semibold text-brand-700 hover:underline" type="button"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show more posts</button>
        )}
      </>}
    </section>
  );
}
