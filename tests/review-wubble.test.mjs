import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../pb_hooks/orbit_review_wubble.js", import.meta.url), "utf8");
const r = "r".repeat(15), a = "a".repeat(15), b = "b".repeat(15), u = "u".repeat(15);
const p = "p".repeat(15), c = "c".repeat(15);
const link = "/content/" + p + "/review#version-4";
const now = Date.now();
function fixture(decision = "approved") {
  class Row {
    constructor(collection, id, data = {}) { this.collection = collection; this.id = id || String(++count).padStart(15,"0"); this.data = data; }
    set(name, value) { this.data[name] = value; }
    getString(name) { return this.data[name] || ""; }
    getInt(name) { return Number(this.data[name]); }
    getBool(name) { return this.data[name] === true; }
  }
  let count = 0;
  const rows = {
    client_post_reviews: [new Row("client_post_reviews", r, {version: 4, snapshot: JSON.stringify({client:c}), decision: JSON.stringify({decision}), content_item:p})],
    clients: [new Row("clients", c, { brand_name:"Example Studio" })],
    content_items: [new Row("content_items", p, {client:c})],
    users: [new Row("users", a, { active:true, whatsapp_number:"+1 212 555 0100" }),
      new Row("users", b, { active:true, whatsapp_number:"+1 212 555 0100" }),
      new Row("users", u, { active:true, whatsapp_number:"+1 212 555 0103" })],
    review_wubble_queue: [],
  };
  const config = {
    WUBBLE_API_KEY:"fixture-key",
    WUBBLE_WEBHOOK_URL:"https://wubble.example.com/api/v1/send",
    ORBIT_PUBLIC_URL:"https://orbit.example.com",
    WUBBLE_TMPL_REVIEW_APPROVED:"orbit_review_approved",
    WUBBLE_TMPL_REVIEW_CHANGES:"orbit_review_changes",
    REVIEW_WUBBLE_USER_IDS:[a,b].join(","),
    WUBBLE_MODE:"text", // must never trigger fallback
  };
  const allowed = new Set([a,b]);
  const app = {
    runInTransaction: (fn) => fn(app),
    findRecordById: (col,id) => { const row=rows[col].find(x=>x.id===id); if(!row)throw Error("Not found"); return row; },
    findFirstRecordByFilter: (_,__,p) => {
      const row=rows.review_wubble_queue.find(x=>x.data.review===p.review && (x.data.recipient===p.user || x.data.number_hash===p.number));
      if(!row)throw Error("Not found");return row;
    },
    findRecordsByFilter: (_, filter, __, limit, ___, params) => rows.review_wubble_queue
      .filter(x=>filter.includes("attempted_at") ? x.data.state==="sending"&&x.data.attempted_at<=params.cutoff : x.data.state==="queued").slice(0,limit),
    findCollectionByNameOrId: (n)=>n,
    save: (row)=>{if(!rows[row.collection].includes(row))rows[row.collection].push(row);},
  };
  const module = { exports:{} };
  new Function("module", "$os", "$security", "$http", "Record", "require", "__hooks", src)(
    module, { getenv: (n)=>config[n] }, { sha256: (v)=>createHash("sha256").update(v).digest("hex") },
    { send: ()=>{throw Error("No real provider");} }, Row, () => ({
      mayNotifyReviewUser: (actualApp, review, user) => actualApp===app && review===r && allowed.has(user),
    }), "/fake/hooks"
  );
  const data={review_id:r,user_id:a,post_title:"private title",version:4,feedback:"private comment",link,decision};
  const enqueue=(overrides={})=>module.exports.enqueueReviewWhatsApp(app,{...data,...overrides});
  const flush=(fn,time=now+100)=>module.exports.flushReviewWhatsApp(app,time,fn);
  return {config,enqueue,flush,rows,allowed};
}
test("template-only sending is opt-in, bounded, exact, and deduped by user and work phone", () => {
  const f=fixture("changes_requested");
  let sends=0;
  assert.equal(f.enqueue(),false);
  f.flush(()=>{sends++;});
  assert.equal(sends,0);
  f.config.REVIEW_WUBBLE_ENABLED="true";
  assert.equal(f.enqueue({user_id:u}),false);
  assert.equal(f.enqueue({link:"/review/secret-token"}),false);
  assert.equal(f.enqueue({link:link.replace("version-4","version-5")}),false);
  assert.equal(f.enqueue(),true);
  assert.equal(f.enqueue(),false);
  assert.equal(f.enqueue({user_id:b}),false);
  assert.equal(sends,0); // database claim/transport only in the cron
  f.flush((request)=>{
    sends++;
    assert.equal(request.url,"https://wubble.example.com/api/v1/send");
    assert.equal(request.headers.Authorization,"Bearer fixture-key");
    assert.deepEqual(JSON.parse(request.body),{ phone:"+12125550100", message_type:"template",
      template_name:"orbit_review_changes", template_params:["4","https://orbit.example.com"+link] });
    assert.doesNotMatch(request.body,/private title|private comment|secret-token/);
    return {statusCode:200,json:{success:true}};
  });
  assert.equal(f.rows.review_wubble_queue[0].data.state,"accepted");
  f.flush(()=>{sends++;});
  assert.equal(sends,1);
  const queue=JSON.stringify(f.rows.review_wubble_queue);
  assert.doesNotMatch(queue,/2125550100|private title|private comment|https:|fixture-key/);
});
test("changed number, access loss, revoked proof, disabled feature and stale work never send", () => {
  for(const change of [
    f=>f.rows.users[0].set("active",false),
    f=>f.rows.users[0].set("whatsapp_number","+12125550101"),
    f=>f.allowed.delete(a),
    f=>f.rows.client_post_reviews[0].set("revoked_at",new Date().toISOString()),
    f=>{ f.config.REVIEW_WUBBLE_USER_IDS=b; },
    f=>f.rows.content_items[0].set("client","d".repeat(15)),
    f=>f.rows.review_wubble_queue[0].set("created_at",new Date(now-7200000).toISOString()),
  ]) {
    const f=fixture();
    f.config.REVIEW_WUBBLE_ENABLED="true";
    assert.equal(f.enqueue(),true);
    change(f);
    let calls=0;
    f.flush(()=>{calls++;});
    assert.equal(calls,0);
    assert.equal(f.rows.review_wubble_queue[0].data.state,"skipped");
  }
  const disabled=fixture();
  disabled.config.REVIEW_WUBBLE_ENABLED="true";
  assert.equal(disabled.enqueue(),true);
  disabled.config.WUBBLE_WEBHOOK_URL="http://wubble.example.com/api/v1/send";
  let calls=0;
  disabled.flush(()=>{calls++;});
  assert.equal(calls,0);
});
test("explicit errors and interrupted or ambiguous sends are terminal without retry", () => {
  for(const [send,outcome] of [
    [()=>{throw Error("timeout");},"uncertain"],
    [()=>({statusCode:502}),"uncertain"],
    [()=>({statusCode:200,json:{success:false}}),"uncertain"],
    [()=>({statusCode:400}),"rejected"],
  ]) {
    const f=fixture();
    f.config.REVIEW_WUBBLE_ENABLED="true";
    assert.equal(f.enqueue(),true);
    let n=0;
    f.flush((request)=>{n++; assert.equal(JSON.parse(request.body).template_name,"orbit_review_approved"); return send();});
    f.flush(()=>{n++;});
    assert.equal(n,1);
    assert.equal(f.rows.review_wubble_queue[0].data.state,outcome);
  }
  const f=fixture();
  f.config.REVIEW_WUBBLE_ENABLED="true";
  assert.equal(f.enqueue(),true);
  const row=f.rows.review_wubble_queue[0];
  row.set("state","sending");
  row.set("attempted_at",new Date(now-360000).toISOString());
  let n=0;
  f.flush(()=>{n++;});
  assert.equal(n,0);
  assert.equal(row.data.state,"uncertain");
});

