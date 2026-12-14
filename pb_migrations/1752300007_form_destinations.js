/// <reference path="../pb_data/types.d.ts" />
//
// Form destinations — a form now routes its submissions to a category:
//   crm    → a sales CRM lead (as before)
//   acs    → an ACS product-request lead (separate CRM tab)
//   wubble → a Wubble product-request lead (separate CRM tab)
//   none   → just collected, no lead
//
// Implemented as a `category` on leads (so ACS/Wubble requests keep the full
// lead treatment — owner, stage, notes, follow-up reminders) plus a
// `destination` on forms. Replaces the old boolean `create_lead`.

migrate((app) => {
  // ---- leads gain a category ----------------------------------------------
  const leads = app.findCollectionByNameOrId("leads");
  leads.fields.add(new SelectField({
    name: "category",
    maxSelect: 1,
    values: ["crm", "acs", "wubble"],
  }));
  app.save(leads);
  // backfill existing leads → crm
  for (const l of app.findRecordsByFilter("leads", "id != ''", "", 1000, 0)) {
    l.set("category", "crm");
    app.save(l);
  }

  // ---- forms swap create_lead → destination -------------------------------
  const forms = app.findCollectionByNameOrId("forms");
  forms.fields.add(new SelectField({
    name: "destination",
    maxSelect: 1,
    values: ["crm", "acs", "wubble", "none"],
  }));
  app.save(forms);
  for (const f of app.findRecordsByFilter("forms", "id != ''", "", 1000, 0)) {
    f.set("destination", f.getBool("create_lead") ? "crm" : "none");
    app.save(f);
  }
  forms.fields.removeByName("create_lead");
  app.save(forms);
}, (app) => {
  const forms = app.findCollectionByNameOrId("forms");
  forms.fields.add(new BoolField({ name: "create_lead" }));
  app.save(forms);
  for (const f of app.findRecordsByFilter("forms", "id != ''", "", 1000, 0)) {
    f.set("create_lead", f.getString("destination") === "crm");
    app.save(f);
  }
  forms.fields.removeByName("destination");
  app.save(forms);

  const leads = app.findCollectionByNameOrId("leads");
  leads.fields.removeByName("category");
  app.save(leads);
});
