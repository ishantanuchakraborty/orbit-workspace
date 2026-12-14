import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Archive, Calendar, ChevronDown, History, Kanban, List, SlidersHorizontal } from "lucide-react";
import { ACTIVE_CLIENT, ACTIVE_CLIENT_REL } from "../lib/archive";
import { pb } from "../lib/pb";
import ContentBoard from "../components/ContentBoard";
import ContentCalendar from "../components/ContentCalendar";
import ContentList from "../components/ContentList";
import CycleSummaryBar from "../components/CycleSummaryBar";
import { buildScopes, cycleProgress, inScope, scopeWindow } from "../lib/cycles";
import { fmtDay } from "../lib/dates";
import {
  STAGE_ORDER,
  type Stage,
  type ClientRecord,
  type ContentItemRecord,
  type CycleRecord,
  type PostTypeRecord,
  type UserRecord,
} from "../lib/types";

type View = "board" | "calendar" | "list";

const VIEWS: { id: View; label: string; icon: typeof Kanban }[] = [
  { id: "board", label: "Board", icon: Kanban },
  { id: "calendar", label: "Calendar", icon: Calendar },
  { id: "list", label: "List", icon: List },
];

const selectCls =
  "rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500";

export default function Content() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [view, setView] = useState<View>(VIEWS.find((v) => v.id === searchParams.get("view"))?.id ?? "board");
  const [items, setItems] = useState<ContentItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const filtersTrigger = useRef<HTMLButtonElement>(null);
  const requestedMobileStage = searchParams.get("boardStage") as Stage | null;
  const mobileStage = requestedMobileStage && STAGE_ORDER.includes(requestedMobileStage) ? requestedMobileStage : "";
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [postTypes, setPostTypes] = useState<PostTypeRecord[]>([]);
  const [cycles, setCycles] = useState<CycleRecord[]>([]);
  const [clientFilter, setClientFilter] = useState(searchParams.get("client") ?? "");
  const [assigneeFilter, setAssigneeFilter] = useState(searchParams.get("assignee") ?? "");
  const [typeFilter, setTypeFilter] = useState(searchParams.get("postType") ?? "");
  // the cycle we're looking at — defaults to the open one so finished cycles
  // don't bleed into today's board
  const [scopeId, setScopeId] = useState(searchParams.get("cycle") ?? "current");
  const legacyId = searchParams.get("item");
  const [flash, setFlash] = useState("");
  const flashTimer = useRef<number>(0);

  const showFlash = useCallback((msg: string) => {
    setFlash(msg);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(""), 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const list = await pb.collection("content_items").getFullList<ContentItemRecord>({
        filter: ACTIVE_CLIENT_REL,
        sort: "publish_date",
        expand: "post_type,assignee,client,cycle",
      });
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const loadActiveClientsAndCycles = () => {
      pb.collection("cycles").getFullList<CycleRecord>({ filter: ACTIVE_CLIENT_REL, sort: "-end_date" }).then(setCycles).catch(() => setCycles([]));
      pb.collection("clients").getFullList<ClientRecord>({ filter: ACTIVE_CLIENT, sort: "brand_name" }).then(setClients).catch(() => setClients([]));
    };
    void load().catch(() => showFlash("Could not load posts. Refresh the page to retry."));
    loadActiveClientsAndCycles();
    pb.collection("clients").subscribe("*", () => { loadActiveClientsAndCycles(); void load().catch(() => {}); }).catch(() => {});
    pb.collection("users").getFullList<UserRecord>({ filter: "active = true", sort: "full_name" }).then(setUsers);
    pb.collection("post_types").getFullList<PostTypeRecord>({ filter: "active = true", sort: "name" }).then(setPostTypes);

    // realtime: anyone else's stage move / reschedule shows up live
    pb.collection("content_items")
      .subscribe("*", () => load().catch(() => {}))
      .catch(() => {});
    return () => {
      pb.collection("content_items").unsubscribe("*");
      pb.collection("clients").unsubscribe("*");
    };
  }, [load, showFlash]);

  // picking a client narrows the history list to that client's cycles
  const scopes = useMemo(() => {
    const relevant = clientFilter ? cycles.filter((c) => c.client === clientFilter) : cycles;
    const name = (id: string) => clients.find((c) => c.id === id)?.brand_name ?? "—";
    return buildScopes(relevant, clientFilter ? undefined : name);
  }, [cycles, clients, clientFilter]);

  // the selected cycle can vanish when the client filter changes
  const scope = useMemo(
    () => scopes.find((s) => s.id === scopeId) ?? scopes[0],
    [scopes, scopeId],
  );

  const filtered = useMemo(
    () =>
      items.filter(
        (i) =>
          !i.archived_at &&
          (!clientFilter || i.client === clientFilter) &&
          (!assigneeFilter || i.assignee === assigneeFilter) &&
          (!typeFilter || i.post_type === typeFilter) &&
          (!scope || inScope(i, scope)),
      ),
    [items, clientFilter, assigneeFilter, typeFilter, scope],
  );

  const isHistory = !!scope && scope.id !== "current" && scope.id !== "upcoming" && scope.id !== "all";
  const historyWindow = isHistory && scope ? scopeWindow(scope) : null;
  const publishedCount = useMemo(() => filtered.filter((i) => i.stage === "published").length, [filtered]);

  const switchScope = (id: string) => {
    setScopeId(id);
    setSearchParams(
      (prev) => {
        if (id === "current") prev.delete("cycle");
        else prev.set("cycle", id);
        return prev;
      },
      { replace: true },
    );
  };

  const switchView = (v: View) => {
    setView(v);
    setSearchParams(
      (prev) => {
        prev.set("view", v);
        return prev;
      },
      { replace: true },
    );
  };

  function updateFilter(key: string, value: string, setter: (value: string) => void) {
    setter(value);
    setSearchParams((prev) => {
      const result = new URLSearchParams(prev);
      if (value) result.set(key, value);
      else result.delete(key);
      return result;
    }, { replace: true });
  }

  function pickMobileStage(stage: Stage) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("boardStage", stage);
      return next;
    }, { replace: true });
  }

  function resetMobileFilters() {
    setClientFilter("");
    setAssigneeFilter("");
    setTypeFilter("");
    setScopeId("current");
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const key of ["client", "assignee", "postType", "cycle", "boardStage"]) next.delete(key);
      return next;
    }, { replace: true });
  }

  const cycleLabel = scope?.label || "Current cycle";
  const filterBadges = [
    scopeId !== "current" && cycleLabel,
    clientFilter && (clients.find((client) => client.id === clientFilter)?.brand_name || "Selected client"),
    assigneeFilter && (users.find((user) => user.id === assigneeFilter)?.full_name || "Selected assignee"),
    typeFilter && (postTypes.find((type) => type.id === typeFilter)?.name || "Selected post type"),
  ].filter(Boolean);
  const mobileCycleSummary = useMemo(() => {
    const scoped = scope?.cycles ?? [];
    return scoped.reduce((totals, cycle) => {
      const progress = cycleProgress(cycle, items);
      return { published: totals.published + progress.published, planned: totals.planned + progress.planned };
    }, { published: 0, planned: 0 });
  }, [scope, items]);

  function returnState() {
    const query = new URLSearchParams();
    if (view !== "board") query.set("view", view);
    if (clientFilter) query.set("client", clientFilter);
    if (scopeId !== "current") query.set("cycle", scopeId);
    if (assigneeFilter) query.set("assignee", assigneeFilter);
    if (typeFilter) query.set("postType", typeFilter);
    if (mobileStage) query.set("boardStage", mobileStage);
    return { backTo: "/content" + (query.size ? "?" + query : ""), backLabel: "Back to " + view };
  }

  function openPost(id: string) {
    const state = { ...returnState(), returnViaHistory: true };
    navigate("/content/" + encodeURIComponent(id), { state });
  }

  if (legacyId && /^[a-z0-9]+$/i.test(legacyId)) {
    return <Navigate to={"/content/" + encodeURIComponent(legacyId)} state={returnState()} replace />;
  }

  const mobileSelect = "block min-h-10 w-full min-w-0 rounded-md border border-neutral-300 bg-surface px-2.5 py-1.5 text-base font-normal focus:border-brand-500 focus:outline-none";

  return (
    <div className="min-w-0">
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-xl font-semibold">Content</h1>
          <Link to="/archive?tab=posts" className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 text-xs font-medium hover:bg-neutral-100"><Archive aria-hidden="true" className="size-3.5" /> Archive</Link>
        </div>
        <div role="group" aria-label="Content view" className="grid grid-cols-3 gap-1 rounded-lg border border-neutral-200 bg-surface p-0.5">
          {VIEWS.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={view === id} onClick={() => switchView(id)}
            className={"inline-flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-md px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 " + (view === id ? "bg-brand-500 text-white" : "text-neutral-600 hover:bg-neutral-100")}>
            <Icon aria-hidden="true" className="size-3.5 shrink-0" /> {label}
          </button>)}
        </div>

        <div className="rounded-xl border border-neutral-200 bg-surface">
          <div className="flex min-w-0 items-center gap-2 px-3 py-1.5">
            <button ref={filtersTrigger} type="button" aria-expanded={mobileFiltersOpen} aria-controls="mobile-content-filters" onClick={() => setMobileFiltersOpen((open) => !open)} className="inline-flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-md text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-500">
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-neutral-600" />
              <span>Filters</span>
              {filterBadges.length > 0 && <span aria-label={filterBadges.length + " active filters"} className="rounded-full bg-brand-100 px-1.5 py-0.5 text-[11px] text-brand-800">{filterBadges.length}</span>}
              <ChevronDown aria-hidden="true" className={"size-4 shrink-0 text-neutral-500 " + (mobileFiltersOpen ? "rotate-180" : "")} />
            </button>
            <span aria-live="polite" className="shrink-0 text-xs text-neutral-600">{loading ? "Loading…" : filtered.length + (filtered.length === 1 ? " post" : " posts")}</span>
          </div>
          {!mobileFiltersOpen && filterBadges.length > 0 && <div className="flex min-w-0 flex-wrap items-center gap-1 px-3 pb-2">
            {filterBadges.map((badge, index) => <span key={index} className="max-w-full truncate rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700">{badge}</span>)}
            <button type="button" onClick={resetMobileFilters} aria-label="Clear content filters" className="ml-auto px-1 py-1 text-xs font-semibold text-brand-700 underline">Reset</button>
          </div>}
          <div id="mobile-content-filters" hidden={!mobileFiltersOpen}>
            {mobileFiltersOpen && <div className="grid grid-cols-2 gap-2 border-t border-neutral-200 p-3">
              <label className="col-span-2 min-w-0 text-xs font-medium">Cycle
                <select className={mobileSelect} value={scope?.id ?? "current"} onChange={(event) => switchScope(event.currentTarget.value)}>
                  {scopes.filter((entry) => !entry.group && entry.id !== "all").map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  {scopes.some((entry) => entry.group === "Past cycles") && <optgroup label="Past cycles">
                    {scopes.filter((entry) => entry.group === "Past cycles").map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                  </optgroup>}
                  <option value="all">All time</option>
                </select>
              </label>
              <label className="col-span-2 min-w-0 text-xs font-medium">Client
                <select className={mobileSelect} value={clientFilter} onChange={(event) => updateFilter("client", event.currentTarget.value, setClientFilter)}>
                  <option value="">All clients</option>
                  {clients.map((entry) => <option key={entry.id} value={entry.id}>{entry.brand_name}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-xs font-medium">Assignee
                <select className={mobileSelect} value={assigneeFilter} onChange={(event) => updateFilter("assignee", event.currentTarget.value, setAssigneeFilter)}>
                  <option value="">All assignees</option>
                  {users.map((entry) => <option key={entry.id} value={entry.id}>{entry.full_name}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-xs font-medium">Post type
                <select className={mobileSelect} value={typeFilter} onChange={(event) => updateFilter("postType", event.currentTarget.value, setTypeFilter)}>
                  <option value="">All post types</option>
                  {postTypes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </label>
              <div className="col-span-2 mt-1 flex flex-wrap justify-between gap-2">
                <button type="button" disabled={!filterBadges.length} onClick={resetMobileFilters} className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-semibold disabled:opacity-50">Reset filters</button>
                <button type="button" onClick={() => { setMobileFiltersOpen(false); requestAnimationFrame(() => filtersTrigger.current?.focus({ preventScroll: true })); }} className="rounded-md bg-brand-600 px-3 py-2 text-xs font-semibold text-white">Done</button>
              </div>
            </div>}
          </div>
        </div>
        {flash && <p role="status" className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">{flash}</p>}
      </div>

      <div className="hidden flex-wrap items-center justify-between gap-3 md:flex">
        <h1 className="font-display text-xl font-semibold">Content</h1>
        <div className="flex flex-wrap items-center gap-2">
        <Link to="/archive?tab=posts" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100"><Archive className="size-4" /> Archive</Link>
        <div className="flex rounded-lg border border-neutral-200 bg-surface p-0.5">
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => switchView(id)}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                view === id ? "bg-brand-500 text-white" : "text-neutral-600 hover:bg-neutral-100"
              }`}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        </div>
      </div>

      <div className="mt-3 hidden flex-wrap items-center gap-2 md:flex">
        <select
          value={scope?.id ?? "current"}
          onChange={(e) => switchScope(e.target.value)}
          title="Which cycle you're looking at"
          className={`${selectCls} font-medium ${isHistory ? "border-amber-300 bg-amber-50 text-amber-900" : ""}`}
        >
          {scopes
            .filter((s) => !s.group && s.id !== "all")
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          {scopes.some((s) => s.group === "Past cycles") && (
            <optgroup label="Past cycles">
              {scopes
                .filter((s) => s.group === "Past cycles")
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
            </optgroup>
          )}
          <option value="all">All time</option>
        </select>
        <select value={clientFilter} onChange={(e) => updateFilter("client", e.target.value, setClientFilter)} className={selectCls}>
          <option value="">All clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.brand_name}
            </option>
          ))}
        </select>
        <select value={assigneeFilter} onChange={(e) => updateFilter("assignee", e.target.value, setAssigneeFilter)} className={selectCls}>
          <option value="">All assignees</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
        <select value={typeFilter} onChange={(e) => updateFilter("postType", e.target.value, setTypeFilter)} className={selectCls}>
          <option value="">All post types</option>
          {postTypes.map((pt) => (
            <option key={pt.id} value={pt.id}>
              {pt.name}
            </option>
          ))}
        </select>
        <span className="text-xs text-neutral-400">
          {filtered.length} item{filtered.length === 1 ? "" : "s"}
        </span>
        {flash && <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">{flash}</span>}
      </div>

      {/* Every client runs its own window, so show where each one stands
          rather than pretending there's a single shared cycle. */}
      {!isHistory && scope && scope.id !== "all" && (
        <>
          <details className="mt-2.5 rounded-xl border border-neutral-200 bg-surface px-3 py-2 md:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand-500">
              <span className="min-w-0 flex-1 truncate">Cycle overview</span>
              <span className="shrink-0 font-medium text-neutral-600">{scope.cycles.length ? mobileCycleSummary.published + "/" + mobileCycleSummary.planned + " published" : "No active cycles"}</span>
              <ChevronDown className="size-3.5 shrink-0 text-neutral-500" aria-hidden="true" />
            </summary>
            {scope.cycles.length ? <CycleSummaryBar mobile cycles={scope.cycles} items={items} clients={clients} selectedClient={clientFilter} onPickClient={(value) => updateFilter("client", value, setClientFilter)} /> :
              <p className="mt-2 text-xs text-neutral-600">Pick a different cycle in Filters to see its progress.</p>}
          </details>
          <div className="hidden md:block">
        <CycleSummaryBar
          cycles={scope.cycles}
          items={items}
          clients={clients}
          selectedClient={clientFilter}
          onPickClient={(value) => updateFilter("client", value, setClientFilter)}
        />
          </div>
        </>
      )}

      {/* Looking at a finished cycle is a different job from working the live
          one — say so plainly, and lead with what actually shipped. */}
      {isHistory && scope && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
          <span className="flex items-center gap-1.5 font-semibold text-amber-900">
            <History className="size-4" /> {scope.label}
          </span>
          {/* date-to-date cycles are already labelled with their range */}
          {historyWindow && !scope.label.includes(fmtDay(historyWindow.start)) && (
            <span className="text-xs text-amber-700">
              {fmtDay(historyWindow.start)} – {fmtDay(historyWindow.end)}
            </span>
          )}
          <span className="text-xs text-amber-800">
            <strong>{publishedCount}</strong> published of {filtered.length} planned
          </span>
          <button
            onClick={() => switchScope("current")}
            className="ml-auto rounded-md border border-amber-300 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
          >
            Back to current cycle
          </button>
        </div>
      )}

      <div className="mt-4">
        {view === "board" && (
          <ContentBoard items={filtered} onItemClick={openPost} onChanged={load} onFlash={showFlash} loading={loading} mobileStage={mobileStage} onMobileStage={pickMobileStage} onResetMobile={filterBadges.length ? resetMobileFilters : undefined} />
        )}
        {view === "calendar" && (
          <ContentCalendar
            items={filtered}
            onItemClick={openPost}
            onChanged={load}
            onFlash={showFlash}
            focusMonth={historyWindow?.start ?? null}
          />
        )}
        {view === "list" && <ContentList items={filtered} onItemClick={openPost} />}
      </div>

    </div>
  );
}
