/// <reference path="../pb_data/types.d.ts" />
//
// Orbit hook registrations. All real logic lives in orbit_lib.js.
// Cron times are UTC (PocketBase evaluates cron expressions in UTC):
//   30 3 * * *   = 09:00 IST — morning "due today" run
//   30 13 * * *  = 19:00 IST — evening "tomorrow's brief" digest
//   30 18 * * *  = 00:00 IST — nightly cycle auto-spawn

// Deactivated accounts can't log in — enforced at the API, not just the UI.
onRecordAuthRequest((e) => {
  if (e.record && e.record.collection().name === "users" && !e.record.getBool("active")) {
    throw new BadRequestError("This account is deactivated. Ask an admin to re-enable it.");
  }
  e.next();
});

// -- trigger 1: task assigned ------------------------------------------------
onRecordAfterCreateSuccess((e) => {
  require(`${__hooks}/orbit_lib.js`).alertContentAssignment(e.app, e.record);
  e.next();
}, "content_items");

onRecordAfterUpdateSuccess((e) => {
  const before = e.record.original().getString("assignee");
  const after = e.record.getString("assignee");
  if (after && after !== before) {
    require(`${__hooks}/orbit_lib.js`).alertContentAssignment(e.app, e.record);
  }
  e.next();
}, "content_items");

// -- trigger 1b: admins and managers watch the whole pipeline ----------------
// These are request hooks, not the after-success ones above, for one reason:
// RecordEvent carries no auth, so only here do we know WHO made the change —
// and an alert that can't say who did it isn't worth sending. Running after
// e.next() means the write has already succeeded.
//
// The nightly cycle spawn saves records directly rather than through the API,
// so generating a cycle doesn't fire fifty of these. That's deliberate.
onRecordCreateRequest((e) => {
  const roles = e.auth?.getStringSlice("roles") || [];
  const override = roles.some((role) => ["admin", "manager", "smm"].includes(role));
  if (!override && e.auth?.collection().name !== "_superusers" && !["concept", "copywriting"].includes(e.record.getString("stage"))) {
    throw new BadRequestError("New content starts at Concept or Copywriting.");
  }
  e.next();
  require(`${__hooks}/orbit_lib.js`).alertContentActivity(e.app, e.record, e.auth, true);
}, "content_items");

onRecordUpdateRequest((e) => {
  const lib = require(`${__hooks}/orbit_lib.js`);
  // snapshot first: after the save, original() tracks the new state
  const original = e.record.original();
  if (e.auth?.collection().name !== "_superusers") {
    require(`${__hooks}/orbit_pipeline.js`).checkMove(
      e.auth, original.getString("stage"), e.record.getString("stage"), original.getString("assignee"),
    );
  }
  const before = lib.snapshotContent(original);
  e.next();
  lib.alertContentActivity(e.app, e.record, e.auth, false, before);
}, "content_items");

onRecordAfterCreateSuccess((e) => {
  require(`${__hooks}/orbit_lib.js`).alertProjectTaskAssignment(e.app, e.record);
  e.next();
}, "project_tasks");

onRecordAfterUpdateSuccess((e) => {
  const before = e.record.original().getString("assignee");
  const after = e.record.getString("assignee");
  if (after && after !== before) {
    require(`${__hooks}/orbit_lib.js`).alertProjectTaskAssignment(e.app, e.record);
  }
  e.next();
}, "project_tasks");

// -- public form submissions ---------------------------------------------------
// honeypot: the hidden "website" field is invisible to humans; bots fill it
onRecordCreateRequest((e) => {
  if (e.record.getString("website") !== "") {
    throw new BadRequestError("Submission rejected.");
  }
  e.next();
}, "form_submissions");

onRecordAfterCreateSuccess((e) => {
  require(`${__hooks}/orbit_lib.js`).handleFormSubmission(e.app, e.record);
  e.next();
}, "form_submissions");

// -- meetings: invite on share, then the timed reminder ladder ----------------
onRecordAfterCreateSuccess((e) => {
  require(`${__hooks}/orbit_lib.js`).alertMeetingCreated(e.app, e.record);
  e.next();
}, "meetings");

