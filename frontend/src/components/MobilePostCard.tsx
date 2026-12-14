import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { fmtDay } from "../lib/dates";
import { STAGE_CHIP } from "../lib/stages";
import { STAGE_LABELS, type ContentItemRecord } from "../lib/types";

export function mobilePostTitle(item: ContentItemRecord) {
  return item.post_concept?.trim() || item.heading?.trim() || item.expand?.post_type?.name || "Untitled post";
}

export default function MobilePostCard({
  item, onOpen, children, showStage = true, late = false,
}: {
  item: ContentItemRecord;
  onOpen: () => void;
  children?: ReactNode;
  showStage?: boolean;
  late?: boolean;
}) {
  return (
    <article className="min-w-0 rounded-xl border border-neutral-200 bg-surface">
      <button type="button" onClick={onOpen} className="flex min-h-16 w-full items-start gap-2 rounded-xl p-3 text-left hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-brand-500">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-600">
            <span className="max-w-full truncate font-medium">{item.expand?.client?.brand_name || "Client"}</span>
            {item.expand?.post_type?.name && <span className="max-w-full truncate">{item.expand.post_type.name}</span>}
            {item.is_extra && <span className="rounded-full bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-700">Extra</span>}
          </span>
          <span className="mt-1 block wrap-anywhere text-sm font-semibold leading-snug">{mobilePostTitle(item)}</span>
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600">
            {showStage && <span className={"rounded-full px-2 py-0.5 font-medium " + STAGE_CHIP[item.stage]}>{STAGE_LABELS[item.stage]}</span>}
            <span className="max-w-full truncate">{item.expand?.assignee?.full_name || "Unassigned"}</span>
            {item.due_date && <span>Due {fmtDay(item.due_date)}</span>}
            <span className={late ? "font-semibold text-danger" : ""}>{item.publish_date ? "Publish " + fmtDay(item.publish_date) : "Unscheduled"}{late ? " · not ready" : ""}</span>
          </span>
        </span>
        <ChevronRight className="mt-1 size-4 shrink-0 text-neutral-500" aria-hidden="true" />
      </button>
      {children && <div className="border-t border-neutral-200 px-3 py-2">{children}</div>}
    </article>
  );
}
