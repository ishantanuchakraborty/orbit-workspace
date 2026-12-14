# Optional file storage

Orbit runs normally with storage turned off: leave DRIVE_API_KEY unset, or set
DRIVE_PROVIDER=disabled. File uploads and downloads need a separately configured
provider. Never paste storage credentials into a browser field or commit them.

## Use Aquilyn Drive

Use DRIVE_PROVIDER=aquilyn_drive (or leave it unset for existing installations)
and set DRIVE_API_KEY to your Aquilyn Drive runtime API key. Set DRIVE_API_URL if
you use a different Aquilyn Drive endpoint; the default only applies to this
provider. Either mode is optional and no account is automatically provisioned.

## Use your own Cloudflare R2

1. Create a **private** R2 bucket. Leave public development URLs and public domains
   off. Issue an R2 **Object Read & Write** credential scoped to that bucket, not
   an account-wide administrator key. Prefer a dedicated bucket; Cloudflare's
   bucket-scoped key is not prefix-scoped. The adapter itself only operates on one
   mandatory prefix (example: orbit-prod), and does not list unrelated objects.
2. In R2, create a CORS rule with your exact Orbit browser origin, PUT and
   Content-Type (GET/HEAD if required by your client). Do not use a wildcard
   origin in production. Example for your own installation:

   ~~~json
   [
     {
       "AllowedOrigins": ["https://orbit.example.com"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["Content-Type"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ~~~

3. Build the optional adapter: from the repository root, run
   docker build -t orbit-r2 ./storage-r2 (or use storage-r2 as the Docker build
   context in Coolify). Run **one instance**, with a persistent writable volume
   mounted at /data and port 8080 available **only** over the private application
   network. Do not publish it as a public app. Its SQLite data stores file
   metadata and share references; back up that data alongside Orbit's database.
   Supply these variables as runtime configuration:

   | Adapter variable | Value |
   |---|---|
   | DRIVE_ADAPTER_KEY | A random shared secret of at least 32 characters, unique to this installation |
   | R2_ACCOUNT_ID | Your Cloudflare account ID |
   | R2_BUCKET | Your private R2 bucket |
   | R2_PREFIX | A unique key prefix (for example orbit-prod); do not share one with another Orbit installation |
   | R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY | The bucket's scoped S3 API credentials |
   | R2_JURISDICTION | Optional; eu or fedramp for the matching jurisdictional endpoint |
   | ORBIT_PUBLIC_URL | Exact HTTPS Orbit origin, no trailing slash; needed only for expiring review links |
   | STORAGE_DB | Defaults to /data/drive.sqlite in the Docker image |

4. On the **Orbit** container, set DRIVE_PROVIDER=cloudflare_r2,
   DRIVE_API_URL=http://<adapter-service>:8080 (adjust to your private service
   hostname), and DRIVE_API_KEY to the same value as DRIVE_ADAPTER_KEY. The R2
   credentials themselves stay on the adapter, not on Orbit or in the browser.
   Use a trusted container network; secure transport if you deploy the adapter
   between different hosts. Restart both services to load configuration.
5. Add an R2 lifecycle rule that deletes objects under exactly
   <R2_PREFIX>/staging/ after one day; do **not** apply this rule to files/ or the
   bucket root. Upload a disposable file on an authorized Orbit post, then
   preview/download it from that post. Do not set a public bucket policy.

The adapter uses direct browser-to-R2 uploads. Orbit authorizes the post/task
before issuing a URL, the adapter commits a confirmed object to a separate
prefix, and Orbit links the file to the record.

### Where new objects go

- Scheduled content, including carousel slide uploads: `<prefix>/files/clients/<client-id>/<YYYY-MM>/cycles/<cycle-id>/<file-id>`. The month is the cycle's start month.
- Content outside a cycle: `<prefix>/files/clients/<client-id>/<publish-YYYY-MM>/<file-id>`. Undated content uses `undated`.
- Project tasks: `<prefix>/files/clients/<client-id>/projects/<project-id>/<file-id>`. Records without a valid client use `unassigned`.
- Orbit uses saved record IDs, not editable folder names. A file keeps its original object key if the post is rescheduled or reassigned later. Existing flat keys are not migrated. Aquilyn Drive folder behavior is unchanged.

The signed upload URL cannot
overwrite a confirmed file. Browser downloads use short-lived signed GET URLs;
client review links default to 24 hours and expire within at most seven days.
Do not forward either kind of link beyond the intended recipient. Redact `/api/orbit/drive/r2-share/` token paths from reverse-proxy access logs. Password
links are not supported in this mode. Non-previewable formats download rather
than opening inline.

**One provider per Orbit instance.** Switching a live instance does not move
existing files, share links or file IDs. Keep Aquilyn's current environment
unchanged if you want to keep using its existing Drive; don't point a production
instance at a different bucket until you've planned a migration. Files uploaded
outside Orbit are not automatically attached. Orbit is not a whole-bucket
browser. Virtual folders are stored as metadata; the R2 object keys use stable
opaque IDs.

[Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) ·
[R2 CORS configuration](https://developers.cloudflare.com/r2/buckets/cors/)
