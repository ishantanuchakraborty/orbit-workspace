/// <reference path="../pb_data/types.d.ts" />
//
// Client portals — a read-only window for the client onto their own cycle.
//
// Access is a long random token in the URL, not an account. Clients open this
// once a month; a login they'd have to remember (and we'd have to reset) buys
// nothing over a link we can rotate or switch off in one click.
//
// Nothing here is readable by the portal itself. The public routes in
// orbit_portal.js resolve the token server-side and return a purpose-built
// payload, so the client's browser never talks to a collection and can't ask
// for anyone else's data.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const isManager = '@request.auth.roles ~ "manager"';
  const clientsId = app.findCollectionByNameOrId("clients").id;

  app.save(new Collection({
    name: "client_portals",
    type: "base",
    fields: [
      { name: "client", type: "relation", collectionId: clientsId, maxSelect: 1, required: true, cascadeDelete: true },
      { name: "token", type: "text", required: true, min: 24, max: 64 },
      { name: "enabled", type: "bool" },
      { name: "last_viewed", type: "date" }, // whether they actually look
      { name: "view_count", type: "number" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_client_portals_token ON client_portals (token)",
      "CREATE UNIQUE INDEX idx_client_portals_client ON client_portals (client)",
    ],
    // the team can see whether a portal exists and when it was last opened
    listRule: `@request.auth.id != "" && (${isAdmin} || ${isManager})`,
    viewRule: `@request.auth.id != "" && (${isAdmin} || ${isManager})`,
    // tokens are minted server-side by /api/orbit/portal/manage — never chosen
    createRule: null,
    updateRule: null,
    deleteRule: null,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("client_portals"));
});
