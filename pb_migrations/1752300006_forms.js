/// <reference path="../pb_data/types.d.ts" />
//
// Forms — Google-Forms-style public forms under the CRM section.
//
// - `forms`: built by admin/manager. Custom questions live in the `fields`
//   JSON ([{id,label,type,required,options}]); Name + Contact are implicit
//   built-ins on every form. `published` gates the public link; `create_lead`
//   is the per-form "submissions become CRM leads" toggle.
// - `form_submissions`: created by ANYONE with the link (no auth) but only
//   while the form is published. Immutable once submitted. Readable by
//   admin/manager only. `website` is a hidden honeypot — a hook rejects
//   submissions that fill it (bots do, humans can't see it).
// - `leads.owner` becomes optional: form-created leads arrive unassigned and
//   admin/manager hand them to a salesperson. `leads.source_form` separates
//   the CRM's "Form leads" tab from manual leads.

migrate((app) => {
  const isAdmin = '@request.auth.roles ~ "admin"';
  const adminOrManager = `${isAdmin} || @request.auth.roles ~ "manager"`;

  // ---- leads: optional owner + source form link ---------------------------
  const leads = app.findCollectionByNameOrId("leads");
  leads.fields.getByName("owner").required = false;

  // ---- forms ---------------------------------------------------------------
  app.save(new Collection({
    name: "forms",
    type: "base",
    fields: [
      { name: "title", type: "text", required: true, max: 200 },
      { name: "description", type: "text", max: 2000 },
      { name: "fields", type: "json", maxSize: 100000 }, // custom questions
      { name: "published", type: "bool" },
      { name: "create_lead", type: "bool" }, // sales form → submissions become CRM leads
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    // public form page fetches a published form WITHOUT auth (view only —
    // no public listing/enumeration)
    listRule: adminOrManager,
    viewRule: `published = true || ${adminOrManager}`,
    createRule: adminOrManager,
    updateRule: adminOrManager,
    deleteRule: adminOrManager,
  }));

  const formsId = app.findCollectionByNameOrId("forms").id;
  const leadsId = leads.id;

  leads.fields.add(new RelationField({
    name: "source_form",
    collectionId: formsId,
    maxSelect: 1,
    cascadeDelete: false, // deleting a form keeps its leads
  }));
  app.save(leads);

  // ---- form_submissions ----------------------------------------------------
  app.save(new Collection({
    name: "form_submissions",
    type: "base",
    fields: [
      { name: "form", type: "relation", collectionId: formsId, maxSelect: 1, cascadeDelete: true, required: true },
      { name: "name", type: "text", required: true, max: 200 },
      { name: "contact", type: "text", required: true, max: 200 },
      { name: "answers", type: "json", maxSize: 100000 }, // [{label, value}]
      { name: "website", type: "text", max: 200 }, // honeypot — must stay empty
      { name: "lead", type: "relation", collectionId: leadsId, maxSelect: 1 }, // set by hook
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_form_submissions_form ON form_submissions (form)"],
    // anyone with the link may submit — but only to a published form
    createRule: "form.published = true",
    listRule: adminOrManager,
    viewRule: adminOrManager,
    updateRule: null, // immutable (superuser/hooks only)
    deleteRule: adminOrManager,
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("form_submissions"));

  const leads = app.findCollectionByNameOrId("leads");
  leads.fields.removeByName("source_form");
  leads.fields.getByName("owner").required = true;
  app.save(leads);

  app.delete(app.findCollectionByNameOrId("forms"));
});
