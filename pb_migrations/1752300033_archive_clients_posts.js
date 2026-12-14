/// <reference path="../pb_data/types.d.ts" />
// An archive marker is separate from a client's operating status and a post's
// stage. Existing rows are untouched, and their relationships remain intact.
migrate((app) => {
  for (const name of ["clients", "content_items"]) {
    const col = app.findCollectionByNameOrId(name);
    col.fields.add(new DateField({ name: "archived_at" }));
    col.addIndex("idx_" + name + "_archived_at", false, "archived_at", "");
    if (name === "clients") col.deleteRule = null;
    app.save(col);
  }
}, (app) => {
  for (const name of ["clients", "content_items"]) {
    const col = app.findCollectionByNameOrId(name);
    col.removeIndex("idx_" + name + "_archived_at");
    col.fields.removeByName("archived_at");
    if (name === "clients") col.deleteRule = '(@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager")';
    app.save(col);
  }
});
