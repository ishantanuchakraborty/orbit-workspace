import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, format, startOfMonth } from "date-fns";
import { pb } from "../lib/pb";
import { fmtDay, pbToDate, todayLocal } from "../lib/dates";
import QuotaBadge from "../components/QuotaBadge";
import {
  type ClientRecord,
  type ContentItemRecord,
  type CycleRecord,
  type PostTypeRecord,
  type ProjectRecord,
  type ProjectTaskRecord,
  type UserRecord,
} from "../lib/types";

const OPEN_STAGES_DONE = ["ready", "scheduled", "published"];

export default function Reports() {
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [cycles, setCycles] = useState<CycleRecord[]>([]);
  const [items, setItems] = useState<ContentItemRecord[]>([]);
  const [postTypes, setPostTypes] = useState<PostTypeRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [tasks, setTasks] = useState<ProjectTaskRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(() => startOfMonth(todayLocal()));
  const [showClosed, setShowClosed] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await Promise.all([
          pb.collection("clients").getFullList<ClientRecord>({ sort: "brand_name" }).then(setClients),
          pb.collection("cycles").getFullList<CycleRecord>({ sort: "-start_date" }).then(setCycles),
          pb.collection("content_items").getFullList<ContentItemRecord>({
            fields: "id,client,cycle,post_type,stage,publish_date,due_date,assignee,is_extra",
          }).then(setItems),
          pb.collection("post_types").getFullList<PostTypeRecord>({ sort: "name" }).then(setPostTypes),
          pb.collection("users").getFullList<UserRecord>({ filter: "active = true", sort: "full_name" }).then(setUsers),
          pb.collection("project_tasks").getFullList<ProjectTaskRecord>({
            fields: "id,project,assignee,status",
          }).then(setTasks),
          pb.collection("projects").getFullList<ProjectRecord>({ fields: "id,name,status" }).then(setProjects),
        ]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const today = todayLocal();
  const monthStr = format(month, "yyyy-MM");

  const stats = useMemo(() => {
    const publishedInMonth = items.filter(
      (i) => i.stage === "published" && i.publish_date?.startsWith(monthStr),
    );
    const activeCycleIds = new Set(cycles.filter((c) => c.status === "active").map((c) => c.id));
    const activeCycleItems = items.filter((i) => activeCycleIds.has(i.cycle));
    const overdue = items.filter(
      (i) => i.due_date && pbToDate(i.due_date) < today && !OPEN_STAGES_DONE.includes(i.stage),
    );
    const open = items.filter((i) => i.stage !== "published");
    return {
      publishedInMonth,
      activePlanned: activeCycleItems.length,
      activePublished: activeCycleItems.filter((i) => i.stage === "published").length,
      overdue: overdue.length,
      open: open.length,
      activeProjects: projects.filter((p) => p.status === "active").length,
      overQuotaClients: cycles.filter(
        (c) => c.status === "active" && items.filter((i) => i.cycle === c.id).length > c.quota_total && c.quota_total > 0,
      ).length,
    };
  }, [items, cycles, projects, monthStr, today]);

  const clientName = (id: string) => clients.find((c) => c.id === id)?.brand_name ?? "—";

  const cycleRows = useMemo(() => {
    const list = cycles.filter((c) => (showClosed ? true : c.status === "active"));
    return list
      .map((cycle) => {
        const cItems = items.filter((i) => i.cycle === cycle.id);
        return {
          cycle,
          planned: cItems.length,
          published: cItems.filter((i) => i.stage === "published").length,
          extras: cItems.filter((i) => i.is_extra).length,
        };
      })
      .sort((a, b) => clientName(a.cycle.client).localeCompare(clientName(b.cycle.client)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cycles, items, showClosed, clients]);

  const typeBreakdown = useMemo(() => {
    const rows = postTypes
      .map((pt) => ({
        name: pt.name,
        count: stats.publishedInMonth.filter((i) => i.post_type === pt.id).length,
      }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count);
    const max = Math.max(1, ...rows.map((r) => r.count));
    return { rows, max };
  }, [postTypes, stats.publishedInMonth]);

  const teamRows = useMemo(
    () =>
      users
        .filter((u) => !u.roles?.every((r) => r === "crm")) // internal staff only
        .map((u) => ({
          user: u,
          openContent: items.filter((i) => i.assignee === u.id && i.stage !== "published").length,
          publishedInMonth: stats.publishedInMonth.filter((i) => i.assignee === u.id).length,
          openTasks: tasks.filter((t) => t.assignee === u.id && t.status !== "done").length,
        })),
    [users, items, tasks, stats.publishedInMonth],
  );

  const card = (label: string, value: number | string, accent = "") => (
    <div className="rounded-xl border border-neutral-200 bg-surface p-4">
      <div className="text-sm font-medium text-neutral-500">{label}</div>
      <div className={`mt-1 font-display text-2xl font-semibold ${accent}`}>{loading ? "…" : value}</div>
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-xl font-semibold">Reports</h1>
        <div className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-surface p-0.5">
          <button onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100">
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-28 text-center text-sm font-semibold">{format(month, "MMMM yyyy")}</span>
          <button onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100">
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {/* overview cards */}
      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {card(`Published · ${format(month, "MMM")}`, stats.publishedInMonth.length, "text-success")}
        {card("Planned (active cycles)", stats.activePlanned)}
        {card("Published (active cycles)", stats.activePublished)}
        {card("Overdue now", stats.overdue, stats.overdue > 0 ? "text-danger" : "")}
        {card("Open items", stats.open)}
        {card("Over-quota clients", stats.overQuotaClients, stats.overQuotaClients > 0 ? "text-danger" : "")}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* cycle report */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Client cycles</h2>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-neutral-500">
              <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="accent-brand-500" />
              Include closed cycles
            </label>
          </div>
          <div className="mt-2 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
                  <th className="px-4 py-2.5">Client</th>
                  <th className="px-4 py-2.5">Cycle</th>
                  <th className="px-4 py-2.5">Quota</th>
                  <th className="px-4 py-2.5">Published</th>
                  <th className="px-4 py-2.5">Extras</th>
                  <th className="px-4 py-2.5">Progress</th>
                </tr>
              </thead>
              <tbody>
                {cycleRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                      {loading ? "Loading…" : "No cycles."}
                    </td>
                  </tr>
                ) : (
                  cycleRows.map(({ cycle, planned, published, extras }) => (
                    <tr key={cycle.id} className="border-b border-neutral-100 last:border-0 hover:bg-neutral-50">
                      <td className="px-4 py-2.5">
                        <Link to={`/clients/${cycle.client}`} className="font-medium text-brand-700 hover:underline">
                          {clientName(cycle.client)}
                        </Link>
                        {cycle.status !== "active" && (
                          <span className="ml-1.5 rounded-full bg-neutral-100 px-1.5 py-px text-[10px] text-neutral-500">{cycle.status}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-neutral-600">
                        {cycle.label}
                        <div className="text-[11px] text-neutral-400">
                          {fmtDay(cycle.start_date)} – {fmtDay(cycle.end_date)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <QuotaBadge planned={planned} quota={cycle.quota_total} />
                      </td>
                      <td className="px-4 py-2.5 font-semibold">
                        {published}
                        <span className="font-normal text-neutral-400">/{cycle.quota_total}</span>
                      </td>
                      <td className="px-4 py-2.5">{extras > 0 ? <span className="font-semibold text-danger">{extras}</span> : "—"}</td>
                      <td className="px-4 py-2.5">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-neutral-200">
                          <div
                            className="h-full rounded-full bg-brand-500"
                            style={{ width: `${Math.min(100, (published / Math.max(1, cycle.quota_total)) * 100)}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* team output */}
          <h2 className="mt-6 text-xs font-semibold uppercase tracking-wide text-neutral-500">Team workload & output</h2>
          <div className="mt-2 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
                  <th className="px-4 py-2.5">Member</th>
                  <th className="px-4 py-2.5">Open posts</th>
                  <th className="px-4 py-2.5">Published · {format(month, "MMM")}</th>
                  <th className="px-4 py-2.5">Open project tasks</th>
                </tr>
              </thead>
              <tbody>
                {teamRows.map(({ user: u, openContent, publishedInMonth, openTasks }) => (
                  <tr key={u.id} className="border-b border-neutral-100 last:border-0">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                          {u.full_name?.[0]?.toUpperCase()}
                        </div>
                        <span className="font-medium">{u.full_name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{openContent || "—"}</td>
                    <td className="px-4 py-2.5">
                      {publishedInMonth > 0 ? <span className="font-semibold text-success">{publishedInMonth}</span> : "—"}
                    </td>
                    <td className="px-4 py-2.5">{openTasks || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* published by type */}
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Published by type · {format(month, "MMMM")}
          </h2>
          <div className="mt-2 rounded-xl border border-neutral-200 bg-surface p-4">
            {typeBreakdown.rows.length === 0 ? (
              <p className="py-4 text-center text-sm text-neutral-400">
                {loading ? "Loading…" : "Nothing published this month yet."}
              </p>
            ) : (
              <div className="space-y-3">
                {typeBreakdown.rows.map((r) => (
                  <div key={r.name}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium">{r.name}</span>
                      <span className="font-semibold">{r.count}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${(r.count / typeBreakdown.max) * 100}%` }} />
                    </div>
                  </div>
                ))}
                <div className="border-t border-neutral-100 pt-2 text-right text-sm font-semibold">
                  Total: {stats.publishedInMonth.length}
                </div>
              </div>
            )}
          </div>
          <p className="mt-2 text-xs text-neutral-400">
            "Published" counts items in the Published stage by their publish date. Cycle numbers count against the
            quota snapshot of each cycle.
          </p>
        </div>
      </div>
    </div>
  );
}
