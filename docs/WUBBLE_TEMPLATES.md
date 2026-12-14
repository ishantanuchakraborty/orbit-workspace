# Wubble / WhatsApp templates for Orbit

WhatsApp only lets you send free-form text within **24 hours** of the person
last messaging your business number. Orbit's alerts are proactive and almost
always fall outside that window, so they must go out as **pre-approved
templates** with `{{1}}` placeholders. Register the six below in Wubble
(Settings → Templates, or via Meta), all in the **Utility** category, in
**English**.

The hook fills placeholders positionally via `template_params` (see
`pb_hooks/orbit_lib.js`). **Keep the placeholder order exactly as shown** — the
code passes params in this order. If Wubble/Meta makes you use different
template *names*, set the matching env var and no code change is needed.

> ⚠️ Templates 1–5 are **already approved** — leave their wording alone.
> If you ever write a new template, note that Meta rejects bodies whose static
> text is short relative to the variable count (*"too many variables for its
> length"*). Keep variables few and the surrounding text substantial — that's
> why template 6 uses three variables rather than five.

Once approved, set on the server (Coolify → Environment Variables):

```
WUBBLE_WEBHOOK_URL = https://<your-wubble-host>/api/v1/send
WUBBLE_API_KEY     = wacrm_xxx
WUBBLE_MODE        = template          # default; use "text" only for in-window testing
# optional — only if you named the templates differently:
WUBBLE_TMPL_ASSIGNED      = orbit_task_assigned
WUBBLE_TMPL_DIGEST        = orbit_daily_digest
WUBBLE_TMPL_LEAVE         = orbit_leave_alert
WUBBLE_TMPL_LEAD_FOLLOWUP   = orbit_lead_followup
WUBBLE_TMPL_FORM_SUBMISSION = orbit_form_submission
WUBBLE_TMPL_MEETING         = orbit_meeting_alert
WUBBLE_TMPL_ACTIVITY        = orbit_content_activity

# how loud the pipeline-oversight alert is (template 8): all | stages | off
ORBIT_ACTIVITY_ALERTS = all
```

---

## 1. `orbit_task_assigned`  (Utility)

Fires when a content item or project task is assigned to someone. Placeholder
`{{3}}` is the **stage/status**, so the person knows where the work sits.

**Body:**
```
New task assigned to you in Orbit.

{{1}} — {{2}}
Stage: {{3}}
Due: {{4}}

Open Orbit to view the brief.
```

| Placeholder | Meaning | Example |
|---|---|---|
| `{{1}}` | Post type or task title | `Reel` / `Homepage mockup` |
| `{{2}}` | Client or project | `Dr. Anita Rao` / `Clinic Website Revamp` |
| `{{3}}` | Stage / status | `Design/Edit` / `Copy Review` / `To do` |
| `{{4}}` | Due date | `14 Aug` / `not set` |

**Sample:** `POST /api/v1/send`
```json
{
  "phone": "+919876543210",
  "message_type": "template",
  "template_name": "orbit_task_assigned",
  "template_params": ["Reel", "Dr. Anita Rao", "Design/Edit", "14 Aug"]
}
```

---

## 2. `orbit_daily_digest`  (Utility)

Used by both the 10:00 AM "due today" run and the 7:00 PM "tomorrow's brief"
digest. `{{1}}` is the heading that distinguishes them; `{{2}}` is the grouped,
comma-separated work list (no line breaks — WhatsApp rejects newlines in
placeholders).

**Body:**
```
Orbit reminder — {{1}}

{{2}}

Open Orbit to action these.
```

| Placeholder | Meaning | Example |
|---|---|---|
| `{{1}}` | Heading | `Due today` / `Tomorrow` |
| `{{2}}` | Grouped work | `2× Reel (Anita Rao), 1 Carousel (Northwind Solar)` |

**Sample:**
```json
{
  "phone": "+919876543210",
  "message_type": "template",
  "template_name": "orbit_daily_digest",
  "template_params": ["Tomorrow", "2× Reel (Dr. Anita Rao), Homepage mockup [Clinic Website Revamp]"]
}
```

---

## 3. `orbit_leave_alert`  (Utility)

Goes to managers/admins when someone with due work is on leave.

**Body:**
```
Orbit — team leave notice.

On leave {{1}}: {{2}}
Their due work may need reassigning.
```

| Placeholder | Meaning | Example |
|---|---|---|
| `{{1}}` | Period | `today` / `tomorrow` |
| `{{2}}` | Who is out (with counts) | `Rahul Das (2 due), Priya Sharma (1 due)` |

**Sample:**
```json
{
  "phone": "+919876543210",
  "message_type": "template",
  "template_name": "orbit_leave_alert",
  "template_params": ["tomorrow", "Rahul Das (2 due)"]
}
```

---

## 4. `orbit_lead_followup`  (Utility)

Reminds a CRM lead's owner (including external salespeople) to follow up today.
`{{3}}` is the sales stage. The trailing "By Orbit" line is required — Meta
rejects a template body that ends with a placeholder (see Notes).

**Body:**
```
Follow up today in Orbit CRM.

{{1}} — pitched: {{2}}
Stage: {{3}}
Contact: {{4}}

By Orbit
```

| Placeholder | Meaning | Example |
|---|---|---|
| `{{1}}` | Lead name | `Green Cafe Silchar` |
| `{{2}}` | Interested in / pitched | `Social Media Management, Wubble` |
| `{{3}}` | Sales stage | `New` / `Proposal` |
| `{{4}}` | Lead's contact | `+919812345678` |

**Sample:**
```json
{
  "phone": "+919888800000",
  "message_type": "template",
  "template_name": "orbit_lead_followup",
  "template_params": ["Green Cafe Silchar", "Social Media Management, Wubble", "New", "+919812345678"]
}
```

---

## 5. `orbit_form_submission`  (Utility)

Alerts admins/managers when someone fills a public Orbit form (website
enquiry, Wubble demo request, etc.).

**Body:**
```
New form submission in Orbit.

Form: {{1}}
From: {{2}}
Contact: {{3}}

By Orbit
```

| Placeholder | Meaning | Example |
|---|---|---|
| `{{1}}` | Form title | `Website enquiry` |
| `{{2}}` | Submitter's name | `Green Cafe Silchar` |
| `{{3}}` | Submitter's contact | `+919812345678` |

Env override for the name: `WUBBLE_TMPL_FORM_SUBMISSION`.

---

## 6. `orbit_meeting_alert`  (Utility)

One template covers all four calendar notifications — `{{1}}` is the heading
that distinguishes them, so you only submit this once.

Only **three** variables: who-it's-with is folded into `{{2}}` and the location
into `{{3}}`. A five-variable version was rejected by Meta with *"too many
variables for its length"*, and the hook sends these three.

**Body:**
```
Meeting reminder from Orbit, the Aquilyn internal operating system.

Reminder: {{1}}
Meeting: {{2}}
Schedule: {{3}}

Open Orbit to see the agenda, notes and everyone invited to this meeting.
```

| Placeholder | Meaning | Example |
|---|---|---|
| `{{1}}` | Which alert | `New meeting` / `Today` / `In 30 minutes` / `Starting now` |
| `{{2}}` | Title, plus who it's with | `Client review with Dr. Anita Rao` |
| `{{3}}` | When (IST), plus where | `Tue 28 Jul, 15:00 · Join: https://meet.google.com/abc-defg-hij` |

`{{3}}` reads `… · Join: <link>` when a link was pasted into Location, and
`… · at <place>` when a place was written instead.

**Sample:**
```json
{
  "phone": "+919876543210",
  "message_type": "template",
  "template_name": "orbit_meeting_alert",
  "template_params": ["In 30 minutes", "Client review with Dr. Anita Rao", "Tue 28 Jul, 15:00 · Join: https://meet.google.com/abc-defg-hij"]
}
```

Env override for the name: `WUBBLE_TMPL_MEETING`.

---

## 7. `orbit_doc_shared`

Fires when someone adds you to a document in Docs. Only the people *newly*
added are messaged — re-saving a doc doesn't re-ping everyone already on it.

**Category:** Utility · **Language:** English

**Body:**
```
A document was shared with you in Orbit.

{{1}} shared: {{2}}

Open Orbit to read it.
```

| Placeholder | Meaning | Example |
| --- | --- | --- |
| `{{1}}` | Who shared it | `Shantanu Chakraborty` |
| `{{2}}` | Document title | `Reel production SOP` |

**Sample:**
```json
{
  "phone": "+919876543210",
  "message_type": "template",
  "template_name": "orbit_doc_shared",
  "template_params": ["Shantanu Chakraborty", "Reel production SOP"]
}
```

Env override for the name: `WUBBLE_TMPL_DOC_SHARED`.

---

## 8. `orbit_content_activity`  (Utility)

Fires for admins and managers whenever anyone creates, edits or moves a content
post — the pipeline-oversight alert. The person who made the change doesn't get
one about their own click.

**This is the highest-volume template by a wide margin.** Every save of a post
sends one to every admin and manager. If it becomes too much, set
`ORBIT_ACTIVITY_ALERTS=stages` on the server for creates and stage moves only,
or `off` to leave just the in-app bell. No redeploy, no code change.

**Body:**
```
There's been a change on the content pipeline in Orbit.

What happened: {{1}}
Post: {{2}}
By: {{3}}

Open Orbit to review it.
```

- `{{1}}` — what changed: `Created`, `Moved to Copy Review`, or
  `Edited: caption, due date`
- `{{2}}` — which post: `Reel for Northwind Solar`
- `{{3}}` — who did it: `Rahul Sharma`

**Example payload:**
```json
{
  "phone": "+9198...",
  "message_type": "template",
  "template_name": "orbit_content_activity",
  "template_params": ["Moved to Copy Review", "Reel for Northwind Solar", "Rahul Sharma"]
}
```

Env override for the name: `WUBBLE_TMPL_ACTIVITY`.

---

## Notes

- **A template body may not start or end with a placeholder** — Meta rejects it.
  Every body here ends with a static line (e.g. "Open Orbit to view the brief.",
  "By Orbit"). This is text only — it doesn't change the `template_params` the
  hook sends, so no code change is needed if you tweak the wording.
- **In-app notifications are unaffected** — the bell always shows the full
  readable message regardless of WhatsApp template state, so Orbit is fully
  usable even before templates are approved.
- Template approval by Meta typically takes minutes to a few hours. Until then,
  set `WUBBLE_MODE=text` to test WhatsApp with someone who has messaged the
  number in the last 24h; switch back to `template` (or unset it) for
  production.
- The hook strips newlines/tabs and blanks from every parameter before sending
  (`cleanParam`), since Meta rejects those — a missing value becomes `-`.
