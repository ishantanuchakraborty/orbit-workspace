import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { addDays } from "date-fns";
import { CalendarDays, CircleAlert, ClipboardCheck } from "lucide-react";
import { ACTIVE_CLIENT_REL, ACTIVE_POST } from "../lib/archive";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { fmtDay, pbToDate, todayLocal } from "../lib/dates";
import { STAGE_CHIP } from "../lib/stages";
import { MEETING_TYPE_STYLE, meetingTypeLabel, meetingWith } from "../lib/meetings";
import QuotaBadge from "../components/QuotaBadge";
import McpConnections from "../components/McpConnections";
import {
  STAGE_LABELS,
  TASK_STATUS_LABELS,
  type ContentItemRecord,
  type CycleRecord,
  type MeetingRecord,
  type ProjectTaskRecord,
} from "../lib/types";

const OPEN_CONTENT = '&& stage != "published"';
const CLOSED_FOR_DUE = ["ready", "scheduled", "published"];

interface WorkRow {
  key: string;
  title: string;
  sub: string;
  chip: string;
  chipCls: string;
  due: Date | null;
  overdue: boolean;
  onOpen: () => void;
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isReviewer = hasRole(user, "admin", "manager", "smm");
  const firstName = user?.full_name?.split(" ")[0] ?? "";

