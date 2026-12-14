/// <reference path="../pb_data/types.d.ts" />
//
// Managers get the same calendar reach as admins: they see and can edit every
// meeting, not just their own and the ones shared with them.
//
// Deleting stays with the owner or an admin — a manager can still delete the
// meetings they created, but can't remove someone else's off the calendar.

migrate((app) => {
  const meetings = app.findCollectionByNameOrId("meetings");
  const isAdmin = '@request.auth.roles ~ "admin"';
  const adminOrManager = `${isAdmin} || @request.auth.roles ~ "manager"`;

  // admin/manager see everything; everyone else only their own + shared
  const canSee = `@request.auth.id != "" && (${adminOrManager} || owner = @request.auth.id || shared_with.id ?= @request.auth.id)`;

  meetings.listRule = canSee;
  meetings.viewRule = canSee;
  meetings.updateRule = canSee;
  meetings.deleteRule = `@request.auth.id != "" && (${isAdmin} || owner = @request.auth.id)`;
  app.save(meetings);
}, (app) => {
  const meetings = app.findCollectionByNameOrId("meetings");
  const isAdmin = '@request.auth.roles ~ "admin"';
  const canSee = `@request.auth.id != "" && (${isAdmin} || owner = @request.auth.id || shared_with.id ?= @request.auth.id)`;
  meetings.listRule = canSee;
  meetings.viewRule = canSee;
  meetings.updateRule = canSee;
  app.save(meetings);
});
