import type { ContentItemRecord } from "./types";

export type WorkQueue = "unassigned" | "production" | "review";

export function classifyContentWork(
  item: Pick<ContentItemRecord, "stage" | "assignee" | "due_date" | "publish_date">,
  hasActiveOwner: boolean,
  today: string,
): { queue: WorkQueue; actionDate: string; late: boolean } | null {
  if (item.stage === "ready" || item.stage === "scheduled" || item.stage === "published") return null;

  const queue = item.stage === "copy_review" || item.stage === "final_review"
    ? "review" : item.assignee && hasActiveOwner ? "production" : "unassigned";
  // Keep a missed publish date visible even if someone has moved the internal due date.
  const actionDate = [item.due_date, item.publish_date].filter(Boolean).map((d) => d.slice(0, 10)).sort()[0] ?? "";
  return { queue, actionDate, late: actionDate !== "" && actionDate < today };
}
