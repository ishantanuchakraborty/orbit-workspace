import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { CalendarDays, CheckCircle2, Clock, Download, FileText, Hammer } from "lucide-react";
import { format } from "date-fns";
import { apiUrl } from "../lib/pb";
import PortalReviewGrid from "../components/PortalReviewGrid";
import { useWorkspaceBrand } from "../lib/branding";

type PortalStatus = "In progress" | "Ready" | "Scheduled" | "Published";

interface PortalPost {
  id: string;
  type: string;
  status: PortalStatus;
  publish_date: string;
  platforms: string[];
  is_extra: boolean;
  title: string;
  caption?: string;
}

type TaskStatus = "Planned" | "In progress" | "Done";

interface PortalProject {
  id: string;
  name: string;
  status: "Planning" | "In progress" | "On hold" | "Complete";
  target_end_date: string;
  done: number;
  total: number;
  tasks: { id: string; title: string; milestone: string; status: TaskStatus; due_date: string }[];
}

interface PortalPayload {
  client: { name: string };
  period: { id: string; label: string; start: string; end: string; status: string } | null;
  summary: { planned: number; published: number; remaining: number };
  posts: PortalPost[];
  projects: PortalProject[];
  assets: { name: string; url: string; published_at: string }[];
  periods: { id: string; label: string; status: string }[];
}

const STATUS_STYLE: Record<PortalStatus, string> = {
  "In progress": "bg-neutral-100 text-neutral-600",
  Ready: "bg-amber-100 text-amber-800",
  Scheduled: "bg-blue-100 text-blue-700",
  Published: "bg-green-100 text-green-700",
};

const TASK_STYLE: Record<TaskStatus, string> = {
  Planned: "bg-neutral-100 text-neutral-500",
  "In progress": "bg-blue-100 text-blue-700",
  Done: "bg-green-100 text-green-700",
};

const PROJECT_STYLE: Record<PortalProject["status"], string> = {
  Planning: "bg-neutral-100 text-neutral-600",
  "In progress": "bg-blue-100 text-blue-700",
  "On hold": "bg-amber-100 text-amber-800",
  Complete: "bg-green-100 text-green-700",
};

const day = (d: string) => (d ? format(new Date(d), "EEE d MMM") : "—");

/**
 * The client’s own view of their month, plus reviews the team explicitly shares.
 */
