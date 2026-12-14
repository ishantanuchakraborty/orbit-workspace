# Production / Shoots

Go to **Production → Shoots**. Active workspace admins/managers, the
client account owner and SMMs assigned to that client can manage its shoots.

1. **Shoot:** Select a client, enter a title, and set the time, location and delivery due date.
2. **Brief & script:** Add the crew brief and instructions. Choose a readable client Doc, an unfiled Doc you own or that was shared with you by name, or use **Save shoot & create script**. The document editor links back to this shoot.
3. **Crew & share:** Add crew names, roles and phone numbers for internal use. The first entry is the crew lead and has a staff-only Call crew lead button; use Make crew lead to choose a different person. Before creating a link in the staff UI, add a reachable crew lead and opt in to sharing the coordinator’s work contact with the crew. The crew page shows that coordinator with a Call button. Save, create the private link, then use **Copy invite** and send it yourself. Nothing is sent automatically. You can also add the shoot to Orbit Calendar; this does not send an invitation or WhatsApp reminder.

The private link opens the crew's **Overview**, **Script**, and **Files** tabs without giving access to Orbit. It shows the saved brief, instructions, location, dates, selected script in plain text and the coordinator contact only when explicitly included. The crew roster, internal notes and notification settings are never shared. Anyone holding the link can read the snapshot until it expires or is revoked. An existing link keeps its saved snapshot; revoke it immediately if a shared contact is no longer meant to be visible, or replace it after saving changes. Replacing the link invalidates the old link and its upload grants.

Submission notifies the chosen eligible team member in Orbit only. The default is the account owner, then an assigned SMM. Use reverse-proxy log redaction on `/shoot-drop/` and `/api/orbit/shoot-drop/`.

## Use the existing Aquilyn Drive connection

If Orbit already uploads post files to Aquilyn Drive, those same
`DRIVE_API_URL` and `DRIVE_API_KEY` now also cover Shoots. Deploy the Drive
multipart update first, then Orbit. Don't add a second API key, bucket,
indexing secret, or adapter for this mode. The key never leaves Orbit's
server, and crew only get their existing scoped shoot link and short-lived
R2 part-upload URLs.

New footage appears in **Aquilyn Drive → Production → Client → Shoot**.
The connected Drive account must have permission to write within a private
top-level Production folder. A manager/admin key can create it automatically;
other service accounts can use a folder an admin has created and granted.
The folder tree must not have an outside Drive grant or share link.
Keep your existing R2 CORS rules and allow `PUT` and `Content-Type` from
the exact Orbit origin. After deploying, pilot with a disposable clip,
confirm it appears in the folder, then verify an authorized team member can
download it. No files or folders are moved.

The direct R2 option below remains supported for installations that do not
use Aquilyn Drive. Previously issued direct adapter tickets still use their
original adapter; don't remove it while you need those uploads or downloads.

## Private multi-GB file drops

Uploads need the updated optional **direct R2 adapter**. If Orbit already uses
direct R2, Production can reuse it by default. To keep **Aquilyn Drive** for
existing work and attach separate private R2 here, provision a Production adapter
with its own bucket-scoped R2 credentials, unique prefix, private network, volume,
and shared adapter secret. Leave `DRIVE_PROVIDER`, `DRIVE_API_URL`, and
`DRIVE_API_KEY` untouched. Set on the **Orbit** service:

- `PRODUCTION_R2_ADAPTER_URL`: private adapter origin, e.g.
  `http://orbit-production-r2:8080` on the same private network. Use HTTPS
  if the adapter is on another host.
- `PRODUCTION_R2_ADAPTER_KEY`: same random 32+ character secret as this adapter's
  `DRIVE_ADAPTER_KEY`; not its Cloudflare key and not the Aquilyn Drive API key.

Set up the R2 service and CORS as described in [Optional file storage](R2_STORAGE.md);
include PUT from the exact Orbit origin. Keep this bucket private; don't enable
a public object endpoint. Crew briefs still work without configured uploads.
Once files are stored, don't change the Production adapter, bucket, or prefix
without a migration and corresponding metadata/volume backup.

The browser sends 32 MiB parts directly to private R2, up to 8 GiB per file and
30 files per shoot. After a network interruption, reselect the same local file
in the same browser to skip parts already confirmed by R2. The resume cache
stores an opaque ticket only. The upload has a six-day maximum lifetime and
also respects the crew link expiration. This is resumable file
reselection, not background upload or synchronization across devices.
Already-issued signed part URLs can live for up to 15 minutes, but a revoked
link cannot obtain more URLs, finalize an upload, or submit a delivery.
In R2, keep the multipart lifecycle cleanup enabled (abort incomplete uploads
after seven days or longer). If the browser storage is disabled, resume works
only until the tab is closed. A brief may be viewed again after submission until
its link expires; no further writes are accepted. The authenticated team can
download submitted files. Files are stored separately from private post
materials and never appear in client proofs automatically.

The S3-compatible transport fixture verifies multipart request signing,
part-list recovery, exact-part completion, and scope checks. A real bucket's
CORS, endpoint policies, and a full multi-GB transfer require a separate
non-production bucket smoke test during setup.
