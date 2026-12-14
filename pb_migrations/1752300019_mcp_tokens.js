/// <reference path="../pb_data/types.d.ts" />
//
// Tokens for the remote MCP server — how ChatGPT (or any hosted assistant)
// proves which Orbit user it is acting for.
//
// Only the SHA-256 of the token is stored, so a database dump doesn't hand
// anyone a working credential and a lost token can only be replaced, never
// recovered. The token itself is shown once, at the moment it's minted.
//
// A token is not a second permission model: the remote server exchanges it for
// an impersonated session as its owner, and every rule Orbit already enforces
// applies from there. Revoking takes effect on the next request.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const usersId = app.findCollectionByNameOrId("users").id;

  app.save(new Collection({
    name: "mcp_tokens",
    type: "base",
    fields: [
      { name: "user", type: "relation", collectionId: usersId, maxSelect: 1, required: true, cascadeDelete: true },
      { name: "name", type: "text", required: true, max: 80 }, // "Shantanu's ChatGPT"
      { name: "token_hash", type: "text", required: true, max: 64 },
      { name: "enabled", type: "bool" },
      { name: "read_only", type: "bool" }, // a reporting-only connection
      { name: "last_used", type: "date" },
      { name: "use_count", type: "number" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_mcp_tokens_hash ON mcp_tokens (token_hash)",
      "CREATE INDEX idx_mcp_tokens_user ON mcp_tokens (user)",
    ],
    // you can see your own connections; admins see everyone's, so a leaver's
    // tokens can be found and cut off
    listRule: `@request.auth.id != "" && (user = @request.auth.id || ${isAdmin})`,
    viewRule: `@request.auth.id != "" && (user = @request.auth.id || ${isAdmin})`,
    // minted only by /api/orbit/mcp/tokens — never hand-written
    createRule: null,
    updateRule: null,
    // revoking is deleting, and you may revoke your own
    deleteRule: `@request.auth.id != "" && (user = @request.auth.id || ${isAdmin})`,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("mcp_tokens"));
});
