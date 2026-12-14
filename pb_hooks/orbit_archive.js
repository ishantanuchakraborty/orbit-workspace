// Keep archive writes explicit. Archive and restore update exactly one record;
// neither changes client status, post stage, cycles, references or assets.
function setArchived(app, auth, collection, id, archived) {
  const roles = auth?.getStringSlice("roles") || [];
  if (!roles.some((role) => role === "admin" || role === "manager")) {
    throw new ForbiddenError("Only an admin or manager can archive or restore.");
  }
  if (typeof archived !== "boolean") throw new BadRequestError("Choose archive or restore.");
  let value = "";
  app.runInTransaction((tx) => {
    const rec = tx.findRecordById(collection, id);
    const current = rec.getString("archived_at");
    if (Boolean(current) === archived) { value = current; return; }
    if (collection === "content_items") {
      const client = tx.findRecordById("clients", rec.getString("client"));
      if (client.getString("archived_at")) {
        throw new BadRequestError("Restore the client before changing this post’s individual archive status.");
      }
    }
    rec.set("archived_at", archived ? new Date().toISOString() : "");
    tx.save(rec);
    value = rec.getString("archived_at");
  });
  return { archived_at: value };
}

function protectArchiveMarker(event, create) {
  if (event.auth?.collection().name === "_superusers") return;
  const before = create ? "" : event.record.original().getString("archived_at");
  if (event.record.getString("archived_at") !== before) {
    throw new BadRequestError("Use Archive or Restore to change the archive status.");
  }
}

function protectClientWork(app, record) {
  const clientId = record.getString("client");
  if (clientId && app.findRecordById("clients", clientId).getString("archived_at")) {
    throw new BadRequestError("Restore the client before changing their active work.");
  }
}

function protectPost(app, record) {
  protectClientWork(app, record);
  if (record.getString("archived_at")) throw new BadRequestError("Restore the post before changing it.");
}

function protectCycleDelete(app, record) {
  protectClientWork(app, record);
  const archived = app.findRecordsByFilter("content_items", 'cycle = {:cycle} && archived_at != ""', "", 1, 0, { cycle: record.id });
  if (archived.length) throw new BadRequestError("This cycle has archived posts. Restore them before deleting the cycle.");
}

module.exports = { setArchived, protectArchiveMarker, protectClientWork, protectPost, protectCycleDelete };
