import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { teamShoot, type Shoot, type ShootDraft, type CrewMember } from "../lib/production";

const button="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";
const primary="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";
const control="block min-h-11 w-full min-w-0 max-w-full rounded-xl border border-neutral-300 bg-surface px-3 py-2 text-base text-neutral-900 placeholder:text-neutral-500 focus-visible:border-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500 sm:text-sm";
const fresh=(id:string,staff=""):ShootDraft=>({client:id,title:"",brief:"",ideas:"",instructions:"",location:"",scheduled_at:"",delivery_due:"",script:"",notify_user:staff,crew:[],coordinator_name:"",coordinator_phone:"",share_coordinator:false});
type List={clients:{id:string;name:string}[];selected:string;shoots:Shoot[]};
type Options={client:string;staff:{id:string;name:string}[];docs:{id:string;title:string;scope:"client"|"unfiled"}[];default_staff:string};
type Step=1|2|3;
const steps=["Shoot","Brief & script","Crew & share"] as const;
const formKeys=["title","location","scheduled_at","delivery_due","brief","instructions","ideas","script","notify_user","crew","coordinator_name","coordinator_phone","share_coordinator"] as const;
function dialable(value:string){
 const compact=value.replace(/[\s().-]/g,"");
 return /^\+?[0-9]{7,15}$/.test(compact)?compact:"";
}
const errorText=(e:unknown)=>e instanceof Error?e.message:"Could not finish this action.";
const localTime=(value:string)=>{if(!value)return "";const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
export default function Production(){
 const [search,setSearch]=useSearchParams(), clientId=search.get("client")||"", shootId=search.get("shoot")||"";
 const requestedStep=search.get("step");
 const [step,setStep]=useState<Step>(requestedStep==="2"?2:requestedStep==="3"?3:1);
 const [list,setList]=useState<List|null>(null), [opt,setOpt]=useState<Options|null>(null);
 const [draft,setDraft]=useState<ShootDraft|null>(null), [creating,setCreating]=useState(false);
 const [error,setError]=useState(""), [notice,setNotice]=useState(""), [busy,setBusy]=useState(false);
 const [invitation,setInvitation]=useState<{url:string;expires:string}|null>(null),[days,setDays]=useState(7),[shareReady,setShareReady]=useState(false);
 const selected=list?.shoots.find(x=>x.id===shootId);
 const dirty=!!draft&&!!selected&&formKeys.some(k=>JSON.stringify(draft[k])!==JSON.stringify(selected[k]));
 const lead=draft?.crew[0];
 const leadPhone=dialable(lead?.phone||"");
 const sharedPhone=dialable(draft?.coordinator_phone||"");
 const contactsReady=!!(lead?.name.trim()&&leadPhone&&draft?.share_coordinator&&draft.coordinator_name.trim()&&sharedPhone);
 const scriptOptions=opt?.client===draft?.client?opt?.docs:undefined;
 const query=clientId?"?client="+encodeURIComponent(clientId):"";
 async function refresh(){
   const next=await teamShoot<List>(query);
   setList(next);
   if(next.selected)setOpt(await teamShoot<Options>("/options/"+next.selected));else setOpt(null);
 }
 useEffect(()=>{setList(null);setOpt(null);setError("");refresh().catch(e=>setError(errorText(e)));},[clientId]);
 useEffect(()=>{if(!creating)setDraft(selected?{...selected}:null);},[selected,creating]);
 useEffect(()=>{setInvitation(null);setShareReady(false);},[clientId,shootId]);
 useEffect(()=>{if(dirty)setShareReady(false);},[dirty]);
 function select(client:string,shoot?:string,at:Step=1){
   setCreating(false);setStep(at);
   setSearch(shoot?{client,shoot,...(at!==1?{step:String(at)}:{})}:{client});
 }
 function go(next:Step){
   if(next>1&&!draft?.title.trim()){setError("Enter a shoot title first.");setStep(1);return;}
   setError("");setStep(next);
   requestAnimationFrame(()=>document.getElementById("shoot-step-heading")?.focus({preventScroll:true}));
 }
 function docLink(id:string,shoot:Shoot,editing=false){
   return "/docs/"+encodeURIComponent(id)+"?"+new URLSearchParams({fromShoot:shoot.id,shootClient:shoot.client,...(editing?{edit:"1"}:{})});
 }
 function changeCrew(index:number,key:keyof CrewMember,value:string){
  setDraft(d=>d?{...d,crew:d.crew.map((member,i)=>i===index?{...member,[key]:value}:member)}:d);
 }
 function change<K extends keyof ShootDraft>(k:K,v:ShootDraft[K]){setDraft(d=>d?{...d,[k]:v}:d);}
 async function save(e:FormEvent){
   e.preventDefault();if(!draft||busy)return;
   if(!draft.title.trim()){go(1);setError("Enter a shoot title first.");return;}
   const submitter=(e.nativeEvent as SubmitEvent).submitter;
   const createScript=submitter instanceof HTMLButtonElement && submitter.value==="create-script" && !draft.script;
   setBusy(true);setError("");setNotice("");
   try{const {shoot}=await teamShoot<{shoot:Shoot}>(creating?"":"/"+shootId,draft);
     if(createScript){
       try{
         const doc=await teamShoot<{id:string}>("/"+shoot.id+"/doc",{});
         if(!doc.id)throw new Error("Orbit did not return a document.");
         window.location.assign(docLink(doc.id,shoot,true));
         return;
       }catch(e){
         select(shoot.client,shoot.id,step);
         setDraft({...shoot});
         await refresh().catch(()=>{});
         setError("Shoot saved, but the script could not be opened. "+errorText(e));
         return;
       }
     }
     await refresh();select(shoot.client,shoot.id,step);setDraft({...shoot});setNotice("Shoot saved.");
   }catch(e){setError(errorText(e));}finally{setBusy(false);}
 }
 async function action(path:string,body:unknown,success:(x:{id?:string;token?:string;expires?:string})=>void){
   setBusy(true);setError("");setNotice("");
   try{const out=await teamShoot<{id?:string;token?:string;expires?:string}>("/"+shootId+path,body);await refresh();success(out);}
   catch(e){setError(errorText(e));}finally{setBusy(false);}
 }
 const panel="min-w-0 rounded-2xl border border-neutral-200 bg-surface";
 const field="block min-w-0 space-y-1 text-sm font-medium";
 const summary="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-3 focus-visible:outline-2 focus-visible:outline-brand-500 [&::-webkit-details-marker]:hidden";
 return <div className="mx-auto flex max-w-6xl flex-col gap-4 px-0 pb-8 sm:px-2 lg:gap-5">
   <header className="min-w-0">
    <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">Shoots</h1>
    <p className="mt-1 text-sm text-neutral-600">Plan shoots, brief your crew, and collect footage privately.</p>
   </header>
   {error&&<p role="alert" className="rounded-xl border border-red-300 bg-surface p-3 text-sm text-red-600">{error}</p>}
   {notice&&<p role="status" className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-700">{notice}</p>}
   {!list&&!error&&<p role="status">Loading shoots…</p>}
   {list&&!list.clients.length&&<p className={panel+" p-4 text-sm"}>No clients you can manage have Production available.</p>}
   {list&&list.clients.length>0&&<>
    <div className={panel+" grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 p-3 sm:max-w-md"}>
     <label className={field}>Client<select className={control} value={list.selected} onChange={e=>select(e.target.value)}>
       {list.clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
     <button type="button" className={primary+" whitespace-nowrap"} onClick={()=>{select(list.selected);setCreating(true);setDraft(fresh(list.selected,opt?.default_staff));}}><span aria-hidden="true">+</span> New shoot</button>
    </div>
    {draft&&<button type="button" className={button+" self-start lg:hidden"} onClick={()=>select(list.selected)}>← All shoots</button>}
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(13rem,17rem)_minmax(0,1fr)]">
      <nav aria-label="Client shoots" className={(draft?"hidden lg:block ":"")+"min-w-0 space-y-2"}>
       <p className="px-1 text-xs font-semibold text-neutral-600">{list.shoots.length} {list.shoots.length===1?"shoot":"shoots"}</p>
       {list.shoots.length===0&&<p className={panel+" p-3 text-sm text-neutral-600"}>No shoots for this client yet.</p>}
       {list.shoots.map(s=><button key={s.id} type="button" aria-current={s.id===shootId?"page":undefined} className={button+" w-full flex-col items-start break-words px-3 py-3 text-left "+(s.id===shootId?"border-brand-200 bg-brand-50":"bg-surface")} onClick={()=>select(s.client,s.id)}>
        <span className="max-w-full break-words font-semibold">{s.title}</span><span className="text-xs font-normal text-neutral-600">{s.submitted_at?"Delivered":s.delivery_due?"Due "+s.delivery_due:"Planning"}</span></button>)}
      </nav>
      {draft&&<section className="min-w-0 space-y-3">
       <div className="min-w-0 px-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600">{creating?"New shoot":"Shoot workspace"}</p>
        <h2 className="mt-1 break-words font-display text-xl font-semibold">{creating?"Plan a shoot":selected?.title||"Shoot details"}</h2>
       </div>
       <nav aria-label="Shoot setup steps" className={panel+" grid grid-cols-3 gap-1 p-1"}>
        {steps.map((label,i)=><button type="button" key={label} disabled={busy} aria-current={step===i+1?"step":undefined}
         className={"min-h-11 min-w-0 rounded-xl px-1 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 "+(step===i+1?"bg-brand-50 text-brand-700":"text-neutral-600 hover:bg-neutral-100")}
         onClick={()=>go((i+1) as Step)}><span aria-hidden="true" className="mr-0.5">{i+1}.</span> {label}</button>)}
       </nav>
       <h3 id="shoot-step-heading" tabIndex={-1} className="sr-only">{steps[step-1]}</h3>
       <form onSubmit={save} className="min-w-0 space-y-3">
        {step===1&&<>
        <section className={panel+" space-y-3 p-3 sm:p-4"}>
         <h3 className="text-sm font-semibold">Shoot details</h3>
         <div className="grid min-w-0 gap-3 sm:grid-cols-2">
         <label className={field+" sm:col-span-2"}>Title<input className={control} required maxLength={140} value={draft.title} placeholder="e.g. Brand campaign shoot" onChange={e=>change("title",e.target.value)}/></label>
         <label className={field}>Shoot date and time<input type="datetime-local" className={control} value={localTime(draft.scheduled_at)} onChange={e=>change("scheduled_at",e.target.value?new Date(e.target.value).toISOString():"")}/></label>
         <label className={field}>Delivery due<input type="date" className={control} value={draft.delivery_due} onChange={e=>change("delivery_due",e.target.value)}/></label>
         <label className={field+" sm:col-span-2"}>Location<input className={control} value={draft.location} maxLength={220} placeholder="Studio, address, or meeting point" onChange={e=>change("location",e.target.value)}/></label>
         </div>
        </section>
        <button className={primary+" w-full sm:w-auto"} type="button" onClick={()=>go(2)}>Next: Brief &amp; script</button>
        </>}
        {step===2&&<>
        <section className={panel+" space-y-2 p-3 sm:p-4"}>
         <h3 className="text-sm font-semibold">Script</h3>
         <label className={field}>Choose a Doc<select className={control} value={draft.script} onChange={e=>change("script",e.target.value)}>
          <option value="">{!scriptOptions?(error?"Could not load Docs":"Loading Docs…"):scriptOptions.length?"Choose an existing Doc":"No available Docs"}</option>
          {!!draft.script&&!scriptOptions?.some(d=>d.id===draft.script)&&<option value={draft.script}>Linked script</option>}
          {(["client","unfiled"] as const).map(scope=>{
           const choices=scriptOptions?.filter(d=>d.scope===scope)||[];
           return choices.length?<optgroup key={scope} label={scope==="client"?"Client Docs":"Unfiled Docs"}>
            {choices.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</optgroup>:null;
          })}</select></label>
         {draft.script
          ? draft.script===selected?.script
           ? <Link className={button} to={selected?docLink(draft.script,selected):"/docs/"+encodeURIComponent(draft.script)}>Open script Doc</Link>
           : <p className="text-xs text-neutral-600">Save the shoot to link this Doc.</p>
          : <button className={button+" w-full sm:w-auto"} disabled={busy} type="submit" value="create-script">Save shoot &amp; create script</button>}
        </section>
        <details key={"brief"+shootId} className={panel}>
         <summary className={summary}><span><strong className="block text-sm">Crew brief</strong><span className="block text-xs text-neutral-600">Shared only when you create a crew link</span></span><span aria-hidden="true" className="text-neutral-500">⌄</span></summary>
         <div className="grid gap-3 border-t border-neutral-200 p-3">
         <label className={field}>Brief<textarea className={control} rows={3} value={draft.brief} onChange={e=>change("brief",e.target.value)}/></label>
         <label className={field}>Shoot instructions<textarea className={control} rows={3} value={draft.instructions} onChange={e=>change("instructions",e.target.value)}/></label>
         </div>
        </details>
        <div className="flex flex-wrap justify-between gap-2">
         <button className={button} type="button" onClick={()=>go(1)}>Back</button>
         <button className={primary} type="button" onClick={()=>go(3)}>Next: Crew &amp; share</button>
        </div>
        </>}
        {step===3&&<>
        <section className={panel+" space-y-3 p-3 sm:p-4"}>
         <div><h3 className="text-sm font-semibold">Who’s on the shoot?</h3><p className="text-xs text-neutral-600">Your team calls the crew lead. The roster and all crew numbers stay in Orbit.</p></div>
         {lead?.name.trim()&&leadPhone&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-50 p-3">
          <div className="min-w-0"><p className="text-xs font-semibold text-brand-700">Crew lead</p><p className="break-words text-sm font-semibold">{lead.name}{lead.role&&" · "+lead.role}</p><p className="text-sm text-neutral-700">{leadPhone}</p></div>
          <a className={button+" bg-surface"} href={"tel:"+leadPhone}>Call crew lead</a>
         </div>}
         {!draft.crew.length&&<p className="text-xs text-neutral-600">No crew added yet.</p>}
         {draft.crew.map((member,i)=><fieldset key={i} className="grid min-w-0 gap-2 rounded-xl border border-neutral-200 p-2 sm:grid-cols-3">
          <legend className="px-1 text-xs font-semibold">{i===0?"Crew lead":"Crew member "+(i+1)}</legend>
          <label className={field}>Name<input className={control} value={member.name} maxLength={100} required onChange={e=>changeCrew(i,"name",e.target.value)}/></label>
          <label className={field}>Role<input className={control} value={member.role} maxLength={80} placeholder="e.g. Photographer" onChange={e=>changeCrew(i,"role",e.target.value)}/></label>
          <label className={field}>Phone<input className={control} type="tel" value={member.phone} maxLength={32} onChange={e=>changeCrew(i,"phone",e.target.value)}/></label>
          <div className="flex flex-wrap gap-2 sm:col-span-3">
           {i>0&&<button type="button" className={button} onClick={()=>change("crew",[member,...draft.crew.filter((_,n)=>i!==n)])}>Make crew lead</button>}
           <button type="button" className={button} onClick={()=>change("crew",draft.crew.filter((_,n)=>i!==n))}>{i===0?"Remove crew lead":"Remove crew member "+(i+1)}</button>
          </div>
         </fieldset>)}
         <button type="button" className={button} disabled={draft.crew.length>=20} onClick={()=>change("crew",[...draft.crew,{name:"",role:"",phone:""}])}>+ Add crew member</button>
        </section>
        <section className={panel+" space-y-3 p-3 sm:p-4"}>
         <div><h3 className="text-sm font-semibold">Shoot coordinator</h3><p className="text-xs text-neutral-600">The crew calls this person. Add a work number you have permission to share.</p></div>
         <div className="grid gap-2 sm:grid-cols-2">
          <label className={field}>Coordinator name<input className={control} value={draft.coordinator_name} maxLength={100} required={draft.share_coordinator} onChange={e=>change("coordinator_name",e.target.value)}/></label>
          <label className={field}>Coordinator phone<input className={control} type="tel" value={draft.coordinator_phone} maxLength={32} required={draft.share_coordinator} placeholder="+91 …" onChange={e=>change("coordinator_phone",e.target.value)}/></label>
         </div>
         <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={draft.share_coordinator} onChange={e=>change("share_coordinator",e.target.checked)}/>Show this coordinator contact on the crew link</label>
         {selected?.grant_active&&<p className="text-xs text-neutral-600">Changing this setting does not change an existing link. Replace or revoke that link to update who the crew can call.</p>}
        </section>
        <details key={"internal"+shootId} className={panel}>
         <summary className={summary}><span><strong className="block text-sm">Internal notes &amp; alerts</strong><span className="block text-xs text-neutral-600">Only visible to your Orbit team</span></span><span aria-hidden="true" className="text-neutral-500">⌄</span></summary>
         <div className="grid gap-3 border-t border-neutral-200 p-3">
         <label className={field}>Ideas (staff only)<textarea className={control} rows={3} value={draft.ideas} onChange={e=>change("ideas",e.target.value)}/></label>
         <label className={field}>Notify on submission<select className={control} value={draft.notify_user} onChange={e=>change("notify_user",e.target.value)}>
          <option value="">Default: account owner, then SMM</option>{opt?.staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
         </div>
        </details>
        <div className="flex flex-wrap justify-between gap-2">
          <button className={button} type="button" onClick={()=>go(2)}>Back</button>
          <button disabled={busy} className={primary} type="submit">Save shoot</button>
        </div>
        </>}
       </form>
       {step===3&&!selected&&<p className="text-sm text-neutral-600">Save the shoot to create the crew link.</p>}
       {step===3&&!creating&&selected&&<><section className={panel+" space-y-2 p-3 sm:p-4"}>
        <h3 className="text-sm font-semibold">Orbit Calendar</h3>
        {!selected.scheduled_at && <p className="text-xs text-neutral-600">Save a shoot date and time to add it to Calendar.</p>}
        <div className="flex flex-wrap gap-2">
         <button className={button} disabled={busy||dirty||!selected.scheduled_at} onClick={()=>void action("/calendar",{},()=>setNotice("Saved to Orbit Calendar. No invitation sent."))}>{selected.event?"Update calendar event":"Add to Orbit Calendar"}</button>
         {selected.event&&<Link className={button} to={"/calendar"}>Open Calendar</Link>}
        </div>
       </section>
       <details key={"crew"+shootId} className={panel}>
        <summary className={summary}><span><strong className="block text-sm">Shoot crew link</strong><span className="block text-xs text-neutral-600">{selected.submitted_at?"Delivery received":selected.grant_active?"Link created":"Private brief and file delivery"}</span></span><span aria-hidden="true" className="text-neutral-500">⌄</span></summary>
        <div className="space-y-3 border-t border-neutral-200 p-3 sm:p-4">
        <p className="text-sm text-neutral-600">Anyone with the link can access this shoot’s saved brief, schedule, and script only. Internal notes stay in Orbit. Copy the invitation and send it to your crew yourself. Orbit won’t message anyone automatically. An existing link keeps its earlier details until you replace or revoke it.</p>
        {!contactsReady&&<p className="text-xs font-semibold text-brand-700">To create a link, add the crew lead’s phone and choose a coordinator contact to share.</p>}
        {dirty&&<p className="text-xs font-semibold text-brand-700">Save your changes before creating a link.</p>}
        {selected.grant_active&&!selected.submitted_at&&<p className="text-sm">Last link expires {new Date(selected.public_expires).toLocaleString()}.</p>}
        {!selected.submitted_at&&<>
         <label className="block text-sm"><input type="checkbox" className="mr-2" checked={shareReady} onChange={e=>setShareReady(e.target.checked)}/>I checked the saved brief and script are ready to share.</label>
         <div className="flex flex-wrap items-end gap-2"><label className="block text-sm">Expires in days<input className={control+" max-w-28"} type="number" min={1} max={14} value={days} onChange={e=>setDays(Number(e.target.value))}/></label>
         <button className={primary} disabled={busy||dirty||!shareReady||!contactsReady} onClick={()=>void action("/invite",{days},x=>{if(x.token&&x.expires)setInvitation({url:window.location.origin+"/shoot-drop/"+x.token,expires:x.expires});})}>{selected.grant_active?"Replace link":"Create private link"}</button>
         {selected.grant_active&&<button className={button} disabled={busy} onClick={()=>void action("/revoke",{},()=>{setInvitation(null);setNotice("Crew link revoked.");})}>Revoke link</button>}</div></>}
        {invitation&&<div className="space-y-2"><label className="block text-sm">Copy this link now. It is not stored in readable form.
          <input className={control} readOnly value={invitation.url} onFocus={e=>e.target.select()}/></label>
          <button className={button} onClick={()=>void navigator.clipboard.writeText(invitation.url).then(()=>setNotice("Link copied. No message sent.")).catch(()=>setNotice("Select and copy the link above."))}>Copy link</button>
          <button className={primary+" sm:ml-2"} onClick={()=>{
           const message="Hi, here’s the brief and delivery link for "+selected.title+". Please check the shoot details and script before the shoot.\n"+invitation.url;
           void navigator.clipboard.writeText(message).then(()=>setNotice("Invitation copied. No message sent.")).catch(()=>setNotice("Select and copy the link above."));
          }}>Copy invite</button></div>}
        {!!selected.submitted_at&&<div className="text-sm">Submitted {new Date(selected.submitted_at).toLocaleString()}{selected.submission_note&&<p className="mt-1 whitespace-pre-wrap break-words">{selected.submission_note}</p>}</div>}
       </div></details>
       <div className={panel+" space-y-2 p-3 sm:p-4"}><h3 className="text-sm font-semibold">Delivered files</h3>{!selected.files.length&&<p className="text-sm text-neutral-500">No uploaded files.</p>}
        {selected.files.map(f=><div key={f.id} className="flex min-w-0 flex-wrap items-center gap-2 text-sm"><span className="min-w-0 break-all">{f.name}</span>
         <button className={button} onClick={()=>void teamShoot<{url:string}>("/"+selected.id+"/files/"+f.id).then(x=>window.location.assign(x.url)).catch(e=>setError(errorText(e)))}>Download</button></div>)}</div>
       </>}
      </section>}
     </div></>}
 </div>;
}