test("named review templates use client brand, exact version, and staff URL, with no feedback leakage", () => {
  for (const [kind, templateName] of [["approved","orbit_review_approved_v2"],["changes_requested","orbit_review_changes_needed_v2"]]) {
    const f=fixture(kind);
    f.config.REVIEW_WUBBLE_ENABLED="true";
    f.config.WUBBLE_TMPL_REVIEW_APPROVED="orbit_review_approved_v2";
    f.config.WUBBLE_TMPL_REVIEW_CHANGES="orbit_review_changes_needed_v2";
    assert.equal(f.enqueue({client_name:"untrusted label"}),true);
    let sent=0;
    f.flush((request)=>{
      sent++;
      const payload=JSON.parse(request.body);
      assert.equal(payload.template_name,templateName);
      assert.deepEqual(payload.template_params,["Example Studio","4","https://orbit.example.com"+link]);
      assert.doesNotMatch(request.body,/private title|private comment|untrusted label/);
      return {statusCode:200,json:{success:true}};
    });
    assert.equal(sent,1);
    assert.doesNotMatch(JSON.stringify(f.rows.review_wubble_queue),/Example Studio/);
  }
});
test("mixed template versions fail closed and a missing client name is skipped", () => {
  const f=fixture();
  f.config.REVIEW_WUBBLE_ENABLED="true";
  f.config.WUBBLE_TMPL_REVIEW_APPROVED="orbit_review_approved_v2";
  assert.equal(f.enqueue(),false);
  f.config.WUBBLE_TMPL_REVIEW_CHANGES="orbit_review_changes_needed_v2";
  assert.equal(f.enqueue(),true);
  f.rows.clients[0].set("brand_name", "");
  f.flush(()=>assert.fail("sent without an authorized client name"));
  assert.equal(f.rows.review_wubble_queue[0].data.result_code,"client_label_unavailable");
});

