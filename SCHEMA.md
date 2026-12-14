# Orbit — Phase 0 Schema (for review)

PocketBase **v0.39.6**. Schema lives in [pb_migrations/](pb_migrations/) as three JS migrations that apply automatically on first `pocketbase serve` (and are reproducible on the Coolify deploy):

1. `1752300000_update_users.js` — auth collection: username login, roles, admin-managed passwords
2. `1752300001_create_collections.js` — all ten domain collections + API rules + indexes
3. `1752300002_seed_post_types.js` — seeds Reel / Static / Carousel / Motion Graphic / Story / Blog with their brief templates

## Rule conventions

- **Every role check uses `~` (contains)** — `roles` is multi-select. Social Media Manager is stored as **`smm`** so `roles ~ "manager"` can never false-match it.
- **Row-level gate:** `client.assigned_team ~ @request.auth.id`. A designer on Anita Rao + Brightline Cafe cannot list, view, or subscribe to Northwind Solar's items at all.
- **Field-level locks are UI-only** (PocketBase rules are record-level). Designers/editors get read-only copy fields in React, per the brief.
- **PB superusers bypass all rules** — that's how `pb_hooks` crons write cycles and notifications. The app-level `admin` role is a normal user record with `roles ~ "admin"`.

## Collections

### `users` (auth)
| Field | Type | Notes |
|---|---|---|
| `username` | text, required, **unique** | login identity (`passwordAuth.identityFields = ["username"]`) |
| `password` | (built-in, hashed) | admin sets it via **`manageRule`** — an `admin`-role user can set/change any password through the normal records API, no PB superuser needed, no forced reset |
| `full_name` | text, required | |
| `roles` | select multi | `admin, manager, smm, copywriter, designer, editor` |
| `position` | text | free text |
| `whatsapp_number` | text, pattern `^\+[1-9][0-9]{7,14}$` | E.164, used by Wubble hooks |
| `email` | email (built-in) | optional |
| `active` | bool | |

OAuth2 / OTP / MFA / auth-alert emails **disabled**. Default `name` + `avatar` fields removed. No signup: `createRule` = admin only. `list/view` = any logged-in user (Team page needs it). `update/delete/manage` = admin only — nobody self-promotes or self-resets.

### `time_off`
`user` (→users, cascade), `start_date`, `end_date`, `reason`.
Anyone logged-in can read (leave calendar); create/update/delete = admin, manager, or the user themself.

### `post_types`
`name` (unique), `brief_template` (editor/HTML), `active`.
Read = logged-in; write = **admin only** (Settings screen). Seeded templates:

- **Reel** — Hook / Script / On-screen text / CTA
- **Static** — single Copy block
- **Carousel** — Slide 1 (Cover) … Slide 5 / Final CTA Slide, each with Heading + Body lines
- **Motion Graphic** — Concept / Scene breakdown / Text overlays / CTA
- **Story** — Concept-Copy / CTA-Link
- **Blog** — Title / Intro / Sections / Conclusion

### `clients`
`brand_name`*, `engagement_type`* (`retainer|project|both`), `cycle_type` (`calendar_monthly|date_to_date|rolling_30|project_based`), `cycle_anchor_day` (int 1–31), `account_owner` (→users), `assigned_team` (→users, **multi** — the row-level gate), `status`* (`active|paused|churned`), `notes`.
List = admin/manager OR on `assigned_team` OR `account_owner`. **View** additionally allows anyone assigned a content item or project task for the client (back-relations, migration 1752300004) so their work's client name resolves. Write = admin/manager only.

### `client_deliverables`
`client`* (cascade), `post_type`*, `quantity`* (int ≥1). Unique on (client, post_type).
Read = via parent client visibility; write = admin/manager (the onboarding wizard).

### `cycles`
`client`* (cascade), `start_date`*, `end_date`*, `label`, `status`* (`upcoming|active|closed`), `quota_total` (snapshot at generation).
Read = via client; write = admin/manager (wizard + auto-spawn cron as superuser).

### `content_items` — the heart
`client`* (cascade) · `cycle` (nullable = ad-hoc) · `post_type`* · `post_concept` · `stage`* (`concept → copywriting → copy_review → design → final_review → ready → scheduled → published`) · `assignee` (→users) · **`due_date`** (internally ready) · **`publish_date`** (go-live — deliberately separate) · `platform` (multi: instagram/facebook/youtube/linkedin) · `priority` (`low|normal|high`) · `heading` · `subheading` · `body_richtext` (editor/TipTap) · `caption` · **`reference_url`** (url) **or** **`reference_file`** (1 file, ≤20 MB) — the spec's single "link OR file" field is two columns, rendered as one either/or control in the UI · `remarks` · `is_extra` (over-quota flag).

Rules exactly per brief:
- **list/view/update** = admin/manager OR `assignee = auth` OR `client.assigned_team ~ auth` (update is record-level; copy-field locks in UI)
- **create** = admin, manager, smm, copywriter
- **delete** = admin/manager

Indexes on `cycle`, `publish_date`, `(assignee, due_date)` — burn-down, calendar, and My Work queries.

### `projects` / `project_tasks`
Per brief. Projects: read via client **or by being assigned any task in the project** (`project_tasks_via_project.assignee ?= @request.auth.id`, migration 1752300004 — found in manual testing), write admin/manager. Tasks: read = admin/manager/assignee/team-via-project; **update also allowed for the assignee** (move own task to done); create/delete admin/manager.

### `comments`
`author`* (→users), `body`*, `content_item` (nullable, cascade), `project_task` (nullable, cascade).
Create requires `author = @request.auth.id`. Edit/delete = author or admin/manager. **List/view = any logged-in user** — a per-parent visibility rule across two nullable relations is possible but verbose; for 10 trusted people this follows the brief's "don't over-engineer" call. Flag if you want it tightened.

### `notifications`
`user`* (→users, cascade), `message`*, `link`, `read`.
List/view/update/delete = owner only. **Create rule locked** — only `pb_hooks` (superuser) write them.

## Deployment notes baked in from day one
- Migrations are files → the Coolify container applies them on boot; **`pb_data/` must be a persistent mounted volume** (it is `.gitignore`d).
- Backups: enable PocketBase's built-in scheduled backups to an S3 target once the VPS is up (Phase 6 checklist).

## Open items deliberately deferred
- Cycle auto-spawn cron, WhatsApp hooks → Phase 5 (`pb_hooks/`, not schema).
- No billing fields anywhere on `cycles` — delivery windows only, per scope.
