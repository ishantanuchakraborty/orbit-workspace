import { useMemo } from "react";
import { CalendarRange } from "lucide-react";
import { cycleProgress } from "../lib/cycles";
import { fmtDay } from "../lib/dates";
import { CYCLE_TYPE_LABELS, type ClientRecord, type ContentItemRecord, type CycleRecord } from "../lib/types";

interface Props {
  cycles: CycleRecord[];
  items: ContentItemRecord[];
  clients: ClientRecord[];
  selectedClient: string;
  onPickClient: (id: string) => void;
  mobile?: boolean;
}

/**
 * One card per client currently in a cycle.
 *
 * Clients don't share a calendar — one runs 13th-to-13th, another rolling 30,
 * another the calendar month — so "the current cycle" is a different window for
 * each of them. Without this you can see the posts but not whose cycle they
 * belong to or how far through it that client is.
 *
 * Cards are ordered by days remaining, so whoever is closest to their deadline
 * reads first.
 */
export default function CycleSummaryBar({ cycles, items, clients, selectedClient, onPickClient, mobile = false }: Props) {
  const cards = useMemo(
    () =>
      cycles
        .map((c) => ({
          ...cycleProgress(c, items),
          client: clients.find((x) => x.id === c.client),
        }))
        .sort((a, b) => a.daysLeft - b.daysLeft),
    [cycles, items, clients],
  );

  if (cards.length === 0) return null;

  return (
    <div className={mobile ? "mt-2 space-y-2" : "mt-3 flex gap-2 overflow-x-auto pb-1"}>
      {cards.map((c) => {
        const selected = selectedClient === c.cycle.client;
        const pct = Math.round((c.dayOf / c.totalDays) * 100);
        const behind = c.planned > 0 && c.published / c.planned < c.dayOf / c.totalDays - 0.2;
        return (
          <button
            key={c.cycle.id}
            onClick={() => onPickClient(selected ? "" : c.cycle.client)}
            title={selected ? "Show all clients" : `Show only ${c.client?.brand_name}`}
            aria-pressed={mobile ? selected : undefined}
            className={`${mobile ? "w-full min-w-0" : "w-52 shrink-0"} rounded-lg border p-2.5 text-left transition-colors ${
              selected
                ? "border-brand-400 bg-brand-50"
                : "border-neutral-200 bg-surface hover:border-brand-300"
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className={mobile ? "min-w-0 truncate text-sm font-semibold" : "truncate text-sm font-semibold"}>{c.client?.brand_name ?? "—"}</span>
              <span className={mobile ? "text-right text-[10px] font-medium uppercase tracking-wide text-neutral-400" : "shrink-0 text-[10px] font-medium uppercase tracking-wide text-neutral-400"}>
                {c.client?.cycle_type ? CYCLE_TYPE_LABELS[c.client.cycle_type] : ""}
              </span>
            </div>

            <div className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
              <CalendarRange className="size-3 shrink-0" />
              {fmtDay(c.window.start)} – {fmtDay(c.window.end)}
            </div>

            {/* elapsed days, so a 13–13 client and a monthly one read alike */}
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200">
              <div
                className={`h-full rounded-full ${behind ? "bg-amber-500" : "bg-brand-500"}`}
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span className={behind ? "font-semibold text-amber-700" : "text-neutral-500"}>
                {c.published}/{c.planned} published
              </span>
              <span className="text-neutral-400">
                {c.daysLeft === 0 ? "ends today" : `${c.daysLeft}d left`}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
