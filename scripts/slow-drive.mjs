// A drive that answers, but slowly — the situation that broke the assets panel
// when the status check still probed on every render.
//
//   node scripts/slow-drive.mjs [seconds]     default 25
import { createServer } from "node:http";

const DELAY = Number(process.argv[2] || 25) * 1000;

createServer((req, res) => {
  setTimeout(() => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ folders: [] }));
  }, DELAY);
}).listen(8791, "127.0.0.1", () =>
  console.log(`slow drive on http://127.0.0.1:8791 — every call takes ${DELAY / 1000}s`),
);
