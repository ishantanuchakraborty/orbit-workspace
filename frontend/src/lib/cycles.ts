import { addDays, differenceInCalendarDays, format, lastDayOfMonth, startOfMonth } from "date-fns";
import { apiUrl, pb } from "./pb";
import { dateToPb, fmtDay, pbToDate, todayLocal } from "./dates";
import type {
  ClientRecord,
  ContentItemRecord,
  CycleRecord,
  CycleType,
  DeliverableRecord,
} from "./types";

export interface CycleWindow {
  start: Date;
  end: Date; // inclusive display end; distribution treats [start, end) — see spanDays
  label: string;
}

// day-of-month clamped to the month's length (anchor 31 → Feb 28/29)
function clamped(year: number, monthIndex: number, day: number): Date {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(day, last));
}

/**
 * The cycle window containing `ref` for a client's cycle type.
 * - calendar_monthly: 1st → last day of ref's month
 * - date_to_date: most recent anchor-day occurrence → same day next month
 * - rolling_30: ref → ref+30
 */
export function currentWindow(cycleType: CycleType, anchorDay: number | undefined, ref = todayLocal()): CycleWindow | null {
  switch (cycleType) {
    case "calendar_monthly": {
      const start = startOfMonth(ref);
      const end = lastDayOfMonth(ref);
      return { start, end, label: format(start, "MMMM yyyy") };
    }
    case "date_to_date": {
      const anchor = anchorDay || 1;
      let start = clamped(ref.getFullYear(), ref.getMonth(), anchor);
      if (start > ref) start = clamped(ref.getFullYear(), ref.getMonth() - 1, anchor);
      const end = clamped(start.getFullYear(), start.getMonth() + 1, anchor);
      return { start, end, label: `${format(start, "MMM d")} – ${format(end, "MMM d")}` };
    }
    case "rolling_30": {
      const end = addDays(ref, 30);
      return { start: ref, end, label: `${format(ref, "MMM d")} – ${format(end, "MMM d")}` };
    }
    default:
      return null; // project_based clients have no cycles
  }
}

/** The window immediately after an existing cycle. */
export function nextWindow(cycleType: CycleType, anchorDay: number | undefined, prev: CycleRecord): CycleWindow | null {
  const prevEnd = pbToDate(prev.end_date);
  const ref = cycleType === "calendar_monthly" ? addDays(prevEnd, 1) : prevEnd;
  return currentWindow(cycleType, anchorDay, ref);
}

/** Number of distributable days in a window (end is exclusive for spacing). */
function spanDays(w: CycleWindow): number {
  const diff = differenceInCalendarDays(w.end, w.start);
  // calendar_monthly stores an inclusive end (last day of month) → +1
  return Math.max(1, diff + (w.end.getDate() !== w.start.getDate() ? 1 : 0));
}

/**
 * Round-robin interleave of post types so no type bunches at the front:
 * {Reel:6, Static:5, Motion:3} → R S M R S M R S M R S R S R
 */
export function interleaveTypes(counts: { postTypeId: string; quantity: number }[]): string[] {
  const remaining = counts.filter((c) => c.quantity > 0).map((c) => ({ ...c }));
  const total = remaining.reduce((sum, c) => sum + c.quantity, 0);
  const out: string[] = [];
  while (out.length < total) {
    for (const r of remaining) {
      if (r.quantity > 0) {
        out.push(r.postTypeId);
        r.quantity--;
      }
    }
  }
  return out;
}

/**
 * Evenly spaced publish dates: slot i lands on floor(i * days / total).
 * Naive on purpose (v1 ignores weekends/best-days) — simple and predictable.
 */
export function distributeDates(window: CycleWindow, total: number): Date[] {
  const days = spanDays(window);
  return Array.from({ length: total }, (_, i) => addDays(window.start, Math.floor((i * days) / total)));
}

export interface GeneratedSlot {
  post_type: string;
  publish_date: Date;
}

