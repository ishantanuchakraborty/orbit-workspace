/// <reference path="../pb_data/types.d.ts" />
routerAdd("GET","/api/orbit/production",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.list(e.app,e.auth,String((e.requestInfo().query || {}).client || "")));
},$apis.requireAuth());
routerAdd("GET","/api/orbit/production/options/{id}",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.options(e.app,e.auth,e.request.pathValue("id")));
},$apis.requireAuth());
routerAdd("POST","/api/orbit/production",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.save(e.app,e.auth,"",(e.requestInfo().body || {})));
},$apis.requireAuth());
routerAdd("POST","/api/orbit/production/{id}",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.save(e.app,e.auth,e.request.pathValue("id"),(e.requestInfo().body || {})));
},$apis.requireAuth());
routerAdd("POST","/api/orbit/production/{id}/doc",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.makeDoc(e.app,e.auth,e.request.pathValue("id")));
},$apis.requireAuth());
routerAdd("POST","/api/orbit/production/{id}/calendar",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.makeCalendar(e.app,e.auth,e.request.pathValue("id")));
},$apis.requireAuth());
routerAdd("POST","/api/orbit/production/{id}/invite",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.invite(e.app,e.auth,e.request.pathValue("id"),(e.requestInfo().body || {})));
},$apis.requireAuth());
routerAdd("POST","/api/orbit/production/{id}/revoke",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.revoke(e.app,e.auth,e.request.pathValue("id")));
},$apis.requireAuth());
routerAdd("GET","/api/orbit/production/{id}/files/{fileId}",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.download(e.app,e.auth,e.request.pathValue("id"),e.request.pathValue("fileId")));
},$apis.requireAuth());
routerAdd("GET","/api/orbit/shoot-drop/{token}",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.open(e.app,e.request.pathValue("token")));
},$apis.skipSuccessActivityLog());
routerAdd("POST","/api/orbit/shoot-drop/{token}/start",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.presign(e.app,e.request.pathValue("token"),(e.requestInfo().body || {})));
},$apis.skipSuccessActivityLog());
routerAdd("POST","/api/orbit/shoot-drop/{token}/status",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.uploadStatus(e.app,e.request.pathValue("token"),(e.requestInfo().body || {}).ticket));
},$apis.skipSuccessActivityLog());
routerAdd("POST","/api/orbit/shoot-drop/{token}/part",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.uploadPart(e.app,e.request.pathValue("token"),(e.requestInfo().body || {}).ticket,(e.requestInfo().body || {}).part));
},$apis.skipSuccessActivityLog());
routerAdd("POST","/api/orbit/shoot-drop/{token}/confirm",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.confirm(e.app,e.request.pathValue("token"),(e.requestInfo().body || {}).ticket));
},$apis.skipSuccessActivityLog());
routerAdd("POST","/api/orbit/shoot-drop/{token}/submit",(e)=>{
 e.response.header().set("Cache-Control","no-store");
 e.response.header().set("Referrer-Policy","no-referrer");
 e.response.header().set("X-Robots-Tag","noindex, nofollow, noarchive");
 const lib=require(__hooks+"/orbit_production.js");
 return e.json(200,lib.submit(e.app,e.request.pathValue("token"),(e.requestInfo().body || {})));
},$apis.skipSuccessActivityLog());
