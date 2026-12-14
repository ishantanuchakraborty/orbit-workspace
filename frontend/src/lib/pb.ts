import PocketBase from "pocketbase";

// Dev: Vite on 5173, PocketBase on 8090.
// Prod: the built frontend is served by PocketBase itself (pb_public), so "/".
const url =
  import.meta.env.VITE_PB_URL ?? (import.meta.env.DEV ? "http://127.0.0.1:8090" : "/");

export const pb = new PocketBase(url);

/**
 * Absolute URL for one of Orbit's own routes.
 *
 * The SDK's baseURL is "/" in production, so `pb.baseURL + "/api/…"` yields
 * "//api/…" — which a browser reads as a protocol-relative URL pointing at a
 * host called "api", and the request quietly goes nowhere. Anything not going
 * through the SDK has to build its path through here.
 */
export const apiUrl = (path: string) => pb.baseURL.replace(/\/+$/, "") + path;

// Lists on dashboards fire in parallel; per-request cancellation keys beat
// the SDK's global auto-cancel heuristics.
pb.autoCancellation(false);
