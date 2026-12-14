import { useEffect, useState } from "react";
import { ArrowUpRight, CheckCircle2, Contact, HardDrive, MessageCircle, Plug } from "lucide-react";
import { apiUrl, pb } from "../lib/pb";
import { driveStatus } from "../lib/drive";

async function integration<T>(path = "", method = "GET"): Promise<T> {
  const r = await fetch(apiUrl("/api/orbit/integrations" + path), {
    method,
    headers: { Authorization: pb.authStore.token, Accept: "application/json" },
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.message || "Could not reach the integration.");
  return data as T;
}

const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-2 text-xs font-semibold hover:bg-neutral-50 disabled:opacity-60";
const errorClass = "rounded-lg bg-red-50 px-3 py-2 text-xs text-danger";

export default function OrbitIntegrations() {
  const [state, setState] = useState<{ wubble: boolean; kitecrm: boolean } | null>(null);
  const [error, setError] = useState("");
  const [check, setCheck] = useState<"idle" | "working" | "ok">("idle");
  const [checkError, setCheckError] = useState("");
  const [storage, setStorage] = useState<"checking" | "configured" | "off" | "unknown">("checking");
  useEffect(() => { integration<{ wubble: boolean; kitecrm: boolean }>().then(setState).catch((err) => setError(err.message)); }, []);

  useEffect(() => {
    driveStatus().then((res) => setStorage(res.configured ? "configured" : "off")).catch(() => setStorage("unknown"));
  }, []);

  async function testWubble() {
    setCheck("working");
    setCheckError("");
    try { await integration("/wubble/check", "POST"); setCheck("ok"); }
    catch (err) { setCheckError(err instanceof Error ? err.message : "Could not verify Wubble."); setCheck("idle"); }
  }

  return (
    <section id="integrations" aria-labelledby="integrations-title" className="space-y-4">
      <div>
        <h2 id="integrations-title" className="flex items-center gap-2 font-display text-lg font-semibold"><Plug className="size-4 text-brand-700" /> Integrations</h2>
        <p className="mt-1 text-sm text-neutral-600">Orbit works on its own. Connect Aquilyn tools when your team needs them.</p>
      </div>
      {error && <p role="alert" className={errorClass}>{error}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        <article className="flex h-full flex-col gap-3 rounded-xl border border-neutral-200 bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <MessageCircle className="size-5 text-green-700" aria-hidden="true" /><h3 className="text-sm font-semibold">Wubble</h3>
            <span className="ml-auto rounded-full bg-neutral-50 px-2 py-1 text-xs text-neutral-600">{check === "ok" ? "Connection checked" : !state ? (error ? "Status unavailable" : "Checking…") : state.wubble ? "Configured" : "Not configured"}</span>
          </div>
          <p className="flex-1 text-sm text-neutral-600">Send Orbit assignments and reminders to your team on WhatsApp, using your own Wubble workspace and approved templates.</p>
          <p className="text-xs text-neutral-500">Add the Wubble send URL and API key to your Orbit server. The connection check never sends a message.</p>
          <p className="text-xs text-neutral-500">Review alerts are configured separately on the server. The v2 templates include the client name, exact version, and a staff-only link. Checking this connection does not turn them on.</p>
          <div className="flex flex-wrap gap-2">
            <a className={btn} href="https://aquilyn.in/2026/06/08/wubble-developer-api-announcement/" target="_blank" rel="noreferrer">Explore Wubble <ArrowUpRight className="size-3.5" /></a>
            {state?.wubble && <button type="button" disabled={check === "working"} className={btn} onClick={testWubble}>{check === "working" ? "Checking…" : "Check connection"}</button>}
          </div>
          {check === "ok" && <p role="status" className="text-xs text-success">Wubble authenticated successfully. No WhatsApp message sent.</p>}
          {checkError && <p role="alert" className={errorClass}>{checkError}</p>}
        </article>
        <article className="flex h-full flex-col gap-3 rounded-xl border border-neutral-200 bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Contact className="size-5 text-brand-700" aria-hidden="true" /><h3 className="text-sm font-semibold">KiteCRM</h3>
            <span className="ml-auto rounded-full bg-neutral-50 px-2 py-1 text-xs text-neutral-600">{!state ? (error ? "Status unavailable" : "Checking…") : state.kitecrm ? "Configured" : "Not configured"}</span>
          </div>
          <p className="flex-1 text-sm text-neutral-600">Send a selected Orbit lead to KiteCRM, then manage the sales follow-up there. This is a one-way handoff, not a two-way sync.</p>
          <p className="text-xs text-neutral-500">Set a KiteCRM lead-source webhook URL and key on your Orbit server, then open an existing lead in CRM.</p>
          <div><a className={btn} href="https://kitecrm.in/" target="_blank" rel="noreferrer">Explore KiteCRM <ArrowUpRight className="size-3.5" /></a></div>
        </article>
        <article className="flex h-full flex-col gap-3 rounded-xl border border-neutral-200 bg-surface p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <HardDrive className="size-5 text-brand-700" aria-hidden="true" /><h3 className="text-sm font-semibold">File storage</h3>
            <span className="ml-auto rounded-full bg-neutral-50 px-2 py-1 text-xs text-neutral-600">
              {storage === "configured" ? "Configured" : storage === "off" ? "Not configured" : storage === "unknown" ? "Status unavailable" : "Checking…"}
            </span>
          </div>
          <p className="text-sm text-neutral-600">Choose Aquilyn Drive or connect your own Cloudflare R2 bucket on a self-hosted Orbit instance.</p>
          <p className="text-xs text-neutral-500">Storage is optional and must be configured by a server administrator. Without it, Orbit still runs, but file uploads are off.</p>
        </article>
      </div>
    </section>
  );
}

type Handoff = { configured: boolean; state: "sending" | "sent" | "uncertain" | null };

export function KiteLeadHandoff({ leadId }: { leadId: string }) {
  const [status, setStatus] = useState<Handoff | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = "/kitecrm/leads/" + encodeURIComponent(leadId);
  useEffect(() => { integration<Handoff>(path).then(setStatus).catch((err) => setError(err.message)); }, [path]);

  async function send() {
    if (!status?.configured || status.state || busy) return;
    if (!window.confirm("Send this lead’s saved name and phone number or email to KiteCRM? Notes, deal values, and unsaved edits are not sent.")) return;
    setBusy(true);
    setError("");
    try { setStatus(await integration<Handoff>(path, "POST")); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not send this lead."); }
    finally { setBusy(false); }
  }

  if (!status?.configured && !status?.state) return null;

  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
      <h3 className="text-sm font-semibold">KiteCRM handoff</h3>
      {status.state === "sent" ? (
        <p role="status" className="mt-1 flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="size-3.5" /> Sent to KiteCRM</p>
      ) : status.state ? (
        <p role="status" className="mt-1 text-xs text-amber-800">Check KiteCRM before sending again. Orbit could not confirm the handoff.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-neutral-600">Sends the saved name and one contact detail. No notes or deal information.</p>
          <button type="button" disabled={busy} className={`mt-2 ${btn}`} onClick={send}>{busy ? "Sending…" : "Send to KiteCRM"}</button>
        </>
      )}
      {error && <p role="alert" className={`mt-2 ${errorClass}`}>{error}</p>}
    </div>
  );
}
