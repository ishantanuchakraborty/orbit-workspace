# Workspace branding

Orbit is the product name. A fresh install shows **Orbit Workspace** with the
Orbit mark. To make it your own, set these optional environment variables on
the PocketBase service, then restart it. No frontend rebuild or migration is
needed.

```dotenv
ORBIT_WORKSPACE_NAME=Studio North
# Optional: deploy this image as a public file at that path on the Orbit
# public origin(s), including the portal origin if it uses another domain.
ORBIT_WORKSPACE_LOGO_PATH=/branding/studio-north.svg
```

The workspace name appears on the login screen, in the app navigation, and on
public portals and documents. Only same-origin static image paths are accepted
for the mark. If the logo path is omitted or rejected, Orbit uses its own mark.

### Optional PDF letterhead and portal contact text

Set only the values that belong to your organization. The legal name is used
on the print header and portal footer; if unset, those use the workspace name.
The other PDF fields are hidden when unset. Public portal users see the
configured contact email and website when provided.

| Environment variable | Example |
| --- | --- |
| `ORBIT_LETTERHEAD_LEGAL_NAME` | Studio North Ltd |
| `ORBIT_LETTERHEAD_REGISTRATION` | Company number: 00000000 |
| `ORBIT_LETTERHEAD_TAX` | Tax ID: 0000 |
| `ORBIT_LETTERHEAD_ADDRESS` | 10 Example Street, Example City |
| `ORBIT_LETTERHEAD_PHONE` | Your public business number |
| `ORBIT_LETTERHEAD_EMAIL` | hello@example.org |
| `ORBIT_LETTERHEAD_WEBSITE` | www.example.org |

**These fields are public display information. Do not put secrets or private
details in them.** Orbit returns only these named values from its branding API.
No customer, document, or account data is modified. PDF files you have already
downloaded stay unchanged. Existing Aquilyn-hosted production prints keep their old stationery if no custom letterhead is supplied. Other hosts default to no company legal data. Set `ORBIT_LETTERHEAD_PROFILE=neutral` to opt out of the production-host compatibility fallback.
The bundled Aquilyn mark can be selected with
`ORBIT_WORKSPACE_LOGO_PATH=/aquilyn-logo.png`.

This configuration does not enable or change optional provider integrations.
