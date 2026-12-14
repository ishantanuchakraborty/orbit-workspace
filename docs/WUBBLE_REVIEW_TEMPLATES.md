# Wubble templates for Orbit review decisions

Submit these as **English, Utility, body-only** templates. Use both new names together. Do not reuse legacy two-variable template names for these three-variable bodies.

## `orbit_review_approved_v2`

```text
Orbit review update: {{1}} approved version {{2}}. Sign in to view the decision: {{3}}
Approval does not publish the post.
```

## `orbit_review_changes_needed_v2`

```text
Orbit review update: {{1}} requested changes to version {{2}}. Sign in to read the feedback: {{3}}
Open the review before updating the post.
```

## Sample values for both templates

1. `{{1}}`: `Example Studio` (client name in Orbit; sample is fictional)
2. `{{2}}`: `2` (the submitted review version)
3. `{{3}}`: `https://orbit.aquilyn.in/content/demo00000000001/review#version-2` (a sample sign-in-protected staff URL)

Orbit never sends the caption, files, feedback text, voice note, or a public review link in the alert. Do not add buttons or a media header.

## Turn on the updated pair after Meta approves both

Deploy code with support for both new names, then set runtime variables in **Coolify → Orbit → Environment Variables**:

```dotenv
WUBBLE_TMPL_REVIEW_APPROVED=orbit_review_approved_v2
WUBBLE_TMPL_REVIEW_CHANGES=orbit_review_changes_needed_v2
ORBIT_PUBLIC_URL=https://orbit.aquilyn.in
REVIEW_WUBBLE_USER_IDS=<comma-separated-opted-in-Orbit-staff-record-IDs>
REVIEW_WUBBLE_ENABLED=true
```

List only eligible staff with verified work WhatsApp numbers who have opted into alerts and may receive client names on that channel. Set the enable flag last and restart/redeploy. Keep the current HTTPS `WUBBLE_WEBHOOK_URL` and `WUBBLE_API_KEY` in runtime secrets. Settings → Integrations only checks the connection. See [delivery and troubleshooting](REVIEW_WUBBLE.md).