export function buildSlots(window: CycleWindow, deliverables: { postTypeId: string; quantity: number }[]): GeneratedSlot[] {
  const types = interleaveTypes(deliverables);
  const dates = distributeDates(window, types.length);
  return types.map((post_type, i) => ({ post_type, publish_date: dates[i] }));
}

/**
 * Creates the cycle record plus all its content slots in one atomic batch.
 * Slots arrive as `concept` stage with publish_date + post_type set and
 * everything else blank, ready to fill. A suggestion, not a lock.
 */
export async function generateCycle(
  client: ClientRecord,
  deliverables: DeliverableRecord[],
  window: CycleWindow,
): Promise<CycleRecord> {
  const today = todayLocal();
  const quota = deliverables.reduce((sum, d) => sum + d.quantity, 0);

  // Supply the id up front so the cycle and its slots commit in the same
  // batch. If any slot fails, there is no empty cycle left behind.
  const cycleId = crypto.randomUUID().replaceAll("-", "").slice(0, 15);
  const batch = pb.createBatch();
  batch.collection("cycles").create({
    id: cycleId,
    client: client.id,
    start_date: dateToPb(window.start),
    end_date: dateToPb(window.end),
    label: window.label,
    status: window.start > today ? "upcoming" : "active",
    quota_total: quota,
  });
  const slots = buildSlots(window, deliverables.map((d) => ({ postTypeId: d.post_type, quantity: d.quantity })));
  for (const slot of slots) {
    batch.collection("content_items").create({
      client: client.id,
      cycle: cycleId,
      post_type: slot.post_type,
      stage: "concept",
      publish_date: dateToPb(slot.publish_date),
      is_extra: false,
    });
  }
  await batch.send();
  return pb.collection("cycles").getOne<CycleRecord>(cycleId);
}

