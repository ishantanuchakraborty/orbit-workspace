const BASE = "http://127.0.0.1:8090";
let pass = 0, fail = 0;
const ok = (name, cond, extra="") => { cond ? pass++ : fail++; console.log((cond?"PASS":"FAIL") + "  " + name + (extra?"  ["+extra+"]":"")); };

async function api(path, { method="GET", token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

// superuser (stands in for pb_hooks)
const su = await api("/api/collections/_superusers/auth-with-password", { method:"POST", body:{ identity:"smoke@test.local", password:"Smoke12345!" } });
const suTok = su.json.token;

// This script bootstraps its own fixtures with fixed usernames, so a second
// run used to collide on the unique index and report seven failures that were
// really one stale database. A suite that cries wolf is worse than no suite —
// clear our own fixtures first, and only ours.
for (const [col, filter] of [
  ["clients", 'brand_name = "Dr. Anita Rao" || brand_name ~ "ZZ"'],
  ["users", 'username = "priya" || username = "rahul" || username = "badphone"'],
]) {
  const { json } = await api(`/api/collections/${col}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: suTok });
  for (const r of json?.items ?? []) {
    await api(`/api/collections/${col}/records/${r.id}`, { method: "DELETE", token: suTok });
  }
}

// 1. superuser bootstraps the first admin-role user
const admin = await api("/api/collections/users/records", { method:"POST", token:suTok, body:{
  username:"priya", password:"AdminPass123", passwordConfirm:"AdminPass123",
  full_name:"Priya (Founder)", roles:["admin","smm"], active:true, whatsapp_number:"+919876543210",
}});
ok("superuser creates admin user", admin.status===200, "status="+admin.status);

// 2. username + password login (no email)
const adminAuth = await api("/api/collections/users/auth-with-password", { method:"POST", body:{ identity:"priya", password:"AdminPass123" } });
ok("admin logs in with username+password", adminAuth.status===200);
const adminTok = adminAuth.json?.token;

// 3. app-admin (NOT superuser) creates an employee with a password — Add Employee screen
const designer = await api("/api/collections/users/records", { method:"POST", token:adminTok, body:{
  username:"rahul", password:"DesignPass123", passwordConfirm:"DesignPass123",
  full_name:"Rahul (Designer)", roles:["designer"], position:"Sr. Designer", active:true,
}});
ok("app-admin creates employee via manageRule", designer.status===200, "status="+designer.status);
const designerId = designer.json?.id;

// 4. employee logs in with the exact admin-set password  (definition-of-done #1)
const dAuth = await api("/api/collections/users/auth-with-password", { method:"POST", body:{ identity:"rahul", password:"DesignPass123" } });
ok("employee logs in with admin-set password", dAuth.status===200);
const dTok = dAuth.json?.token;

// 5. designer cannot create users or self-promote
const evil = await api("/api/collections/users/records", { method:"POST", token:dTok, body:{ username:"evil", password:"Xx123456789", passwordConfirm:"Xx123456789", full_name:"E", roles:["admin"] }});
ok("designer cannot create users", evil.status===400 || evil.status===403, "status="+evil.status);
const promote = await api("/api/collections/users/records/"+designerId, { method:"PATCH", token:dTok, body:{ roles:["admin"] }});
ok("designer cannot self-promote", promote.status===403 || promote.status===404, "status="+promote.status);

// 6. two clients — designer only on one team
const mk = (body) => api("/api/collections/clients/records", { method:"POST", token:adminTok, body });
const c1 = await mk({ brand_name:"Dr. Anita Rao", engagement_type:"retainer", cycle_type:"date_to_date", cycle_anchor_day:10, status:"active", assigned_team:[designerId] });
const c2 = await mk({ brand_name:"Northwind Solar", engagement_type:"retainer", cycle_type:"calendar_monthly", status:"active", assigned_team:[] });
ok("manager/admin creates clients", c1.status===200 && c2.status===200);

// 7. row-level gate: designer lists clients → only their own
const dClients = await api("/api/collections/clients/records", { token:dTok });
ok("designer sees only assigned client", dClients.json?.totalItems===1 && dClients.json.items[0].brand_name==="Dr. Anita Rao", "sees "+dClients.json?.totalItems);

// 8. designer cannot create/update clients
const dc = await api("/api/collections/clients/records", { method:"POST", token:dTok, body:{ brand_name:"Nope", engagement_type:"project", status:"active" }});
ok("designer cannot create clients", dc.status===400 || dc.status===403, "status="+dc.status);

// 9. content items on both clients (as superuser, like the auto-distribute hook)
const pt = await api("/api/collections/post_types/records?filter="+encodeURIComponent('name="Reel"'), { token:suTok });
const reelId = pt.json.items[0].id;
const mkItem = (client) => api("/api/collections/content_items/records", { method:"POST", token:suTok, body:{ client, post_type:reelId, stage:"concept", publish_date:"2026-07-20 00:00:00" }});
const i1 = await mkItem(c1.json.id);
const i2 = await mkItem(c2.json.id);
ok("content items created on both clients", i1.status===200 && i2.status===200);

// 10. designer board only shows their client's items
const dItems = await api("/api/collections/content_items/records", { token:dTok });
ok("designer sees only their client's content", dItems.json?.totalItems===1 && dItems.json.items[0].client===c1.json.id, "sees "+dItems.json?.totalItems);

// 11. A designer can edit a reference, but cannot skip copy and design to final review.
const upd = await api("/api/collections/content_items/records/"+i1.json.id, { method:"PATCH", token:dTok, body:{ reference_url:"https://drive.google.com/file/d/x", stage:"final_review" }});
ok("designer cannot skip directly to final review", upd.status===400, "status="+upd.status);
const reference = await api("/api/collections/content_items/records/"+i1.json.id, { method:"PATCH", token:dTok, body:{ reference_url:"https://example.org/artwork" } });
ok("designer still updates a reference without moving stage", reference.status===200);
const del = await api("/api/collections/content_items/records/"+i1.json.id, { method:"DELETE", token:dTok });
ok("designer cannot delete items", del.status===403 || del.status===404, "status="+del.status);

// 12. designer cannot create content items (create = admin/manager/smm/copywriter)
const dCreate = await api("/api/collections/content_items/records", { method:"POST", token:dTok, body:{ client:c1.json.id, post_type:reelId, stage:"concept" }});
ok("designer cannot create content items", dCreate.status===400 || dCreate.status===403, "status="+dCreate.status);

// 13. notifications: only superuser/hooks create; owner reads own only
const n1 = await api("/api/collections/notifications/records", { method:"POST", token:suTok, body:{ user:designerId, message:"New task: Reel for Dr. Anita", link:"/items/"+i1.json.id }});
const nEvil = await api("/api/collections/notifications/records", { method:"POST", token:dTok, body:{ user:designerId, message:"spoofed" }});
const nList = await api("/api/collections/notifications/records", { token:dTok });
ok("hooks create notifications, users cannot", n1.status===200 && (nEvil.status===400||nEvil.status===403), "hook="+n1.status+" user="+nEvil.status);
ok("designer reads own notifications", nList.json?.totalItems===1);

// 14. whatsapp E.164 validation
const badPhone = await api("/api/collections/users/records", { method:"POST", token:adminTok, body:{ username:"badphone", password:"Xx123456789", passwordConfirm:"Xx123456789", full_name:"B", roles:["editor"], whatsapp_number:"9876543210" }});
ok("non-E.164 whatsapp number rejected", badPhone.status===400, "status="+badPhone.status);

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
