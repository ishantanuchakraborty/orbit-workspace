#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Orbit } from "./orbit-client.mjs";
import { buildTools } from "./tools.mjs";

/**
 * Orbit as an MCP server — so Claude or ChatGPT can read the pipeline, write
 * copy into a brief, and pull delivery numbers without anyone opening the app.
 *
 * Runs locally over stdio and talks to Orbit over HTTPS as a real user. Two
 * consequences worth knowing: permissions are whatever that person already
 * has, and nothing here needs a service key.
 */

const orbit = new Orbit({
  url: process.env.ORBIT_URL || "https://orbit.aquilyn.in",
  username: process.env.ORBIT_USERNAME,
  password: process.env.ORBIT_PASSWORD,
  readOnly: process.env.ORBIT_READONLY === "1",
});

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
    // Hand the model a usable sentence instead of a stack trace — a failed
    // permission check is information it should act on, not an outage.
    const message =
      err?.response?.message || err?.data?.message || err?.message || String(err);
    return {
      isError: true,
      content: [{ type: "text", text: `Orbit: ${message}` }],
    };
  }
});

// stdout is the protocol channel — anything logged there corrupts it
console.error(
  `[orbit-mcp] ${tools.length} tools · ${orbit.readOnly ? "read-only" : "read/write"} · ${process.env.ORBIT_URL || "https://orbit.aquilyn.in"}`,
);

await server.connect(new StdioServerTransport());
