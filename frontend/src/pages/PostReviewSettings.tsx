import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, ClipboardCheck, Copy, Film, Image as ImageIcon, Link2 } from "lucide-react";
import { pb } from "../lib/pb";
import ReviewVoicePlayback from "../components/ReviewVoicePlayback";
import { hasInternalRole, useAuth } from "../lib/auth";
import type { ContentItemRecord, DriveAssetRecord } from "../lib/types";
import { createArchiveLink, createReview, isImage, isVideo, listTeamReviews, revokeReview, statusStyle, statusText, type ReviewSummary } from "../lib/postReview";

const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50";
const prettyDate = (date?: string) => {
  const d = date ? new Date(date.replace(" ", "T")) : null;
  return d && Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(d) : "—";
};

export default function PostReviewSettings() {
  const { id = "" } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const allowed = hasInternalRole(user);
  const { hash } = useLocation();
  const [canManage, setCanManage] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [post, setPost] = useState<ContentItemRecord | null>(null);
  const [assets, setAssets] = useState<DriveAssetRecord[]>([]);
  const [history, setHistory] = useState<ReviewSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [days, setDays] = useState(7);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [archiveShare, setArchiveShare] = useState<{ id: string; url: string } | null>(null);
  const [archiveCopied, setArchiveCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id || !allowed) return;
    let active = true;
    setLoading(true); setError(""); setSelected([]); setLink(""); setCopied(false); setPost(null); setHistory([]); setArchiveShare(null); setArchiveCopied(false);
    setCanManage(false); setHistoryLoaded(false);
    listTeamReviews(id).then(async (versions) => {
      if (!active) return;
      setHistory(versions.reviews); setCanManage(versions.can_manage); setHistoryLoaded(true);
      if (!versions.can_manage) return;
      const [row, files] = await Promise.all([
        pb.collection("content_items").getOne<ContentItemRecord>(id, { expand: "post_type,client" }),
        pb.collection("drive_assets").getFullList<DriveAssetRecord>({
          filter: pb.filter("content_item = {:post}", { post: id }), sort: "created,id",
        }),
      ]);
      if (active) { setPost(row); setAssets(files); }
    }).catch((e) => { if (active) setError(e instanceof Error ? e.message : "Couldn’t load this post."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, allowed]);

  useEffect(() => {
    if (!loading && historyLoaded && /^#version-\d+$/.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
    }
  }, [loading, historyLoaded, hash]);

  const format = post?.expand?.post_type?.name || "Post";
  const carousel = /^carousel$/i.test(format.trim());
  const videoPost = /reel|video|motion/i.test(format);
  const eligible = assets.filter((a) => (videoPost ? isVideo(a.mime_type) : isImage(a.mime_type)))
    .sort((a,b) => carousel ? (a.carousel_position || Infinity) - (b.carousel_position || Infinity) || a.created.localeCompare(b.created) || a.id.localeCompare(b.id) : 0);
  const orderedIds = eligible.filter((a) => selected.includes(a.id)).map((a) => a.id);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!id || busy || !post || !orderedIds.length) return;
    setBusy(true); setError(""); setCopied(false);
    try {
      const result = await createReview(id, orderedIds, days, post.caption || "");
      setLink(window.location.origin + "/review/" + encodeURIComponent(result.token));
      listTeamReviews(id).then((response) => setHistory(response.reviews))
        .catch(() => setHistory((prev) => [result.review, ...prev]));
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t create a link."); }
    finally { setBusy(false); }
  }
  async function openArchive(review: ReviewSummary, copy = false) {
    if (busy) return;
    setBusy(true); setError(""); setArchiveShare(null); setArchiveCopied(false);
    try {
      const access = await createArchiveLink(review.id);
      const path = "/review-archive/" + encodeURIComponent(access.token);
      if (copy) setArchiveShare({ id: review.id, url: window.location.origin + path });
      else navigate(path);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t open this version."); }
    finally { setBusy(false); }
  }
  async function revoke(review: ReviewSummary) {
    if (busy || !window.confirm("Turn off access to this review link? This won’t modify the post.")) return;
    setBusy(true); setError("");
    try {
      await revokeReview(review.id);
      setLink(""); setCopied(false);
      setHistory((await listTeamReviews(id)).reviews);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t revoke the link."); }
    finally { setBusy(false); }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-4 pb-4">
      <Link to={"/content/" + encodeURIComponent(id)} className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-600 hover:text-brand-700"><ArrowLeft aria-hidden="true" className="size-4" /> Back to post</Link>
      <header className="rounded-2xl border border-neutral-200 bg-surface p-4 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-800">Client review</p>
        <h1 className="mt-1 break-words font-display text-2xl font-semibold tracking-tight sm:text-3xl">{post?.post_concept || post?.heading || history[0]?.title || "Review history"}</h1>
        <p className="mt-2 text-sm text-neutral-600">{canManage ? "Create a version-specific link with the saved caption and selected final media. Materials, briefs, remarks, and internal comments aren’t included." : "Read client feedback and decisions for this post."}</p>
      </header>
      {!allowed && <p role="alert" className="text-sm text-neutral-600">Ask an admin, manager, or social media lead to create the review link.</p>}
      {allowed && loading && <p role="status" className="text-sm text-neutral-600">Loading review settings…</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-danger">{error}</p>}
      {allowed && historyLoaded && (
        <div className={"grid items-start gap-4 " + (canManage && post ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : "")}>
          {canManage && post && <form onSubmit={create} className="min-w-0 space-y-4 rounded-2xl border border-neutral-200 bg-surface p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-semibold">Create a review link</h2>
              <p className="mt-1 text-sm text-neutral-600">{carousel ? "Choose the finished slides. Select up to 20 slides. They’ll appear in the saved carousel order." : "Choose the finished file you want the client to see."}</p>
            </div>
            {eligible.length ? <fieldset className="min-w-0" disabled={busy}>
              <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600">Final media</legend>
              <ul className="max-h-72 space-y-1.5 overflow-auto">
                {eligible.map((asset, index) => <li key={asset.id}>
                  <label className={"flex min-w-0 items-start gap-2 rounded-lg border p-2.5 text-sm " + (selected.includes(asset.id) ? "border-brand-300 bg-brand-50" : "border-neutral-200")}>
                    <input type={carousel ? "checkbox" : "radio"} name={carousel ? undefined : "final-proof"} checked={selected.includes(asset.id)} onChange={(e) => setSelected(carousel ? e.target.checked ? [...selected, asset.id] : selected.filter((x) => x !== asset.id) : [asset.id])} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
                    {isVideo(asset.mime_type) ? <Film aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-neutral-500" /> : <ImageIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-neutral-500" />}
                    <span className="min-w-0 break-words">{carousel ? (index + 1) + ". " : ""}{asset.name}</span>
                  </label>
                </li>)}
              </ul>
            </fieldset> : <p className="rounded-xl border border-dashed border-neutral-300 px-3 py-4 text-sm text-neutral-600">No compatible final media yet. <Link className="font-semibold text-brand-700 hover:underline" to={"/content/" + encodeURIComponent(id) + "?tab=files"}>Open post Files</Link></p>}
            <div className="rounded-xl bg-neutral-100 px-3 py-2.5">
              <p className="text-xs font-semibold text-neutral-600">Saved caption</p>
              <p className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-sm">{post.caption || "No caption saved."}</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-sm font-medium">Link expires in
                <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border border-neutral-300 bg-surface px-3 py-2 text-sm"><option value={1}>1 day</option><option value={3}>3 days</option><option value={7}>7 days</option></select>
              </label>
              <button type="submit" disabled={!orderedIds.length || orderedIds.length > 20 || busy} className={primary}><Link2 aria-hidden="true" className="size-4" /> {busy ? "Working…" : "Create link"}</button>
            </div>
            <p className="text-xs leading-relaxed text-neutral-600">Anyone with this link can review this version until it expires or is revoked. Only the latest version can be approved. Orbit doesn’t send the link for you.</p>
            {link && (
              <div className="space-y-2 rounded-xl border border-brand-300 bg-brand-50 p-3">
                <label className="grid min-w-0 gap-1 text-sm font-semibold">Shareable link
                  <input value={link} readOnly onFocus={(e) => e.currentTarget.select()} className="min-w-0 rounded-lg border border-brand-300 bg-surface p-2 text-xs" />
                </label>
                <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); } }} className={btn}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? "Copied" : "Copy link"}</button>
                <p role="status" className="text-xs text-neutral-600">Copy this link now. For safety, it isn’t displayed again after you leave.</p>
              </div>
            )}
          </form>}
          <section aria-label="Review history" className="min-w-0 rounded-2xl border border-neutral-200 bg-surface p-4 sm:p-5">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><ClipboardCheck className="size-5 text-neutral-500" /> Review history</h2>
            <p className="mt-1 text-sm text-neutral-600">Orbit keeps the current version and seven earlier versions. Older versions are view-only.</p>
            {!history.length && <p className="mt-2 text-sm text-neutral-600">No review links yet.</p>}
            <ul className="mt-3 space-y-2">
              {history.map((item, position) => <li key={item.id} id={"version-" + item.version} className="scroll-mt-24 rounded-xl border border-neutral-200 p-3 target:border-brand-500">
                <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">Version {item.version}</strong><span className={"rounded-full px-2 py-1 text-xs font-semibold " + statusStyle(item.status)}>{item.status === "stale" && position > 0 ? "Earlier version" : statusText[item.status]}</span></div>
                <p className="mt-1 text-xs text-neutral-600">Expires {prettyDate(item.expires_at)}</p>
                {item.decision?.reviewer_name && <p className="mt-1 break-words text-sm">{item.decision.decision ? statusText[item.decision.decision] + " by " : "Reviewer: "}{item.decision.reviewer_name}</p>}
                {!!item.decision?.comments?.length && <ul className="mt-2 space-y-1">{item.decision.comments.map((n,i) => <li key={i} className="rounded-lg bg-neutral-100 p-2 text-xs"><p className="whitespace-pre-wrap break-words">{n.text}</p>{typeof n.timestamp_seconds === "number" ? <span className="mt-1 block text-neutral-600">Video: {Math.floor(n.timestamp_seconds / 60)}:{String(Math.floor(n.timestamp_seconds % 60)).padStart(2,"0")}</span> : n.asset_id && item.assets?.some((a) => a.id === n.asset_id) && <span className="mt-1 block break-words text-neutral-600">{/carousel/i.test(item.content_type) ? "Slide " + (item.assets.findIndex((a) => a.id === n.asset_id) + 1) + " · " : ""}{item.assets.find((a) => a.id === n.asset_id)?.name}</span>}</li>)}</ul>}
                {item.decision?.voice_note && <ReviewVoicePlayback reviewId={item.id} anchor={item.decision.voice_note} assetIds={item.assets?.map((a) => a.id) || []} carousel={/carousel/i.test(item.content_type)} />}
                {canManage && <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy} onClick={() => void openArchive(item)} aria-label={"View version " + item.version} className={btn}>View version</button>
                  <button type="button" disabled={busy} onClick={() => void openArchive(item, true)} aria-label={"Get view-only link for version " + item.version} className={btn}>Get view-only link</button>
                </div>}
                {archiveShare?.id === item.id && <div className="mt-2 grid min-w-0 gap-1.5 rounded-lg bg-neutral-100 p-2">
                  <label className="grid min-w-0 gap-1 text-xs font-medium">View-only link · expires in 10 minutes
                    <input readOnly value={archiveShare.url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 rounded border border-neutral-300 bg-surface p-2" />
                  </label>
                  <button type="button" className={btn + " justify-self-start"} onClick={async () => { try { await navigator.clipboard.writeText(archiveShare.url); setArchiveCopied(true); } catch { setArchiveCopied(false); } }}>{archiveCopied ? "Copied" : "Copy link"}</button>
                </div>}
                {canManage && ["pending","changes_requested","approved"].includes(item.status) && <button type="button" disabled={busy} onClick={() => void revoke(item)} className="mt-2 rounded-md px-1 py-1 text-xs font-semibold text-danger hover:underline">Turn off link</button>}
              </li>)}
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}
