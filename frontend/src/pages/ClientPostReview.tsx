import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Film, Maximize, MessageSquare, X } from "lucide-react";
import { hasInternalRole, useAuth } from "../lib/auth";
import ReviewVoiceRecorder from "../components/ReviewVoiceRecorder";
import { useWorkspaceBrand } from "../lib/branding";
import { getArchiveProof, getProof, isImage, isVideo, statusStyle, statusText, submitDecision, type Decision, type ReviewNote, type ReviewProof } from "../lib/postReview";

const secondary = "rounded-xl border border-neutral-300 px-3.5 py-2.5 text-sm font-semibold text-neutral-800 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";
const primary = "rounded-xl bg-brand-600 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";
const field = "w-full rounded-lg border border-neutral-300 bg-surface p-2.5 text-sm focus:border-brand-600 focus:outline-none";
const MAX_DECISION_COMMENTS = 10;
const timecode = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");

// Local to this browser tab and exact review version; never key drafts by a bearer token.
function notesKey(proof: ReviewProof) { return "orbit:review-notes:" + proof.id + ":" + proof.version; }
function clearSavedNotes(proof: ReviewProof) { try { sessionStorage.removeItem(notesKey(proof)); } catch { /* Browser storage is optional. */ } }
function readSavedNotes(proof: ReviewProof): ReviewNote[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(notesKey(proof)) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_DECISION_COMMENTS).flatMap((value) => {
      if (!value || typeof value.text !== "string" || !value.text.trim()) return [];
      const asset = proof.assets.find((a) => a.id === value.asset_id);
      const stamp = value.timestamp_seconds;
      return [{ text: value.text.trim().slice(0, 1200), ...(asset ? { asset_id: asset.id } : {}),
        ...(asset && isVideo(asset.mime_type) && Number.isFinite(stamp) && stamp >= 0 && stamp <= 86400 ? { timestamp_seconds: stamp } : {}) }];
    });
  } catch { return []; }
}

