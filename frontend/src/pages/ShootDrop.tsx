import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useParams } from "react-router-dom";
import { CalendarDays, FileText, FolderOpen, MapPin, Phone } from "lucide-react";
import { guestShoot, uploadShootFile, type DropView } from "../lib/production";

type CrewView = DropView & { coordinator_name?: string; coordinator_phone?: string; max_files?: number };
const tabs = [
  { key: "overview", label: "Overview", icon: CalendarDays },
  { key: "script", label: "Script", icon: FileText },
  { key: "files", label: "Files", icon: FolderOpen },
] as const;
type CrewTab = typeof tabs[number]["key"];
const fileKey = (file: File) => JSON.stringify([file.name, file.size, file.lastModified]);

const panel = "min-w-0 rounded-xl border border-neutral-200 bg-surface p-4 sm:p-5";
const smallButton = "min-h-11 rounded-md border border-neutral-300 bg-surface px-3 py-2 text-sm font-medium hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";
const submitButton = "min-h-11 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";

function byteLabel(bytes: number) {
  if (bytes >= 1024 ** 3) return Number((bytes / 1024 ** 3).toFixed(1)) + " GiB";
  if (bytes >= 1024 ** 2) return Number((bytes / 1024 ** 2).toFixed(1)) + " MiB";
  return Math.ceil(bytes / 1024) + " KiB";
}

function dateLabel(value: string, timed: boolean) {
  if (!value) return "";
  const iso = value.replace(" ", "T");
  const date = new Date(timed ? iso : iso.slice(0, 10) + "T00:00:00");
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    ...(timed ? { timeStyle: "short" } : {}),
  }).format(date);
}

function dialNumber(value: string) {
  const trimmed = value.trim();
  if (!/^\+?[0-9][0-9(). -]*$/.test(trimmed)) return "";
  const digits = trimmed.replace(/[(). -]/g, "");
  return /^\+?[0-9]{7,15}$/.test(digits) ? digits : "";
}

