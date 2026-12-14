import { apiUrl, pb } from "./pb";

export type ReviewStatus = "pending" | "approved" | "changes_requested" | "revoked" | "expired" | "superseded" | "stale";
export type Decision = "approved" | "changes_requested";
export type ReviewNote = { text: string; asset_id?: string; timestamp_seconds?: number };
export type VoiceAnchor = Pick<ReviewNote, "asset_id" | "timestamp_seconds">;
export type ReviewAsset = { id: string; name: string; mime_type: string; preview_url: string; available?: boolean };
export interface ReviewSummary {
  id: string;
  content_item?: string;
  version: number;
  status: ReviewStatus;
  expires_at: string;
  title: string;
  content_type: string;
  cover_url?: string;
  cover_mime_type?: string;
  assets?: { id: string; name: string }[];
  decision?: { decision?: Decision; reviewer_name: string; decided_at?: string; comments?: ReviewNote[]; voice_note?: VoiceAnchor };
}
export interface ReviewProof extends ReviewSummary {
  caption: string;
  assets: ReviewAsset[];
  read_only?: boolean;
}
export const statusText: Record<ReviewStatus, string> = {
  pending: "Needs review", approved: "Approved", changes_requested: "Changes requested",
  revoked: "Revoked", expired: "Expired", superseded: "Superseded", stale: "New version needed",
};
export const statusStyle = (s: ReviewStatus) => s === "approved" ? "bg-green-100 text-green-800" :
  s === "changes_requested" ? "bg-red-50 text-red-800" :
  s === "pending" ? "bg-brand-50 text-brand-800" : "bg-neutral-100 text-neutral-700";
export function isVideo(mime: string) { return /^video\/(mp4|webm)$/i.test(mime); }
export function isImage(mime: string) { return /^image\/(png|jpe?g|webp|avif|gif)$/i.test(mime); }

async function request<T>(path: string, opts: { method?: string; body?: unknown; team?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.team) headers.Authorization = pb.authStore.token;
  const form = opts.body instanceof FormData;
  if (opts.body && !form) headers["Content-Type"] = "application/json";
  const response = await fetch(apiUrl(path), {
    method: opts.method || "GET", cache: "no-store", referrerPolicy: "no-referrer", headers,
    body: opts.body instanceof FormData ? opts.body : opts.body ? JSON.stringify(opts.body) : undefined, signal: opts.signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.message || "Couldn’t complete the review request.");
  return data as T;
}

const enc = encodeURIComponent;
const portalBase = (token: string) => "/api/orbit/portal/" + enc(token) + "/reviews";
function proofPath(token: string, id?: string) {
  return id ? portalBase(token) + "/" + enc(id) : "/api/orbit/review/" + enc(token);
}
export const listPortalReviews = (token: string, signal: AbortSignal) =>
  request<{ reviews: ReviewSummary[] }>(portalBase(token), { signal });
export const getProof = (token: string, id: string | undefined, signal: AbortSignal) =>
  request<ReviewProof>(proofPath(token, id), { signal });
export function submitDecision(token: string, id: string | undefined, decision: Decision, comments: ReviewNote[], voice?: File, anchor?: VoiceAnchor) {
  let body: FormData | { decision: Decision; comments: ReviewNote[] } = { decision, comments };
  if (voice) {
    const form = new FormData();
    form.append("decision", decision);
    form.append("comments", JSON.stringify(comments));
    form.append("voice_anchor", JSON.stringify(anchor || {}));
    form.append("voice_note", voice);
    body = form;
  }
  return request<{ status: Decision; decision: NonNullable<ReviewProof["decision"]> }>(proofPath(token, id) + "/decision", { method: "POST", body });
}
export async function fetchReviewVoice(reviewId: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(apiUrl("/api/orbit/reviews/" + enc(reviewId) + "/voice"), {
    cache: "no-store", referrerPolicy: "no-referrer", headers: { Authorization: pb.authStore.token }, signal,
  });
  if (!response.ok) throw new Error("This voice note couldn’t be opened.");
  return response.blob();
}
export const listTeamReviews = (itemId: string) =>
  request<{ reviews: ReviewSummary[]; can_manage: boolean }>("/api/orbit/reviews/" + enc(itemId), { team: true });
export const createReview = (content_item: string, asset_ids: string[], expires_in_days: number, caption: string) =>
  request<{ review: ReviewSummary; token: string }>("/api/orbit/reviews", { method: "POST", team: true, body: { content_item, asset_ids, expires_in_days, caption } });
export const revokeReview = (reviewId: string) =>
  request<{ ok: boolean }>("/api/orbit/reviews/" + enc(reviewId) + "/revoke", { method: "POST", team: true, body: {} });

export const getArchiveProof = (token: string, signal: AbortSignal) =>
  request<ReviewProof>("/api/orbit/review-archive/" + enc(token), { signal });
export const createArchiveLink = (reviewId: string) =>
  request<{ token: string; expires_at: string }>("/api/orbit/reviews/" + enc(reviewId) + "/archive", { method: "POST", team: true, body: {} });
