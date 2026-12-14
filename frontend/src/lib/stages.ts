import { hasRole } from "./auth";
import { STAGE_ORDER, type Stage, type UserRecord } from "./types";

export const STAGE_CHIP: Record<Stage, string> = {
  concept: "bg-neutral-100 text-neutral-600",
  copywriting: "bg-blue-100 text-blue-700",
  copy_review: "bg-violet-100 text-violet-700",
  design: "bg-amber-100 text-amber-700",
  final_review: "bg-violet-100 text-violet-700",
  ready: "bg-teal-100 text-teal-700",
  scheduled: "bg-sky-100 text-sky-700",
  published: "bg-green-100 text-green-700",
};

export const STAGE_GUIDE: Record<Stage, string> = {
  concept: "Define the idea, audience, and goal.",
  copywriting: "Write on-artwork text and the caption.",
  copy_review: "A reviewer approves the copy or sends it back.",
  design: "Create the artwork or edit the video, then attach the final files.",
  final_review: "An internal reviewer checks the finished creative. Client review is separate.",
  ready: "Marked ready to schedule in Orbit.",
  scheduled: "Set for publishing. Mark it published once it actually goes live.",
  published: "The post is live. Orbit does not publish it for you.",
};

export function stageAction(from: Stage, to: Stage): string {
  if (from === "copy_review" && to === "design") return "Approve copy";
  if (from === "final_review" && to === "ready") return "Approve internally";
  if (to === "copy_review") return "Submit for copy review";
  if (to === "final_review") return "Submit for final review";
  if (to === "scheduled") return "Mark scheduled";
  if (to === "published") return "Mark published";
  if (STAGE_ORDER.indexOf(to) < STAGE_ORDER.indexOf(from)) return "Return for changes";
  if (STAGE_ORDER.indexOf(to) > STAGE_ORDER.indexOf(from) + 1) return "Skip ahead";
  return "Advance";
}

export function allowedMoves(user: UserRecord | null, current: Stage, isAssignee = false): Stage[] {
  const index = STAGE_ORDER.indexOf(current);
  const next = STAGE_ORDER[index + 1];
  if (hasRole(user, "admin", "manager", "smm")) {
    return STAGE_ORDER.filter((stage) => stage !== current);
  }

  const moves = new Set<Stage>();
  if (isAssignee && next && !["copy_review", "final_review", "ready", "scheduled"].includes(current)) moves.add(next);
  if (hasRole(user, "copywriter")) {
    if (current === "concept") moves.add("copywriting");
    if (current === "copywriting") moves.add("copy_review");
    if (current === "copy_review") moves.add("copywriting");
  }
  if (hasRole(user, "designer", "editor")) {
    if (current === "design") moves.add("final_review");
    if (current === "final_review") moves.add("design");
  }
  return [...moves];
}

export function canMove(user: UserRecord | null, from: Stage, to: Stage, isAssignee = false): boolean {
  return from === to || allowedMoves(user, from, isAssignee).includes(to);
}
