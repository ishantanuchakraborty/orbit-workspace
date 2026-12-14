# Review decision alerts via Wubble

Orbit always records review decisions and keeps the full feedback inside the
authenticated team view. This optional channel sends an approved WhatsApp
template to selected, opted-in **team members**, not to clients. It does not
send a client caption, comment body, title, attachment, public review link, or
archive token. The WhatsApp link opens the exact version in Orbit after sign-in.

The post’s current assignee and client Account Owner are selected automatically
when their accounts are active and internal. WhatsApp delivery still requires
permission for the saved work number; a saved number or a prior reminder alone
is not proof of permission. There is no need for a second opt-in if the team
member has already given permission that covers review alerts: an admin or
manager can record that permission for them.

### Turn it on

1. For alerts naming the client, use the [two exact v2 templates](WUBBLE_REVIEW_TEMPLATES.md). Both must be approved and configured together. Orbit fills client name, exact version, then a staff-only URL. Existing legacy template pairs keep their two variables (version and staff URL) and do not include client names. Mixing a v2 name with a legacy name disables delivery.
2. Wubble integration uses its existing `WUBBLE_WEBHOOK_URL` (the final exact
   HTTPS `/api/v1/send` endpoint without redirects) and `WUBBLE_API_KEY` from the
   Orbit secret store. See the [Wubble Developer API](https://aquilyn.in/2026/06/08/wubble-developer-api-announcement/).
3. Set `WUBBLE_TMPL_REVIEW_APPROVED` and `WUBBLE_TMPL_REVIEW_CHANGES` to the two
   distinct approved template names. Set `ORBIT_PUBLIC_URL` to the exact HTTPS
   Orbit origin, without a path or trailing slash. This feature ignores
   `WUBBLE_MODE`; it cannot send free-form WhatsApp messages.
4. In Orbit, open **Team → Review alerts on WhatsApp**. Staff opt in for their
   own saved work number. Admins and managers can select a staff member and
   record a confirmed opt-in (only after that person agrees). Check the saved
   country code and number first. Wubble can automatically create a contact
   for a previously unknown number. A changed work number must be confirmed
   again before it receives new alerts. This does not grant review access.
5. Set `REVIEW_WUBBLE_ENABLED=true` only after the preceding checks. It remains
   the workspace-level on/off switch. The existing Wubble credentials and
   approved template names stay on the server. No per-staff environment IDs
   are required for new opt-ins. Setting a staff preference to **Off**
   overrides any old `REVIEW_WUBBLE_USER_IDS` entry and skips that member's
   queued alerts. Already-sending alerts may still arrive. For existing staff
   with neither On nor Off saved, the old ID list works as a fallback.
   Assignment reminders are unaffected.

### Delivery and privacy

- New eligible decisions enter a local outbox in the same database transaction.
  The worker checks every five minutes and rechecks eligibility, opt-in, active
  account, and the original selected work number before dispatch. It sends at
  most once per version and opted-in phone, and skips alerts older than one hour
  instead of sending a backlog.
- `accepted` means Wubble acknowledged the HTTP request, not that WhatsApp
  delivered it. `rejected`, `skipped`, and `uncertain` are terminal; in
  particular, timeouts or interrupted attempts are **not** automatically
  retried. Check Wubble's message logs before sending any manual replacement.
- The protected `review_wubble_queue` collection is visible only to PocketBase
  superusers. It keeps no WhatsApp message text, review comments, readable phone
  number, link, token, or provider response. Its paired review cleanup also
  removes related queue history. Review decisions and in-app notices continue
  independently when this channel is disabled or a send fails.