test("native opt-in needs no legacy ID and binds the approved work number", () => {
  const f = fixture();
  f.config.REVIEW_WUBBLE_ENABLED = "true";
  f.config.REVIEW_WUBBLE_USER_IDS = "";
  const staff = f.rows.users[0];
  assert.equal(f.enqueue(), false);
  staff.set("review_whatsapp_alerts", "on");
  assert.equal(f.enqueue(), false);
  staff.set("review_whatsapp_phone_hash", createHash("sha256").update("orbit-review-consent-v1\u0000" + staff.id + "\u0000+12125550100").digest("hex"));
  assert.equal(f.enqueue(), true);
  staff.set("whatsapp_number", "+12125550191");
  f.flush(() => assert.fail("sent after the consent number changed"));
  assert.equal(f.rows.review_wubble_queue[0].data.state, "skipped");
});

test("explicit off beats the legacy list and archived posts or clients cannot queue", () => {
  for (const apply of [
    f => f.rows.users[0].set("review_whatsapp_alerts", "off"),
    f => f.rows.content_items[0].set("archived_at", new Date().toISOString()),
    f => f.rows.clients[0].set("archived_at", new Date().toISOString()),
  ]) {
    const f = fixture();
    f.config.REVIEW_WUBBLE_ENABLED = "true";
    apply(f);
    assert.equal(f.enqueue(), false);
  }
  const f = fixture();
  f.config.REVIEW_WUBBLE_ENABLED = "true";
  assert.equal(f.enqueue(), true);
  f.rows.users[0].set("review_whatsapp_alerts", "off");
  f.flush(() => assert.fail("sent while user explicitly off"));
  assert.equal(f.rows.review_wubble_queue[0].data.state, "skipped");
});
