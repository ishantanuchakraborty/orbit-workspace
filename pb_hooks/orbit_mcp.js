/// <reference path="../pb_data/types.d.ts" />
//
// Token management for the remote MCP server.
//
// Minting lives here rather than in the Node service so the service never needs
// write access to the token table — it only ever asks "whose token is this?".
// The plain token is returned once and then only its hash exists.

const PREFIX = "orb_";

function hashToken(raw) {
  return $security.sha256(String(raw || ""));
}

/** Mint a connection token for the signed-in user (or, for admins, anyone). */
function mintToken(app, auth, body) {
  const name = String(body.name || "").trim();
  if (!name) throw new BadRequestError("Give the connection a name, e.g. \"Shantanu's ChatGPT\".");

  const roles = auth.getStringSlice("roles") || [];
  const isAdmin = roles.indexOf("admin") !== -1;

  // admins can mint on someone's behalf; everyone else only for themselves
  const targetId = body.user && isAdmin ? String(body.user) : auth.id;
  let target;
  try {
    target = app.findRecordById("users", targetId);
  } catch (_) {
    throw new NotFoundError("User not found.");
  }
  if (!target.getBool("active")) throw new BadRequestError("That user is deactivated.");

  const raw = PREFIX + $security.randomString(40);

  const rec = new Record(app.findCollectionByNameOrId("mcp_tokens"));
  rec.set("user", target.id);
  rec.set("name", name);
  rec.set("token_hash", hashToken(raw));
  rec.set("enabled", true);
  rec.set("read_only", !!body.read_only);
  rec.set("use_count", 0);
  app.save(rec);

  return {
    id: rec.id,
    name: name,
    user: target.getString("full_name"),
    read_only: !!body.read_only,
    // the only time this is ever readable
    token: raw,
  };
}

/**
 * Resolve a token to its owner. Called by the remote MCP service with its own
 * superuser credentials; returns only what that service needs to impersonate.
 */
function resolveToken(app, raw) {
  const value = String(raw || "").trim();
  if (!value.startsWith(PREFIX)) throw new UnauthorizedError("Not a valid Orbit connection token.");

  let rec;
  try {
    rec = app.findFirstRecordByFilter("mcp_tokens", "token_hash = {:h}", { h: hashToken(value) });
  } catch (_) {
    throw new UnauthorizedError("Unknown or revoked connection token.");
  }
  if (!rec.getBool("enabled")) throw new UnauthorizedError("This connection has been switched off.");

  let user;
  try {
    user = app.findRecordById("users", rec.getString("user"));
  } catch (_) {
    throw new UnauthorizedError("The account behind this connection no longer exists.");
  }
  if (!user.getBool("active")) throw new UnauthorizedError("The account behind this connection is deactivated.");

  // best effort — never fail a request over a usage counter
  try {
    rec.set("last_used", new Date().toISOString());
    rec.set("use_count", (rec.getInt("use_count") || 0) + 1);
    app.save(rec);
  } catch (err) {
    console.log("[orbit] mcp token stamp failed:", err);
  }

  return {
    user_id: user.id,
    username: user.getString("username"),
    full_name: user.getString("full_name"),
    roles: user.getStringSlice("roles") || [],
    read_only: rec.getBool("read_only"),
    token_name: rec.getString("name"),
  };
}

module.exports = { mintToken: mintToken, resolveToken: resolveToken };