  const [myItems, setMyItems] = useState<ContentItemRecord[]>([]);
  const [myTasks, setMyTasks] = useState<ProjectTaskRecord[]>([]);
  const [reviewItems, setReviewItems] = useState<ContentItemRecord[]>([]);
  const [activeCycles, setActiveCycles] = useState<CycleRecord[]>([]);
  const [cycleItems, setCycleItems] = useState<ContentItemRecord[]>([]);
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const loads: Promise<unknown>[] = [
          pb.collection("content_items")
            .getFullList<ContentItemRecord>({
              filter: `${ACTIVE_POST} && assignee = "${user.id}" ${OPEN_CONTENT}`,
              sort: "due_date",
              expand: "post_type,client",
            })
            .then(setMyItems),
          pb.collection("project_tasks")
            .getFullList<ProjectTaskRecord>({
              filter: `assignee = "${user.id}" && status != "done"`,
              sort: "due_date",
              expand: "project",
            })
            .then(setMyTasks),
          // meetings: API rules scope this to mine + shared with me
          pb.collection("meetings")
            .getFullList<MeetingRecord>({
              filter: `(client = "" || ${ACTIVE_CLIENT_REL}) && start >= "${new Date().toISOString().replace("T", " ").slice(0, 19)}"`,
              sort: "start",
              expand: "client,lead",
            })
            .then((m) => setMeetings(m.slice(0, 5)))
            .catch(() => setMeetings([])),
        ];
        if (isReviewer) {
          loads.push(
            pb.collection("content_items")
              .getFullList<ContentItemRecord>({
                filter: `${ACTIVE_POST} && (stage = "copy_review" || stage = "final_review")`,
                sort: "publish_date",
                expand: "post_type,client",
              })
              .then(setReviewItems),
            pb.collection("cycles")
              .getFullList<CycleRecord>({ filter: `${ACTIVE_CLIENT_REL} && status = "active"`, expand: "client" })
              .then(async (cycles) => {
                setActiveCycles(cycles);
                if (cycles.length > 0) {
                  const items = await pb.collection("content_items").getFullList<ContentItemRecord>({
                    filter: cycles.map((c) => `cycle = "${c.id}"`).join(" || "),
                    fields: "id,cycle,stage",
                  });
                  setCycleItems(items);
                }
              }),
          );
        }
        await Promise.all(loads);
      } finally {
        setLoading(false);
      }
    })();
  }, [user, isReviewer]);

  const today = todayLocal();
  const weekEnd = addDays(today, 7);

  const rows: WorkRow[] = useMemo(() => {
    const contentRows: WorkRow[] = myItems.map((i) => {
      const due = i.due_date ? pbToDate(i.due_date) : null;
      return {
        key: "c" + i.id,
        title: `${i.expand?.post_type?.name ?? "Post"}${i.post_concept || i.heading ? " — " + (i.post_concept || i.heading) : ""}`,
        sub: i.expand?.client?.brand_name ?? "",
        chip: STAGE_LABELS[i.stage],
        chipCls: STAGE_CHIP[i.stage],
        due,
        overdue: !!due && due < today && !CLOSED_FOR_DUE.includes(i.stage),
        onOpen: () => navigate(`/content/${i.id}`),
      };
    });
    const taskRows: WorkRow[] = myTasks.map((t) => {
      const due = t.due_date ? pbToDate(t.due_date) : null;
      return {
        key: "t" + t.id,
        title: t.title,
        sub: t.expand?.project?.name ?? "Project task",
        chip: TASK_STATUS_LABELS[t.status],
        chipCls: "bg-neutral-100 text-neutral-600",
        due,
        overdue: !!due && due < today,
        onOpen: () => navigate(`/projects/${t.project}`),
      };
    });
    return [...contentRows, ...taskRows].sort((a, b) => {
      if (!a.due && !b.due) return 0;
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due.getTime() - b.due.getTime();
    });
  }, [myItems, myTasks, today, navigate]);

  const overdueCount = rows.filter((r) => r.overdue).length;
  const dueThisWeek = rows.filter((r) => r.due && !r.overdue && r.due <= weekEnd).length;

  const stats = [
    { label: "Due this week", value: dueThisWeek, icon: CalendarDays, tone: "bg-brand-50 text-brand-700" },
    { label: "Overdue", value: overdueCount, icon: CircleAlert, tone: overdueCount ? "bg-red-50 text-danger" : "bg-neutral-50 text-neutral-600" },
    ...(isReviewer ? [{ label: "Awaiting review", value: reviewItems.length, icon: ClipboardCheck, tone: "bg-violet-100 text-violet-700" }] : []),
  ];

  return (
    <div className="mx-auto max-w-[100rem]">
      <section className="rounded-2xl border border-neutral-200 bg-surface p-4 sm:p-6" aria-labelledby="work-title">
        <p className="text-xs font-semibold tracking-wide text-brand-700 uppercase">{fmtDay(today, "EEEE, d MMMM")}</p>
        <h1 id="work-title" className="mt-1 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
          {firstName ? `Hey, ${firstName}` : "My Work"}
        </h1>
        <p className="mt-1 text-sm text-neutral-600">Your deadlines and next steps in one place.</p>
        <dl className={`mt-4 grid gap-2 sm:mt-5 sm:gap-3 ${isReviewer ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          {stats.map((stat) => (
            <div key={stat.label} className="flex min-w-0 items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 sm:px-4 sm:py-3">
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${stat.tone}`}>
                <stat.icon aria-hidden="true" className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2 sm:block">
                <dt className="text-sm font-medium text-neutral-600">{stat.label}</dt>
                <dd className="font-display text-xl font-semibold tabular-nums sm:mt-0.5">{loading ? "…" : stat.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* my open work */}
        <div className="lg:col-span-2">
          <div className="overflow-hidden rounded-xl border border-neutral-200 bg-surface">
            <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Assigned to me ({rows.length})
            </div>
            {rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-neutral-400">
                {loading ? "Loading…" : "Nothing on your plate. Enjoy it while it lasts."}
              </p>
            ) : (
              <div className="divide-y divide-neutral-100">
                {rows.slice(0, 30).map((r) => (
                  <button
                    key={r.key}
                    onClick={r.onOpen}
                    className="flex min-h-12 w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-neutral-50 sm:gap-3 sm:px-4"
                  >
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${r.chipCls}`}>
                      {r.chip}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{r.title}</span>
                      <span className="block truncate text-xs text-neutral-400">{r.sub}</span>
                    </span>
                    <span className={`shrink-0 text-xs ${r.overdue ? "font-semibold text-danger" : "text-neutral-400"}`}>
                      {r.due ? fmtDay(r.due) : "no date"}
                      {r.overdue && " ⚠"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* review queue */}
          {isReviewer && (
            <div className="mt-5 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
              <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Awaiting review ({reviewItems.length})
              </div>
              {reviewItems.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-neutral-400">Both review gates are clear.</p>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {reviewItems.map((i) => (
                    <button
                      key={i.id}
                      onClick={() => navigate(`/content/${i.id}`)}
                      className="flex min-h-12 w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-neutral-50 sm:gap-3 sm:px-4"
                    >
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${STAGE_CHIP[i.stage]}`}>
                        {STAGE_LABELS[i.stage]}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">
                          {i.expand?.post_type?.name}
                          {(i.post_concept || i.heading) && ` — ${i.post_concept || i.heading}`}
                        </span>
                        <span className="block truncate text-xs text-neutral-400">{i.expand?.client?.brand_name}</span>
                      </span>
                      {i.publish_date && (
                        <span className="shrink-0 text-xs text-neutral-400">↑ {fmtDay(i.publish_date)}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* side column: upcoming meetings + quota burn-down */}
        <div className="space-y-4">
          {meetings.length > 0 && (
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Upcoming meetings</h2>
              <div className="mt-2 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
                <div className="divide-y divide-neutral-100">
                  {meetings.map((m) => (
                    <Link key={m.id} to="/calendar" className="block px-3 py-2.5 hover:bg-neutral-50">
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded-full px-1.5 py-px text-[10px] font-medium ${MEETING_TYPE_STYLE[m.meeting_type]}`}>
                          {meetingTypeLabel(m)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-sm font-medium">{m.title}</div>
                      <div className="truncate text-xs text-neutral-400">
                        {fmtDay(new Date(m.start), "EEE d MMM")}, {new Date(m.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        {meetingWith(m) ? ` · ${meetingWith(m)}` : ""}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}

        {isReviewer && (
          <div className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Cycle burn-down</h2>
            {activeCycles.length === 0 && (
              <p className="rounded-xl border border-dashed border-neutral-300 bg-surface p-6 text-center text-sm text-neutral-400">
                No active cycles.
              </p>
            )}
            {activeCycles.map((cycle) => {
              const items = cycleItems.filter((i) => i.cycle === cycle.id);
              const published = items.filter((i) => i.stage === "published").length;
              return (
                <Link
                  key={cycle.id}
                  to={`/clients/${cycle.client}`}
                  className="block rounded-xl border border-neutral-200 bg-surface p-4 hover:border-brand-300"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">
                      {cycle.expand?.client?.brand_name ?? "Client"}
                    </span>
                    <QuotaBadge planned={items.length} quota={cycle.quota_total} />
                  </div>
                  <div className="mt-1 text-xs text-neutral-400">{cycle.label}</div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className="h-full rounded-full bg-brand-500"
                      style={{ width: `${Math.min(100, (published / Math.max(1, cycle.quota_total)) * 100)}%` }}
                    />
                  </div>
                  <div className="mt-1 text-xs text-neutral-500">
                    {published}/{cycle.quota_total} published
                  </div>
                </Link>
              );
            })}
          </div>
        )}
        </div>
      </div>

      {/* personal, so it lives on your own page rather than in admin Settings */}
      <div className="mt-6">
        <McpConnections />
      </div>
    </div>
  );
}