export default function ClientPostReview({ archive = false }: { archive?: boolean }) {
  const { token, reviewId } = useParams<{ token: string; reviewId: string }>();
  const brand = useWorkspaceBrand();
  const { user } = useAuth();
  const internal = hasInternalRole(user);
  const [proof, setProof] = useState<ReviewProof | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [index, setIndex] = useState(0);
  const [timestamp, setTimestamp] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [sheetMode, setSheetMode] = useState<"comment" | "changes">("changes");
  const [savedTip, setSavedTip] = useState("");
  const [notes, setNotes] = useState<ReviewNote[]>([]);
  const [changeDraft, setChangeDraft] = useState<ReviewNote | null>(null);
  const [voiceNote, setVoiceNote] = useState<File | null>(null);
  const [recordingNote, setRecordingNote] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [broken, setBroken] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const changeDialog = useRef<HTMLDialogElement>(null);
  const changeInput = useRef<HTMLTextAreaElement>(null);
  const changeOpener = useRef<HTMLButtonElement | null>(null);
  const feedbackTitle = useRef<HTMLHeadingElement>(null);
  const submitting = useRef(false);
  const requestVersion = useRef(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setProof(null); setUnavailable(false); setIndex(0); setTimestamp(0); setExpanded(false);
    setNotes([]); setSavedTip(""); setChangeDraft(null); setVoiceNote(null); setRecordingNote(false); setSending(false); setAttempt(0); setError(""); setBroken(false); setFullscreenError("");
    if (token) (archive ? getArchiveProof(token, controller.signal) : getProof(token, reviewId, controller.signal)).then((data) => {
      if (!controller.signal.aborted) {
        setProof(data);
        if (data.status === "pending" && !data.read_only) setNotes(readSavedNotes(data));
        else if (!archive && !data.read_only) clearSavedNotes(data);
      }
    }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); });
    return () => { controller.abort(); requestVersion.current++; submitting.current = false; };
  }, [token, reviewId, archive]);

  const selected = proof?.assets[index];
  const clip = !!selected && isVideo(selected.mime_type);
  const missingAsset = selected?.available === false;
  const reel = clip && !!proof && /reel|video|motion/i.test(proof.content_type);
  const reelButton = "rounded-xl border border-white/25 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50";
  const actionSecondary = reel ? reelButton : secondary;
  const slide = !!proof && proof.content_type.toLowerCase().includes("carousel");
  const archived = archive || !!proof?.read_only;
  const canDecide = !archived && !internal && proof?.status === "pending";
  const longCaption = (proof?.caption.length || 0) > 72 || !!proof?.caption.includes("\n");
  const changeOpen = changeDraft !== null;
  const addingComment = sheetMode === "comment";
  const draftContext = notes;
  const noteLabel = broken || missingAsset ? "Add comment" : clip ? "Comment at " + timecode(timestamp) : slide ? "Comment on slide " + (index + 1) : "Add comment";

  useLayoutEffect(() => {
    if (!changeOpen) return;
    const dialog = changeDialog.current;
    if (!dialog) return;
    const viewport = window.visualViewport;
    const align = () => {
      dialog.style.setProperty("--review-view-top", `${viewport?.offsetTop ?? 0}px`);
      dialog.style.setProperty("--review-view-height", viewport ? `${viewport.height}px` : "100dvh");
    };
    align();
    dialog.showModal();
    changeInput.current?.focus({ preventScroll: true });
    viewport?.addEventListener("resize", align);
    viewport?.addEventListener("scroll", align);
    return () => {
      viewport?.removeEventListener("resize", align);
      viewport?.removeEventListener("scroll", align);
      dialog.close();
    };
  }, [changeOpen]);

  function move(to: number) {
    if (!proof || submitting.current || changeOpen) return;
    setIndex(Math.min(proof.assets.length - 1, Math.max(0, to)));
    setTimestamp(0); setAttempt(0); setBroken(false); setFullscreenError("");
  }
  async function openFullscreen() {
    const player = video.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitSupportsFullscreen?: boolean;
    }) | null;
    if (!player) return;
    setFullscreenError("");
    // iPhone Safari exposes native fullscreen on the video, not the page.
    try {
      if (player.webkitEnterFullscreen && player.webkitSupportsFullscreen !== false) {
        player.webkitEnterFullscreen();
        return;
      }
    } catch {
      // Try the standard API if the browser refused the native path.
    }
    try {
      if (typeof player.requestFullscreen === "function") {
        await player.requestFullscreen();
        return;
      }
    } catch {
      // Leave inline playback and its built-in controls available.
    }
    setFullscreenError("Couldn’t open fullscreen. Try playing the video first, then tap Fullscreen.");
  }
  function anchor(note: ReviewNote) {
    const nth = proof?.assets.findIndex((a) => a.id === note.asset_id) ?? -1;
    if (nth < 0) return "General note";
    if (typeof note.timestamp_seconds === "number") return "At " + timecode(note.timestamp_seconds);
    return slide ? "Slide " + (nth + 1) : "Post preview";
  }
  function updateNotes(next: ReviewNote[]) {
    setNotes(next);
    if (!proof || !canDecide) return;
    try { sessionStorage.setItem(notesKey(proof), JSON.stringify(next)); } catch { /* Private browsing can disable session storage. */ }
  }
  function openSheet(opener: HTMLButtonElement, mode: "comment" | "changes") {
    if (!canDecide || submitting.current || changeOpen || (mode === "comment" && notes.length >= MAX_DECISION_COMMENTS)) return;
    setError(""); setSavedTip(""); setSheetMode(mode);
    changeOpener.current = opener;
    setVoiceNote(null); setRecordingNote(false);
    const available = selected && !broken && !missingAsset;
    const currentTime = video.current?.currentTime ?? timestamp;
    setChangeDraft({
      text: "",
      ...(available ? { asset_id: selected.id } : {}),
      ...(available && clip && Number.isFinite(currentTime) ? { timestamp_seconds: Math.floor(currentTime) } : {}),
    });
    if (clip) video.current?.pause();
  }
  function cancelChanges() {
    if (submitting.current) return;
    setChangeDraft(null);
    setVoiceNote(null); setRecordingNote(false);
    setError("");
    requestAnimationFrame(() => changeOpener.current?.focus({ preventScroll: true }));
  }
  function saveComment(change: ReviewNote) {
    const text = change.text.trim();
    if (!text || notes.length >= MAX_DECISION_COMMENTS || !canDecide) return;
    updateNotes([...notes, { ...change, text }]);
    cancelChanges();
    setSavedTip("Comment saved. Add another or send your changes.");
  }
  function addChangeInPopup(change: ReviewNote) {
    const text = change.text.trim();
    if (!text || notes.length >= MAX_DECISION_COMMENTS || !canDecide || submitting.current || recordingNote) return;
    updateNotes([...notes, { ...change, text }]);
    setChangeDraft({ ...change, text: "" });
    setError("");
    changeInput.current?.focus({ preventScroll: true });
  }
  async function send(decision: Decision, change?: ReviewNote) {
    if (submitting.current || !token || !proof || !canDecide) return;
    if (decision === "approved" && (changeOpen || broken || !selected || missingAsset || notes.length)) return;
    const text = change?.text.trim();
    const voice = decision === "changes_requested" ? voiceNote : null;
    if (decision === "changes_requested" && (!change || recordingNote || (!text && !voice && !draftContext.length))) return;
    const all = change && text ? [...draftContext, { ...change, text }] : draftContext;
    const version = requestVersion.current;
    submitting.current = true;
    setError(""); setSending(true);
    try {
      const result = await submitDecision(token, reviewId, decision, all, voice ?? undefined, change ? { asset_id: change.asset_id, timestamp_seconds: change.timestamp_seconds } : undefined);
      if (version !== requestVersion.current) return;
      setProof({ ...proof, status: result.status, decision: result.decision });
      clearSavedNotes(proof); setNotes([]); setSavedTip(""); setChangeDraft(null); setVoiceNote(null);
      requestAnimationFrame(() => feedbackTitle.current?.focus({ preventScroll: true }));
    } catch (e) {
      if (version === requestVersion.current) setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      if (version === requestVersion.current) {
        submitting.current = false;
        setSending(false);
      }
    }
  }

  const showActions = canDecide;
  const commentButton = (mobile: boolean) => <button type="button" disabled={sending || changeOpen || notes.length >= MAX_DECISION_COMMENTS} aria-haspopup="dialog" onClick={(event) => openSheet(event.currentTarget, "comment")} className={actionSecondary + " inline-flex items-center justify-center gap-1.5 " + (mobile ? "min-h-[44px] w-full" : "")}><MessageSquare aria-hidden="true" className="size-4" /> {notes.length >= MAX_DECISION_COMMENTS ? "10 comments saved" : noteLabel}{notes.length > 0 && notes.length < MAX_DECISION_COMMENTS ? " · " + notes.length + " saved" : ""}</button>;
  const actionButtons = (mobile: boolean) => <>
    <button type="button" disabled={sending || changeOpen || broken || !selected || missingAsset || notes.length > 0} onClick={() => void send("approved")} className={primary + " inline-flex items-center justify-center gap-1.5 " + (mobile ? "min-h-[48px] w-full" : "")}><Check aria-hidden="true" className="size-4" /> {sending ? "Sending…" : "Approve"}</button>
    <button type="button" disabled={sending || changeOpen} aria-haspopup="dialog" onClick={(event) => openSheet(event.currentTarget, "changes")} className={actionSecondary + (mobile ? " min-h-[48px] w-full" : "")}>Change needed</button>
  </>;

  return (
    <div className={reel ? "min-h-screen bg-[#101010] text-white" : "min-h-screen bg-neutral-100"}>
      <meta name="referrer" content="no-referrer" />
      <header className={reel ? "border-b border-white/10 bg-[#101010]" : "border-b border-neutral-200 bg-surface"}>
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src={brand.logoPath} alt="" className="size-9 rounded-md object-contain" />
            <p className="truncate text-sm font-semibold">{brand.workspaceName} <span className={reel ? "font-normal text-white/70" : "font-normal text-neutral-600"}>/ Client review</span></p>
          </div>
          {archive && internal && proof?.content_item && <Link to={"/content/" + encodeURIComponent(proof.content_item) + "/review"} className={"inline-flex shrink-0 items-center gap-1 text-sm font-medium hover:underline " + (reel ? "text-white" : "text-brand-700")}><ArrowLeft aria-hidden="true" className="size-4" /> Review history</Link>}
          {reviewId && <Link to={"/p/" + encodeURIComponent(token ?? "")} className={"inline-flex shrink-0 items-center gap-1 text-sm font-medium hover:underline " + (reel ? "text-white" : "text-brand-700")}><ArrowLeft aria-hidden="true" className="size-4" /> Portal</Link>}
        </div>
      </header>
      {unavailable && <main className="mx-auto mt-8 max-w-md p-5"><div role="alert" className="rounded-2xl border border-neutral-200 bg-surface p-6 text-center"><h1 className="text-xl font-semibold">Review link unavailable</h1><p className="mt-2 text-sm text-neutral-600">It may have expired or been replaced. Please contact Aquilyn for the latest review link.</p></div></main>}
      {!unavailable && !proof && <p role="status" className="mx-auto max-w-md p-8 text-center text-sm text-neutral-600">Loading post preview…</p>}
      {proof && (
        <main className={(reel ? "mx-auto max-w-5xl md:px-6 md:py-6" : "mx-auto max-w-5xl px-3 py-5 sm:px-6 sm:py-8") + (showActions ? " max-md:pb-44" : "")}>
          <div className={reel ? "hidden" : "mb-4 flex flex-wrap items-end justify-between gap-2 px-1"}>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600">{proof.content_type} · Version {proof.version}</p>
              <h1 className="mt-1 break-words font-display text-2xl font-semibold tracking-tight sm:text-3xl">{proof.title || "Review post"}</h1>
            </div>
            <span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + statusStyle(proof.status)}>{statusText[proof.status]}</span>
          </div>
          <div className={"grid items-start md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] " + (reel ? "gap-0 md:gap-4" : "gap-4")}>
            <section aria-label="Post preview" className={"min-w-0 overflow-hidden " + (reel ? "bg-[#101010] md:rounded-2xl md:border md:border-white/10" : "rounded-2xl border border-neutral-200 bg-surface")}>
              <div className={reel ? "relative bg-black" : clip ? "bg-black" : "bg-neutral-100"}
                onTouchStart={(e) => { if (slide) touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
                onTouchEnd={(e) => {
                  if (!slide || !touchStart.current) return;
                  const { x, y } = touchStart.current; touchStart.current = null;
                  const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y;
                  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) move(index + (dx < 0 ? 1 : -1));
                }}>
                {reel && <div className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-linear-to-b from-black/90 to-transparent px-4 pb-7 pt-4"><p className="text-[11px] font-semibold uppercase tracking-widest text-white/80">Reel · Version {proof.version}</p><h1 className="mt-1 break-words text-base font-semibold text-white sm:text-lg">{proof.title || "Review Reel"}</h1></div>}
                {!selected || broken || missingAsset ? <div role="status" className={"grid min-h-48 place-content-center justify-items-center gap-3 px-4 py-10 text-center text-sm " + (reel ? "h-[min(72svh,178vw)] text-white/85" : clip ? "text-white/85" : "text-neutral-600")}><p>{missingAsset ? "The original file is no longer available." : !archived && proof.status === "stale" ? "This version was replaced. Ask for the latest review link." : "The preview couldn’t load."}</p>{selected && !missingAsset && (archived || proof.status !== "stale") && <button type="button" onClick={() => { setBroken(false); setAttempt(attempt + 1); }} className={actionSecondary}>Retry preview</button>}</div> :
                  clip ? <video key={selected.id + ":" + attempt} ref={video} src={selected.preview_url} controls playsInline preload="metadata" aria-label={selected.name} onTimeUpdate={(e) => setTimestamp(e.currentTarget.currentTime)} onSeeked={(e) => setTimestamp(e.currentTarget.currentTime)} onError={() => setBroken(true)} className={reel ? "mx-auto block h-[min(72svh,178vw)] w-full bg-black object-contain md:max-w-md" : "mx-auto aspect-[9/16] w-full max-w-[22rem] bg-black object-contain"} /> :
                  isImage(selected.mime_type) ? <img key={selected.id + ":" + attempt} src={selected.preview_url} alt={slide ? "Slide " + (index + 1) + ": " + selected.name : selected.name} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="mx-auto max-h-[34rem] w-full object-contain" /> :
                  <div className="grid min-h-48 place-items-center p-6 text-sm text-neutral-600"><Film className="size-6" /> No preview for this format.</div>
                }
              </div>
              {clip && !broken && !missingAsset && <div className={"flex flex-col items-center gap-2 px-4 py-3 " + (reel ? "border-t border-white/10 bg-[#101010]" : "border-b border-neutral-200")}>
                <button type="button" onClick={() => void openFullscreen()} className={"inline-flex min-h-[52px] w-full max-w-xs items-center justify-center gap-2.5 rounded-xl border px-4 text-base font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 " + (reel ? "border-white/25 bg-white/10 text-white hover:bg-white/20" : "border-neutral-300 bg-surface text-neutral-800 hover:bg-neutral-100")}><Maximize aria-hidden="true" className="size-5" /> Fullscreen</button>
                {fullscreenError && <p role="status" className={"text-center text-xs " + (reel ? "text-white/80" : "text-neutral-700")}>{fullscreenError}</p>}
              </div>}
              {proof.assets.length > 1 && <div aria-label="Preview navigation" className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2">
                <button type="button" aria-label="Previous slide" className={secondary + " !p-2"} disabled={!index} onClick={() => move(index - 1)}><ChevronLeft aria-hidden="true" className="size-5" /></button>
                <div className="grid justify-items-center gap-1">
                  <span aria-live="polite" className="text-sm tabular-nums text-neutral-700">{index + 1} / {proof.assets.length}</span>
                  <div className="flex max-w-44 flex-wrap justify-center gap-1">
                    {proof.assets.map((a, nth) => <button key={a.id} type="button" aria-label={"Go to slide " + (nth + 1)} aria-current={nth === index ? "true" : undefined} onClick={() => move(nth)} className="grid size-5 place-items-center rounded-full"><span className={"size-2 rounded-full " + (index === nth ? "bg-brand-600" : "bg-neutral-300")} /></button>)}
                  </div>
                </div>
                <button type="button" aria-label="Next slide" className={secondary + " !p-2"} disabled={index >= proof.assets.length - 1} onClick={() => move(index + 1)}><ChevronRight aria-hidden="true" className="size-5" /></button>
              </div>}
              <div className={reel ? "border-t border-white/10 px-4 py-3.5" : "px-4 py-3.5"}>
                <p className={"mb-1 text-xs font-semibold " + (reel ? "text-white/70" : "text-neutral-600")}>Post caption</p>
                {proof.caption ? <>
                  <p className={"whitespace-pre-wrap break-words text-sm leading-relaxed " + (expanded || !longCaption ? "" : "line-clamp-2")}>{proof.caption}</p>
                  {longCaption && <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className={"mt-1 text-sm font-semibold hover:underline " + (reel ? "text-white" : "text-brand-700")}>{expanded ? "Less" : "More"}</button>}
                </> : <p className={"text-sm " + (reel ? "text-white/70" : "text-neutral-600")}>No caption included.</p>}
              </div>
            </section>

            <section aria-label="Review feedback" className={"min-w-0 p-4 sm:p-5 " + (reel ? "border-t border-white/10 bg-[#151515] md:rounded-2xl md:border" : "rounded-2xl border border-neutral-200 bg-surface")}>
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 ref={feedbackTitle} tabIndex={-1} className="text-base font-semibold">Client review</h2>{reel && <span className={"rounded-full px-2 py-1 text-xs font-semibold " + statusStyle(proof.status)}>{statusText[proof.status]}</span>}</div>
              {archived && <p className={"mt-2 text-sm " + (reel ? "text-white/75" : "text-neutral-700")}>Viewing a saved version. This preview can’t accept an approval or changes.</p>}
              {!archive && internal && proof.content_item && <p className={"mt-2 text-sm " + (reel ? "text-white/75" : "text-neutral-700")}>You’re viewing the client preview. <Link to={"/content/" + encodeURIComponent(proof.content_item)} className="font-semibold underline">Open internal review</Link> to record a team decision.</p>}
              {proof.decision && <p role="status" className="mt-3 text-sm font-medium">{statusText[proof.decision.decision ?? proof.status]} by client</p>}
              {!!proof.decision?.comments?.length && <ul className="mt-2 space-y-2">{proof.decision.comments.map((n, i) => <li key={i} className={"rounded-lg px-3 py-2 text-sm " + (reel ? "bg-white/10" : "bg-neutral-100")}><p className={"text-xs font-semibold " + (reel ? "text-white/75" : "text-neutral-600")}>{anchor(n)}</p><p className="whitespace-pre-wrap break-words">{n.text}</p></li>)}</ul>}
              {canDecide && <>
                <div className="mt-3 hidden md:block">{commentButton(false)}</div>
                {notes.length > 0 && <ul aria-label="Saved comments" className="mt-3 space-y-2">{notes.map((n,i) => <li key={i} className={"flex items-start gap-1 rounded-lg px-3 py-2 text-sm " + (reel ? "bg-white/10" : "bg-neutral-100")}><div className="min-w-0 flex-1"><p className={"text-xs font-semibold " + (reel ? "text-white/75" : "text-neutral-600")}>{anchor(n)}</p><p className="whitespace-pre-wrap break-words">{n.text}</p></div><button type="button" aria-label={"Remove comment " + (i + 1)} onClick={() => updateNotes(notes.filter((_, j) => i !== j))} className="rounded p-1 hover:bg-neutral-200"><X className="size-4" /></button></li>)}</ul>}
                {savedTip && <p role="status" className={"mt-2 hidden text-xs md:block " + (reel ? "text-white/75" : "text-neutral-600")}>{savedTip}</p>}
                <div className={"mt-4 hidden flex-wrap gap-2 md:flex " + (changeOpen ? "invisible" : "")}>{actionButtons(false)}</div>
                <p className={"mt-3 text-xs " + (reel ? "text-white/65" : "text-neutral-600")}>Approval doesn’t publish the post.</p>
              </>}
              {error && !changeOpen && <p role="alert" className={"mt-3 text-sm " + (reel ? "text-red-300" : "text-danger")}>{error}</p>}
            </section>
          </div>
        </main>
      )}
      {showActions && <div role="group" aria-label="Client review actions" className={"fixed inset-x-0 bottom-0 z-40 border-t px-3 pt-2.5 shadow-[0_-8px_30px_#0002] md:hidden " + (changeOpen ? "invisible " : "") + (reel ? "border-white/15 bg-[#151515]" : "border-neutral-200 bg-surface")} style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}><div className="mx-auto max-w-md space-y-2">{commentButton(true)}{savedTip && <p role="status" className={"text-center text-xs " + (reel ? "text-white/75" : "text-neutral-600")}>{savedTip}</p>}<div className="grid grid-cols-2 gap-2">{actionButtons(true)}</div></div></div>}
      {changeDraft && (
        <dialog ref={changeDialog} aria-modal="true" aria-labelledby="change-dialog-title"
          onCancel={(event) => { event.preventDefault(); cancelChanges(); }}
          className="fixed inset-x-0 bottom-auto m-0 max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-neutral-900 backdrop:bg-black/65 open:flex open:items-end open:justify-center sm:open:items-center sm:p-4"
          style={{ top: "var(--review-view-top, 0px)", height: "var(--review-view-height, 100dvh)" }}>
          <form onSubmit={(event) => { event.preventDefault(); if (addingComment) saveComment(changeDraft); else void send("changes_requested", changeDraft); }}
            className="max-h-full w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-neutral-200 bg-surface p-4 shadow-2xl sm:rounded-2xl sm:p-6"
            style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
            <h2 id="change-dialog-title" className="text-lg font-semibold">{addingComment ? "Add a comment" : "Request changes"}</h2>
            <p id="change-note-anchor" className="mt-1 text-sm font-medium text-brand-700">{anchor(changeDraft)}</p>
            <label htmlFor="change-request-note" className="mt-4 block text-sm font-semibold">What should change?</label>
            <textarea id="change-request-note" ref={changeInput} aria-describedby="change-note-anchor" required={addingComment || (!voiceNote && !draftContext.length)} rows={4} maxLength={1200}
              readOnly={sending || (!addingComment && notes.length >= MAX_DECISION_COMMENTS)} value={changeDraft.text} onChange={(event) => setChangeDraft({ ...changeDraft, text: event.target.value })}
              placeholder="Tell the team what to update." className={field.replace("text-sm", "text-base") + " mt-1"} />
            {!addingComment && <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" disabled={sending || recordingNote || !changeDraft.text.trim() || notes.length >= MAX_DECISION_COMMENTS}
                onClick={() => addChangeInPopup(changeDraft)} className={secondary + " min-h-11"}>Add another change</button>
              <span role="status" className="text-sm text-neutral-600">{notes.length ? notes.length + "/" + MAX_DECISION_COMMENTS + " notes added" : "Add notes, then send them together."}</span>
            </div>}
            {!addingComment && <ReviewVoiceRecorder note={voiceNote} onChange={setVoiceNote} onRecording={setRecordingNote} disabled={sending} />}
            {!addingComment && draftContext.length > 0 && <section aria-label="Draft changes" className="mt-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
              <p className="font-medium">Notes to send</p>
              <ul className="mt-2 space-y-2">{draftContext.map((note, nth) => <li key={nth} className="border-l border-neutral-200 pl-2">
                <p className="text-xs font-semibold text-neutral-600">{anchor(note)}</p>
                <p className="whitespace-pre-wrap break-words">{note.text}</p>
                <button type="button" className="mt-1 min-h-11 text-sm font-medium text-neutral-700 hover:underline" aria-label={"Remove draft note " + (nth + 1)}
                  disabled={sending} onClick={() => updateNotes(notes.filter((_, i) => i !== nth))}>Remove</button>
              </li>)}</ul>
            </section>}
            {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={cancelChanges} disabled={sending} className={secondary + " min-h-12"}>Cancel</button>
              <button type="submit" disabled={sending || recordingNote || (addingComment ? !changeDraft.text.trim() : !changeDraft.text.trim() && !voiceNote && !notes.length)} className={primary + " min-h-12"}>{sending ? "Sending…" : addingComment ? "Save comment" : "Send changes"}</button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
