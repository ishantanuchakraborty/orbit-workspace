# Orbit MCP server

Lets Claude (or any MCP client) work inside Orbit: read the pipeline, write
copy into a brief, pull delivery numbers, add CRM leads — without opening the
app.

```
You: "Write the caption for Northwind Solar's next reel, in their brand voice."

Claude: reads the brand doc → reads the post's brief → writes the caption
        back into Orbit → moves it to Copy Review
```

## How it's wired

It signs in with **a real Orbit account**, not an admin key. Everything Orbit
already enforces applies unchanged: a designer's connection sees the clients
they're on and nothing else, and can only move the stages their role allows.
There's no second permission model, and a leaked config grants exactly what
that person could already do.

Runs locally over stdio and talks to Orbit over HTTPS. Nothing is hosted.

## Setup (Claude Desktop)

1. Clone the repo somewhere permanent and install:

   ```bash
   cd orbit/mcp
   npm install
   ```

2. Add it to your Claude Desktop config —
   `%APPDATA%\Claude\claude_desktop_config.json` on Windows,
   `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS:

   ```json
   {
     "mcpServers": {
       "orbit": {
         "command": "node",
         "args": ["C:\\path\\to\\orbit\\mcp\\index.mjs"],
         "env": {
           "ORBIT_URL": "https://orbit.aquilyn.in",
           "ORBIT_USERNAME": "your-orbit-username",
           "ORBIT_PASSWORD": "your-orbit-password"
         }
       }
     }
   }
   ```

3. Restart Claude Desktop. "orbit" appears under the tools icon.

Set `"ORBIT_READONLY": "1"` for a connection that can look but not touch —
worth doing for anyone who only wants reporting.

Same config shape works for Claude Code, Cursor, and anything else that speaks
stdio MCP.

## Setup (ChatGPT, and anything else hosted)

ChatGPT can't run a local process, so it needs the **remote** server:
`remote.mjs`, deployed once and shared by the team.

### Deploy it

New Coolify resource → **Dockerfile build**, base directory `mcp/`, container
port **8080**, domain `mcp.aquilyn.in`. Env:

```bash
ORBIT_URL=https://orbit.aquilyn.in
ORBIT_SUPERUSER=<pocketbase superuser email>
ORBIT_SUPERUSER_PASSWORD=<its password>
```

It's a separate resource from Orbit on purpose: it faces the internet, holds a
superuser credential, and restarting it shouldn't take the app down. The domain
must be on **that** resource — if `mcp.aquilyn.in` is listed under the Orbit
resource, every request lands on PocketBase instead and clients report
nonsense. Check before anything else:

```bash
curl https://mcp.aquilyn.in/health
```

```json
{"ok":true,"orbit":"https://orbit.aquilyn.in","tools":16,"started":"2026-08-22T09:36:44Z"}
```

That's this service. HTML, or `{"message":"API is healthy."}`, is Orbit
answering on the wrong domain.

`tools` and `started` are there to answer the question you'll actually have
after a push: **did this container rebuild?** A tool count that hasn't moved,
or a start time older than the commit, means the deploy never ran — go and hit
Redeploy rather than debugging the client. Neither needs a token, which is the
point: you can check it before you've got one.

### Each person connects with their own token

In Orbit, **My Work → Assistant connections → Create**. The token is shown
once — only its hash is stored, so a lost one is replaced, never recovered.

In ChatGPT: Settings → Connectors → add a custom MCP connector with

```
https://mcp.aquilyn.in/mcp?token=orb_…
```

and Authentication set to **No Auth**.

The token goes in the URL because ChatGPT's connector dialog has nowhere to put
a header — the choices are OAuth, No Auth, or Mixed, and picking OAuth makes it
go looking for a discovery document this service doesn't publish ("does not
implement OAuth"). Clients that *can* set headers — Claude, Cursor, curl —
should send `Authorization: Bearer orb_…` instead and leave the URL clean.

A token in a URL is a little more exposed than one in a header: it rides along
in the connector's saved config and can end up in a proxy log. It's still one
person's token, revocable from My Work, so treat it the way you'd treat a
portal link rather than a password.

### Why one shared service is still safe

The token says who you are. The service asks Orbit whose it is, then has
PocketBase **impersonate that user** for a 15-minute session — so every query
runs under your own account and Orbit's rules decide what you see. The service
never makes an authorisation decision of its own; it holds a superuser
credential purely to mint that impersonated session.

Consequences worth knowing:

- Revoking a connection takes effect on the **next request**.
- Deactivating someone in Team kills their connections too.
- Tick **Read-only** when creating, for a connection that can report but not
  change anything.

## What it can do

| Tool | For |
|---|---|
| `orbit_whoami` | Who this connection is, and what it may do |
| `orbit_list_clients` | Clients, engagement, where their cycle stands |
| `orbit_cycle_status` | "How are we doing on Northwind Solar this month?" |
| `orbit_list_posts` | Find posts by client, stage, or assigned to me |
| `orbit_get_post` | The full brief for one post |
| `orbit_list_carousel_slides` | See a carousel post's attached slides and order |
| `orbit_upload_carousel_slide` | Upload one attached PNG, JPEG or WebP (at most 5 MiB) to a carousel post |
| `orbit_reorder_carousel_slides` | Save the order of the post's uploaded image slides |
| `orbit_write_post_copy` | **Write heading / subheading / body / caption** |
| `orbit_update_post_plan` | **Assignee, due date, publish date, priority, remarks** — admin/manager |
| `orbit_move_post_stage` | Hand a post to the next stage |
| `orbit_add_comment` | Record a decision where the team will find it |
| `orbit_list_team` | Turn "Shantanu" into someone work can be assigned to |
| `orbit_search_docs` | Find brand guidelines and SOPs |
| `orbit_get_doc` | Read one, as plain text |
| `orbit_report` | Published vs planned per client, and who's behind pace |
| `orbit_my_work` | "What should I do today" |
| `orbit_list_leads` / `orbit_create_lead` | CRM |

Only the fields you pass are written, so asking for a caption doesn't wipe the
heading someone else wrote.

### The one rule that isn't Orbit's

Everything else here defers to the collection rules — that's the whole design.
`orbit_update_post_plan` is the exception: PocketBase would let the assignee, or
anyone on the client's team, reassign a post, and this refuses unless the
connection holds **admin** or **manager**. Handing your own work to someone else
is a sentence away in a chat window and three deliberate clicks in the UI, and
those aren't the same risk.

So a designer's or copywriter's connection can read a post and move its stage,
but can't change who it's on or when it's due. If that turns out to be too
tight, the check is one line in `tools.mjs` — but loosening it means the app and
the assistant disagree in the other direction, so decide it once rather than per
person. Read-only still wins over everything: an admin's read-only connection
gets refused before the role is even looked at.

## Things worth telling the team

- **Read the brand doc first.** `orbit_search_docs` then `orbit_get_doc` is
  what makes generated copy sound like the client instead of like an AI. It's
  worth saying so in the prompt.
- **It writes into the real brief.** Copy written this way is what the designer
  builds from — review it in Orbit the same as anyone's.
- Failures come back as sentences ("You don't have access to that content
  item"), so the model can explain rather than retry blindly.

## Testing

```bash
./pocketbase serve
node scripts/mcp-smoke.mjs          # local, over stdio      (29 checks)
node scripts/mcp-remote-smoke.mjs   # hosted, over HTTP      (36 checks)
```

Both drive the server the way a real client does. The remote suite spends most
of its effort on isolation: two designers on different clients, proving one
token can't list the other's client, can't see their posts, and can't reach one
by naming its id — plus that revoking a token and deactivating a user both cut
access on the next request. It also proves the assignment gate from both sides:
a designer's connection is refused and the record doesn't move, an admin's goes
through and lands in Orbit.


### Upload a carousel from chat

Attach the actual JPG, PNG or WebP slide files and identify the client/post. A
client with attachment or workspace access passes each file's standard base64
bytes to `orbit_upload_carousel_slide`; send one file per call in the desired
order. Then list the slides to verify names and order, or reorder using their
asset IDs. Read-only connections cannot upload or reorder. No tool publishes or
moves the post. Use Orbit's multi-file uploader for larger files or MCP clients
that cannot read attachments or send a payload of this size.

After deploying, check that both the Orbit app and the separate remote MCP
service are updated. Refresh or reconnect an already-installed custom connector
if its tool list still shows the old set.

The remote carousel smoke runs with `RUN_MCP_CAROUSEL_SMOKE=1` and an isolated
PocketBase configured to use `scripts/fake-drive.mjs`; never run it against
production.
