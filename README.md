# Orbit

A self-hosted workspace for client content, recurring retainers, and project delivery. Orbit works without a hosted provider. It defaults to **Orbit Workspace** and can use your own workspace identity.

Optional Wubble connection checks and manual KiteCRM lead handoffs are documented in [Orbit integrations](docs/INTEGRATIONS.md).

- **Team guide:** [docs/SOP.md](docs/SOP.md) — how an agency actually runs on
  Orbit, role by role. Written for the team that built it, so read it as a
  worked example rather than a rulebook.
- **Configuration:** [`.env.example`](.env.example) — every integration is
  optional and defaults to off. Orbit runs with none of it set.
- Backend: **PocketBase** (single binary, SQLite) — the entire backend
- Frontend: React 18 + Vite + TypeScript + Tailwind
- Schema and the reasoning behind it: [SCHEMA.md](SCHEMA.md)

## Local dev quickstart

1. Download PocketBase **v0.39.x** for your platform from
   https://github.com/pocketbase/pocketbase/releases and place the binary in
   the repo root (it's gitignored).
2. `./pocketbase serve` — applies everything in `pb_migrations/` on boot and
   serves the admin UI at http://127.0.0.1:8090/_/
3. First run only: create a superuser
   `./pocketbase superuser upsert you@example.com <password>`
   (superusers are PB-level operators; day-to-day app admins are normal `users`
   records with the `admin` role).
4. Optional schema smoke test (needs the superuser from step 3 to be
   `smoke@test.local` / `Smoke12345!` on a throwaway `pb_data`):
   `node scripts/phase0-smoke.mjs`
5. Frontend: `cd frontend && npm install && npm run dev` → http://localhost:5173
   (talks to PocketBase on 8090 in dev; production build is served by
   PocketBase itself from `pb_public/`, see `frontend/src/lib/pb.ts`).
6. Bootstrap the first app admin (one-time, since public signup is disabled):
   create a `users` record with `roles: ["admin"]` from the PocketBase admin
   UI at http://127.0.0.1:8090/_/ — after that, all user management happens
   in Orbit's own Team screen.

## Orbit from Claude (MCP)

An MCP server in [mcp/](mcp/) puts Orbit inside Claude: read the pipeline,
**write copy straight into a brief**, pull delivery numbers, add CRM leads.
Setup and the full tool list are in [mcp/README.md](mcp/README.md).

It signs in as a **real Orbit user** rather than with a service key, so every
rule the app already enforces applies unchanged — there's no second permission
model to keep in sync, and a leaked config grants exactly what that person
could already do. `ORBIT_READONLY=1` gives a look-but-don't-touch connection
for anyone who only wants reporting.

Two ways in, same tools:

- **Local (stdio)** — Claude Desktop, Claude Code, Cursor. Each person points
  it at their own Orbit login.
- **Remote (HTTP)** — for ChatGPT and anything else hosted. Deploy `mcp/` as
  its own Coolify resource; each person mints a connection token from
  **My Work → Assistant connections**. The service resolves the token and has
  PocketBase *impersonate* that user, so queries still run under their own
  account and Orbit's rules decide what they see.

## Tests

```bash
node scripts/all-smoke.mjs
```

Runs every suite against a locally running PocketBase and prints one summary
(281 checks). Each suite clears its own fixtures first, so they're repeatable
and order-independent — a failure means a real regression rather than a dirty
database.

The two integration suites are skipped unless their stand-in is up. Both exist
because neither Meta nor the drive can be exercised without live credentials,
and an untested integration is one that breaks silently:

```bash
node scripts/fake-drive.mjs     # 8791
node scripts/fake-meta.mjs      # 8792
```

then run PocketBase with all four set:

```bash
DRIVE_API_URL=http://127.0.0.1:8791 DRIVE_API_KEY=test-key \
META_API_URL=http://127.0.0.1:8792/v21.0 META_ACCESS_TOKEN=test-meta-token \
./pocketbase serve
```

**Test the production shape, not the dev server.** `npm run dev` proxies to
PocketBase on a full origin; production serves the built bundle *from*
PocketBase at `/`. That difference has hidden real bugs — build, copy `dist`
to `pb_public/`, and click through there before calling a change done.

## Automation (`pb_hooks/`)

- **Assignment alerts** — assigning a content item or project task notifies the
  assignee (in-app + WhatsApp).
- **Daily crons** (times are UTC in the hook file; shown here in IST — office
  hours start at 10:00, so nothing human-facing fires before then):
  10:00 "due today" per-person list · 10:05 CRM lead follow-ups ·
  19:00 grouped "tomorrow's brief" digest · 00:00 retainer cycle auto-spawn
  (closes the ended cycle, generates the next window, auto-distributes slots).
  The daily digests are leave-aware (`time_off`): people on leave aren't pinged
  and managers/admins are told who's out.
- **Meeting reminders** — a 5-minute cron drives the calendar ladder: a "Today"
  heads-up from 10:00 on the meeting day, "In 30 minutes", and "Starting now"
  (with the join link if one was pasted, else "at <place>"). Each rung stamps
  its own field so it can't repeat; rescheduling clears them so the ladder
  re-runs. Sharing a meeting also notifies the people added to it.
- **WhatsApp via Wubble** — proactive alerts go out as **pre-approved WhatsApp
  templates** (free-form text only works inside WhatsApp's 24h session window,
  which Orbit's alerts fall outside of). Register the templates in
  [docs/WUBBLE_TEMPLATES.md](docs/WUBBLE_TEMPLATES.md), then set on the server:
  `WUBBLE_WEBHOOK_URL` = `https://<wubble-host>/api/v1/send`, `WUBBLE_API_KEY` =
  the `wacrm_…` key (Wubble → Settings → Developer, sent as `Authorization:
  Bearer`), and `WUBBLE_MODE=template` (default). Wubble auto-creates contacts
  for unknown numbers. Unset URL = WhatsApp skipped, **in-app notifications
  always work regardless**. Sends never block writes.
- **Manual job runs** (superuser only, also used by the test suite):
  `POST /api/orbit/jobs/due-today | digest | spawn | lead-followups | meeting-reminders`
- Deactivated users (`active = false`) are blocked from logging in at the API.
- Hook smoke test: `node scripts/phase5-smoke.mjs` (same superuser requirement
  as the Phase 0 test).

## Content — cycle scope

Retainer work is a rolling thing, so the Content screen is scoped to **one
cycle at a time** rather than showing every item ever created. The scope picker
offers `Current cycle` (the default), `Next cycle`, each closed cycle under
**Past cycles**, and `All time`. It's remembered in the URL (`?cycle=<id>`), so
a cycle review is a link you can send someone.

**Clients don't share a calendar.** One runs 13th-to-13th, another rolling 30,
another the calendar month — so "the current cycle" is a different window for
each of them. A bar above the board shows one card per client in a live cycle:
its type, its own window, how far through it is, `published/planned`, and days
left. Cards sort by days remaining so whoever is closest to their deadline reads
first, and go amber when publishing has fallen behind the pace of the cycle.
Clicking one filters the board to that client.

Ad-hoc items — one-offs with no cycle — are placed by publish date against
**their own client's** window, not a union window across every client (with
mixed cycle types that union runs weeks too wide, and one client's leftovers
show up in another's period). So a stray post from last quarter stays off
today's board without disappearing from that quarter's history.

Selecting a past cycle switches the screen into a read-back of that period: a
banner with the window, `N published of M planned`, and a way back. The
calendar view follows the scope, so you land on the right month instead of an
empty grid. Picking a client narrows the history list to that client's cycles.

## Ad accounts — one token, every portfolio

`/me/adaccounts` only returns accounts the **token's user** holds a role on
directly. For an agency that's a small fraction: client accounts are granted
to the *business*, not to a person, which is why a naive integration shows one
or two accounts and looks broken.

The sync walks three sources and dedupes by account id:

1. `/me/adaccounts` — held directly
2. `/{business}/owned_ad_accounts` — accounts each portfolio owns
3. `/{business}/client_ad_accounts` — **accounts clients have shared with us**

…across every business from `/me/businesses`. So **one token covers every
portfolio** — there's no need to paste a token per Business Manager.

The token needs **`ads_read`** and **`business_management`**. Without the
second, listing businesses 403s; rather than fail, the sync falls back to the
directly-held accounts and the result says so — that message is the usual
explanation for "only one account showed up". Prefer a **System User** token
from the agency Business Manager: it doesn't expire the way a user token does.

## Client portal (`portal.aquilyn.in`)

A read-only page showing a client their own cycle — what's planned, what's
live, what's still to come. Enabled per client from their record in Orbit.

**Access is a link, not an account.** A 32-character token; clients open this
once a month and a login they'd have to remember (and we'd have to reset) buys
nothing. Rotate it to invalidate the old one, or switch the portal off — both
take effect on the next request.

**The client's browser never touches a collection.** One public route,
`GET /api/orbit/portal/:token`, resolves the token to exactly one client
server-side and returns a purpose-built payload. Nothing the caller sends can
widen the query — asking for another client's period is a 404. Deliberately
withheld: internal pipeline stages (our eight collapse into their four —
`In progress · Ready · Scheduled · Published`), who is working on what,
remarks, brief bodies, and **draft captions** — a caption only appears once the
post is scheduled or published. Files reach a client only if someone made a
drive share link for them.

**Project work shows alongside the content plan** — shoots, banner sets,
websites — with each project's tasks, milestone, and a done/total bar. It sits
outside the period switcher because it isn't cycle-bound: looking at last month
shouldn't make a website rebuild disappear, and a client whose retainer hasn't
started yet still needs to see the shoot they're booked for. Task states
collapse the same way (`Planned · In progress · Done` — "review" is ours, not
theirs), and task descriptions stay internal since that's where the team writes
notes to each other.

Opening the portal stamps `last_viewed` and a view count on the client's
record, so the team can see whether it's actually being read.

Approvals stay on WhatsApp for now — nothing in the portal asks the client to
do anything.

**Deploying it on its own domain:** the portal is a route in the same SPA
(`/p/<token>`), so point `portal.aquilyn.in` at the same Coolify container as a
second domain — no separate service. Set `VITE_PORTAL_BASE=https://portal.aquilyn.in`
at build time so the links Orbit copies use the portal hostname rather than
`orbit.aquilyn.in`.

Test: `node scripts/portal-smoke.mjs` (35 checks — the payload, and every wall
between one client's token and another's data).

## Aquilyn Drive

Designers upload the finished deliverable straight from the post they're
working on — it lands in [Aquilyn Drive](https://drive.aquilyn.in) (Cloudflare
R2), and Orbit keeps a pointer to it on the content item or project task.

**The key never leaves the server.** `DRIVE_API_KEY` grants full file and
folder access, so it lives only in PocketBase's environment. The browser asks
Orbit for permission, Orbit signs the upload with the drive, and the **bytes go
straight from the designer's machine to R2** — a 400 MB cut never passes
through Orbit at all:

```
browser ──1─► Orbit hooks ──2─► Drive API   (key stays server-side)
        ◄─3── { url, r2Key } ◄─
        ──4── PUT the bytes ──────────────► Cloudflare R2
        ──5─► Orbit ──6─► Drive /files/confirm  →  drive_assets row
```

Orbit re-derives access itself on every call — these routes hold the drive's
key, so "Orbit can reach the drive" must never be mistaken for "this person may
touch this record". You can only attach to work you're assigned or on the
client team for; `drive_assets` rows can't be hand-rolled around the routes.

**Orbit picks the folder.** The drive is organised per client and period, so
the destination is derived rather than chosen: `Northwind Solar - August 2026` from
the post's client and cycle (ad-hoc posts fall back to the publish month, and
project tasks use `Client - Project name`). The folder is created in the drive
the first time that cycle needs one and reused after that. It's preselected in
the picker and can be overridden with any existing folder — a designer hunting
through a long list is how assets end up in the wrong month.

