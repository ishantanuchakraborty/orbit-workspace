/// <reference path="../pb_data/types.d.ts" />
//
// Client portal — the read-only view a client gets of their own cycle.
//
// Everything here runs unauthenticated, so the rule is simple and absolute:
// the token decides the client, and the client decides the data. Nothing the
// caller sends is ever used to widen a query. A portal request can't reach a
// collection directly; it gets a payload assembled here and nothing else.
//
// What a client is deliberately NOT shown:
//   - internal pipeline stages (eight of ours collapse into four of theirs)
//   - who is working on what, remarks, or the brief body
//   - draft captions — those appear only once a post is scheduled or published
//   - meetings, projects, other clients, anything at all about the team

const PORTAL_STATUS = {
  concept: "In progress",
  copywriting: "In progress",
  copy_review: "In progress",
  design: "In progress",
  final_review: "In progress",
  ready: "Ready",
  scheduled: "Scheduled",
  published: "Published",
};

// captions are drafts until the post is locked in
const FINALISED = { scheduled: true, published: true };

// Project work runs alongside the retainer — a shoot, a banner set, a website.
// "review" is ours, not theirs: to a client it's simply still being worked on.
const PROJECT_STATUS = {
  planning: "Planning",
  active: "In progress",
  on_hold: "On hold",
  done: "Complete",
};
const TASK_STATUS = {
  todo: "Planned",
  in_progress: "In progress",
  review: "In progress",
  done: "Done",
};

function portalByToken(app, token) {
  const clean = String(token || "").trim();
  if (clean.length < 24) throw new NotFoundError("No such portal.");

  let portal;
  try {
    portal = app.findFirstRecordByFilter("client_portals", `token = {:token}`, { token: clean });
  } catch (_) {
    throw new NotFoundError("No such portal.");
  }
  // a switched-off portal is indistinguishable from one that never existed
  if (!portal.getBool("enabled")) throw new NotFoundError("No such portal.");
  return portal;
}

/** Best-effort "they opened it" marker — never worth failing a request over. */
function recordView(app, portal) {
  try {
    portal.set("last_viewed", new Date().toISOString());
    portal.set("view_count", (portal.getInt("view_count") || 0) + 1);
    app.save(portal);
  } catch (err) {
    console.log("[orbit] portal view stamp failed:", err);
  }
}

function postTypeNames(app) {
  const names = {};
  try {
    for (const pt of app.findRecordsByFilter("post_types", "id != ''", "", 200, 0)) {
      names[pt.id] = pt.getString("name");
    }
  } catch (_) {}
  return names;
}

/** One post, stripped to what the client should see. */
function publicPost(rec, typeNames) {
  const stage = rec.getString("stage");
  const out = {
    id: rec.id,
    type: typeNames[rec.getString("post_type")] || "Post",
    status: PORTAL_STATUS[stage] || "In progress",
    publish_date: rec.getString("publish_date"),
    platforms: rec.getStringSlice("platform") || [],
    is_extra: rec.getBool("is_extra"),
    // the client-facing idea: the heading if we have one, else the concept
    title: rec.getString("heading") || rec.getString("post_concept") || "",
  };
  if (FINALISED[stage]) out.caption = rec.getString("caption");
  return out;
}

/** Assets already shared with this client — no new drive calls from a portal hit. */
function publicAssets(app, itemIds, taskIds) {
  const clauses = []
    .concat(itemIds.map((id) => `content_item = "${id}"`))
    .concat(taskIds.map((id) => `project_task = "${id}"`));
  if (clauses.length === 0) return [];

  let rows = [];
  try {
    rows = app.findRecordsByFilter("drive_assets", `(${clauses.join(" || ")}) && share_url != ""`, "-created", 100, 0);
  } catch (_) {
    return [];
  }
  return rows.map((a) => ({
    name: a.getString("name"),
    url: a.getString("share_url"),
    published_at: a.getString("published_at"),
  }));
}

/**
 * Project work for this client — shoots, banner sets, websites. Not tied to a
 * cycle, so it sits outside the period switcher: changing month shouldn't make
 * a website rebuild disappear.
 *
 * Task descriptions are withheld. They're where the team writes notes to each
 * other, and the title is the part meant to be read.
 */