export default function ClientPortal() {
  const brand = useWorkspaceBrand();
  const { token } = useParams<{ token: string }>();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<PortalPayload | null>(null);
  const [error, setError] = useState("");

  const period = params.get("period") ?? "";

  useEffect(() => {
    if (!token) return;
    setData(null);
    fetch(apiUrl(`/api/orbit/portal/${token}${period ? `?period=${period}` : ""}`))
      .then(async (r) => {
        if (!r.ok) throw new Error("unavailable");
        return r.json();
      })
      .then(setData)
      .catch(() => setError("This link isn't active. Please contact Aquilyn for a new one."));
  }, [token, period]);

  if (error)
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-100 p-6">
        <div className="max-w-md rounded-xl border border-neutral-200 bg-surface p-8 text-center">
          <img src={brand.logoPath} alt={brand.workspaceName} className="mx-auto h-10 max-w-32 object-contain" />
          <p className="mt-4 text-sm text-neutral-500">{error}</p>
        </div>
      </div>
    );

  if (!data)
    return <div className="flex min-h-screen items-center justify-center bg-neutral-100 text-sm text-neutral-400">Loading…</div>;

  const pct = data.summary.planned
    ? Math.round((data.summary.published / data.summary.planned) * 100)
    : 0;

  return (
    <div className="min-h-screen bg-neutral-100">
      {/* Workspace portal masthead */}
      <div className="h-2.5 bg-[#f9541b]" />
      <header className="border-b border-neutral-200 bg-surface">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3">
            <img src={brand.logoPath} alt={brand.workspaceName} className="h-9 max-w-32 shrink-0 object-contain" />
            <div>
              <div className="font-display text-lg font-semibold leading-tight">{data.client.name}</div>
              <div className="text-xs text-neutral-500">Client portal · {brand.workspaceName}</div>
            </div>
          </div>

          {data.periods.length > 1 && (
            <select
              value={data.period?.id ?? ""}
              onChange={(e) =>
                setParams(
                  (p) => {
                    if (e.target.value) p.set("period", e.target.value);
                    else p.delete("period");
                    return p;
                  },
                  { replace: true },
                )
              }
              className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-[#f9541b]"
            >
              {data.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                  {p.status === "active" ? " (current)" : ""}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-6">
        {token && <PortalReviewGrid token={token} />}
        {!data.period ? (
          data.projects.length === 0 && (
            <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-10 text-center text-sm text-neutral-400">
              Your first content cycle hasn't started yet.
            </div>
          )
        ) : (
          <>
            {/* the month at a glance */}
            <section className="rounded-xl border border-neutral-200 bg-surface p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h1 className="font-display text-xl font-semibold">{data.period.label}</h1>
                <span className="text-xs text-neutral-500">
                  {day(data.period.start)} – {day(data.period.end)}
                </span>
              </div>

              <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200">
                <div className="h-full rounded-full bg-[#f9541b] transition-all" style={{ width: `${pct}%` }} />
              </div>

              <div className="mt-3 grid grid-cols-3 gap-3 text-center">
                {[
                  { label: "Planned", value: data.summary.planned, icon: FileText },
                  { label: "Published", value: data.summary.published, icon: CheckCircle2 },
                  { label: "To come", value: data.summary.remaining, icon: Clock },
                ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className="rounded-lg bg-neutral-50 py-3">
                    <Icon className="mx-auto size-4 text-neutral-400" />
                    <div className="mt-1 font-display text-xl font-semibold">{value}</div>
                    <div className="text-xs text-neutral-500">{label}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* the plan, in date order */}
            <section className="mt-5">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-neutral-700">
                <CalendarDays className="size-4 text-neutral-400" /> This month's posts
              </h2>

              {data.posts.length === 0 ? (
                <p className="mt-2 rounded-xl border border-dashed border-neutral-300 bg-surface p-8 text-center text-sm text-neutral-400">
                  Nothing scheduled for this period yet.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {data.posts.map((p) => (
                    <li key={p.id} className="rounded-xl border border-neutral-200 bg-surface p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{p.type}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[p.status]}`}>
                          {p.status}
                        </span>
                        {p.platforms.map((pl) => (
                          <span key={pl} className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] capitalize text-neutral-500">
                            {pl}
                          </span>
                        ))}
                        <span className="ml-auto text-xs text-neutral-500">{day(p.publish_date)}</span>
                      </div>
                      {p.title && <p className="mt-1 text-sm text-neutral-700">{p.title}</p>}
                      {p.caption && (
                        <p className="mt-1.5 whitespace-pre-wrap border-l-2 border-neutral-200 pl-2.5 text-xs text-neutral-500">
                          {p.caption}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {/* Project work and files sit outside the period branch: they aren't
            cycle-bound, and a client whose retainer hasn't started yet still
            needs to see the shoot we're booked for. */}
        {data.projects.length > 0 && (
              <section className="mt-6">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-neutral-700">
                  <Hammer className="size-4 text-neutral-400" /> Project work
                </h2>
                <p className="mt-0.5 text-xs text-neutral-400">Everything outside the monthly content plan.</p>

                <div className="mt-2 space-y-3">
                  {data.projects.map((pr) => (
                    <div key={pr.id} className="rounded-xl border border-neutral-200 bg-surface p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{pr.name}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${PROJECT_STYLE[pr.status]}`}>
                          {pr.status}
                        </span>
                        {pr.target_end_date && (
                          <span className="ml-auto text-xs text-neutral-500">Due {day(pr.target_end_date)}</span>
                        )}
                      </div>

                      {pr.total > 0 && (
                        <>
                          <div className="mt-2.5 flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-200">
                              <div
                                className="h-full rounded-full bg-[#f9541b]"
                                style={{ width: `${Math.round((pr.done / pr.total) * 100)}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[11px] text-neutral-500">
                              {pr.done}/{pr.total} done
                            </span>
                          </div>

                          <ul className="mt-2.5 space-y-1">
                            {pr.tasks.map((t) => (
                              <li key={t.id} className="flex flex-wrap items-center gap-2 border-t border-neutral-100 py-1.5 first:border-0">
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${TASK_STYLE[t.status]}`}
                                >
                                  {t.status}
                                </span>
                                <span className={`text-sm ${t.status === "Done" ? "text-neutral-400" : "text-neutral-700"}`}>
                                  {t.title}
                                </span>
                                {t.milestone && (
                                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500">
                                    {t.milestone}
                                  </span>
                                )}
                                {t.due_date && (
                                  <span className="ml-auto shrink-0 text-[11px] text-neutral-400">{day(t.due_date)}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {data.assets.length > 0 && (
              <section className="mt-5">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-neutral-700">
                  <Download className="size-4 text-neutral-400" /> Files shared with you
                </h2>
                <ul className="mt-2 space-y-1.5">
                  {data.assets.map((a) => (
                    <li key={a.url} className="rounded-lg border border-neutral-200 bg-surface px-3 py-2">
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-[#b43d18] hover:underline"
                      >
                        {a.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

        <footer className="mt-8 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-400">
          Questions? Message us on WhatsApp — <span className="text-neutral-500">+91 9395162610</span>
          <div className="mt-1">{[brand.letterhead.legalName || brand.workspaceName, brand.letterhead.email, brand.letterhead.website].filter(Boolean).join(" · ")}</div>
        </footer>
      </main>
    </div>
  );
}