// rescheduling clears the sent-flags so the ladder re-runs on the new time
// (must happen BEFORE e.next() — that's what persists the record)
onRecordUpdateRequest((e) => {
  if (e.record.getString("start") !== e.record.original().getString("start")) {
    require(`${__hooks}/orbit_lib.js`).resetMeetingReminders(e.record);
  }
  e.next();
}, "meetings");

// newly shared people get the invite — and only them, so editing a meeting
// doesn't re-invite everyone who already knew about it
onRecordAfterUpdateSuccess((e) => {
  let before = [];
  try { before = e.record.original().getStringSlice("shared_with") || []; } catch (_) {}
  require(`${__hooks}/orbit_lib.js`).alertMeetingCreated(e.app, e.record, before);
  e.next();
}, "meetings");

// -- docs: tell people a document was shared with them ------------------------
onRecordAfterCreateSuccess((e) => {
  // created already carrying people (an import, or a copied share list)
  require(`${__hooks}/orbit_lib.js`).alertDocShared(e.app, e.record, []);
  e.next();
}, "docs");

onRecordAfterUpdateSuccess((e) => {
  let before = [];
  try { before = e.record.original().getStringSlice("shared_with") || []; } catch (_) {}
  require(`${__hooks}/orbit_lib.js`).alertDocShared(e.app, e.record, before);
  e.next();
}, "docs");

// every 5 minutes — morning-of / 30-min / starting-now reminders
cronAdd("orbitMeetingReminders", "*/5 * * * *", () => {
  require(`${__hooks}/orbit_lib.js`).jobMeetingReminders($app);
});

// -- triggers 2–4: leave-aware daily crons + cycle auto-spawn -----------------
// 04:30 UTC = 10:00 IST — office hours start at 10, so nothing fires earlier
cronAdd("orbitDueToday", "30 4 * * *", () => {
  require(`${__hooks}/orbit_lib.js`).jobDueToday($app);
});

cronAdd("orbitTomorrowDigest", "30 13 * * *", () => {
  require(`${__hooks}/orbit_lib.js`).jobTomorrowDigest($app);
});

cronAdd("orbitCycleSpawn", "30 18 * * *", () => {
  require(`${__hooks}/orbit_lib.js`).jobSpawnCycles($app);
});

// 04:35 UTC = 10:05 IST — CRM lead follow-ups, just after the due-today run so
// the two WhatsApp messages don't land in the same second
cronAdd("orbitLeadFollowups", "35 4 * * *", () => {
  require(`${__hooks}/orbit_lib.js`).jobLeadFollowups($app);
});

// every 6 hours — sync Meta ad-account fields (§5)
cronAdd("orbitAdAccountSync", "0 */6 * * *", () => {
  require(`${__hooks}/orbit_lib.js`).jobSyncAdAccounts($app);
});

// Manual job runner (superuser only) — used for testing and one-off reruns:
//   POST /api/orbit/jobs/due-today | digest | spawn
routerAdd(
  "POST",
  "/api/orbit/jobs/{name}",
  (e) => {
    const lib = require(`${__hooks}/orbit_lib.js`);
    const name = e.request.pathValue("name");
    if (name === "due-today") return e.json(200, lib.jobDueToday(e.app));
    if (name === "digest") return e.json(200, lib.jobTomorrowDigest(e.app));
    if (name === "spawn") return e.json(200, lib.jobSpawnCycles(e.app));
    if (name === "lead-followups") return e.json(200, lib.jobLeadFollowups(e.app));
    if (name === "meeting-reminders") return e.json(200, lib.jobMeetingReminders(e.app));
    return e.notFoundError("Unknown job: " + name);
  },
  $apis.requireSuperuserAuth(),
);

// Same reconciliation as the nightly job, scoped to one client.
routerAdd("POST", "/api/orbit/clients/{id}/repair-cycle", (e) => {
  return e.json(200, require(`${__hooks}/orbit_lib.js`).repairCurrentCycle(e.app, e.auth, e.request.pathValue("id")));
}, $apis.requireAuth());

