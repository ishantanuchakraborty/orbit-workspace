import { apiUrl, pb } from "./pb";

export interface ShootFile { id:string; name:string; mime:string; size:number }
export interface CrewMember {name:string;role:string;phone:string}
export interface ShootDraft {
  crew:CrewMember[]; coordinator_name:string; coordinator_phone:string; share_coordinator:boolean;
  client:string; title:string; ideas:string; brief:string; instructions:string; location:string;
  scheduled_at:string; delivery_due:string; script:string; notify_user:string;
}
export interface Shoot extends ShootDraft {
  id:string; client_name:string; event:string; files:ShootFile[]; public_expires:string; grant_active:boolean;
  submitted_at:string; submission_note:string; updated_at:string;
}
export interface DropView {
  coordinator_name?:string; coordinator_phone?:string;
  title:string; brief:string; instructions:string; script:string; location:string; scheduled_at:string; delivery_due:string;
  expires:string; submitted_at:string; uploads:boolean; max_bytes:number; files:ShootFile[];
}
export const teamShoot = <T>(path:string, body?:unknown) => pb.send<T>("/api/orbit/production" + path,
  body === undefined ? {} : {method:"POST",body});
export async function guestShoot<T>(token:string,path="",body?:unknown):Promise<T> {
  const res=await fetch(apiUrl("/api/orbit/shoot-drop/"+encodeURIComponent(token)+path),{
    method:body===undefined?"GET":"POST", credentials:"omit", referrerPolicy:"no-referrer", cache:"no-store",
    headers:body===undefined?undefined:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),
  });
  const result=await res.json().catch(()=>null);
  if(!res.ok)throw Object.assign(new Error(result?.message || "Could not reach the shoot drop."),{status:res.status});
  return result as T;
}
type UploadState={parts:number[];partSize:number;ready?:boolean};
// R2 presigned URLs may use account path style or the SDK’s bucket-host style.
const safeR2=/^https:\/\/(?:[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\.)?[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\//i;
async function resumeKey(token:string,f:File) {
  const first=await f.slice(0,65536).arrayBuffer(), last=await f.slice(Math.max(0,f.size-65536)).arrayBuffer();
  const meta=new TextEncoder().encode(JSON.stringify([token,f.name,f.size,f.lastModified]));
  const input=new Uint8Array(meta.length+first.byteLength+last.byteLength);
  input.set(meta);input.set(new Uint8Array(first),meta.length);input.set(new Uint8Array(last),meta.length+first.byteLength);
  const hash=await crypto.subtle.digest("SHA-256",input);
  return "orbit-shoot.upload."+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}
const read=(key:string)=>{try{return localStorage.getItem(key);}catch{return null;}};
const write=(key:string,value:string)=>{try{localStorage.setItem(key,value);}catch{/* resume only in this session */}};
const remove=(key:string)=>{try{localStorage.removeItem(key);}catch{/* storage disabled */}};
const inMemory=new Map<string,string>();
export async function uploadShootFile(token:string,file:File,progress:(percent:number)=>void,max:number,signal?:AbortSignal){
  if(!file.size||file.size>max)throw new Error("Choose a non-empty file no larger than 8 GiB.");
  const key=await resumeKey(token,file);
  let ticket=read(key)||inMemory.get(key)||"", status:UploadState|null=null;
  if(ticket){
    try{status=await guestShoot<UploadState>(token,"/status",{ticket});}
    catch(err){const code=(err as {status?:number}).status;if(code===404||code===410){remove(key);inMemory.delete(key);ticket="";}else throw err;}
  }
  if(!ticket){
    const start=await guestShoot<{ticket:string;part_size:number}>(token,"/start",{name:file.name,mime:file.type||"application/octet-stream",size:file.size});
    ticket=start.ticket;write(key,ticket);inMemory.set(key,ticket);status={parts:[],partSize:start.part_size};
  }
  if(!status||!Number.isInteger(status.partSize)||status.partSize<1)throw new Error("Upload could not be resumed.");
  const partSize=status.partSize, count=Math.ceil(file.size/partSize), completed=new Set(status.parts);
  let done=status.ready?file.size:status.parts.reduce((bytes,part)=>bytes+Math.min(partSize,file.size-(part-1)*partSize),0);
  progress(Math.round(done/file.size*100));
  for(let part=1;!status.ready&&part<=count;part++){
    if(completed.has(part))continue;
    if(signal?.aborted)throw new Error("Upload paused. Select the same file to resume.");
    const {url}=await guestShoot<{url:string}>(token,"/part",{ticket,part});
    if(typeof url!=="string"||!safeR2.test(url)||/[\u0000-\u0020\u007f\\#]/.test(url))throw new Error("Storage returned an invalid upload URL.");
    const chunk=file.slice((part-1)*partSize,part*partSize);
    const sent=await fetch(url,{method:"PUT",body:chunk,credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal});
    if(!sent.ok)throw new Error("A part could not be uploaded. Select the same file to resume.");
    done+=chunk.size;progress(Math.round(done/file.size*100));
  }
  const result=await guestShoot<{file:ShootFile}>(token,"/confirm",{ticket});
  remove(key);inMemory.delete(key);progress(100);return result.file;
}
