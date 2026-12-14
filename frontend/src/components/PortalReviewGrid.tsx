import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Film, Image as ImageIcon, Images, MessageSquare } from "lucide-react";
import { isVideo, listPortalReviews, statusStyle, statusText, type ReviewSummary } from "../lib/postReview";

export default function PortalReviewGrid({ token }: { token: string }) {
  const [reviews, setReviews] = useState<ReviewSummary[]>([]);
  const [filter, setFilter] = useState<"open" | "completed">("open");
  useEffect(() => {
    const controller = new AbortController();
    setReviews([]); setFilter("open");
    if (token) listPortalReviews(token, controller.signal).then((x) => {
      if (!controller.signal.aborted) {
        setReviews(x.reviews);
        if (x.reviews.length && !x.reviews.some((r) => r.status === "pending")) setFilter("completed");
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [token]);
  if (!reviews.length) return null;
  const selected = reviews.filter((r) => filter === "open" ? r.status === "pending" : r.status === "approved" || r.status === "changes_requested");
  return (
    <section aria-label="Content for review" className="mb-5 min-w-0 rounded-2xl border border-neutral-200 bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-xl font-semibold">Content for review</h1>
        <p className="text-sm text-neutral-600">Open a post to preview the content and caption together.</p>
      </div>
      <div className="mt-3 flex gap-2 border-b border-neutral-200">
        {(["open","completed"] as const).map((tab) => <button key={tab} type="button" aria-pressed={tab === filter} onClick={() => setFilter(tab)} className={"border-b-2 px-2.5 py-2 text-sm font-semibold " + (tab === filter ? "border-brand-600 text-brand-800" : "border-transparent text-neutral-600 hover:text-neutral-900")}>{tab === "open" ? "Needs review" : "Reviewed"}</button>)}
      </div>
      {!selected.length && <p className="mt-3 text-sm text-neutral-600">{filter === "open" ? "You’re caught up. Nothing needs review right now." : "No completed reviews yet."}</p>}
      <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {selected.map((r) => {
          const video = /reel|video|motion/i.test(r.content_type);
          const videoCover = r.cover_mime_type ? isVideo(r.cover_mime_type) : video;
          const Icon = video ? Film : /carousel/i.test(r.content_type) ? Images : ImageIcon;
          return <li className="min-w-0" key={r.id}>
            <Link to={"/p/" + encodeURIComponent(token) + "/review/" + encodeURIComponent(r.id)} className="group block overflow-hidden rounded-xl border border-neutral-200 bg-surface hover:border-brand-400 focus-visible:outline-2 focus-visible:outline-brand-600">
              <div className="relative grid aspect-[4/3] place-items-center overflow-hidden bg-neutral-100 text-neutral-600">
                <Icon aria-hidden="true" className="size-8" />
                {r.cover_url && videoCover && <video src={r.cover_url + "#t=0.1"} playsInline muted preload="metadata" aria-hidden="true" className="absolute inset-0 size-full object-cover transition-transform group-hover:scale-[1.02]" onError={(e) => e.currentTarget.hidden = true} />}
                {r.cover_url && !videoCover && <img src={r.cover_url} alt="" referrerPolicy="no-referrer" loading="lazy" onError={(e) => e.currentTarget.hidden = true} className="absolute inset-0 size-full object-cover transition-transform group-hover:scale-[1.02]" />}
                <span className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">{r.content_type}</span>
              </div>
              <div className="p-2 sm:p-2.5">
                <p className="line-clamp-2 break-words text-sm font-semibold">{r.title || "Untitled post"}</p>
                <span className={"mt-1.5 inline-flex max-w-full flex-wrap items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-semibold " + statusStyle(r.status)}><MessageSquare aria-hidden="true" className="size-3 shrink-0" />{statusText[r.status]}</span>
              </div>
            </Link>
          </li>;
        })}
      </ul>
    </section>
  );
}
