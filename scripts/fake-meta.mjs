// A stand-in for Meta's Graph API, shaped like an agency's real setup:
// a couple of ad accounts held directly, two Business Managers, accounts each
// one owns, and client accounts shared with them. Enough to prove Orbit walks
// every edge, pages through them, and doesn't count an account twice.
//
//   node scripts/fake-meta.mjs [port]           default 8792
//   NO_BUSINESS_SCOPE=1 node scripts/fake-meta.mjs   # simulate a token missing
//                                                    # business_management
import { createServer } from "node:http";

const PORT = Number(process.argv[2] || 8792);
const TOKEN = "test-meta-token";
const NO_BUSINESS_SCOPE = process.env.NO_BUSINESS_SCOPE === "1";

const acct = (id, name, extra = {}) => ({
  id: `act_${id}`,
  name,
  account_status: 1,
  disable_reason: 0,
  currency: "INR",
  amount_spent: "125000", // minor units, as strings — the real API's shape
  spend_cap: "0",
  balance: "45000",
  ...extra,
});

const businesses = [
  { id: "100", name: "Aquilyn Digital" },
  { id: "200", name: "Aquilyn Clients" },
];

// the direct edge sees only what a person holds a role on — one account
const direct = [acct("1001", "Aquilyn House Ads", { business: { id: "100", name: "Aquilyn Digital" } })];

const owned = {
  100: [acct("1001", "Aquilyn House Ads"), acct("1002", "Aquilyn Brand")],
  200: [acct("2001", "Northwind Solar")],
};

// what clients have shared with us — the bulk of an agency's accounts, and
// exactly what /me/adaccounts never returns
const client = {
  100: [acct("3001", "Dr Anita Rao"), acct("3002", "Dr Priya Nair")],
  200: [acct("3003", "Mid-Month Co"), acct("3004", "Rolling Ltd"), acct("2001", "Northwind Solar")],
};

const send = (res, code, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(code, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
};

/** Serves one page of two, so the paging loop gets exercised for real. */
function page(res, items, url, base) {
  const after = url.searchParams.get("after");
  if (!after && items.length > 2) {
    return send(res, 200, {
      data: items.slice(0, 2),
      paging: { next: `${base}&after=p2` },
    });
  }
  return send(res, 200, { data: after ? items.slice(2) : items, paging: {} });
}

createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname.replace(/^\/v\d+\.\d+/, "");

  if (url.searchParams.get("access_token") !== TOKEN) {
    return send(res, 401, { error: { message: "Invalid OAuth access token", type: "OAuthException", code: 190 } });
  }

  const base = `http://127.0.0.1:${PORT}/v21.0${path}?access_token=${TOKEN}&limit=100`;

  if (path === "/me/adaccounts") return page(res, direct, url, base);

  if (path === "/me/businesses") {
    if (NO_BUSINESS_SCOPE) {
      return send(res, 403, {
        error: { message: "(#200) Requires business_management permission", type: "OAuthException", code: 200 },
      });
    }
    return page(res, businesses, url, base);
  }

  const owns = path.match(/^\/(\d+)\/owned_ad_accounts$/);
  if (owns) return page(res, owned[owns[1]] ?? [], url, base);

  const clients = path.match(/^\/(\d+)\/client_ad_accounts$/);
  if (clients) return page(res, client[clients[1]] ?? [], url, base);

  return send(res, 404, { error: { message: "Unknown path " + path } });
}).listen(PORT, "127.0.0.1", () =>
  console.log(`fake Meta Graph on http://127.0.0.1:${PORT}/v21.0 (token ${TOKEN})${NO_BUSINESS_SCOPE ? " [no business scope]" : ""}`),
);