Each asset offers **open**, **copy a client review link** (a no-login drive
share page), and **delete** (which removes the R2 object too, so nothing is
orphaned). Moving a post to `published` stamps `publishedAt` on its assets in
the drive automatically — best effort, and a drive outage never blocks the
stage move.

**Setup** (see the drive's own integration guide for the admin side):

1. Create a MEMBER user `orbit@aquilyn.in` in the drive, then an API key
   acting as it — uploads then show "Orbit" as the uploader.
2. Set on Orbit's server: `DRIVE_API_KEY=aqd_…` (and `DRIVE_API_URL` if it
   isn't `https://drive.aquilyn.in`).
3. **Add `https://orbit.aquilyn.in` to the R2 bucket's CORS policy** — without
   it the browser blocks step 4 and uploads fail with a connection error. This
   is the one step that fails silently-ish, so do it before rollout.

With no key set the feature switches itself off cleanly. The section stays
hidden for everyone except admins, who see *why* — nobody else can act on it,
and a panel that appears and then disappears once the status call lands is
worse than one that never appears.

Test: `node scripts/fake-drive.mjs` in one shell, then run PocketBase with
`DRIVE_API_URL=http://127.0.0.1:8791 DRIVE_API_KEY=test-key`, then
`node scripts/drive-smoke.mjs` (29 checks — the whole round trip against a
stand-in drive, folder derivation and reuse, plus the access walls).

## Docs (`/docs`)

Long-form docs — SOPs, brand guidelines, client notes, process write-ups — in a
word-processor-style editor, with Google-Docs-style sharing.

**The editor** ([`components/DocEditor.tsx`](frontend/src/components/DocEditor.tsx))
is a full writing surface, not the compact brief box: paragraph styles (title →
small heading), bold/italic/underline/strikethrough, text colour and highlight,
four alignments, bulleted/numbered/check lists with indent and outdent, links,
and an **Insert** menu for tables, images, quotes, code blocks and dividers.
Tables get their own contextual bar — add or delete rows and columns, toggle the
header row, merge and split cells, drag column widths, `Tab` between cells.

There's also a **Super table** ([`SuperTable.tsx`](frontend/src/components/SuperTable.tsx)) —
a small Notion-style database block with a calculation row: pick `Sum`,
`Average`, `Min`, `Max`, `Count all`, `Filled` or `Empty` per column and the
footer recomputes live (the dropdown previews every option's result). It's a
TipTap atom node, but it serialises to a plain `<table>` carrying its model in
`data-supertable`, so the reading view, the PDF and the Markdown export all see
an ordinary table and need to know nothing about the extension.
Pictures are dropped, pasted or picked and upload into the doc's own `images`
field, so the HTML references real files instead of carrying base64. It
**autosaves** a beat after you stop typing, with a live word count.

**Folders** are tags, not a tree. A rigid tree forces each doc into exactly one
place and half of them belong in two — a client's brand guide is both
`Clients/Northwind Solar` and `Brand`. A tag containing `/` renders as a nested
folder in the rail, parents are implied (nobody creates `Clients` first), and a
folder's count includes everything filed beneath it. Docs with no tag collect
under **Unfiled**.

**Sharing** is three independent switches, not one ladder — a doc can be "only
me" *and* shared with two colleagues *and* published, all at once:

1. **Base audience** — `Only me` → `Admins only` → `Admins & managers` →
   `Admins, managers & SMMs` → `Everyone on the team`
2. **Specific people** — named colleagues, who get in whatever the base says.
   This is also the only way an external `crm` salesperson ever sees a doc.
3. **Publish to the web** — anyone with the link, no login.

Every doc starts private to its author; each switch is opened deliberately.
Enforcement is in the PocketBase API rules, not the UI: the list rule and the
view rule share one audience expression, so a doc you aren't an audience for is
invisible, not merely unlinked. Published docs render at **`/d/<id>`** without a
login but still **can't be enumerated** anonymously, so the link is the only way
in. Authors and admins can delete; authors, admins and managers can edit.

Adding someone to a doc notifies them (in-app + WhatsApp, template
`orbit_doc_shared`). Only the people *newly* added are messaged — editing a doc
that's already shared doesn't re-ping everyone on it.
Test: `node scripts/doc-share-smoke.mjs` (11 checks).

**Import** takes `.md`, `.txt` and `.docx` — from the library (lands as a new
doc, titled from its leading heading) or from **Insert → Import a file** inside
the editor (drops in at the cursor). Word files go through `mammoth`, Markdown
through `marked`; both load on demand so they cost nothing until someone
actually imports. Pictures embedded in a `.docx` upload into the doc's own
`images` field rather than riding along as base64, which a single photo would
use to blow past the content column. GFM checkboxes become real checklists.

Imported HTML is run through an allowlist sanitizer
([`docImport.ts`](frontend/src/lib/docImport.ts)) before it's stored — docs can
be published to the web, so a file someone was emailed is not trusted input.
Unknown elements are unwrapped rather than dropped, so their words survive.

Export: **`.md`** (client-side HTML→Markdown — headings, nested lists,
checklists, tables, images, links and quotes all survive) and **PDF** via the
browser's print dialog, so there's no PDF dependency to maintain.

PDFs include the workspace name and logo. If configured, the print letterhead
also includes the organization's legal name, registration, tax details, address,
and contact information. Blank fields are omitted rather than borrowing another
company's identity. The letterhead sits outside the read/edit switch, so
printing mid-edit uses the title and summary you see.

See [workspace branding](docs/WORKSPACE_BRANDING.md) for server setup.

Two constraints shaped this. The printed stationery bleeds the masthead off the
paper edge; a browser can't — Chrome clips anything outside the page box, so a
negative margin means the band doesn't print at all. It sits inside the page
margin instead. And the footer is in the normal flow rather than
`position: fixed`, because Chrome lays fixed elements against the page box
rather than the page margin, so a "running" footer prints on top of the body
text from page two onward. Every brand fill carries
`print-color-adjust: exact` so the coral survives Chrome's default of dropping
background graphics.

Access-rule test: `node scripts/docs-smoke.mjs` (48 checks across the role ×
audience matrix, the three switches in combination, anonymous read and
anti-enumeration).

## Deploying on Coolify (orbit.aquilyn.in)

One container: PocketBase serves the API and the built React app (see
[Dockerfile](Dockerfile) — multi-stage, frontend lands in `pb_public/` which
PocketBase serves with SPA index fallback).

1. New Coolify resource → **Dockerfile build** from this repo; container
   port **8080**; domain `orbit.aquilyn.in` (Coolify handles TLS).
2. **Persistent volume → mount at `/app/pb_data`. Non-negotiable:** a
   redeploy without this volume destroys the SQLite database and uploads.
3. Env vars: `WUBBLE_WEBHOOK_URL`, `WUBBLE_API_KEY` (optional until Wubble is
   wired up), `META_ACCESS_TOKEN` (long-lived Meta Marketing API user token for
   the Ad accounts tab — unset = the tab works with manual balances only, sync
   is skipped and the UI says so), and `DRIVE_API_KEY` / `DRIVE_API_URL` for
   Aquilyn Drive uploads. All optional; the rest of the app runs without them.
   **`DRIVE_API_KEY` is server-only** — it carries full drive access and must
   never appear in frontend code or a build arg.
4. First boot: migrations apply automatically. Create the PB superuser with
   `pocketbase superuser upsert <email> <password>` inside the container
   (Coolify terminal), then create the first `admin`-role user record in the
   PB dashboard at `https://orbit.aquilyn.in/_/` — everything after that
   happens in Orbit's own Team screen.
5. **Backups:** PB dashboard → Settings → Backups → configure the S3-compatible
   target + auto-backup cron. SQLite is one file — this single job protects
   everything.
6. Cron times in `pb_hooks/orbit.pb.js` are UTC (10:00/10:05/19:00/00:00 IST, plus meeting reminders every 5 min).

## Licence

Orbit is free software under the **GNU Affero General Public License v3.0** —
see [LICENSE](LICENSE).

In practice: use it, self-host it, change it, run your agency on it. The one
obligation is the "A" in AGPL — if you run a modified Orbit **as a network
service for others**, you have to offer those users your source too. Running it
unmodified, or modified for your own team, asks nothing of you.

## Contributing

Issues and pull requests are welcome. Two things worth knowing before you start:

- **Every integration is optional.** Wubble, object storage, Meta ad accounts
  and the MCP servers all degrade to "switched off" rather than failing. A
  change that makes one of them required will be sent back.
- **There is a smoke suite, and it drives the real thing.** `node
  scripts/all-smoke.mjs` runs each suite against a live PocketBase rather than
  mocks. New behaviour needs a check in there; see `scripts/*-smoke.mjs` for
  the shape.

Commit messages here explain *why*, not what — the diff already says what. If
you're changing something that looks odd, the commit that introduced it usually
tells you what it was working around.
