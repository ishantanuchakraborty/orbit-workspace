/// <reference path="../pb_data/types.d.ts" />
const S="production_shoots", F="production_shoot_files", MAX=8*1024*1024*1024;
const ID=/^[a-z0-9]{15}$/;
const MIME=/^(?:video|image|audio|application)\/[a-z0-9.+-]{1,120}$/i;
const now=()=>new Date().toISOString();
const unavailable=()=>new NotFoundError("This shoot link is unavailable.");
function get(app,col,id){if(typeof id!=="string"||!ID.test(id))throw unavailable(); try{return app.findRecordById(col,id);}catch(_){throw unavailable();}}
function roles(user){return user&&user.getBool("active")?(user.getStringSlice("roles")||[]):[];}
function internal(user){return roles(user).some((x)=>["admin","manager","smm","copywriter","designer","editor"].includes(x));}
function manages(user,client){
 const rs=roles(user);
 return rs.includes("admin")||rs.includes("manager")||
  (internal(user)&&(client.getString("account_owner")===user.id||
   (rs.includes("smm")&&(client.getStringSlice("assigned_team")||[]).includes(user.id))));
}
function assertManage(user,client){if(!manages(user,client))throw new ForbiddenError("You do not manage shoots for this client.");}
function readText(value,max){if(value==null)return "";if(typeof value!=="string"||value.length>max||value.includes("\0"))throw new BadRequestError("A form field is invalid or too long.");return value.trim();}
function pickClient(app,user,id){const c=get(app,"clients",id);assertManage(user,c);return c;}
function shootFor(app,user,id){const shoot=get(app,S,id);const client=pickClient(app,user,shoot.getString("client"));return {shoot,client};}
function ownList(app, col, filter, sort, limit, params){return app.findRecordsByFilter(col,filter,sort,limit,0,params||{});}
function staffFor(app,client){
 const owner=client.getString("account_owner");
 const team=client.getStringSlice("assigned_team")||[];
 return ownList(app,"users","active = true","full_name",500)
  .filter(u=>internal(u)&&(u.id===owner||team.includes(u.id)||roles(u).includes("admin")||roles(u).includes("manager")));
}
function defaultStaff(users,client){
 return users.find(u=>u.id===client.getString("account_owner"))?.id||
    users.find(u=>(client.getStringSlice("assigned_team")||[]).includes(u.id)&&roles(u).includes("smm"))?.id||"";
}
function canReadDoc(user,d){
 const rs=roles(user), visibility=d.getString("visibility");
 return d.getString("owner")===user.id||(d.getStringSlice("shared_with")||[]).includes(user.id)||
  (rs.includes("admin")&&(visibility!=="private"))||
  (rs.includes("manager")&&["managers","smm","internal"].includes(visibility))||
  (rs.includes("smm")&&["smm","internal"].includes(visibility))||
  (internal(user)&&visibility==="internal");
}
function canUseAsScript(user,clientId,doc){
 const filed=doc.getString("client");
 if(filed===clientId)return canReadDoc(user,doc);
 // Existing Docs can predate filing. Permit only personal/named unfiled Docs,
 // never a Doc filed under another client or a role-visible unfiled workspace Doc.
 return !filed&&(doc.getString("owner")===user.id||(doc.getStringSlice("shared_with")||[]).includes(user.id));
}
function docFor(app,user,clientId,id){
 const row=get(app,"docs",id);
 if(!canUseAsScript(user,clientId,row))throw new ForbiddenError("This script is not accessible for this client.");
 return row;
}
function dateInput(x,day){
 const s=readText(x,40);
 if(!s)return "";
 if(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw new BadRequestError("Invalid delivery date.");return s;}
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)||!Number.isFinite(Date.parse(s)))throw new BadRequestError("Invalid shoot date and time.");
 return new Date(s).toISOString();
}
const shapeFile=(f)=>({id:f.id,name:f.getString("name"),mime:f.getString("mime"),size:f.getInt("size")});
function fileRows(app,id,confirmed){return ownList(app,F,"shoot = {:id}"+(confirmed?" && file != ''":""),"created_at",100,{id:id});}
function cleanRosterText(value,max){
 const clean=readText(value,max);
 if(/[\u0000-\u001f\u007f]/.test(clean))throw new BadRequestError("Enter a single-line crew name or role.");
 return clean;
}
function cleanCrewPhone(value){
 const clean=readText(value,40);
 if(!clean)return "";
 const digits=clean.replace(/\D/g,"");
 if(!/^\+?[0-9][0-9 ().-]*$/.test(clean)||digits.length<7||digits.length>15||
    (clean.startsWith("+")&&digits.startsWith("0")))throw new BadRequestError("Enter a phone number with 7 to 15 digits, optionally starting with +.");
 return (clean.startsWith("+")?"+":"")+digits;
}
function readCrew(row){
 try{const list=JSON.parse(row.getString("crew_json")||"[]");return Array.isArray(list)?list:[];}catch(_){return [];}
}
function applyCrew(row,body){
 if(body.crew!==undefined){
   if(!Array.isArray(body.crew)||body.crew.length>20)throw new BadRequestError("Add no more than 20 crew members.");
   const crew=body.crew.map(member=>{
     if(!member||typeof member!=="object"||Array.isArray(member))throw new BadRequestError("Invalid crew member.");
     return {name:cleanRosterText(member.name,100),role:cleanRosterText(member.role,80),phone:cleanCrewPhone(member.phone)};
   }).filter(member=>member.name||member.role||member.phone);
   row.set("crew_json",JSON.stringify(crew));
 }
 if(body.coordinator_name!==undefined)row.set("coordinator_name",cleanRosterText(body.coordinator_name,100));
 if(body.coordinator_phone!==undefined)row.set("coordinator_phone",cleanCrewPhone(body.coordinator_phone));
 if(body.share_coordinator!==undefined){
   if(typeof body.share_coordinator!=="boolean")throw new BadRequestError("Choose whether to share the coordinator contact.");
   row.set("share_coordinator",body.share_coordinator);
 }
 if(row.getBool("share_coordinator")&&!row.getString("coordinator_name")&&!row.getString("coordinator_phone")){
   throw new BadRequestError("Enter a coordinator name or phone before sharing it.");
 }
}
function shape(app,row,client){
 const fields=["title","ideas","brief","instructions","location","scheduled_at","delivery_due","event","notify_user","submitted_at","submission_note","public_expires","updated_at"];
 const out={id:row.id,client:client.id,client_name:client.getString("brand_name"),grant_active:!!row.getString("public_hash"),script:row.getString("script")};
 fields.forEach(k=>{out[k]=row.getString(k);});
 out.crew=readCrew(row);out.coordinator_name=row.getString("coordinator_name");
 out.coordinator_phone=row.getString("coordinator_phone");out.share_coordinator=row.getBool("share_coordinator");
 out.files=fileRows(app,row.id,true).map(shapeFile);
 return out;
}
function list(app,user,clientId){
 if(!internal(user))throw new ForbiddenError("Team account required.");
 const clients=ownList(app,"clients","archived_at = ''","brand_name",500).filter(c=>manages(user,c));
 let active=null;
 if(clientId){active=clients.find(c=>c.id===clientId);if(!active)throw unavailable();}
 else active=clients[0]||null;
 return {clients:clients.map(c=>({id:c.id,name:c.getString("brand_name")})),selected:active?.id||"",
  shoots:active?ownList(app,S,"client = {:client}","-scheduled_at,-updated_at",100,{client:active.id}).map(x=>shape(app,x,active)):[]};
}
function options(app,user,clientId){
 const c=pickClient(app,user,clientId), staff=staffFor(app,c);
 const filed=ownList(app,"docs","client = {:client}","title",500,{client:c.id}).filter(d=>canUseAsScript(user,c.id,d));
 const unfiled=ownList(app,"docs",'client = "" && (owner = {:user} || shared_with.id ?= {:user})',"title",200,{user:user.id}).filter(d=>canUseAsScript(user,c.id,d));
 const docs=filed.concat(unfiled);
 return {client:c.id,staff:staff.map(u=>({id:u.id,name:u.getString("full_name")||u.getString("username")})),default_staff:defaultStaff(staff,c),
  docs:docs.map(d=>({id:d.id,title:d.getString("title"),scope:d.getString("client")?"client":"unfiled"}))};
}
function save(app,user,id,body){
 let result;
 app.runInTransaction(tx=>{
  const existing=id?shootFor(tx,user,id):null;
  const client=existing?existing.client:pickClient(tx,user,body.client);
  if(client.getString("archived_at"))throw unavailable();
  const row=existing?existing.shoot:new Record(tx.findCollectionByNameOrId(S));
  const title=readText(body.title,140); if(!title)throw new BadRequestError("Enter a shoot title.");
  row.set("title",title);
  for(const [k,n] of [["ideas",10000],["brief",15000],["instructions",15000],["location",220]])row.set(k,readText(body[k],n));
  const staff=staffFor(tx,client);
  const recipient=body.notify_user||defaultStaff(staff,client);
  if(recipient&&!staff.some(u=>u.id===recipient))throw new BadRequestError("Choose an active team member with this client.");
  if(body.script && (!existing || body.script!==row.getString("script")))docFor(tx,user,client.id,body.script);
  row.set("script",body.script||"");row.set("notify_user",recipient||"");
  row.set("scheduled_at",dateInput(body.scheduled_at,false));row.set("delivery_due",dateInput(body.delivery_due,true));
  if(!existing){row.set("client",client.id);row.set("created_by",user.id);}
  applyCrew(row,body);
  row.set("updated_at",now());tx.save(row);
  result=shape(tx,row,client);
 });return {shoot:result};
}
function makeDoc(app,user,id) {
 let result;
 app.runInTransaction(tx=>{
   const {shoot,client}=shootFor(tx,user,id);
   if(shoot.getString("script")){const existing=docFor(tx,user,client.id,shoot.getString("script"));result={id:existing.id};return;}
   const d=new Record(tx.findCollectionByNameOrId("docs"));
   d.set("title",shoot.getString("title").slice(0,115)+" — script"); d.set("owner",user.id);
   d.set("client",client.id);d.set("category","client_notes");d.set("visibility","private");d.set("published",false);
   tx.save(d);shoot.set("script",d.id);shoot.set("updated_at",now());tx.save(shoot);
   result={id:d.id};
 });return result;
}
function makeCalendar(app,user,id){
 let result;
 app.runInTransaction(tx=>{
  const {shoot,client}=shootFor(tx,user,id), at=shoot.getString("scheduled_at");
  if(!at)throw new BadRequestError("Set the shoot date and time before adding it to Calendar.");
  const eventId=shoot.getString("event");
  let event=null;
  if(eventId){try{event=get(tx,"meetings",eventId);}catch(_){}}
  if(event&&event.getString("client")!==client.id)throw new ForbiddenError("The calendar event is no longer linked to this client.");
  if(!event){event=new Record(tx.findCollectionByNameOrId("meetings"));event.set("owner",user.id);event.set("client",client.id);event.set("meeting_type","client");}
  event.set("production_internal_only",true);
  event.set("title","Shoot: "+shoot.getString("title"));event.set("start",at);
  event.set("end",new Date(Date.parse(at)+3600000).toISOString());event.set("location",shoot.getString("location"));
  event.set("notes","Orbit Production / Shoots: /production?client="+client.id+"&shoot="+shoot.id);tx.save(event);shoot.set("event",event.id);tx.save(shoot);
  result={id:event.id};
 });return result;
}
function contractorText(html){
 return String(html||"").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"")
 .replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6])>/gi,"\n")
 .replace(/<[^>]*>/g,"").replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39);/g,(m)=>({"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'","&nbsp;":" ","&#39;":"'"}[m]))
 .trim().slice(0,20000);
}
function invite(app,user,id,body){
 const duration=body.days==null?7:body.days;
 if(!Number.isInteger(duration)||duration<1||duration>14)throw new BadRequestError("Choose between 1 and 14 days.");
 const token=$security.randomString(48), expires=new Date(Date.now()+duration*86400000).toISOString();
 app.runInTransaction(tx=>{
  const {shoot,client}=shootFor(tx,user,id);
  if(shoot.getString("submitted_at"))throw new BadRequestError("This shoot has already been submitted.");
  const doc=shoot.getString("script")?docFor(tx,user,client.id,shoot.getString("script")):null;
  const snapshot={client:client.id,title:shoot.getString("title"),brief:shoot.getString("brief"),
   instructions:shoot.getString("instructions"),location:shoot.getString("location"),scheduled_at:shoot.getString("scheduled_at"),
   delivery_due:shoot.getString("delivery_due"),script:doc?contractorText(doc.getString("content")):""};
  // The private crew roster is never part of a contractor snapshot.
  if(shoot.getBool("share_coordinator")){
   if(shoot.getString("coordinator_name"))snapshot.coordinator_name=shoot.getString("coordinator_name");
   if(shoot.getString("coordinator_phone"))snapshot.coordinator_phone=shoot.getString("coordinator_phone");
  }
  shoot.set("public_hash",$security.sha256(token));shoot.set("public_expires",expires);shoot.set("public_snapshot",JSON.stringify(snapshot)); tx.save(shoot);
 });return {token:token,expires:expires};
}
function revoke(app,user,id){app.runInTransaction(tx=>{const {shoot}=shootFor(tx,user,id);shoot.set("public_hash","");shoot.set("public_expires","");shoot.set("public_snapshot","");tx.save(shoot);});return {ok:true};}
function grant(app,token){
 if(!/^[A-Za-z0-9]{48}$/.test(token))throw unavailable();
 const hash=$security.sha256(token); let row;
 try{row=app.findFirstRecordByFilter(S,"public_hash = {:hash}",{hash:hash});}catch(_){throw unavailable();}
 const expires=Date.parse(row.getString("public_expires")), snapshot=JSON.parse(row.getString("public_snapshot")||"null");
 if(!snapshot||snapshot.client!==row.getString("client")||!Number.isFinite(expires)||expires<=Date.now()||get(app,"clients",snapshot.client).getString("archived_at"))throw unavailable();
 return {row:row,hash:hash,snapshot:snapshot,scope:hash.slice(0,15)+":shoot:"+row.id,placement:"clients/"+snapshot.client+"/shoots/"+row.id};
}
function open(app,token){
 const g=grant(app,token), s=g.snapshot;
 return {title:s.title,brief:s.brief,instructions:s.instructions,location:s.location,scheduled_at:s.scheduled_at,
 delivery_due:s.delivery_due,script:s.script,expires:g.row.getString("public_expires"),submitted_at:g.row.getString("submitted_at"),
 ...(s.coordinator_name?{coordinator_name:s.coordinator_name}:{}),...(s.coordinator_phone?{coordinator_phone:s.coordinator_phone}:{}),
 uploads:drive().productionStorageReady(),max_bytes:MAX,files:fileRows(app,g.row.id,true).filter(f=>f.getString("grant_hash")===g.hash).map(shapeFile)};
}
function drive(){return require(__hooks+"/orbit_drive.js");}
function presign(app,token,body){
 const name=readText(body.name,250),mime=String(body.mime||"").toLowerCase(),bytes=body.size;
 if(!name||/[\\/\u0000-\u001f]/.test(name)||!MIME.test(mime)||!Number.isSafeInteger(bytes)||bytes<1||bytes>MAX)throw new BadRequestError("Choose a valid media or application file up to 8 GiB.");
 const before=grant(app,token);
 if(before.row.getString("submitted_at"))throw new BadRequestError("Already submitted.");
 if(fileRows(app,before.row.id,false).filter(f=>f.getString("file")||Date.parse(f.getString("created_at"))>=Date.now()-6*86400000).length>=30)
   throw new BadRequestError("This shoot has reached its 30-file limit.");
 const client=get(app,"clients",before.row.getString("client"));
 const signed=drive().productionPresign(before.scope,before.placement,name,mime,bytes,{client:client.id,clientName:client.getString("brand_name"),shoot:before.row.id,shootTitle:before.row.getString("title")});
 if(!/^(?:aqs_)?[a-f0-9]{32}$/.test(signed.r2Key||""))throw new BadRequestError("Storage returned an invalid ticket.");
 app.runInTransaction(tx=>{
  const g=grant(tx,token);
  if(g.row.getString("submitted_at"))throw new BadRequestError("Already submitted.");
  const records=fileRows(tx,g.row.id,false);
  for(const old of records){if(!old.getString("file")&&Date.parse(old.getString("created_at"))<Date.now()-6*86400000)tx.delete(old);}
  if(fileRows(tx,g.row.id,false).length>=30)throw new BadRequestError("This shoot has reached its 30-file limit.");
  const f=new Record(tx.findCollectionByNameOrId(F));f.set("shoot",g.row.id);f.set("ticket",signed.r2Key);f.set("grant_hash",g.hash);
  f.set("name",name);f.set("mime",mime);f.set("size",bytes);f.set("created_at",now());tx.save(f);
 });return {ticket:signed.r2Key,part_size:signed.partSize};
}
function ticketFor(app,g,ticket){
 if(typeof ticket!=="string"||!/^(?:aqs_)?[a-f0-9]{32}$/.test(ticket))throw unavailable();
 try{return app.findFirstRecordByFilter(F,"shoot = {:id} && ticket = {:ticket} && grant_hash = {:hash}",{id:g.row.id,ticket:ticket,hash:g.hash});}catch(_){throw unavailable();}
}
function uploadStatus(app,token,ticket){
 const g=grant(app,token);ticketFor(app,g,ticket);return drive().productionMultipart("status",g.scope,ticket);
}
function uploadPart(app,token,ticket,part){
 const g=grant(app,token);ticketFor(app,g,ticket);
 if(g.row.getString("submitted_at"))throw new BadRequestError("Already submitted.");
 return drive().productionMultipart("part",g.scope,ticket,part);
}
function confirm(app,token,ticket){
 const g=grant(app,token), f=ticketFor(app,g,ticket);
 if(f.getString("file"))return {file:shapeFile(f)};
 if(g.row.getString("submitted_at"))throw new BadRequestError("Already submitted.");
 const stored=drive().productionMultipart("complete",g.scope,ticket);
 const file=stored.file||{};
 const native=ticket.startsWith("aqs_");
 if(file.id!==(native?"aqshoot_"+ticket.slice(4):"r2_"+ticket)||file.size!==f.getInt("size"))throw new BadRequestError("The uploaded file did not match its ticket.");
 // Recheck the active upload grant after assembling the object. Drive files
 // are indexed from a server-derived key, not a key supplied by the browser.
 const current=grant(app,token), ready=ticketFor(app,current,ticket);
 if(current.row.getString("submitted_at"))throw new BadRequestError("Already submitted.");
 if(!native){
  const client=get(app,"clients",current.row.getString("client"));
  drive().productionIndexInDrive({client:client.id,clientName:client.getString("brand_name"),
   shoot:current.row.id,shootTitle:current.row.getString("title"),uploadTicket:ticket,
   fileName:ready.getString("name"),size:ready.getInt("size")});
 }
 let result;
 app.runInTransaction(tx=>{
   const active=grant(tx,token), record=ticketFor(tx,active,ticket);
   if(active.row.getString("submitted_at"))throw new BadRequestError("Already submitted.");
   record.set("file",file.id);tx.save(record);result=shapeFile(record);
 });return {file:result};
}
function submit(app,token,body){
 let out;
 app.runInTransaction(tx=>{
  const g=grant(tx,token), row=g.row;
  if(row.getString("submitted_at")){out={submitted_at:row.getString("submitted_at")};return;}
  if(!fileRows(tx,row.id,true).some(f=>f.getString("grant_hash")===g.hash))throw new BadRequestError("Upload a file before submitting.");
  const client=get(tx,"clients",row.getString("client")), eligible=staffFor(tx,client);
  const recipient=eligible.some(u=>u.id===row.getString("notify_user"))?row.getString("notify_user"):defaultStaff(eligible,client);
  row.set("submitted_at",now());row.set("submission_note",readText(body.note,2000));tx.save(row);
  if(recipient){const n=new Record(tx.findCollectionByNameOrId("notifications"));
   n.set("user",recipient);n.set("message","Shoot files submitted: "+row.getString("title"));
   n.set("link","/production?client="+client.id+"&shoot="+row.id+"&step=3");n.set("read",false);tx.save(n);}
  out={submitted_at:row.getString("submitted_at")};
 });return out;
}
function download(app,user,shootId,id){
 const {shoot}=shootFor(app,user,shootId);const f=get(app,F,id);
 if(f.getString("shoot")!==shoot.id||!/^(?:r2_|aqshoot_)[a-f0-9]{32}$/.test(f.getString("file")))throw unavailable();
 return {url:drive().productionDownload(f.getString("file"))};
}
module.exports={list,options,save,makeDoc,makeCalendar,invite,revoke,open,presign,uploadStatus,uploadPart,confirm,submit,download};
