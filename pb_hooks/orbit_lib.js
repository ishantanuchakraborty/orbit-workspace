/// <reference path="../pb_data/types.d.ts" />
//
// Shared logic for Orbit's pb_hooks. Loaded with require() from orbit.pb.js.
// Every function takes `app` so it works from record hooks, crons and routes.
//
// WhatsApp goes through Wubble (one-directional). Config via env:
//   WUBBLE_WEBHOOK_URL  — the full send endpoint, e.g. https://<wubble-host>/api/v1/send
//                         if unset, WhatsApp sending is skipped (in-app still works)
//   WUBBLE_API_KEY      — the wacrm_… key, sent as "Authorization: Bearer <key>"
//   WUBBLE_MODE         — "template" (default) or "text"
//
// WHY TEMPLATES: WhatsApp only allows free-form ("session") text within 24h of
// the user last messaging the business number. Orbit's alerts are proactive and
// almost always land OUTSIDE that window, so free-form text would silently fail.
// Pre-approved templates with positional {{1}} placeholders are the only reliable
// path. The templates to register in Wubble/Meta are in docs/WUBBLE_TEMPLATES.md;
// their names are overridable via env (defaults below). "text" mode is only for
// pre-approval testing with someone who just messaged the number.
//
// Payload per Wubble's developer API (aquilyn.in blog, 8 Jun 2026):
//   text:     { phone, message_type: "text", content_text }
//   template: { phone, message_type: "template", template_name, template_params }
// Wubble auto-creates contacts for unknown numbers. A Wubble outage must
// NEVER block a write — every send is try/catch'd.

