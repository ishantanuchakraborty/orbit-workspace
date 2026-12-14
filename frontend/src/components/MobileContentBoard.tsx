import { useMemo } from "react";
import { useAuth } from "../lib/auth";
import { allowedMoves, stageAction } from "../lib/stages";
import { STAGE_LABELS, STAGE_ORDER, type ContentItemRecord, type Stage } from "../lib/types";
import MobilePostCard, { mobilePostTitle } from "./MobilePostCard";

interface Props {
  items: ContentItemRecord[];
  selection: Stage | "";
  onSelect: (stage: Stage) => void;
  onOpen: (id: string) => void;
  onMove: (item: ContentItemRecord, stage: Stage) => void;
  pending: boolean;
  loading?: boolean;
  onReset?: () => void;
}

export default function MobileContentBoard({ items, selection, onSelect, onOpen, onMove, pending, loading, onReset }: Props) {
  const { user } = useAuth();
  const byStage = useMemo(() => {
    const result = new Map<Stage, ContentItemRecord[]>();
    for (const item of items) {
      const existing = result.get(item.stage);
      if (existing) existing.push(item);
      else result.set(item.stage, [item]);
    }
    return result;
  }, [items]);
  const populated = STAGE_ORDER.filter((stage) => byStage.has(stage));
  const current = selection || populated[0] || STAGE_ORDER[0];
  const cards = byStage.get(current) || [];
  const alt = populated[0];

  return (
    <section aria-label="Mobile content board" className="space-y-2.5">
      <label className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-surface px-3 py-2 text-sm font-semibold">
        <span className="shrink-0">Stage</span>
        <select aria-label="Board stage" value={current} onChange={(event) => onSelect(event.currentTarget.value as Stage)} className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-surface px-2 py-1.5 text-base font-normal focus:border-brand-500">
          {STAGE_ORDER.map((stage) => <option key={stage} value={stage}>{STAGE_LABELS[stage]} ({byStage.get(stage)?.length || 0})</option>)}
        </select>
      </label>
      {loading ? <p role="status" className="rounded-xl border border-neutral-200 bg-surface px-4 py-5 text-sm text-neutral-600">Loading posts…</p> : cards.length > 0 ? (
        <div className="space-y-2">
          {cards.map((item) => {
            const moves = allowedMoves(user, item.stage, item.assignee === user?.id);
            const title = mobilePostTitle(item);
            return <MobilePostCard key={item.id} item={item} onOpen={() => onOpen(item.id)} showStage={false}>
              {moves.length > 0 && <select value="" aria-label={"Move " + title + " to another stage"} disabled={pending} onChange={(event) => {
                const target = event.currentTarget.value as Stage;
                if (moves.includes(target)) onMove(item, target);
              }} className="min-h-9 w-full min-w-0 rounded-md border border-neutral-300 bg-surface px-2 py-1 text-base focus:border-brand-500 disabled:opacity-50">
                <option value="">{pending ? "Moving…" : "Move stage…"}</option>
                {moves.map((target) => <option key={target} value={target}>{stageAction(item.stage, target)} · {STAGE_LABELS[target]}</option>)}
              </select>}
            </MobilePostCard>;
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-4">
          <p className="text-sm font-medium">{items.length ? "No posts in " + STAGE_LABELS[current] : "No posts match these filters"}</p>
          {alt && alt !== current && <button type="button" onClick={() => onSelect(alt)} className="mt-2 rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm font-medium text-brand-700">Go to {STAGE_LABELS[alt]}</button>}
          {!items.length && onReset && <button type="button" onClick={onReset} className="mt-2 rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm font-medium text-brand-700">Reset filters</button>}
          {!items.length && !onReset && <p className="mt-1 text-xs text-neutral-600">Try another cycle in Filters.</p>}
        </div>
      )}
    </section>
  );
}