export default function ShootDrop() {
  const token = useParams().token || "";
  const [data, setData] = useState<CrewView | null>(null);
  const [tab, setTab] = useState<CrewTab>("overview");
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState("");
  const [queued, setQueued] = useState<File[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [selectionNote, setSelectionNote] = useState("");
  const [percent, setPercent] = useState(0);
  const [sending, setSending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const version = useRef(0);
  const tabButtons = useRef<Partial<Record<CrewTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const request = ++version.current;
    const metas = [["robots", "noindex, nofollow, noarchive"], ["referrer", "no-referrer"]].map(([name, content]) => {
      const meta = document.createElement("meta");
      meta.name = name;
      meta.content = content;
      document.head.append(meta);
      return meta;
    });
    setTab("overview");
    setData(null);
    setUnavailable(false);
    setError("");
    setNote("");
    setUploading("");
    setQueued([]);
    setBatchRunning(false);
    setSelectionNote("");
    setPercent(0);
    setSending(false);
    submitting.current = false;
    guestShoot<CrewView>(token).then((view) => {
      if (request === version.current) setData(view);
    }).catch(() => {
      if (request === version.current) setUnavailable(true);
    });
    return () => {
      version.current++;
      controller.current?.abort();
      controller.current = null;
      for (const meta of metas) meta.remove();
    };
  }, [token]);

  async function refresh(request: number) {
    const view = await guestShoot<CrewView>(token);
    if (request === version.current) setData(view);
  }

  const fileLimit = Number.isInteger(data?.max_files) && Number(data?.max_files) > 0 ? Number(data?.max_files) : 30;
  const availableSlots = Math.max(0, fileLimit - (data?.files.length || 0) - queued.length);

  function appendSelection(files: File[]) {
    if (!data || controller.current || submitting.current || data.submitted_at) return;
    const seen = new Set(queued.map(fileKey));
    const accepted: File[] = [];
    const notices: string[] = [];
    let rejectedSize = 0, duplicate = 0, excess = 0;
    for (const file of files) {
      const key = fileKey(file);
      if (!file.size || file.size > data.max_bytes) { rejectedSize++; continue; }
      if (seen.has(key)) { duplicate++; continue; }
      seen.add(key);
      if (accepted.length >= availableSlots) { excess++; continue; }
      accepted.push(file);
    }
    if (accepted.length) {
      setQueued((current) => [...current, ...accepted]);
      setError("");
      notices.push(accepted.length + (accepted.length === 1 ? " file added." : " files added."));
    }
    if (duplicate) notices.push("Files already selected were skipped.");
    if (rejectedSize) notices.push("Empty files or files above " + byteLabel(data.max_bytes) + " were not added.");
    if (excess) notices.push("Some files were not added because this shoot can hold only " + fileLimit + " files.");
    setSelectionNote(notices.join(" "));
  }

  async function upload(files: File[]) {
    if (!data?.uploads || data.submitted_at || controller.current || submitting.current || !files.length) return;
    if (files.length > fileLimit - data.files.length) {
      setError("There aren’t enough slots. Remove some selected files before uploading.");
      return;
    }
    const request = version.current;
    const abort = new AbortController();
    controller.current = abort;
    setBatchRunning(true);
    setSelectionNote("");
    setError("");
    try {
      for (const file of files) {
        if (abort.signal.aborted || request !== version.current) break;
        setUploading(file.name);
        setPercent(0);
        const stored = await uploadShootFile(token, file, (value) => {
          if (request === version.current) setPercent(value);
        }, data.max_bytes, abort.signal);
        if (request === version.current) {
          setData((view) => view && ({
            ...view, files: view.files.some((existing) => existing.id === stored.id) ? view.files : [...view.files, stored],
          }));
          setQueued((current) => current.filter((entry) => fileKey(entry) !== fileKey(file)));
        }
      }
      if (request === version.current && abort.signal.aborted) {
        setError("Upload paused. Tap Upload selected files to resume. If you reload, choose the same original file again.");
      }
      if (request === version.current) await refresh(request).catch(() => {});
    } catch (err) {
      if (request === version.current) {
        setError(abort.signal.aborted ? "Upload paused. Tap Upload selected files to resume. If you reload, choose the same original file again." :
          err instanceof Error ? err.message : "Upload interrupted. Tap Upload selected files to retry.");
        await refresh(request).catch(() => {});
      }
    } finally {
      if (controller.current === abort) controller.current = null;
      if (request === version.current) { setUploading(""); setBatchRunning(false); }
    }
  }

  async function submit() {
    if (!data?.uploads || !data.files.length || queued.length || data.submitted_at || submitting.current || controller.current) return;
    const request = version.current;
    submitting.current = true;
    setError("");
    setSending(true);
    try {
      const result = await guestShoot<{ submitted_at: string }>(token, "/submit", { note });
      if (request !== version.current) return;
      if (typeof result?.submitted_at !== "string" || !result.submitted_at.trim()) {
        throw new Error("Couldn’t verify the submission. Reload this page to check before trying again.");
      }
      setData((view) => view && ({ ...view, submitted_at: result.submitted_at }));
      await refresh(request).catch(() => {});
    } catch (err) {
      if (request === version.current) setError(err instanceof Error ? err.message : "Could not submit the files.");
    } finally {
      if (request === version.current) {
        submitting.current = false;
        setSending(false);
      }
    }
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, position: number) {
    let next: number;
    if (event.key === "ArrowLeft") next = (position + tabs.length - 1) % tabs.length;
    else if (event.key === "ArrowRight") next = (position + 1) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    setTab(tabs[next].key);
    tabButtons.current[tabs[next].key]?.focus();
  }

  const coordinator = data?.coordinator_name?.trim();
  const phoneText = data?.coordinator_phone?.trim() || "";
  const phone = dialNumber(phoneText);

  return (
    <main className="min-h-dvh bg-neutral-50 text-neutral-900">
      <div className="mx-auto w-full max-w-2xl px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:py-8">
        <header className="mb-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">Orbit · Private crew link</p>
          <h1 className="mt-1 wrap-anywhere font-display text-xl font-semibold leading-tight sm:text-2xl">{data?.title || "Shoot crew"}</h1>
        </header>

        {unavailable && <p role="alert" className={panel + " text-sm text-neutral-700"}>This private link is invalid, expired or revoked. Ask the shoot coordinator for a current link.</p>}
        {!data && !unavailable && <p role="status" className={panel + " text-sm text-neutral-600"}>Loading shoot instructions…</p>}
        {data && <>
          <div role="tablist" aria-label="Shoot crew" className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-neutral-200 bg-surface p-1">
            {tabs.map(({ key, label, icon: Icon }, i) => <button type="button" key={key} id={"shoot-tab-" + key}
              ref={(node) => { tabButtons.current[key] = node; }}
              role="tab" aria-selected={tab === key} aria-controls={"shoot-panel-" + key} tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)} onKeyDown={(event) => navigateTabs(event, i)}
              className={"inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 " + (tab === key ? "bg-brand-600 text-white" : "text-neutral-600 hover:bg-neutral-100")}>
              <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
            </button>)}
          </div>

          <section role="tabpanel" tabIndex={0} id="shoot-panel-overview" aria-labelledby="shoot-tab-overview" hidden={tab !== "overview"} className="min-w-0 space-y-3">
            {(data.scheduled_at || data.location || data.delivery_due) && <div className={panel}>
              <h2 className="text-sm font-semibold">Schedule & location</h2>
              <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
                {data.scheduled_at && <div className="min-w-0"><dt className="font-medium text-neutral-600">Shoot time</dt><dd className="mt-0.5 wrap-anywhere">{dateLabel(data.scheduled_at, true)}</dd></div>}
                {data.delivery_due && <div className="min-w-0"><dt className="font-medium text-neutral-600">Delivery due</dt><dd className="mt-0.5 wrap-anywhere">{dateLabel(data.delivery_due, false)}</dd></div>}
                {data.location && <div className="min-w-0 sm:col-span-2"><dt className="inline-flex items-center gap-1 font-medium text-neutral-600"><MapPin className="size-3.5" aria-hidden="true" /> Location</dt><dd className="mt-0.5 whitespace-pre-wrap wrap-anywhere">{data.location}</dd></div>}
              </dl>
            </div>}
            {([["Brief", data.brief], ["Instructions", data.instructions]] as const).map(([label, value]) => value &&
              <div key={label} className={panel}><h2 className="text-sm font-semibold">{label}</h2><p className="mt-2 whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">{value}</p></div>)}
            {(coordinator || phone) && <div className={panel + " flex flex-wrap items-center gap-2"}>
              <div className="min-w-0 flex-1 basis-36"><h2 className="text-sm font-semibold">Shoot coordinator</h2>{coordinator && <p className="mt-0.5 wrap-anywhere text-sm text-neutral-600">{coordinator}</p>}{phone&&<p className="mt-0.5 wrap-anywhere text-sm text-neutral-600">{phone}</p>}</div>
              {phone && <a href={"tel:" + phone} aria-label={"Call " + (coordinator || "shoot coordinator")} className={smallButton + " inline-flex items-center gap-1.5"}><Phone className="size-4" aria-hidden="true" /> Call coordinator</a>}
            </div>}
            {!data.scheduled_at && !data.location && !data.delivery_due && !data.brief && !data.instructions && !coordinator && !phone &&
              <p className={panel + " text-sm text-neutral-600"}>No shoot details have been shared yet.</p>}
          </section>

          <section role="tabpanel" tabIndex={0} id="shoot-panel-script" aria-labelledby="shoot-tab-script" hidden={tab !== "script"} className={panel}>
            {data.script?.trim()
              ? <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">{data.script}</p>
              : <p className="text-sm text-neutral-600">No script was shared for this shoot.</p>}
          </section>

          <section role="tabpanel" tabIndex={0} id="shoot-panel-files" aria-labelledby="shoot-tab-files" hidden={tab !== "files"} className="min-w-0 space-y-3">
            <div className={panel + " space-y-3"}>
              <h2 className="text-sm font-semibold">Deliver files</h2>
              {data.submitted_at ? <p role="status" className="text-sm">Submitted. The Orbit team will review your delivery.</p> :
                !data.uploads ? <p className="text-sm text-neutral-600">Private uploads are unavailable. Ask the shoot coordinator how to deliver your files.</p> :
                <>
                  <p className="text-sm text-neutral-600">Up to {fileLimit} files for this shoot, {byteLabel(data.max_bytes)} per file. Pick several at once, or add them in batches. Uploading doesn’t submit the delivery.</p>
                  <p className="text-sm font-medium">{data.files.length}/{fileLimit} uploaded{queued.length ? " · " + queued.length + " selected" : ""}</p>
                  {availableSlots > 0 && <label className={smallButton + " relative inline-flex cursor-pointer items-center gap-2 focus-within:outline-2 focus-within:outline-brand-500 " + (batchRunning || sending ? "opacity-50" : "")}>
                    <FolderOpen className="size-4" aria-hidden="true" />
                    {data.files.length || queued.length ? "Add more files" : "Choose files"}
                    <input className="absolute inset-0 h-full w-full cursor-pointer opacity-0" type="file" multiple
                      aria-label={data.files.length || queued.length ? "Add more files" : "Choose files"}
                      disabled={batchRunning || sending} onChange={(event) => {
                        const files = Array.from(event.currentTarget.files || []);
                        event.currentTarget.value = "";
                        if (files.length) appendSelection(files);
                      }} />
                  </label>}
                  {availableSlots === 0 && <p className="text-sm text-neutral-600">{queued.length ? "All file slots are filled. Remove a selected file to replace it before upload." : "All file slots are filled. You can submit your delivery."}</p>}
                  {selectionNote && <p role="status" className="text-sm text-neutral-600">{selectionNote}</p>}
                  {!!queued.length && <>
                    <ul aria-label="Selected files" className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 px-3">
                      {queued.map((file) => <li key={fileKey(file)} className="flex items-center gap-2 py-2 text-sm">
                        <span className="min-w-0 flex-1 wrap-anywhere">{file.name} <span className="text-xs text-neutral-600">({byteLabel(file.size)})</span></span>
                        <button type="button" aria-label={"Remove " + file.name + " from selection"} disabled={batchRunning || sending}
                          onClick={() => { setQueued((current) => current.filter((item) => fileKey(item) !== fileKey(file))); setSelectionNote(""); }}
                          className={smallButton}>Remove</button>
                      </li>)}
                    </ul>
                    {!batchRunning && <button type="button" className={submitButton} disabled={sending} onClick={() => void upload(queued)}>Upload selected files</button>}
                  </>}
                  {!!uploading && <div className="space-y-2 rounded-lg border border-neutral-200 p-3">
                    <p className="wrap-anywhere text-sm" role="status">{uploading}: {percent}%</p>
                    <progress className="block w-full" aria-label="Upload progress" max={100} value={percent} />
                    <button type="button" className={smallButton} onClick={() => controller.current?.abort()}>Pause upload</button>
                  </div>}
                  <label className="block text-sm font-medium">Delivery note <span className="font-normal text-neutral-600">(optional)</span>
                    <textarea rows={3} maxLength={2000} value={note} disabled={sending} onChange={(event) => setNote(event.currentTarget.value)}
                      className="mt-1 block w-full min-w-0 rounded-md border border-neutral-300 bg-surface p-2 text-base" />
                  </label>
                  <button type="button" disabled={!data.files.length || !!queued.length || batchRunning || sending} className={submitButton} onClick={() => void submit()}>
                    {sending ? "Submitting…" : "Submit delivery"}
                  </button>
                </>}
              {error && <p role="alert" className="wrap-anywhere text-sm text-danger">{error}</p>}
            </div>
            {!!data.files.length && <div className={panel}>
              <h2 className="text-sm font-semibold">Uploaded files ({data.files.length})</h2>
              <ul className="mt-2 divide-y divide-neutral-200 text-sm">{data.files.map((file) => <li key={file.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-1 py-2">
                <span className="min-w-0 flex-1 basis-28 wrap-anywhere">{file.name}</span><span className="shrink-0 text-xs text-neutral-600">{byteLabel(file.size)}</span>
              </li>)}</ul>
            </div>}
          </section>
        </>}
      </div>
    </main>
  );
}
