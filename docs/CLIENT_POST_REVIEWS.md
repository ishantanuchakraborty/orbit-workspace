# Client post reviews and internal Materials

## Team workflow
1. Open a post and use **Materials** to add the source photos, clips, and reference
   links you received. Several files can be selected together. Materials are
   accessible only to authorized team members on the post.
2. Upload the finished deliverables in **Files**. Save the caption in **Brief &
   copy**. For a carousel, set the sequence in Files first.
3. An admin, manager, or assigned social media lead opens **Client review** and
   chooses the final media and link expiry. Copy the link when it is displayed.
   The existing client portal also lists current reviews for that client. Orbit
   does not send links to anyone automatically.
4. The reviewer opens a single post, sees its saved caption and media, and
   submits approval or requested changes without typing a name. The decision is
   recorded as **Client**. Signed-in staff use the separate internal review. Feedback may be attached
   to a carousel slide or a Reel timestamp; the link identifies the review, not an individual person.
5. Read the response in that post's review history. Approval never changes its
   publishing stage. A replacement proof, changed caption/title, or altered
   selected slide order requires a new version. An admin or authorized lead can
   turn off a link without clearing the historical decision.
6. **Review history** lets authorized staff open the current proof and its seven
   earlier versions or create a 10-minute, view-only preview link. Earlier
   versions cannot be approved; a still-valid older original link only shows
   its own unchanged snapshot. Existing expired or revoked links stay closed.
   Retention trims old review snapshots when a new review version is created, not
   source files. A deleted or replaced source cannot be restored from a snapshot.
7. Client approvals and change requests notify the responsible team in Orbit.
   Mobile change requests open a feedback sheet; the note can point to a slide
   or a Reel moment. The alert links to the specific version’s private history.
   Optional [Wubble staff alerts](REVIEW_WUBBLE.md) require approved templates.
8. Use the floating **Comment at…** button to mark each change while watching.
   **Save comment** closes the sheet and saves the draft locally for this tab
   and review version. **Change needed** sends the collected notes together.
   Up to 10 text comments and one optional voice note can be sent in one review.

## Deployment checks
- Apply the PocketBase migrations and keep the existing file provider; neither
  feature changes the configured provider or migrates files.
- Treat portal and review links as credentials. Redact token-bearing URLs (including `/review-archive/` paths) from
  reverse-proxy/access logs. Keep the storage provider and bucket private. Check
  real inline image and video delivery (including seeking on a phone) with
  disposable assets before inviting a client.
- The Reel caption is its accompanying post text; subtitles already included in
  the media render as part of that video. Automatic captions or subtitle track
  editing aren't included.
- Materials uses the existing direct-to-provider upload path. It is not a
  resumable multipart system and does not expose raw media to the client portal
  or review. External material links retain their original provider's controls.
- Local regression suites: `node --test tests/client-post-review.test.mjs scripts/post-materials.test.mjs`.
