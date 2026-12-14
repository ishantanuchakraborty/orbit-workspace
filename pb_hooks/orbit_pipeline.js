// Keep these transitions in step with frontend/src/lib/stages.ts.
const ORDER = ["concept", "copywriting", "copy_review", "design", "final_review", "ready", "scheduled", "published"];
const REVIEWERS = ["admin", "manager", "smm"];
function checkMove(actor, before, after, assignee) {
  if (before === after) return;
  const roles = actor ? actor.getStringSlice("roles") : [];
  const reviewer = REVIEWERS.some((role) => roles.includes(role));
  const current = ORDER.indexOf(before);
  const next = ORDER.indexOf(after);
  if (reviewer) return; // Reviewers may override the suggested sequence.
  if (current < 0 || next < 0 || next > current + 1) {
    throw new BadRequestError("Move through the pipeline one step at a time. Both approvals are required.");
  }
  if (before === "copy_review" && after === "design" || before === "final_review" && after === "ready" ||
      after === "scheduled" || after === "published") {
    throw new ForbiddenError("A reviewer must approve, schedule, or mark this post published.");
  }
  const assigned = actor && actor.id === assignee;
  const copy = roles.includes("copywriter") && ([[0, 1], [1, 2], [2, 1]].some((m) => m[0] === current && m[1] === next));
  const design = (roles.includes("designer") || roles.includes("editor")) && ([[3, 4], [4, 3]].some((m) => m[0] === current && m[1] === next));
  if (!(assigned && next === current + 1) && !copy && !design) {
    throw new ForbiddenError("You don't have permission for that pipeline handoff.");
  }
}
module.exports = { checkMove };
