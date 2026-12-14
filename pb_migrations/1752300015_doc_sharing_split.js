/// <reference path="../pb_data/types.d.ts" />
//
// Doc sharing, split into three independent switches instead of one ladder.
//
// The single `visibility` select forced a choice it shouldn't have: a doc could
// be "specific people" OR "published", never both. Google Docs treats these as
// separate controls and so do we now:
//
//   visibility   — the base audience (private → admin → managers → smm → internal)
//   shared_with  — extra named people, added on top of ANY base audience
//   published    — link sharing on/off, added on top of ANY base audience
//
// The two retired values fold into the new switches:
//   "shared" → private + whoever was already in shared_with
//   "public" → internal + published

migrate((app) => {
  // ---- 1. the new flag -----------------------------------------------------
  let docs = app.findCollectionByNameOrId("docs");
  docs.fields.add(new Field({ name: "published", type: "bool" }));
  app.save(docs);

  // ---- 2. carry existing docs across --------------------------------------
  const legacy = app.findRecordsByFilter("docs", 'visibility = "public" || visibility = "shared"', "", 500, 0);
  for (const r of legacy) {
    if (r.getString("visibility") === "public") {
      r.set("visibility", "internal");
      r.set("published", true);
    } else {
      r.set("visibility", "private"); // shared_with already holds the people
    }
    app.save(r);
  }

  // ---- 3. retire the two values that are now switches ---------------------
  docs = app.findCollectionByNameOrId("docs");
  docs.fields.getByName("visibility").values = ["private", "admin", "managers", "smm", "internal"];

  // ---- 4. rules ------------------------------------------------------------
  const isAdmin = '@request.auth.roles ~ "admin"';
  const isManager = '@request.auth.roles ~ "manager"';
  const isSmm = '@request.auth.roles ~ "smm"';
  const INTERNAL =
    '(@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager" || ' +
    '@request.auth.roles ~ "smm" || @request.auth.roles ~ "copywriter" || ' +
    '@request.auth.roles ~ "designer" || @request.auth.roles ~ "editor")';

  // the three switches are additive — any one of them letting you in is enough
  const audience =
    `@request.auth.id != "" && (` +
    `owner = @request.auth.id || ${isAdmin} || ` +
    `shared_with.id ?= @request.auth.id || ` + // named people, whatever the base
    `(published = true && ${INTERNAL}) || ` +
    `(visibility = "internal" && ${INTERNAL}) || ` +
    `(visibility = "smm" && (${isAdmin} || ${isManager} || ${isSmm})) || ` +
    `(visibility = "managers" && (${isAdmin} || ${isManager}))` +
    `)`;

  docs.listRule = audience; // published docs still aren't enumerable anonymously
  docs.viewRule = `published = true || (${audience})`;
  docs.createRule = `${INTERNAL} && @request.body.owner = @request.auth.id`;
  docs.updateRule = `@request.auth.id != "" && (owner = @request.auth.id || ${isAdmin} || ${isManager})`;
  docs.deleteRule = `@request.auth.id != "" && (owner = @request.auth.id || ${isAdmin})`;

  app.save(docs);
}, (app) => {
  let docs = app.findCollectionByNameOrId("docs");
  docs.fields.getByName("visibility").values = ["private", "shared", "admin", "managers", "smm", "internal", "public"];
  app.save(docs);

  const republish = app.findRecordsByFilter("docs", "published = true", "", 500, 0);
  for (const r of republish) {
    r.set("visibility", "public");
    app.save(r);
  }

  docs = app.findCollectionByNameOrId("docs");
  docs.fields.removeByName("published");
  app.save(docs);
});
