import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { fetchReviewVoice, type VoiceAnchor } from "../lib/postReview";

export default function ReviewVoicePlayback({ reviewId, anchor, assetIds, carousel }: { reviewId: string; anchor: VoiceAnchor; assetIds: string[]; carousel: boolean }) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const controller = useRef<AbortController | null>(null);
  const objectUrl = useRef("");
  useEffect(() => () => {
    controller.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);
  async function load() {
    if (status === "loading") return;
    const req = new AbortController();
    controller.current = req; setStatus("loading");
    try {
      const media = await fetchReviewVoice(reviewId, req.signal);
      if (req.signal.aborted) return;
      objectUrl.current = URL.createObjectURL(media);
      setUrl(objectUrl.current); setStatus("idle");
    } catch { if (!req.signal.aborted) setStatus("error"); }
  }
  const n = anchor.asset_id ? assetIds.indexOf(anchor.asset_id) : -1;
  const time = anchor.timestamp_seconds;
  const point = typeof time === "number" ? " · " + Math.floor(time / 60) + ":" + String(Math.floor(time % 60)).padStart(2, "0")
    : carousel && n >= 0 ? " · Slide " + (n + 1) : "";
  return <div className="mt-2 grid gap-2 rounded-lg bg-neutral-100 p-2.5">
    <p className="text-xs font-semibold">Client voice note{point}</p>
    {url ? <audio controls aria-label="Client voice note" src={url} className="w-full max-w-full" /> :
      <button type="button" onClick={() => void load()} disabled={status === "loading"} className="inline-flex min-h-10 items-center gap-1.5 justify-self-start rounded-lg border border-neutral-300 bg-surface px-3 text-sm font-semibold disabled:opacity-50"><Play aria-hidden="true" className="size-4" /> {status === "loading" ? "Loading…" : status === "error" ? "Retry voice note" : "Open voice note"}</button>}
    {status === "error" && <p role="alert" className="text-xs text-danger">The recording isn’t available right now.</p>}
  </div>;
}