const TEMPLATES = {
  assigned: "WUBBLE_TMPL_ASSIGNED", // orbit_task_assigned — {{1}} what {{2}} client/project {{3}} stage {{4}} due
  digest: "WUBBLE_TMPL_DIGEST", // orbit_daily_digest — {{1}} heading {{2}} comma-separated work
  leave: "WUBBLE_TMPL_LEAVE", // orbit_leave_alert — {{1}} period {{2}} who is out
  leadFollowup: "WUBBLE_TMPL_LEAD_FOLLOWUP", // orbit_lead_followup — {{1}} lead {{2}} interest {{3}} stage {{4}} contact
  formSubmission: "WUBBLE_TMPL_FORM_SUBMISSION", // orbit_form_submission — {{1}} form {{2}} name {{3}} contact
  meeting: "WUBBLE_TMPL_MEETING", // orbit_meeting_alert — {{1}} heading {{2}} title {{3}} when {{4}} with {{5}} where
  docShared: "WUBBLE_TMPL_DOC_SHARED", // orbit_doc_shared — {{1}} who shared {{2}} document title
  activity: "WUBBLE_TMPL_ACTIVITY", // orbit_content_activity — {{1}} what changed {{2}} which post {{3}} who
};
const TEMPLATE_DEFAULTS = {
  assigned: "orbit_task_assigned",
  digest: "orbit_daily_digest",
  leave: "orbit_leave_alert",
  leadFollowup: "orbit_lead_followup",
  formSubmission: "orbit_form_submission",
  meeting: "orbit_meeting_alert",
  docShared: "orbit_doc_shared",
  activity: "orbit_content_activity",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Stage/status labels — mirror the frontend so WhatsApp reads like the UI.
const STAGE_LABELS = {
  concept: "Concept", copywriting: "Copywriting", copy_review: "Copy Review",
  design: "Design/Edit", final_review: "Final Review", ready: "Ready",
  scheduled: "Scheduled", published: "Published",
};
const TASK_STATUS_LABELS = {
  todo: "To do", in_progress: "In progress", review: "Review", done: "Done",
};
const LEAD_STAGE_LABELS = {
  new: "New", contacted: "Contacted", qualified: "Qualified",
  proposal: "Proposal", won: "Won", lost: "Lost",
};
const SERVICE_LABELS = {
  social_media: "Social Media Management", paid_ads: "Paid Ads", seo: "SEO",
  branding: "Branding & Design", video: "Video Production", website: "Website",
  web_app: "Web App", mobile_app: "Mobile App", wubble: "Wubble", other: "Other",
};

// ---------------------------------------------------------------- dates (IST)
// The team is IST-only; the VPS runs UTC. All "today" decisions use IST.
function istDateStr(offsetDays) {
  const d = new Date(Date.now() + 5.5 * 3600e3 + (offsetDays || 0) * 86400e3);
  return d.toISOString().slice(0, 10);
}

function dayBounds(dateStr) {
  return { from: `${dateStr} 00:00:00.000Z`, to: `${dateStr} 23:59:59.999Z` };
}

function fmtShort(pbDate) {
  const parts = pbDate.slice(0, 10).split("-");
  return `${Number(parts[2])} ${MONTHS[Number(parts[1]) - 1]}`;
}

function toPbDate(d) {
  return d.toISOString().slice(0, 10) + " 00:00:00.000Z";
}

// ------------------------------------------------------------------- delivery
// `timeout` is lowered by callers that fire on an ordinary save: $http.send is
// synchronous, so a slow Wubble would otherwise hold up the user's request by
// that many seconds per recipient.
function wubblePost(number, body, timeout) {
  const url = $os.getenv("WUBBLE_WEBHOOK_URL");
  if (!url || !number) return false;
  try {
    const headers = { "Content-Type": "application/json" };
    const key = $os.getenv("WUBBLE_API_KEY");
    if (key) headers["Authorization"] = "Bearer " + key;
    $http.send({ url: url, method: "POST", headers: headers, body: JSON.stringify(body), timeout: timeout || 8 });
    return true;
  } catch (err) {
    console.log("[orbit] wubble send failed:", err);
    return false;
  }
}

// WhatsApp params can't be empty or contain newlines/tabs — Meta rejects those.
function cleanParam(v) {
  const s = (v == null ? "" : String(v)).replace(/[\r\n\t]+/g, " ").trim();
  return s === "" ? "-" : s;
}

// Send a template (default) or fall back to free-form text (WUBBLE_MODE=text,
// pre-approval testing only). `textFallback` is the readable one-line version.
function sendWhatsApp(number, tmplKey, params, textFallback, timeout) {
  if (!number) return false;
  if (($os.getenv("WUBBLE_MODE") || "template") === "text") {
    return wubblePost(number, { phone: number, message_type: "text", content_text: textFallback }, timeout);
  }
  return wubblePost(
    number,
    {
      phone: number,
      message_type: "template",
      template_name: $os.getenv(TEMPLATES[tmplKey]) || TEMPLATE_DEFAULTS[tmplKey],
      template_params: (params || []).map(cleanParam),
    },
    timeout,
  );
}

function notify(app, userId, message, link) {
  const col = app.findCollectionByNameOrId("notifications");
  const rec = new Record(col);
  rec.set("user", userId);
  rec.set("message", message);
  rec.set("link", link || "");
  rec.set("read", false);
  app.save(rec);
}

// in-app notification (full readable text) + WhatsApp template; never throws.
// `wa` = { tmpl, params } for the WhatsApp side; the in-app `message` doubles
// as the text-mode fallback.
function deliver(app, userId, message, link, wa) {
  try {
    const user = app.findRecordById("users", userId);
    if (!user.getBool("active")) return;
    notify(app, userId, message, link);
    if (wa) sendWhatsApp(user.getString("whatsapp_number"), wa.tmpl, wa.params, message, wa.timeout);
  } catch (err) {
    console.log("[orbit] deliver failed for", userId, err);
  }
}

function isOnLeave(app, userId, dateStr) {
  const b = dayBounds(dateStr);
  try {
    app.findFirstRecordByFilter(
      "time_off",
      `user = "${userId}" && start_date <= "${b.to}" && end_date >= "${b.from}"`,
    );
    return true;
  } catch (_) {
    return false;
  }
}

function managersAndAdmins(app) {
  return app.findRecordsByFilter(
    "users",
    'active = true && (roles ~ "admin" || roles ~ "manager")',
    "",
    100,
    0,
  );
}

// ------------------------------------------------------- assignment triggers
function alertContentAssignment(app, record) {
  const assignee = record.getString("assignee");
  if (!assignee) return;
  let typeName = "Post";
  let brand = "a client";
  try { typeName = app.findRecordById("post_types", record.getString("post_type")).getString("name"); } catch (_) {}
  try { brand = app.findRecordById("clients", record.getString("client")).getString("brand_name"); } catch (_) {}
  const stage = STAGE_LABELS[record.getString("stage")] || record.getString("stage");
  const due = record.getString("due_date");
  const dueText = due ? fmtShort(due) : "not set";
  const msg = `New task: ${typeName} for ${brand} — ${stage}${due ? ", due " + fmtShort(due) : ""}.`;
  deliver(app, assignee, msg, "/content?item=" + record.id, {
    tmpl: "assigned",
    params: [typeName, brand, stage, dueText],
  });
}

// ------------------------------------------------- content activity (admins)
//
// Admins and managers hear about everything that happens to a post: created,
// moved, edited. This is a lot of messages by design — the ask was oversight of
// the whole pipeline, not a summary of it.
//
// Two things keep it from being worse than it needs to be. The actor never
// gets an alert about their own click. And an update where nothing we care
// about actually changed sends nothing, so re-saving a post you didn't edit is
// silent.
//
// ORBIT_ACTIVITY_ALERTS turns the WhatsApp side down without a deploy:
//   all     every create, edit and stage move   (default)
//   stages  creates and stage moves only
//   off     in-app bell only, no WhatsApp
// The in-app notification is written either way — it's free and it's the record.

// Fields worth telling someone about, and what to call them out loud.
const WATCHED_FIELDS = [
  ["stage", "stage"],
  ["assignee", "assignee"],
  ["post_concept", "topic"],
  ["brief_richtext", "brief"],
  ["body_richtext", "copy"],
  ["caption", "caption"],
  ["heading", "heading"],
  ["subheading", "subheading"],
  ["due_date", "due date"],
  ["publish_date", "publish date"],
  ["priority", "priority"],
  ["remarks", "remarks"],
  ["cycle", "cycle"],
  ["reference_url", "reference"],
];

/**
 * The watched fields as plain strings, taken BEFORE the write.
 *
 * Not `record.original()` read afterwards: once the save succeeds the original
 * tracks the new state, so a diff taken then would always come back empty and
 * every alert would silently stop.
 */
function snapshotContent(record) {
  const snap = {};
  if (!record) return snap;
  for (const [field] of WATCHED_FIELDS) snap[field] = String(record.get(field));
  return snap;
}

function postLabel(app, record) {
  let typeName = "Post";
  let brand = "a client";
  try { typeName = app.findRecordById("post_types", record.getString("post_type")).getString("name"); } catch (_) {}
  try { brand = app.findRecordById("clients", record.getString("client")).getString("brand_name"); } catch (_) {}
  return typeName + " for " + brand;
}

/**
 * Tell the admins and managers what just happened to a post.
 *
 * `auth` is the user record behind the request — request-level hooks are the
 * only ones that know it, which is why this is called from there rather than
 * from onRecordAfterUpdateSuccess.
 */
function alertContentActivity(app, record, auth, isCreate, before) {
  // Bulk writes go through the batch API, which runs every record in ONE
  // transaction with a 3-second budget (Settings → batch.timeout). $http.send
  // blocks, so a WhatsApp per record per recipient burns that budget and
  // PocketBase rolls the whole thing back — generating a 20-slot cycle came
  // back as "Batch transaction failed" and no client was created.
  //
  // Staying out of transactions is also the behaviour we want. Cycle
  // generation, carry-forward and redistribute are one deliberate act that
  // happens to touch twenty rows; twenty alerts describe the rows, not the
  // act. The nightly spawner has always been silent for the same reason.
  if (app.isTransactional()) return;

  const mode = ($os.getenv("ORBIT_ACTIVITY_ALERTS") || "all").toLowerCase();

  let what;
  let stageMoved = false;

  if (isCreate) {
    what = "Created";
  } else {
    if (!before) return; // no snapshot, no honest diff
    const changed = [];
    for (const [field, label] of WATCHED_FIELDS) {
      // JSON/array fields (platform) and everything else compare fine as text
      if (before[field] !== String(record.get(field))) changed.push(label);
    }
    if (changed.length === 0) return; // a save that changed nothing isn't news
    stageMoved = changed.indexOf("stage") !== -1;
    what = stageMoved
      ? "Moved to " + (STAGE_LABELS[record.getString("stage")] || record.getString("stage"))
      : "Edited: " + changed.join(", ");
  }

  const label = postLabel(app, record);
  const who = auth ? auth.getString("full_name") : "someone";
  const message = isCreate
    ? `${label} created by ${who}.`
    : stageMoved
      ? `${label} — ${what.toLowerCase()} by ${who}.`
      : `${label} updated by ${who} — ${what.slice("Edited: ".length)}.`;

  const sendWa = mode === "all" || (mode === "stages" && (isCreate || stageMoved));

  for (const person of managersAndAdmins(app)) {
    if (auth && person.id === auth.id) continue; // not your own click
    deliver(
      app,
      person.id,
      message,
      "/content/" + record.id,
      // 4s rather than 8: this fires on an ordinary save and $http.send blocks
      sendWa ? { tmpl: "activity", params: [what, label, who], timeout: 4 } : null,
    );
  }
}

function alertProjectTaskAssignment(app, record) {
  const assignee = record.getString("assignee");
  if (!assignee) return;
  let projectName = "a project";
  const projectId = record.getString("project");
  try { projectName = app.findRecordById("projects", projectId).getString("name"); } catch (_) {}
  const status = TASK_STATUS_LABELS[record.getString("status")] || record.getString("status");
  const due = record.getString("due_date");
  const dueText = due ? fmtShort(due) : "not set";
  const title = record.getString("title");
  const msg = `New project task: ${title} (${projectName}) — ${status}${due ? ", due " + fmtShort(due) : ""}.`;
  deliver(app, assignee, msg, "/projects/" + projectId, {
    tmpl: "assigned",
    params: [title, projectName, status, dueText],
  });
}

// ------------------------------------------------------------- daily digests
// Per-assignee work lines for one IST date: open content items + open tasks.
function collectWorkByUser(app, dateStr) {
  const b = dayBounds(dateStr);
  const byUser = {};
  const push = (userId, line) => {
    (byUser[userId] = byUser[userId] || []).push(line);
  };

  const items = app.findRecordsByFilter(
    "content_items",
    `archived_at = "" && client.archived_at = "" && assignee != "" && due_date >= "${b.from}" && due_date <= "${b.to}" && stage != "ready" && stage != "scheduled" && stage != "published"`,
    "",
    500,
    0,
  );
  for (const it of items) {
    let typeName = "Post";
    let brand = "";
    try { typeName = app.findRecordById("post_types", it.getString("post_type")).getString("name"); } catch (_) {}
    try { brand = app.findRecordById("clients", it.getString("client")).getString("brand_name"); } catch (_) {}
    push(it.getString("assignee"), `${typeName}${brand ? " (" + brand + ")" : ""}`);
  }

  const tasks = app.findRecordsByFilter(
    "project_tasks",
    `assignee != "" && due_date >= "${b.from}" && due_date <= "${b.to}" && status != "done"`,
    "",
    500,
    0,
  );
  for (const t of tasks) {
    let projectName = "";
    try { projectName = app.findRecordById("projects", t.getString("project")).getString("name"); } catch (_) {}
    push(t.getString("assignee"), `${t.getString("title")}${projectName ? " [" + projectName + "]" : ""}`);
  }

  return byUser;
}

// "Reel (X), Reel (X), Static (Y)" → "2× Reel (X), Static (Y)"
function groupLines(lines) {
  const counts = {};
  for (const line of lines) counts[line] = (counts[line] || 0) + 1;
  return Object.keys(counts)
    .map((line) => (counts[line] > 1 ? `${counts[line]}× ${line}` : line))
    .join(", ");
}

// Leave-aware fan-out shared by both crons. Skips people on leave and tells
// managers who's out — a single grouped message per person, never per-item.
function runDigest(app, dateStr, prefix, leaveWord) {
  const byUser = collectWorkByUser(app, dateStr);
  let notified = 0;
  const onLeave = [];

  for (const userId of Object.keys(byUser)) {
    if (isOnLeave(app, userId, dateStr)) {
      let name = userId;
      try { name = app.findRecordById("users", userId).getString("full_name"); } catch (_) {}
      onLeave.push(`${name} (${byUser[userId].length} due)`);
      continue;
    }
    const work = groupLines(byUser[userId]);
    deliver(app, userId, `${prefix}: ${work}.`, "/", { tmpl: "digest", params: [prefix, work] });
    notified++;
  }

  if (onLeave.length > 0) {
    const who = onLeave.join(", ");
    const msg = `On leave ${leaveWord}: ${who}. Their due work may need reassigning.`;
    for (const mgr of managersAndAdmins(app)) {
      notify(app, mgr.id, msg, "/team");
      sendWhatsApp(mgr.getString("whatsapp_number"), "leave", [leaveWord, who], msg);
    }
  }

  return { date: dateStr, notified: notified, onLeave: onLeave };
}

function jobDueToday(app) {
  return runDigest(app, istDateStr(0), "Due today", "today");
}

function jobTomorrowDigest(app) {
  return runDigest(app, istDateStr(1), "Tomorrow", "tomorrow");
}

// -------------------------------------------------------------- CRM reminders
// Reminds a lead's owner (incl. external crm salespeople) to follow up today.
// Open leads only (skips won/lost). Reuses the leave-agnostic deliver path.
function jobLeadFollowups(app) {
  const dateStr = istDateStr(0);
  const b = dayBounds(dateStr);
  const leads = app.findRecordsByFilter(
    "leads",
    `follow_up_date >= "${b.from}" && follow_up_date <= "${b.to}" && stage != "won" && stage != "lost"`,
    "",
    500,
    0,
  );
  let notified = 0;
  for (const lead of leads) {
    const owner = lead.getString("owner");
    if (!owner) continue;
    const name = lead.getString("name");
    const stage = LEAD_STAGE_LABELS[lead.getString("stage")] || lead.getString("stage");
    let interest = "";
    try {
      interest = (lead.getStringSlice("interest") || []).map((s) => SERVICE_LABELS[s] || s).join(", ");
    } catch (_) {}
    const contact = lead.getString("contact");
    const msg = `Follow up today: ${name}${interest ? " (" + interest + ")" : ""} — ${stage}.${contact ? " Contact: " + contact : ""}`;
    deliver(app, owner, msg, "/crm?lead=" + lead.id, {
      tmpl: "leadFollowup",
      params: [name, interest, stage, contact],
    });
    notified++;
  }
  return { date: dateStr, notified: notified };
}

// ----------------------------------------------------------- form submissions
// After a public form submission: optionally create a CRM lead (unassigned —
// admin/manager hand it to a salesperson) and alert admins/managers in-app +
// WhatsApp. Runs after-create, so a failure here can never lose the submission.
// Builds an unassigned lead from a submission, tagged with `category`
// (crm | acs | wubble), and links the two. Shared by the auto-create hook
// and the manual "Convert to lead" action.
function makeLeadFromSubmission(app, submission, form, category) {
  const formTitle = form ? form.getString("title") : "a form";
  // json fields surface as raw JSON in the JSVM — parse before use
  let answers = [];
  try { answers = JSON.parse(submission.getString("answers") || "[]"); } catch (_) {}
  let notes = `Via form: ${formTitle}`;
  if (Array.isArray(answers)) {
    for (const a of answers) {
      if (a && a.label) notes += `\n${a.label}: ${a.value == null ? "" : a.value}`;
    }
  }
  const lead = new Record(app.findCollectionByNameOrId("leads"));
  lead.set("name", submission.getString("name"));
  lead.set("contact", submission.getString("contact"));
  lead.set("stage", "new");
  lead.set("category", category || "crm");
  if (form) lead.set("source_form", form.id);
  lead.set("notes", notes);
  app.save(lead);
  submission.set("lead", lead.id);
  app.save(submission);
  return lead.id;
}

// Manual promote of an already-collected submission (admin/manager route).
// Uses the form's destination category, falling back to crm for "none" forms.
function convertSubmissionToLead(app, submissionId) {
  const sub = app.findRecordById("form_submissions", submissionId);
  if (sub.getString("lead")) return sub.getString("lead"); // already a lead
  let form = null;
  try { form = app.findRecordById("forms", sub.getString("form")); } catch (_) {}
  const dest = form ? form.getString("destination") : "";
  const category = dest === "acs" || dest === "wubble" ? dest : "crm";
  return makeLeadFromSubmission(app, sub, form, category);
}

function handleFormSubmission(app, submission) {
  let form = null;
  try { form = app.findRecordById("forms", submission.getString("form")); } catch (_) {}
  const formTitle = form ? form.getString("title") : "a form";
  const name = submission.getString("name");
  const contact = submission.getString("contact");
  const dest = form ? form.getString("destination") : "none";

  if (dest === "crm" || dest === "acs" || dest === "wubble") {
    try {
      makeLeadFromSubmission(app, submission, form, dest);
    } catch (err) {
      console.log("[orbit] form→lead failed:", err);
    }
  }

  const msg = `New form submission — ${formTitle}: ${name} (${contact}).`;
  const tab = dest === "crm" ? "leads" : dest === "acs" || dest === "wubble" ? dest : "forms";
  for (const mgr of managersAndAdmins(app)) {
    try {
      notify(app, mgr.id, msg, "/crm?tab=" + tab);
      sendWhatsApp(mgr.getString("whatsapp_number"), "formSubmission", [formTitle, name, contact], msg);
    } catch (err) {
      console.log("[orbit] form notify failed:", err);
    }
  }
}

// ------------------------------------------------------------------ meetings
// Four notifications per meeting (§ founder's spec):
//   1. on creation      — everyone it's shared with (internal meetings can be
//                         shared with the whole team, so this fans out)
//   2. morning-of 10:00 — office hours start at 10; owner + shared
//   3. 30 min before    — owner + shared
//   4. at start time    — with the join link if one was pasted, else "at <place>"
// Timed ones are driven by a 5-minute cron and stamped so they never repeat.

const IST_OFFSET_MS = 5.5 * 3600e3;
const MORNING_HOUR_IST = 10; // office opens at 10:00 IST

// "Tue 28 Jul, 15:00" in IST
function fmtMeetingWhen(iso) {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hh}:${mm}`;
}

function fmtMeetingTime(iso) {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MS);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// A pasted link becomes "Join: <url>"; a written place becomes "at <place>".
function meetingWhere(rec) {
  const loc = (rec.getString("location") || "").trim();
  if (!loc) return "";
  return /^(https?:\/\/|www\.)/i.test(loc) ? "Join: " + loc : "at " + loc;
}

// Who the meeting is with: linked client, linked lead, else the free-text label.
function meetingWith(app, rec) {
  const clientId = rec.getString("client");
  if (clientId) {
    try { return app.findRecordById("clients", clientId).getString("brand_name"); } catch (_) {}
  }
  const leadId = rec.getString("lead");
  if (leadId) {
    try { return app.findRecordById("leads", leadId).getString("name"); } catch (_) {}
  }
  return rec.getString("with_name") || "";
}

// owner + everyone it's shared with (deduped)
function meetingRecipients(rec) {
  const ids = [rec.getString("owner")];
  let shared = [];
  try { shared = rec.getStringSlice("shared_with") || []; } catch (_) {}
  for (const id of shared) if (id && ids.indexOf(id) === -1) ids.push(id);
  return ids.filter(Boolean);
}

// One notification round for a meeting. `heading` distinguishes the four kinds.
//
// The WhatsApp template takes only THREE params: Meta rejects templates whose
// static text is short relative to the variable count ("too many variables for
// its length"), so title+who and when+where are combined into single lines.
// The in-app message keeps the full readable sentence.
function alertMeeting(app, rec, heading, recipientIds) {
  const title = rec.getString("title");
  const when = fmtMeetingWhen(rec.getString("start"));
  const who = meetingWith(app, rec);
  const where = meetingWhere(rec);
  const meetingLine = title + (who ? ` with ${who}` : "");
  const scheduleLine = when + (where ? ` · ${where}` : "");
  const msg = `${heading}: ${meetingLine} — ${scheduleLine}`;
  for (const uid of recipientIds) {
    const notes = rec.getString("notes");
    const shoot = rec.getBool("production_internal_only") &&
      /^Orbit Production \/ Shoots: (\/production\?client=[a-z0-9]{15}&shoot=[a-z0-9]{15})$/.exec(notes);
    deliver(app, uid, msg, shoot ? shoot[1] : "/calendar", rec.getBool("production_internal_only") ? null : {
      tmpl: "meeting",
      params: [heading, meetingLine, scheduleLine],
    });
  }
}

// trigger 1 — someone was added to a meeting.
//
// `previousIds` is who was already on it, so editing a meeting only tells the
// people newly added. Without it, adding a fourth person re-invited the three
// who'd known about it for a week — as billable WhatsApp templates.
function alertMeetingCreated(app, rec, previousIds) {
  let shared = [];
  try { shared = rec.getStringSlice("shared_with") || []; } catch (_) {}

  const had = {};
  for (const id of previousIds || []) had[id] = true;

  const owner = rec.getString("owner");
  const others = shared.filter((id) => id && id !== owner && !had[id]);
  if (others.length === 0) return; // private meeting, or nobody new
  alertMeeting(app, rec, "New meeting", others);
}

// triggers 2–4 — run every 5 minutes; each kind stamps its own field
function jobMeetingReminders(app) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const sent = { morning: 0, soon: 0, start: 0 };

  // window: meetings from 12h ago to 36h ahead covers all three kinds cheaply
  const from = new Date(now - 12 * 3600e3).toISOString().replace("T", " ").slice(0, 19);
  const to = new Date(now + 36 * 3600e3).toISOString().replace("T", " ").slice(0, 19);

  let meetings = [];
  try {
    meetings = app.findRecordsByFilter("meetings", `start >= "${from}" && start <= "${to}"`, "start", 500, 0);
  } catch (err) {
    console.log("[orbit] meeting reminder query failed:", err);
    return { ok: false, reason: String(err) };
  }

  // IST "today" so the morning reminder only covers meetings later today
  const istNow = new Date(now + IST_OFFSET_MS);
  const istToday = istNow.toISOString().slice(0, 10);
  const istHour = istNow.getUTCHours();

  for (const m of meetings) {
    const startMs = new Date(m.getString("start")).getTime();
    if (isNaN(startMs)) continue;
    const minsAway = (startMs - now) / 60000;
    const istStartDay = new Date(startMs + IST_OFFSET_MS).toISOString().slice(0, 10);
    const to_ = meetingRecipients(m);
    if (to_.length === 0) continue;

    // 2. morning-of: past 10:00 IST, meeting is later today, not yet sent.
    // Skipped when the meeting is already inside the 30-min window — a "Today"
    // heads-up moments before the "In 30 minutes" ping is just noise.
    if (
      !m.getString("notified_morning") &&
      istStartDay === istToday &&
      istHour >= MORNING_HOUR_IST &&
      minsAway > 35
    ) {
      alertMeeting(app, m, "Today", to_);
      m.set("notified_morning", nowIso);
      app.save(m);
      sent.morning++;
      continue; // don't stack two messages in one tick
    }

    // 3. 30 minutes before (25–35 min window absorbs cron jitter)
    if (!m.getString("notified_soon") && minsAway <= 35 && minsAway >= 20) {
      alertMeeting(app, m, "In 30 minutes", to_);
      m.set("notified_soon", nowIso);
      app.save(m);
      sent.soon++;
      continue;
    }

    // 4. starting now (from 5 min before to 5 min after)
    if (!m.getString("notified_start") && minsAway <= 5 && minsAway >= -5) {
      alertMeeting(app, m, "Starting now", to_);
      m.set("notified_start", nowIso);
      app.save(m);
      sent.start++;
    }
  }

  return { ok: true, at: fmtMeetingTime(nowIso) + " IST", sent: sent };
}

// Rescheduling clears the ladder so it runs again against the new time.
function resetMeetingReminders(rec) {
  rec.set("notified_morning", null);
  rec.set("notified_soon", null);
  rec.set("notified_start", null);
}

// --------------------------------------------------------------- ad accounts
// Sync Meta ad-account fields (§5 step 1). Long-lived user token in env
// (META_ACCESS_TOKEN); unset = skip (the UI shows a "not configured" banner).
// Money arrives from Meta as strings in MINOR UNITS — parse to int, never float.
// New accounts land is_tracked=false; an admin opts them in. Returns a summary
// (also used by the manual "Sync now" route). NEVER throws — a token failure
// must be loud in logs + surfaced, not a crash.
function toMinor(v) {
  // Meta returns amount_spent/balance already in minor units as strings
  if (v == null || v === "") return null;
  const n = parseInt(String(v), 10);
  return isNaN(n) ? null : n;
}

const AD_FIELDS =
  "id,name,account_status,disable_reason,currency,amount_spent,spend_cap,balance,business{id,name}";

// overridable so the sync can be exercised against a stand-in Graph API —
// there's no other way to test multi-business enumeration without live tokens
function metaApi() {
  return $os.getenv("META_API_URL") || "https://graph.facebook.com/v21.0";
}

function metaUrl(path, token, params) {
  let url = metaApi() + path + "?access_token=" + encodeURIComponent(token) + "&limit=100";
  for (const k in params) url += "&" + k + "=" + encodeURIComponent(params[k]);
  return url;
}

/** One Graph call. Returns null on failure rather than throwing — a single
 *  inaccessible business must not abort the whole sync. */
function metaGet(url, label) {
  try {
    const res = $http.send({ url: url, method: "GET", timeout: 30 });
    if (res.statusCode !== 200) {
      console.log("[orbit] meta " + label + " failed:", res.statusCode, res.raw);
      return null;
    }
    return res.json;
  } catch (err) {
    console.log("[orbit] meta " + label + " error:", err);
    return null;
  }
}

/** Walks a paged edge, handing each item to `onItem`. */
function metaEach(url, label, onItem) {
  let guard = 0;
  let next = url;
  while (next && guard < 25) {
    guard++;
    const body = metaGet(next, label);
    if (!body) return false;
    for (const item of body.data || []) onItem(item);
    next = body.paging && body.paging.next ? body.paging.next : null;
  }
  return true;
}

/**
 * Pull every ad account this token can see, across every Business Manager.
 *
 * `/me/adaccounts` only returns accounts the *user* holds a role on directly,
 * which for an agency is a small fraction — client accounts are granted to the
 * business, not to a person. So we also walk each business's owned accounts and
 * its client accounts (the ones clients have shared with us). That's why one
 * token is enough and there's no need to paste a token per portfolio.
 *
 * Needs `ads_read` and `business_management` on the token. Without the latter
 * the business walk 403s, and we fall back to the direct accounts rather than
 * failing — partial data beats none, and the summary says what happened.
 */
function jobSyncAdAccounts(app) {
  const token = $os.getenv("META_ACCESS_TOKEN");
  if (!token) {
    return { ok: false, reason: "META_ACCESS_TOKEN not set", synced: 0 };
  }

  const col = app.findCollectionByNameOrId("ad_accounts");
  const seen = {};
  let synced = 0;
  let created = 0;

  // `business` isn't returned on the owned/client edges, so the business we
  // found it under is passed down — otherwise those rows show no portfolio.
  function upsert(a, fromBusiness) {
    const metaId = String(a.id || "").replace(/^act_/, "");
    if (!metaId || seen[metaId]) return; // an account can sit in several edges
    seen[metaId] = true;

    let rec;
    try {
      rec = app.findFirstRecordByData("ad_accounts", "meta_account_id", metaId);
    } catch (_) {
      rec = new Record(col);
      rec.set("meta_account_id", metaId);
      rec.set("is_tracked", false); // opt-in
      created++;
    }
    rec.set("name", a.name || "");
    rec.set("account_status", String(a.account_status == null ? "" : a.account_status));
    rec.set("disable_reason", String(a.disable_reason == null ? "" : a.disable_reason));
    rec.set("currency", a.currency || "");
    rec.set("amount_spent", toMinor(a.amount_spent));
    rec.set("spend_cap", toMinor(a.spend_cap));
    rec.set("api_balance", toMinor(a.balance));

    const biz = a.business || fromBusiness;
    rec.set("business_id", biz ? biz.id || "" : "");
    rec.set("business_name", biz ? biz.name || "" : "");
    rec.set("last_synced_at", new Date().toISOString());

    app.save(rec);
    synced++;
  }

  try {
    // 1. accounts held directly by the token's user
    const direct = metaEach(
      metaUrl("/me/adaccounts", token, { fields: AD_FIELDS }),
      "me/adaccounts",
      (a) => upsert(a, null),
    );

    // 2. every business this user belongs to, and both of its account edges
    const businesses = [];
    const sawBusinesses = metaEach(
      metaUrl("/me/businesses", token, { fields: "id,name" }),
      "me/businesses",
      (b) => businesses.push(b),
    );

    for (const b of businesses) {
      for (const edge of ["owned_ad_accounts", "client_ad_accounts"]) {
        metaEach(metaUrl("/" + b.id + "/" + edge, token, { fields: AD_FIELDS }), b.name + "/" + edge, (a) =>
          upsert(a, b),
        );
      }
    }

    if (!direct && !sawBusinesses) {
      return { ok: false, reason: "Meta rejected the token — check it hasn't expired.", synced: synced };
    }

    return {
      ok: true,
      synced: synced,
      created: created,
      businesses: businesses.length,
      // the usual cause of "only one account showed up"
      note: sawBusinesses
        ? undefined
        : "Couldn't list businesses — the token is probably missing business_management, so only directly-held accounts synced.",
    };
  } catch (err) {
    console.log("[orbit] meta sync error:", err);
    return { ok: false, reason: String(err), synced: synced };
  }
}

// ------------------------------------------------------------ cycle spawning
function clampedUTC(y, mIdx, day) {
  const last = new Date(Date.UTC(y, mIdx + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, mIdx, Math.min(day, last)));
}

function fmtD(d) {
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// Mirrors frontend/src/lib/cycles.ts — keep the two in sync.
function computeWindow(cycleType, anchorDay, refStr) {
  const ref = new Date(refStr + "T00:00:00.000Z");
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();

  if (cycleType === "calendar_monthly") {
    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 0)); // last day of month
    return { start: start, end: end, days: end.getUTCDate(), label: `${MONTHS_FULL[m]} ${y}` };
  }
  if (cycleType === "date_to_date") {
    const anchor = anchorDay || 1;
    let start = clampedUTC(y, m, anchor);
    if (start > ref) start = clampedUTC(y, m - 1, anchor);
    const end = clampedUTC(start.getUTCFullYear(), start.getUTCMonth() + 1, anchor);
    const days = Math.round((end - start) / 86400e3);
    return { start: start, end: end, days: days, label: `${fmtD(start)} – ${fmtD(end)}` };
  }
  if (cycleType === "rolling_30") {
    const end = new Date(ref.getTime() + 30 * 86400e3);
    return { start: ref, end: end, days: 30, label: `${fmtD(ref)} – ${fmtD(end)}` };
  }
  return null;
}

function interleave(counts) {
  const remaining = counts.filter((c) => c.qty > 0).map((c) => ({ id: c.id, qty: c.qty }));
  const total = remaining.reduce((s, c) => s + c.qty, 0);
  const out = [];
  while (out.length < total) {
    for (const r of remaining) {
      if (r.qty > 0) {
        out.push(r.id);
        r.qty--;
      }
    }
  }
  return out;
}

// Reconcile the window that contains today's date, not the latest row. A
// manually prepared future window must not block the transition to this one.
function cycleEndExclusive(cycleType, endStr) {
  if (cycleType !== "calendar_monthly") return endStr;
  const end = new Date(endStr + "T00:00:00.000Z");
  return new Date(end.getTime() + 86400e3).toISOString().slice(0, 10);
}

function reconcileClientCycle(app, client, today, fillMissing) {
  const result = { id: "", label: "", added: 0, changed: 0, planned: 0, created: false };
  const type = client.getString("cycle_type");
  if (client.getString("archived_at") || client.getString("status") !== "active" || client.getString("engagement_type") === "project" ||
      !["calendar_monthly", "date_to_date", "rolling_30"].includes(type)) {
    return result;
  }
  const filters = { client: client.id };
  app.runInTransaction((tx) => {
    if (tx.findRecordById("clients", client.id).getString("archived_at")) return;
    const rows = tx.findRecordsByFilter("cycles", "client = {:client}", "-start_date,-created", 0, 0, filters);
    if (!rows.length && !fillMissing) return;
    const from = (c) => c.getString("start_date").slice(0, 10);
    const through = (c) => cycleEndExclusive(type, c.getString("end_date").slice(0, 10));
    let current = rows.find((c) => from(c) <= today && today < through(c));
    const template = tx.findRecordsByFilter("client_deliverables", "client = {:client}", "created,id", 0, 0, filters);
    const slots = interleave(template.map((d) => ({ id: d.getString("post_type"), qty: d.getInt("quantity") })));

    if (!current && slots.length) {
      const win = computeWindow(type, client.getInt("cycle_anchor_day"), today);
      const end = win.end.toISOString().slice(0, 10);
      // Avoid creating an overlapping window if there's already a future
      // agreement with a different start (e.g. a manually planned rolling cycle).
      if (!rows.some((c) => from(c) > today && from(c) < cycleEndExclusive(type, end))) {
        current = new Record(tx.findCollectionByNameOrId("cycles"));
        current.set("client", client.id);
        current.set("start_date", toPbDate(win.start));
        current.set("end_date", toPbDate(win.end));
        current.set("label", win.label);
        current.set("status", "active");
        current.set("quota_total", slots.length);
        tx.save(current);
        result.created = true;
      }
    }

    const activating = current && current.getString("status") === "upcoming";
    for (const cyc of rows) {
      const expected = current && cyc.id === current.id ? "active" : from(cyc) > today ? "upcoming" : "closed";
      if (cyc.getString("status") !== expected) {
        cyc.set("status", expected);
        tx.save(cyc);
        result.changed++;
      }
    }
    if (!current) return;

    // Fill a pre-planned cycle on its first activation. Once active, the
    // nightly job won't re-add intentionally removed slots to a partial cycle.
    // Existing and extra posts are never rewritten or moved.
    const posts = tx.findRecordsByFilter("content_items", "cycle = {:cycle}", "", 0, 0, { cycle: current.id });
    const used = Object.create(null);
    let normal = 0;
    for (const post of posts) {
      if (post.getBool("is_extra")) continue;
      const postType = post.getString("post_type");
      used[postType] = (used[postType] || 0) + 1;
      normal++;
    }
    const budget = Math.max(0, slots.length - normal);
    const missing = (fillMissing || activating || !posts.length) ? slots.filter((postType) => {
      if (!used[postType]) return true;
      used[postType]--;
      return false;
    }).slice(0, budget) : [];
    if (missing.length) {
      const first = new Date(today + "T00:00:00.000Z");
      const end = new Date(through(current) + "T00:00:00.000Z");
      const cycleStart = new Date(from(current) + "T00:00:00.000Z");
      const start = new Date(Math.max(first.getTime(), cycleStart.getTime()));
      const dayMs = 86400e3;
      const days = Math.max(1, Math.round((end - start) / dayMs));
      // If no future dates remain, today is still a valid placeholder.
      const col = tx.findCollectionByNameOrId("content_items");
      missing.forEach((typeId, i) => {
        const rec = new Record(col);
        rec.set("client", client.id);
        rec.set("cycle", current.id);
        rec.set("post_type", typeId);
        rec.set("stage", "concept");
        rec.set("publish_date", toPbDate(new Date(start.getTime() + Math.floor(i * days / missing.length) * dayMs)));
        rec.set("is_extra", false);
        tx.save(rec);
      });
      if (current.getInt("quota_total") !== slots.length) {
        current.set("quota_total", slots.length);
        tx.save(current);
      }
      result.added = missing.length;
    }
    result.id = current.id;
    result.label = current.getString("label");
    result.planned = posts.length + result.added;
  });
  return result;
}

function repairCurrentCycle(app, auth, clientId) {
  const roles = auth ? auth.getStringSlice("roles") : [];
  if (!roles.includes("admin") && !roles.includes("manager")) {
    throw new ForbiddenError("Only admins and managers can repair a client cycle.");
  }
  const client = app.findRecordById("clients", clientId);
  const result = reconcileClientCycle(app, client, istDateStr(0), true);
  if (!result.id) {
    throw new BadRequestError("No current cycle could be prepared. Check the active retainer, deliverables, and overlapping future cycles.");
  }
  return result;
}

function jobSpawnCycles(app) {
  const today = istDateStr(0);
  const spawned = [];
  let failed = 0;
  const clients = app.findRecordsByFilter(
    "clients",
    'archived_at = "" && status = "active" && engagement_type != "project" && cycle_type != "" && cycle_type != "project_based"',
    "id", 0, 0,
  );
  for (const client of clients) {
    try {
      const result = reconcileClientCycle(app, client, today, false);
      if (!result.added) continue;
      const summary = `${client.getString("brand_name")}: cycle ${result.label} has ${result.added} new slots`;
      spawned.push(summary);
      for (const mgr of managersAndAdmins(app)) notify(app, mgr.id, summary + ".", "/clients/" + client.id);
    } catch (err) {
      failed++;
      console.log("[orbit] cycle reconciliation failed for", client.id, err);
    }
  }
  return { date: today, spawned, failed };
}

// -------------------------------------------------------------------- docs
// Someone was added to a doc's shared_with. Only the people who weren't on it
// a moment ago are told — re-saving a doc shouldn't re-ping everyone it's
// already shared with.
function alertDocShared(app, rec, previousIds) {
  let shared = [];
  try { shared = rec.getStringSlice("shared_with") || []; } catch (_) {}

  const had = {};
  for (const id of previousIds || []) had[id] = true;

  const owner = rec.getString("owner");
  const fresh = shared.filter((id) => id && id !== owner && !had[id]);
  if (fresh.length === 0) return { notified: 0 };

  let sharer = "Someone";
  try {
    sharer = app.findRecordById("users", owner).getString("full_name") || sharer;
  } catch (_) {}

  const title = rec.getString("title") || "Untitled document";
  const msg = `${sharer} shared the doc "${title}" with you.`;

  for (const uid of fresh) {
    deliver(app, uid, msg, "/docs/" + rec.id, {
      tmpl: "docShared",
      params: [sharer, title],
    });
  }
  return { notified: fresh.length };
}

module.exports = {
  istDateStr: istDateStr,
  alertDocShared: alertDocShared,
  alertContentAssignment: alertContentAssignment,
  alertContentActivity: alertContentActivity,
  snapshotContent: snapshotContent,
  alertProjectTaskAssignment: alertProjectTaskAssignment,
  jobDueToday: jobDueToday,
  jobTomorrowDigest: jobTomorrowDigest,
  jobSpawnCycles: jobSpawnCycles,
  repairCurrentCycle: repairCurrentCycle,
  jobLeadFollowups: jobLeadFollowups,
  handleFormSubmission: handleFormSubmission,
  convertSubmissionToLead: convertSubmissionToLead,
  jobSyncAdAccounts: jobSyncAdAccounts,
  alertMeetingCreated: alertMeetingCreated,
  jobMeetingReminders: jobMeetingReminders,
  resetMeetingReminders: resetMeetingReminders,
};