function publicProjects(app, clientId) {
  let projects = [];
  try {
    // `planning` is deliberately excluded: that's where work we haven't sold
    // yet gets sketched out, and a client seeing a project they never agreed to
    // is a worse surprise than seeing it a week later. It appears the moment
    // someone moves it to active.
    projects = app.findRecordsByFilter(
      "projects",
      `client = "${clientId}" && status != "planning"`,
      "-created",
      50,
      0,
    );
  } catch (_) {
    return { projects: [], taskIds: [] };
  }

  const taskIds = [];
  const out = [];

  for (const p of projects) {
    let tasks = [];
    try {
      tasks = app.findRecordsByFilter("project_tasks", `project = "${p.id}"`, "due_date", 200, 0);
    } catch (_) {}

    const done = tasks.filter((t) => t.getString("status") === "done").length;
    for (const t of tasks) taskIds.push(t.id);

    out.push({
      id: p.id,
      name: p.getString("name"),
      status: PROJECT_STATUS[p.getString("status")] || "In progress",
      target_end_date: p.getString("target_end_date"),
      done: done,
      total: tasks.length,
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.getString("title"),
        milestone: t.getString("milestone"),
        status: TASK_STATUS[t.getString("status")] || "In progress",
        due_date: t.getString("due_date"),
      })),
    });
  }

  // live work first, finished projects at the bottom
  out.sort((a, b) => (a.status === "Complete" ? 1 : 0) - (b.status === "Complete" ? 1 : 0));
  return { projects: out, taskIds: taskIds };
}

/**
 * The whole payload for one cycle. `cycleId` empty = the client's open cycle,
 * falling back to the most recent one so a portal is never blank between
 * cycles.
 */
function portalPayload(app, token, cycleId) {
  const portal = portalByToken(app, token);
  const clientId = portal.getString("client");

  let client;
  try {
    client = app.findRecordById("clients", clientId);
  } catch (_) {
    throw new NotFoundError("No such portal.");
  }

  // every cycle this client has ever had, newest first — the period switcher
  let cycles = [];
  try {
    cycles = app.findRecordsByFilter("cycles", `client = "${clientId}"`, "-start_date", 60, 0);
  } catch (_) {}

  let current = null;
  if (cycleId) {
    for (const c of cycles) if (c.id === cycleId) current = c;
    if (!current) throw new NotFoundError("No such period."); // can't point it at another client's cycle
  } else {
    for (const c of cycles) if (c.getString("status") === "active") { current = c; break; }
    if (!current && cycles.length > 0) current = cycles[0];
  }

  const typeNames = postTypeNames(app);

  let items = [];
  if (current) {
    try {
      items = app.findRecordsByFilter("content_items", `cycle = "${current.id}"`, "publish_date", 200, 0);
    } catch (_) {}
  }

  const posts = items.map((i) => publicPost(i, typeNames));
  const published = posts.filter((p) => p.status === "Published").length;
  const work = publicProjects(app, clientId);

  return {
    client: { name: client.getString("brand_name") },
    period: current
      ? {
          id: current.id,
          label: current.getString("label"),
          start: current.getString("start_date"),
          end: current.getString("end_date"),
          status: current.getString("status"),
        }
      : null,
    summary: { planned: posts.length, published: published, remaining: posts.length - published },
    posts: posts,
    projects: work.projects,
    assets: publicAssets(app, items.map((i) => i.id), work.taskIds),
    periods: cycles.map((c) => ({ id: c.id, label: c.getString("label"), status: c.getString("status") })),
    viewed: portal.getString("last_viewed"),
  };
}

/** GET the portal — the only route a client's browser ever calls. */
function portalView(app, token, cycleId) {
  const payload = portalPayload(app, token, cycleId);
  try {
    recordView(app, portalByToken(app, token));
  } catch (_) {}
  return payload;
}

// ------------------------------------------------------------------ manage
// Admin/manager side: mint, rotate, switch off. Tokens are generated here so
// nobody can set a guessable one from the client.

function assertManager(auth) {
  const roles = auth ? auth.getStringSlice("roles") || [] : [];
  if (roles.indexOf("admin") === -1 && roles.indexOf("manager") === -1) {
    throw new ForbiddenError("Admin or manager only.");
  }
}

function managePortal(app, auth, clientId, action) {
  assertManager(auth);

  let client;
  try {
    client = app.findRecordById("clients", clientId);
  } catch (_) {
    throw new NotFoundError("Client not found.");
  }

  let portal = null;
  try {
    portal = app.findFirstRecordByFilter("client_portals", `client = "${client.id}"`);
  } catch (_) {}

  if (action === "disable") {
    if (!portal) return { enabled: false };
    portal.set("enabled", false);
    app.save(portal);
    return { enabled: false };
  }

  if (!portal) {
    portal = new Record(app.findCollectionByNameOrId("client_portals"));
    portal.set("client", client.id);
    portal.set("view_count", 0);
  }

  // "enable" keeps an existing link working; "rotate" deliberately breaks it
  if (action === "rotate" || !portal.getString("token")) {
    portal.set("token", $security.randomString(32));
  }
  portal.set("enabled", true);
  app.save(portal);

  return {
    enabled: true,
    token: portal.getString("token"),
    last_viewed: portal.getString("last_viewed"),
    view_count: portal.getInt("view_count"),
  };
}

module.exports = {
  portalView: portalView,
  portalByToken: portalByToken,
  managePortal: managePortal,
};