// -- Remote MCP: connection tokens --------------------------------------------
// Mint one for yourself (admins may mint for anyone). The plain token comes
// back exactly once; only its hash is kept.
routerAdd(
  "POST",
  "/api/orbit/mcp/tokens",
  (e) => {
    const body = e.requestInfo().body || {};
    return e.json(200, require(`${__hooks}/orbit_mcp.js`).mintToken(e.app, e.auth, body));
  },
  $apis.requireAuth(),
);

// Used by the remote MCP service to learn whose token it's holding. Superuser
// only: the service authenticates with its own credentials, never a user's.
routerAdd(
  "POST",
  "/api/orbit/mcp/resolve",
  (e) => {
    const body = e.requestInfo().body || {};
    return e.json(200, require(`${__hooks}/orbit_mcp.js`).resolveToken(e.app, body.token));
  },
  $apis.requireSuperuserAuth(),
);

// -- Client portal ------------------------------------------------------------
// Public and unauthenticated by design: the token in the path is the whole
// credential, and it resolves to exactly one client's data server-side. This
// route is the only thing a client's browser ever calls.
routerAdd("GET", "/api/orbit/portal/{token}", (e) => {
  const cycle = String((e.requestInfo().query || {}).period || "");
  return e.json(200, require(`${__hooks}/orbit_portal.js`).portalView(e.app, e.request.pathValue("token"), cycle));
});

// mint / rotate / switch off a client's link (admin + manager)
routerAdd(
  "POST",
  "/api/orbit/portal/manage/{clientId}",
  (e) => {
    const body = e.requestInfo().body || {};
    const lib = require(`${__hooks}/orbit_portal.js`);
    return e.json(200, lib.managePortal(e.app, e.auth, e.request.pathValue("clientId"), body.action || "enable"));
  },
  $apis.requireAuth(),
);

// -- Aquilyn Drive ------------------------------------------------------------
// Orbit's browser never sees DRIVE_API_KEY: it asks these routes, they talk to
// the drive, and the bytes go straight from the designer's machine to R2.
// ?content_item= / ?project_task= also returns the folder Orbit would file
// that particular work under, e.g. "Northwind Solar - August 2026"
routerAdd(
  "GET",
  "/api/orbit/drive/folders",
  (e) => e.json(200, require(`${__hooks}/orbit_drive.js`).folderOptions(e.app, e.auth, e.requestInfo().query || {})),
  $apis.requireAuth(),
);

// create a folder by name (used by "file it somewhere new")
routerAdd(
  "POST",
  "/api/orbit/drive/folder",
  (e) => {
    const body = e.requestInfo().body || {};
    const lib = require(`${__hooks}/orbit_drive.js`);
    return e.json(200, { id: lib.createFolder(e.auth, body.name, body.parentId || "") });
  },
  $apis.requireAuth(),
);

routerAdd(
  "POST",
  "/api/orbit/drive/presign",
  (e) => {
    const body = e.requestInfo().body || {};
    return e.json(200, require(`${__hooks}/orbit_drive.js`).presignUpload(e.app, e.auth, body));
  },
  $apis.requireAuth(),
);

routerAdd(
  "POST",
  "/api/orbit/drive/confirm",
  (e) => {
    const body = e.requestInfo().body || {};
    return e.json(200, require(`${__hooks}/orbit_drive.js`).confirmUpload(e.app, e.auth, body));
  },
  $apis.requireAuth(),
);

routerAdd(
  "PUT",
  "/api/orbit/drive/carousel-order/{id}",
  (e) => {
    const body = e.requestInfo().body || {};
    return e.json(200, require(`${__hooks}/orbit_drive.js`).reorderCarousel(
      e.app, e.auth, e.request.pathValue("id"), body.ids,
    ));
  },
  $apis.requireAuth(),
);

routerAdd(
  "GET",
  "/api/orbit/drive/download/{id}",
  (e) => {
    const inline = String((e.requestInfo().query || {}).inline || "") === "1";
    return e.json(200, require(`${__hooks}/orbit_drive.js`).downloadUrl(e.app, e.auth, e.request.pathValue("id"), inline));
  },
  $apis.requireAuth(),
);

routerAdd(
  "POST",
  "/api/orbit/drive/share",
  (e) => {
    const body = e.requestInfo().body || {};
    return e.json(200, require(`${__hooks}/orbit_drive.js`).createShare(e.app, e.auth, body));
  },
  $apis.requireAuth(),
);

