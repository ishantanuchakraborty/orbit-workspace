# Orbit integrations

Orbit can be self-hosted without any integration keys. Content, projects, and
manual approvals still work. Optional integrations are discoverable under
**Settings → Integrations**. Credentials are deployment secrets, not values
pasted into Orbit's browser or committed to Git.

## Wubble · WhatsApp alerts

1. In Wubble, create a key under **Settings → Developer**.
2. On the Orbit service, set `WUBBLE_WEBHOOK_URL` to your Wubble
   `https://…/api/v1/send` endpoint and set `WUBBLE_API_KEY` in the secret store.
3. Configure the [approved WhatsApp templates](WUBBLE_TEMPLATES.md) and use
   **Check connection** in Orbit. The check reads Wubble's pipelines with the
   configured key, displays success or failure, and sends no message.

The settings check does not send. The variables above are shared with Orbit's existing WhatsApp alert feature: adding them to your deployment can enable its independent sends under your current templates and notification rules. Only configure them for opted-in team numbers, not cold outreach. See the
[Wubble API guide](https://aquilyn.in/2026/06/08/wubble-developer-api-announcement/).

## KiteCRM · Send a selected lead

1. Create an **Orbit** lead source in KiteCRM and generate a key scoped to it.
   Copy the source's inbound `https://…/api/leads/<source-uuid>` URL.
2. Set `KITECRM_LEADS_WEBHOOK_URL` and `KITECRM_API_KEY` on the Orbit service.
3. An admin or manager opens an existing **CRM** lead and chooses
   **Send to KiteCRM**. The confirmation specifies the fields before sending.

Orbit sends the saved name and one contact detail (phone or email) plus the
source label. It does not send notes, monetary values, client files, or later
changes. Follow up in [KiteCRM](https://kitecrm.in/) after the handoff. This is
not a bidirectional sync and nothing is sent in the background. Orbit records a
successful handoff and will not resend the same lead. A timeout is treated as
uncertain rather than retried; verify the person in KiteCRM before adding them
manually. KiteCRM applies its own duplicate rules for separate Orbit records.

## Public release checklist

- Review a clean source snapshot for licensing, release scope, and rights to
  artwork/assets. Select an open-source license before distributing code.
- Do not flip the visibility of the internal repository. Create a separate
  release repo from the reviewed snapshot, without internal history.
- Exclude PocketBase data/backups, production exports, private deployment
  hostnames and tokens, customer references and operator SOPs. Replace real or
  plausible contact information in examples with clearly synthetic fixtures.
- Scan the **actual release tree** for credentials and private references,
  including documentation and sample configuration. Review dependencies and
  add relevant third-party notices. Rotate any credential identified as exposed.
- Test a fresh self-hosted install without keys; then test provider integrations
  against sandbox workspaces. Do not include Wubble or KiteCRM server code.
- After approval, publish public docs with clear provider links, a demo that
  uses sample data, and a way to report issues. Keep Orbit useful without either
  provider; the integrations are an option, not a sign-up requirement.
