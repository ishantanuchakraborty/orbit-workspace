function canFileForClient(app, auth, id) {
  if (!id) return true;
  const roles = auth?.getStringSlice("roles") || [];
  if (auth?.collection().name === "_superusers" || roles.includes("admin") || roles.includes("manager")) return true;
  if (!auth || !roles.some(role => ["smm", "copywriter", "designer", "editor"].includes(role))) return false;
  let client;
  try { client = app.findRecordById("clients", id); } catch (_) { return false; }
  return client.getString("account_owner") === auth.id || (client.getStringSlice("assigned_team") || []).includes(auth.id);
}

function checkDocFiling(e, creating) {
  const client = e.record.getString("client");
  const id = e.record.getString("folder");
  const before = creating ? null : e.record.original();
  const previousClient = before?.getString("client") || "";
  const previousFolder = before?.getString("folder") || "";
  // An old shared document must remain editable by its previous authorised
  // editors even if they don't belong to the linked client's filing workspace.
  if (!creating && client === previousClient && id === previousFolder) return;
  if (!canFileForClient(e.app, e.auth, client) || !canFileForClient(e.app, e.auth, previousClient)) {
    throw new ForbiddenError("You can file documents only in client workspaces you can manage or belong to.");
  }
  if (!id) return;
  let folder;
  try { folder = e.app.findRecordById("doc_folders", id); } catch (_) {
    throw new BadRequestError("Choose an existing folder for this client.");
  }
  if (folder.getString("client") !== client) throw new BadRequestError("That folder belongs to a different client or workspace.");
}

function checkFolder(e, creating) {
  if (!creating && e.record.getString("client") !== e.record.original().getString("client")) {
    throw new BadRequestError("A folder cannot be reassigned to a different client.");
  }
  const name = e.record.getString("name").trim().replace(/\s+/g, " ");
  if (!name || name.length > 80 || /[/\\\u0000-\u001F\u007F]/.test(name)) {
    throw new BadRequestError("Use a folder name of 1–80 characters, without slashes.");
  }
  const siblings = e.app.findRecordsByFilter("doc_folders", "client = {:client}", "", 0, 0, {
    client: e.record.getString("client"),
  });
  if (siblings.some(r => r.id !== e.record.id && r.getString("name").toLowerCase() === name.toLowerCase())) {
    throw new BadRequestError("A folder with that name already exists here.");
  }
  e.record.set("name", name);
}

module.exports = { checkDocFiling, checkFolder };
