/// <reference path="../pb_data/types.d.ts" />
//
// Enable the batch API so cycle generation creates all content slots in one
// atomic request (a 14-post cycle shouldn't be able to half-fail).
// Batch requests still enforce per-record API rules.
migrate((app) => {
  const settings = app.settings();
  settings.batch.enabled = true;
  settings.batch.maxRequests = 200;
  app.save(settings);
}, (app) => {
  const settings = app.settings();
  settings.batch.enabled = false;
  app.save(settings);
});
