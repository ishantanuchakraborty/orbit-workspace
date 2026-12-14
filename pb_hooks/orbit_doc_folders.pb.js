/// <reference path="../pb_data/types.d.ts" />
onRecordCreateRequest((e) => {
  require(`${__hooks}/orbit_doc_folders.js`).checkDocFiling(e, true);
  e.next();
}, "docs");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/orbit_doc_folders.js`).checkDocFiling(e, false);
  e.next();
}, "docs");

onRecordCreateRequest((e) => {
  require(`${__hooks}/orbit_doc_folders.js`).checkFolder(e, true);
  e.next();
}, "doc_folders");

onRecordUpdateRequest((e) => {
  require(`${__hooks}/orbit_doc_folders.js`).checkFolder(e, false);
  e.next();
}, "doc_folders");