export async function repairCurrentCycle(clientId: string) {
  const r = await fetch(apiUrl(`/api/orbit/clients/${encodeURIComponent(clientId)}/repair-cycle`), {
    method: "POST", headers: { Authorization: pb.authStore.token },
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.message || "Could not repair this client’s current cycle.");
  return data as { id: string; label: string; added: number; changed: number; planned: number };
}

/**
 * "Redistribute": re-runs even spacing over items that aren't locked in yet
 * (anything not `scheduled`/`published`), across the remaining days of the
 * cycle (from today if the cycle already started).
 */
export async function redistributeCycle(cycle: CycleRecord, items: ContentItemRecord[]): Promise<number> {
  const movable = items
    .filter((i) => i.stage !== "scheduled" && i.stage !== "published")
    .sort((a, b) => (a.publish_date || "").localeCompare(b.publish_date || ""));
  if (movable.length === 0) return 0;

  const today = todayLocal();
  const start = pbToDate(cycle.start_date) > today ? pbToDate(cycle.start_date) : today;
  const window: CycleWindow = { start, end: pbToDate(cycle.end_date), label: cycle.label };
  const dates = distributeDates(window, movable.length);

  const batch = pb.createBatch();
  movable.forEach((item, i) => {
    batch.collection("content_items").update(item.id, { publish_date: dateToPb(dates[i]) });
  });
  await batch.send();
  return movable.length;
}

export function windowLabel(w: CycleWindow): string {
  return w.label || `${fmtDay(w.start)} – ${fmtDay(w.end)}`;
}

/* ------------------------------------------------------- moving work along */

/**
 * A post that isn't ready when its cycle ends has nowhere to go: the nightly
 * job closes the cycle around it and it drops out of "Current cycle" for good.
 * These move it — forward into the cycle that's running now, or anywhere else
 * the client has.
 */

/** Work that hasn't gone out and isn't already queued to. */
export const isCarryable = (i: ContentItemRecord) => i.stage !== "published" && i.stage !== "scheduled";

/**
 * Where a post should publish once it lands in another cycle, or null to leave
 * the date alone.
 *
 * A slot carried out of July into August keeps its July date otherwise — it
 * reads as permanently overdue and draws on the wrong calendar square. A date
 * already inside the target window is left exactly where someone put it.
 */
export function reslotDate(current: string | undefined, target: CycleRecord, ref = todayLocal()): Date | null {
  const start = pbToDate(target.start_date);
  const end = pbToDate(target.end_date);
  if (current) {
    const d = pbToDate(current);
    if (d >= start && d <= end) return null;
  }
  // never backdate into a cycle that's already running, and never past its end
  const floor = start > ref ? start : ref;
  return floor > end ? end : floor;
}

/**
 * The cycle unfinished work should move into. A closed cycle hands to whatever
 * is running now; a running one hands to the next one planned. Deliberately not
 * "the next cycle by date" — carrying June's leftovers into July when it's
 * September helps nobody.
 */
export function carryForwardTarget(cycles: CycleRecord[], from: CycleRecord): CycleRecord | null {
  const later = cycles
    .filter((c) => c.id !== from.id && c.start_date > from.start_date)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  if (from.status === "closed") {
    return later.find((c) => c.status === "active") ?? later.find((c) => c.status === "upcoming") ?? null;
  }
  return later.find((c) => c.status === "upcoming") ?? null;
}

export interface MoveResult {
  moved: number;
  extras: number;
}

/**
 * Move posts into a cycle, in one batch.
 *
 * Anything past the target's quota snapshot is flagged EXTRA rather than
 * refused. The quota is a commercial fact worth seeing, not a rule to enforce —
 * squaring it up (usually by deleting an empty slot the client was never going
 * to get) is a decision for a person, and blocking the move would just mean the
 * post stays lost in a closed cycle.
 */
export async function moveItemsToCycle(
  items: ContentItemRecord[],
  target: CycleRecord,
  existingCount: number,
): Promise<MoveResult> {
  if (items.length === 0) return { moved: 0, extras: 0 };

  const batch = pb.createBatch();
  let extras = 0;
  items.forEach((item, i) => {
    const overQuota = target.quota_total > 0 && existingCount + i + 1 > target.quota_total;
    if (overQuota) extras++;
    const payload: Record<string, unknown> = { cycle: target.id, is_extra: overQuota };
    const when = reslotDate(item.publish_date, target);
    if (when) payload.publish_date = dateToPb(when);
    batch.collection("content_items").update(item.id, payload);
  });
  await batch.send();
  return { moved: items.length, extras };
}

/** How many posts a cycle already holds — for the quota maths before a move. */
export async function countInCycle(cycleId: string): Promise<number> {
  const page = await pb.collection("content_items").getList(1, 1, { filter: `cycle = "${cycleId}"` });
  return page.totalItems;
}

/* ------------------------------------------------------------ cycle scope */

/**
 * Which slice of time the Content screen is showing. Without this the board
 * mixes last quarter's published posts into this month's work — the pipeline
 * is a rolling thing, so the default has to be "the cycle we're in now" and
 * everything older has to be somewhere you go on purpose.
 */
export interface DateRange {
  start: Date;
  end: Date;
}

export interface CycleScope {
  id: string; // "current" | "upcoming" | "all" | a cycle id
  label: string;
  group?: string; // <optgroup> heading
  cycleIds: Set<string>;
  /**
   * Ad-hoc items carry no cycle, so they're placed by publish date. Clients
   * don't share a calendar — one runs 13th-to-13th, another rolling 30, another
   * the calendar month — so each client is matched against *its own* window.
   * A single union window across all of them would be weeks too wide.
   */
  windowByClient: Map<string, DateRange>;
  /** For clients with no cycle of this status (and project-based clients). */
  fallbackWindow: DateRange | null; // null = unbounded
  /** The cycles this scope covers, for the summary bar. */
  cycles: CycleRecord[];
}

const rangeOf = (c: CycleRecord): DateRange => ({
  start: pbToDate(c.start_date),
  end: pbToDate(c.end_date),
});

function span(cycles: CycleRecord[]): DateRange | null {
  if (cycles.length === 0) return null;
  const starts = cycles.map((c) => pbToDate(c.start_date).getTime());
  const ends = cycles.map((c) => pbToDate(c.end_date).getTime());
  return { start: new Date(Math.min(...starts)), end: new Date(Math.max(...ends)) };
}

/** Latest window per client — a client should only ever have one cycle open,
 *  but be defensive and take the most recent if the data says otherwise. */
function byClient(cycles: CycleRecord[]): Map<string, DateRange> {
  const map = new Map<string, DateRange>();
  for (const c of [...cycles].sort((a, b) => a.end_date.localeCompare(b.end_date))) {
    map.set(c.client, rangeOf(c));
  }
  return map;
}

/** Builds the scope list from the cycles the user can see, newest history first. */
export function buildScopes(cycles: CycleRecord[], clientName?: (id: string) => string): CycleScope[] {
  const byStatus = (s: CycleRecord["status"]) => cycles.filter((c) => c.status === s);
  const active = byStatus("active");
  const upcoming = byStatus("upcoming");
  const closed = byStatus("closed").sort((a, b) => b.end_date.localeCompare(a.end_date));

  const ids = (list: CycleRecord[]) => new Set(list.map((c) => c.id));

  const scopes: CycleScope[] = [
    {
      id: "current",
      label: active.length ? "Current cycle" : "Current cycle (none open)",
      cycleIds: ids(active),
      windowByClient: byClient(active),
      // no open cycle → this month, so ad-hoc work still has somewhere to land
      fallbackWindow: currentWindow("calendar_monthly", undefined),
      cycles: active,
    },
  ];

  if (upcoming.length)
    scopes.push({
      id: "upcoming",
      label: "Next cycle",
      cycleIds: ids(upcoming),
      windowByClient: byClient(upcoming),
      fallbackWindow: span(upcoming),
      cycles: upcoming,
    });

  for (const c of closed)
    scopes.push({
      id: c.id,
      label: clientName ? `${clientName(c.client)} · ${c.label}` : c.label,
      group: "Past cycles",
      cycleIds: new Set([c.id]),
      windowByClient: byClient([c]),
      // a single client's cycle: other clients' ad-hoc work isn't part of it
      fallbackWindow: null,
      cycles: [c],
    });

  scopes.push({
    id: "all",
    label: "All time",
    cycleIds: new Set(),
    windowByClient: new Map(),
    fallbackWindow: null,
    cycles: [],
  });
  return scopes;
}

/** An item is in scope if it belongs to one of the cycles, or — for ad-hoc
 *  work with no cycle — if its publish date falls inside its own client's window. */
export function inScope(item: ContentItemRecord, scope: CycleScope): boolean {
  if (scope.id === "all") return true;
  if (item.cycle) return scope.cycleIds.has(item.cycle);
  const window = scope.windowByClient.get(item.client) ?? scope.fallbackWindow;
  if (!window || !item.publish_date) return false;
  const d = pbToDate(item.publish_date);
  return d >= window.start && d <= window.end;
}

/** The date range a scope covers overall — only meaningful when it's a single
 *  cycle, which is exactly when the UI wants it (the history banner). */
export function scopeWindow(scope: CycleScope): DateRange | null {
  return span(scope.cycles) ?? scope.fallbackWindow;
}

/** Where a client stands in its own cycle, for the summary bar. */
export interface CycleProgress {
  cycle: CycleRecord;
  window: DateRange;
  totalDays: number;
  dayOf: number; // 1-based, clamped into the window
  daysLeft: number;
  published: number;
  planned: number;
}

export function cycleProgress(cycle: CycleRecord, items: ContentItemRecord[], ref = todayLocal()): CycleProgress {
  const window = rangeOf(cycle);
  const totalDays = Math.max(1, differenceInCalendarDays(window.end, window.start) + 1);
  const elapsed = differenceInCalendarDays(ref, window.start) + 1;
  const mine = items.filter((i) => i.cycle === cycle.id);
  return {
    cycle,
    window,
    totalDays,
    dayOf: Math.min(Math.max(elapsed, 0), totalDays),
    daysLeft: Math.max(0, differenceInCalendarDays(window.end, ref)),
    published: mine.filter((i) => i.stage === "published").length,
    planned: mine.length || cycle.quota_total,
  };
}