routerAdd(
  "DELETE",
  "/api/orbit/drive/asset/{id}",
  (e) => e.json(200, require(`${__hooks}/orbit_drive.js`).deleteAsset(e.app, e.auth, e.request.pathValue("id"))),
  $apis.requireAuth(),
);

// Tells the UI whether to offer uploads. Admins additionally get the reason it
// isn't working — which needs a live call to the drive, so it's admin-only to
// keep every panel render from pinging them.
routerAdd(
  "GET",
  "/api/orbit/drive/status",
  (e) => {
    const lib = require(`${__hooks}/orbit_drive.js`);

    // Cheap by default — this fires every time anyone opens a post, so it must
    // stay a local env lookup. It used to probe the drive for admins, which
    // put a 20-second network round-trip in front of the panel and broke it
    // whenever the drive was slow.
    const probe = String((e.requestInfo().query || {}).probe || "") === "1";
    if (!probe) return e.json(200, { configured: lib.driveConfigured(), provider: lib.driveProvider() });

    const roles = e.auth ? e.auth.getStringSlice("roles") || [] : [];
    if (roles.indexOf("admin") === -1) throw new ForbiddenError("Admin only.");
    return e.json(200, lib.driveDiagnostics());
  },
  $apis.requireAuth(),
);

// a post going live stamps publishedAt on its assets, so the drive's publish
// tracking stays true without anyone maintaining it by hand
onRecordAfterUpdateSuccess((e) => {
  const before = e.record.original().getString("stage");
  const after = e.record.getString("stage");
  if (after === "published" && before !== "published") {
    try {
      require(`${__hooks}/orbit_drive.js`).markPublished(e.app, e.record.id, new Date().toISOString());
    } catch (err) {
      console.log("[orbit] drive publish stamp skipped:", err); // never block the move
    }
  }
  e.next();
}, "content_items");

// Manually promote a form submission into a CRM lead (admin/manager only) —
// for query forms that turn out to be sales, or a forgotten create-lead toggle.
routerAdd(
  "POST",
  "/api/orbit/forms/convert/{id}",
  (e) => {
    const roles = e.auth ? e.auth.getStringSlice("roles") : [];
    if (roles.indexOf("admin") === -1 && roles.indexOf("manager") === -1) {
      throw new ForbiddenError("Only admin or manager can convert submissions.");
    }
    const leadId = require(`${__hooks}/orbit_lib.js`).convertSubmissionToLead(e.app, e.request.pathValue("id"));
    return e.json(200, { lead: leadId });
  },
  $apis.requireAuth(),
);

// Manual "Sync now" for ad accounts (admin/manager only).
routerAdd(
  "POST",
  "/api/orbit/ad-accounts/sync",
  (e) => {
    const roles = e.auth ? e.auth.getStringSlice("roles") : [];
    if (roles.indexOf("admin") === -1 && roles.indexOf("manager") === -1) {
      throw new ForbiddenError("Admin or manager only.");
    }
    return e.json(200, require(`${__hooks}/orbit_lib.js`).jobSyncAdAccounts(e.app));
  },
  $apis.requireAuth(),
);

routerAdd("GET", "/api/orbit/integrations", (e) => {
  return e.json(200, require(`${__hooks}/orbit_integrations.js`).status(e.auth));
}, $apis.requireAuth());

routerAdd("POST", "/api/orbit/integrations/wubble/check", (e) => {
  return e.json(200, require(`${__hooks}/orbit_integrations.js`).checkWubble(e.auth));
}, $apis.requireAuth());

routerAdd("GET", "/api/orbit/integrations/kitecrm/leads/{id}", (e) => {
  return e.json(200, require(`${__hooks}/orbit_integrations.js`).kiteStatus(e.app, e.auth, e.request.pathValue("id")));
}, $apis.requireAuth());

routerAdd("POST", "/api/orbit/integrations/kitecrm/leads/{id}", (e) => {
  return e.json(200, require(`${__hooks}/orbit_integrations.js`).sendToKite(e.app, e.auth, e.request.pathValue("id")));
}, $apis.requireAuth());
