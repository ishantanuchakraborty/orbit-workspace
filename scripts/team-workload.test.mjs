import assert from "node:assert/strict";
import test from "node:test";
import { classifyContentWork } from "../frontend/src/lib/team-workload.ts";

const today = "2026-12-10";
const slot = { stage: "concept", assignee: "", due_date: "", publish_date: "2026-12-09" };
const assigned = { ...slot, assignee: "editor", stage: "design" };

test("unassigned planning slots do not count as someone's production", () => {
  assert.deepEqual(classifyContentWork(slot, false, today), {
    queue: "unassigned", actionDate: "2026-12-09", late: true,
  });
});

test("only an active assignee counts toward production", () => {
  assert.equal(classifyContentWork(assigned, true, today).queue, "production");
  assert.equal(classifyContentWork(assigned, false, today).queue, "unassigned");
});

test("review gates stay out of the assignee's production totals", () => {
  for (const stage of ["copy_review", "final_review"]) {
    assert.equal(classifyContentWork({ ...assigned, stage }, true, today).queue, "review");
    assert.equal(classifyContentWork({ ...slot, stage }, false, today).queue, "review");
  }
});

test("a moved due date does not hide a missed publish date", () => {
  assert.deepEqual(classifyContentWork({ ...assigned, due_date: "2026-12-11 00:00:00.000Z" }, true, today), {
    queue: "production", actionDate: slot.publish_date, late: true,
  });
  assert.equal(classifyContentWork({ ...assigned, publish_date: today }, true, today).late, false);
  assert.equal(classifyContentWork({ ...assigned, publish_date: "" }, true, today).late, false);
});

test("ready, scheduled, and published posts are not blocking production", () => {
  for (const stage of ["ready", "scheduled", "published"]) {
    assert.equal(classifyContentWork({ ...assigned, stage }, true, today), null);
  }
});
