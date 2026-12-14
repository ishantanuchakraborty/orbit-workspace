/// <reference path="../pb_data/types.d.ts" />
//
// Knowledge base — team SOPs, brand guidelines, client notes, process docs.
//
// Sharing is one `visibility` setting per doc, from tightest to widest:
//   private   — just the author (admins can always read)
//   shared    — only the specific people in shared_with
//   admin     — admins only
//   managers  — admins + managers
//   smm       — admins + managers + social media managers
//   internal  — everyone on staff (no external CRM salespeople)
//   public    — anyone with the link, no login (published like a Google Doc)
//
// Enforced at the API, not just the UI: a doc you're not an audience for
// simply doesn't exist for you. Public docs are viewable without auth but are
// NOT listable — no enumerating the knowledge base from outside.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const isManager = '@request.auth.roles ~ "manager"';
  const isSmm = '@request.auth.roles ~ "smm"';
  // any internal (non-CRM) role — external salespeople never see docs
  const INTERNAL =
    '(@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager" || ' +
    '@request.auth.roles ~ "smm" || @request.auth.roles ~ "copywriter" || ' +
    '@request.auth.roles ~ "designer" || @request.auth.roles ~ "editor")';

  const usersId = app.findCollectionByNameOrId("users").id;
  const clientsId = app.findCollectionByNameOrId("clients").id;

  // the audience test for a signed-in reader
  const audience =
    `@request.auth.id != "" && (` +
    `owner = @request.auth.id || ${isAdmin} || ` +
    `(visibility = "public" && ${INTERNAL}) || ` +
    `(visibility = "internal" && ${INTERNAL}) || ` +
    `(visibility = "smm" && (${isAdmin} || ${isManager} || ${isSmm})) || ` +
    `(visibility = "managers" && (${isAdmin} || ${isManager})) || ` +
    `(visibility = "shared" && shared_with.id ?= @request.auth.id)` +
    `)`;

  app.save(new Collection({
    name: "docs",
    type: "base",
    fields: [
      { name: "title", type: "text", required: true, max: 200 },
      { name: "content", type: "editor", maxSize: 500000 }, // rich text (TipTap HTML)
      { name: "summary", type: "text", max: 500 }, // one-line blurb for the list
      { name: "category", type: "select", maxSelect: 1, required: true, values: ["sop", "brand", "client_notes", "process", "other"] },
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, cascadeDelete: false }, // optional: ties a doc to a client
      { name: "owner", type: "relation", collectionId: usersId, maxSelect: 1, required: true, cascadeDelete: false },
      { name: "visibility", type: "select", maxSelect: 1, required: true, values: ["private", "shared", "admin", "managers", "smm", "internal", "public"] },
      { name: "shared_with", type: "relation", collectionId: usersId, maxSelect: 50 },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_docs_category ON docs (category)",
      "CREATE INDEX idx_docs_owner ON docs (owner)",
    ],
    listRule: audience, // public docs aren't enumerable by anonymous readers
    viewRule: `visibility = "public" || (${audience})`,
    // any internal staff may write a doc, but only as themselves
    createRule: `${INTERNAL} && @request.body.owner = @request.auth.id`,
    // the author keeps control; admins/managers can maintain the library
    updateRule: `@request.auth.id != "" && (owner = @request.auth.id || ${isAdmin} || ${isManager})`,
    deleteRule: `@request.auth.id != "" && (owner = @request.auth.id || ${isAdmin})`,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("docs"));
});
