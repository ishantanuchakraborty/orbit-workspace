/// <reference path="../pb_data/types.d.ts" />
//
// Being assigned a task inside a project must grant visibility of that
// project — otherwise someone who isn't on the client's assigned_team gets
// an empty Projects page while their task exists (found in manual testing).
//
// `project_tasks_via_project` is a PocketBase back-relation; `?=` = any-match.
migrate((app) => {
  const adminOrManager = '@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager"';

  const projects = app.findCollectionByNameOrId("projects");
  const projectRule =
    `@request.auth.id != "" && (${adminOrManager} || client.assigned_team ~ @request.auth.id || ` +
    `client.account_owner = @request.auth.id || project_tasks_via_project.assignee ?= @request.auth.id)`;
  projects.listRule = projectRule;
  projects.viewRule = projectRule;
  app.save(projects);

  // Let the same people (and content-item assignees) VIEW the client record,
  // so client names resolve next to their work. List stays team-gated —
  // the Clients page itself still only shows your own clients.
  const clients = app.findCollectionByNameOrId("clients");
  clients.viewRule =
    `@request.auth.id != "" && (${adminOrManager} || assigned_team ~ @request.auth.id || ` +
    `account_owner = @request.auth.id || content_items_via_client.assignee ?= @request.auth.id || ` +
    `projects_via_client.project_tasks_via_project.assignee ?= @request.auth.id)`;
  app.save(clients);
}, (app) => {
  const adminOrManager = '@request.auth.roles ~ "admin" || @request.auth.roles ~ "manager"';
  const viaClient = `@request.auth.id != "" && (${adminOrManager} || client.assigned_team ~ @request.auth.id || client.account_owner = @request.auth.id)`;

  const projects = app.findCollectionByNameOrId("projects");
  projects.listRule = viaClient;
  projects.viewRule = viaClient;
  app.save(projects);

  const clients = app.findCollectionByNameOrId("clients");
  clients.viewRule =
    `@request.auth.id != "" && (${adminOrManager} || assigned_team ~ @request.auth.id || account_owner = @request.auth.id)`;
  app.save(clients);
});
