#!/usr/bin/env node
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import PocketBase from "pocketbase";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { MAX_SLIDE_BASE64_CHARS, Orbit } from "./orbit-client.mjs";
import { buildTools } from "./tools.mjs";

/**
 * Orbit over HTTP, for assistants that can't run a local process — ChatGPT
 * among them.
 *
 * The security shape is the same as the stdio server, reached differently.
 * There, the config held a person's own login. Here a caller presents a
 * connection token; Orbit says whose it is; and this service asks PocketBase to
 * **impersonate that user** for a short-lived session. Every rule the app
 * enforces then applies exactly as it would in the browser.
 *
 * What that buys: this service never decides what anyone may see. It has a
 * superuser credential purely to mint the impersonated session, and if that
 * were the whole authorisation story a bug here would expose everything. It
 * isn't — the impersonated token is what all the queries run under.
 *
 * Env:
 *   ORBIT_URL           https://orbit.aquilyn.in
 *   ORBIT_SUPERUSER     PocketBase superuser email
 *   ORBIT_SUPERUSER_PASSWORD
 *   PORT                default 8080
 *   MCP_PUBLIC_URL      for the discovery document (optional)
 */

const ORBIT_URL = process.env.ORBIT_URL || "https://orbit.aquilyn.in";
const SU_EMAIL = process.env.ORBIT_SUPERUSER;
const SU_PASSWORD = process.env.ORBIT_SUPERUSER_PASSWORD;
const PORT = Number(process.env.PORT || 8080);
const IMPERSONATE_SECONDS = 900; // 15 minutes; a session is one conversation turn

// /health has to answer "is this the build I just pushed?" without a token.
// Without these two, a container that never redeployed is indistinguishable
// from one that did, and you end up debugging the client instead of the deploy.
// buildTools never touches its argument at construction time — only handlers do.
const STARTED = new Date().toISOString();
const TOOL_COUNT = buildTools(null).length;

if (!SU_EMAIL || !SU_PASSWORD) {
  console.error("[orbit-mcp-remote] ORBIT_SUPERUSER and ORBIT_SUPERUSER_PASSWORD are required.");
  process.exit(1);
}

/* --------------------------------------------------------------- superuser */

const admin = new PocketBase(ORBIT_URL);
admin.autoCancellation(false);

async function adminReady() {
  if (admin.authStore.isValid) return;
  await admin.collection("_superusers").authWithPassword(SU_EMAIL, SU_PASSWORD);
}

/** Ask Orbit whose token this is. Orbit does the checking, not us. */
async function resolveToken(token) {
  await adminReady();
  return admin.send("/api/orbit/mcp/resolve", {
    method: "POST",
    body: { token },
  });
}

/**
 * An Orbit client acting as that user.
 *
 * Impersonation is what keeps this honest: the queries below run under a token
 * scoped to one person, so the collection rules do the authorisation instead of
 * code in this file.
 */
async function orbitFor(identity) {
  await adminReady();
  const impersonated = await admin.collection("users").impersonate(identity.user_id, IMPERSONATE_SECONDS);

  const orbit = new Orbit({
    url: ORBIT_URL,
    username: identity.username,
    password: "unused", // never used — the impersonated token is already valid
    readOnly: identity.read_only,
  });
  orbit.pb = impersonated;
  orbit.pb.autoCancellation(false);
  // the base class re-authenticates when the store looks invalid; it won't
  // here, but make the failure obvious rather than silently wrong
  orbit.ready = async () => {
    if (!orbit.pb.authStore.isValid) throw new Error("This connection expired. Try again.");
  };
  return orbit;
}

/* -------------------------------------------------------------- http utils */

const json = (res, code, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    "Access-Control-Allow-Origin": "*",
  });
  res.end(payload);
};

// Allow one slide per authenticated request, with slack for the JSON envelope.
const MAX_REQUEST_BYTES = MAX_SLIDE_BASE64_CHARS + 64 * 1024;
const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_REQUEST_BYTES) {
        reject(Object.assign(new Error("Request too large. Upload one image of at most 5 MiB per call."), { httpStatus: 413 }));
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString() || "{}";
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Body is not valid JSON"));
      }
    });
    req.on("error", reject);
  });

/** `Authorization: Bearer orb_…`, or `?token=` for clients that can't set headers. */
function tokenFrom(req, url) {
  const header = req.headers.authorization || "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return url.searchParams.get("token") || "";
}

/* ------------------------------------------------------------------ server */

function buildMcpServer(orbit, identity) {
  const tools = buildTools(orbit);
  const byName = new Map(tools.map((t) => [t.name, t]));

  const server = new Server(
    { name: "orbit", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const tool = byName.get(req.params.name);
    if (!tool) throw new Error(`Unknown tool: ${req.params.name}`);
    try {
      return await tool.handler(req.params.arguments ?? {});
    } catch (err) {
      const message = err?.response?.message || err?.data?.message || err?.message || String(err);
      console.error(`[orbit-mcp-remote] ${identity.username} · ${req.params.name}: ${message}`);
      return { isError: true, content: [{ type: "text", text: `Orbit: ${message}` }] };
    }
  });

  return server;
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version",
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
    });
    return res.end();
  }

  if (url.pathname === "/health")
    return json(res, 200, { ok: true, orbit: ORBIT_URL, tools: TOOL_COUNT, started: STARTED });

  if (url.pathname !== "/mcp") return json(res, 404, { error: "Not found. The MCP endpoint is /mcp" });

  const token = tokenFrom(req, url);
  if (!token) {
    res.writeHead(401, {
      "Content-Type": "application/json",
      "WWW-Authenticate": 'Bearer realm="Orbit"',
      "Access-Control-Allow-Origin": "*",
    });
    return res.end(JSON.stringify({ error: "Missing connection token. Send Authorization: Bearer orb_…" }));
  }

  let identity;
  try {
    identity = await resolveToken(token);
  } catch (err) {
    const message = err?.response?.message || err?.message || "Invalid connection token.";
    return json(res, 401, { error: message });
  }

  try {
    const orbit = await orbitFor(identity);
    const server = buildMcpServer(orbit, identity);

    // Stateless: one transport per request. A hosted assistant may hit any
    // instance behind a load balancer, and session affinity is a problem we
    // don't need to have.
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      transport.close();
      server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, await readBody(req));
  } catch (err) {
    console.error("[orbit-mcp-remote] request failed:", err);
    if (!res.headersSent) json(res, err?.httpStatus || 500, { error: String(err?.message || err) });
  }
}).listen(PORT, () => {
  console.error(
    `[orbit-mcp-remote] listening on :${PORT} · orbit ${ORBIT_URL} · ${TOOL_COUNT} tools · endpoint /mcp · session ${randomUUID().slice(0, 8)}`,
  );
});
