import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Check, Copy, Download, Eye, HardDriveUpload, Link2, Trash2, Upload, X } from "lucide-react";
import { format } from "date-fns";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import {
  driveDelete,
  driveDownloadUrl,
  driveFolders,
  driveProbe,
  driveShare,
  driveStatus,
  folderPaths,
  humanSize,
  isCarouselImage,
  saveCarouselOrder,
  uploadToDrive,
  type AssetParent,
  type DriveStatus,
} from "../lib/drive";
import type { DriveAssetRecord } from "../lib/types";

interface Props {
  parent: AssetParent;
  /** Read-only for people who can see the work but shouldn't add to it. */
  canUpload?: boolean;
  carousel?: boolean;
  readOnly?: boolean;
}

/**
 * Finished assets for one content item or project task, living in Aquilyn
 * Drive. Orbit holds the pointer; R2 holds the bytes.
 */
export default function DriveAssets({ parent, canUpload = true, carousel = false, readOnly = false }: Props) {
  const { user } = useAuth();
  const [assets, setAssets] = useState<DriveAssetRecord[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [provider, setProvider] = useState<DriveStatus["provider"]>();
  // filled in only when an admin asks — the probe calls the drive for real
  const [diagnosis, setDiagnosis] = useState<DriveStatus | null>(null);
  const [probing, setProbing] = useState(false);
  const [folders, setFolders] = useState<{ id: string; path: string }[]>([]);
  // "" = the folder Orbit derives from the client + cycle; otherwise a folder id
  const [folderId, setFolderId] = useState("");
  const [suggested, setSuggested] = useState("");
  const [progress, setProgress] = useState<{ name: string; pct: number; index: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState<{ id: string; url: string } | null>(null);
  const [status, setStatus] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const slides = carousel
    ? assets.filter((a) => isCarouselImage(a.mime_type, a.name)).sort((a, b) =>
        ((a.carousel_position || Infinity) - (b.carousel_position || Infinity)) ||
        a.created.localeCompare(b.created) || a.id.localeCompare(b.id),
      )
    : [];
  const otherFiles = carousel ? assets.filter((a) => !isCarouselImage(a.mime_type, a.name)) : assets;
  const selectedSlide = slides.findIndex((a) => a.id === preview?.id);
  const isWorking = !!progress || !!busy;

  const filter = parent.content_item
    ? `content_item = "${parent.content_item}"`
    : `project_task = "${parent.project_task}"`;

  const load = useCallback(async () => {
    const list = await pb.collection("drive_assets").getFullList<DriveAssetRecord>({
      filter,
      sort: "-created",
      expand: "uploaded_by",
    });
    setAssets(list);
  }, [filter]);

  useEffect(() => {
    load().catch(() => setAssets([]));
    driveStatus()
      .then((s) => { setProvider(s.provider); setConfigured(s.configured); })
      .catch((err) => {
        // A failed request is NOT the same as "no key set" — reporting it as
        // such is what made a broken URL look like a missing environment
        // variable for a whole afternoon.
        setConfigured(false);
        setDiagnosis({
          configured: false,
          reason: "unreachable",
          detail: `Orbit couldn't reach its own drive route (${
            err instanceof Error ? err.message : "request failed"
          }). This is a problem with Orbit, not with the drive key.`,
        });
      });
  }, [load]);

  // folders are only needed once someone is actually about to upload
  useEffect(() => {
    if (!configured || !canUpload) return;
    driveFolders(parent)
      .then((r) => {
        setFolders(folderPaths(r.folders ?? []));
        setSuggested(r.suggested ?? "");
      })
      .catch(() => setFolders([]));
  }, [configured, canUpload, parent.content_item, parent.project_task]);

  /** Asks the server to actually call the drive and report what happened. */
  const probe = async () => {
    setProbing(true);
    try {
      const s = await driveProbe();
      setDiagnosis(s);
      setConfigured(s.configured);
    } catch (err) {
      setDiagnosis({
        configured: false,
        reason: "unreachable",
        detail: err instanceof Error ? err.message : "The check itself failed.",
      });
    } finally {
      setProbing(false);
    }
  };

  const upload = async (files: File[]) => {
    if (!files.length || isWorking) return;
    setError("");
    setStatus("");
    const failed: string[] = [];
    let uploaded = 0;
    for (const [i, file] of files.entries()) {
      if (carousel && !isCarouselImage(file.type, file.name)) {
        failed.push(`${file.name}: use PNG, JPG, or WebP.`);
        continue;
      }
      const entry = { name: file.name, index: i + 1, total: files.length };
      setProgress({ ...entry, pct: 0 });
      try {
        // Upload one at a time so new slides appear in file picker order.
        await uploadToDrive(
          file,
          parent,
          folderId ? { folderId } : { folderName: suggested },
          (f) => setProgress({ ...entry, pct: Math.round(f * 100) }),
        );
        uploaded += 1;
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : "Upload failed."}`);
      }
    }
    if (uploaded) {
      setStatus(carousel ? `${uploaded} slide${uploaded === 1 ? "" : "s"} uploaded.` : "");
      try { await load(); }
      catch { failed.push("Upload saved, but the list could not refresh. Reopen the post to see it."); }
    }
    setError(failed.join("\n"));
    setProgress(null);
  };

  async function moveSlide(index: number, offset: number) {
    const to = index + offset;
    if (!canUpload || !parent.content_item || isWorking || to < 0 || to >= slides.length) return;
    const ids = slides.map((a) => a.id);
    [ids[index], ids[to]] = [ids[to], ids[index]];
    setBusy("order");
    setError("");
    setStatus("");
    try {
      await saveCarouselOrder(parent.content_item, ids);
      await load();
      setStatus("Slide order saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the slide order.");
      await load().catch(() => {});
    } finally {
      setBusy("");
    }
  }

  async function previewSlide(asset: DriveAssetRecord) {
    setBusy(asset.id);
    setError("");
    try {
      const { url } = await driveDownloadUrl(asset.id, true);
      setPreview({ id: asset.id, url });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not preview that slide.");
    } finally {
      setBusy("");
    }
  }

  const open = async (asset: DriveAssetRecord, inline: boolean) => {
    setBusy(asset.id);
    setError("");
    try {
      const { url } = await driveDownloadUrl(asset.id, inline);
      window.open(url, "_blank", "noopener");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open that file.");
    } finally {
      setBusy("");
    }
  };

  const share = async (asset: DriveAssetRecord) => {
    setBusy(asset.id);
    setError("");
    try {
      const { share } = await driveShare(asset.id);
      await navigator.clipboard.writeText(share.url);
      setCopied(asset.id);
      window.setTimeout(() => setCopied(""), 2500);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a review link.");
    } finally {
      setBusy("");
    }
  };

  const remove = async (asset: DriveAssetRecord) => {
    if (!window.confirm(`Delete "${asset.name}" from the drive? This can't be undone.`)) return;
    setBusy(asset.id);
    setError("");
    try {
      await driveDelete(asset.id);
      setPreview((current) => current?.id === asset.id ? null : current);
      setStatus("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete that file.");
    } finally {
      setBusy("");
    }
  };

  // Don't paint the section until we know whether the drive is reachable —
  // rendering first and hiding on the answer made it flash and disappear.
  if (configured === null) return null;

  // Not connected and nothing stored: only say so to someone who can fix it.
  if (configured === false && assets.length === 0 && !hasRole(user, "admin")) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <HardDriveUpload className="size-4 text-neutral-400" /> {carousel ? "Carousel slides" : "Final assets"}
          <span className="font-normal text-neutral-400">· {provider === "cloudflare_r2" ? "Cloudflare R2" : configured ? "Aquilyn Drive" : "Storage"}</span>
        </h3>
        {configured && canUpload && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select
              value={folderId}
              disabled={isWorking}
              onChange={(e) => setFolderId(e.target.value)}
              title="Where in the drive it lands"
              className="max-w-52 rounded-md border border-neutral-300 px-2 py-1 text-xs outline-none focus:border-brand-500"
            >
              <option value="">{suggested ? `📁 ${suggested}` : "Drive root"}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.path}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={isWorking}
              className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50 disabled:opacity-60"
            >
              <Upload className="size-3.5" /> {carousel ? "Upload slides" : "Upload"}
            </button>
          </div>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple={carousel}
        accept={carousel ? "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" : undefined}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          void upload(files);
        }}
      />
      {carousel && configured && canUpload && (
        <p className="mt-1.5 text-xs text-neutral-500">
          Select all the finished PNG, JPG, or WebP slides at once. Use the arrows to set their order.
        </p>
      )}
      {status && <p role="status" className="mt-2 text-xs text-success">{status}</p>}

      {/* Only admins can act on this, and only they should be told about it —
          everyone else just sees the files they already have. */}
      {configured === false && hasRole(user, "admin") && (
        <div className="mt-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-medium">Uploads are off. Configure Aquilyn Drive or Cloudflare R2 on the server.</p>
            <button
              type="button"
              onClick={probe}
              disabled={probing}
              className="rounded border border-amber-300 px-1.5 py-0.5 font-medium hover:bg-amber-100 disabled:opacity-60"
            >
              {probing ? "Checking…" : "Test connection"}
            </button>
          </div>
          {diagnosis?.detail && <p className="mt-1">{diagnosis.detail}</p>}
          {diagnosis?.url && (
            <p className="mt-0.5 text-amber-700">
              {diagnosis.url}
              {diagnosis.key ? ` · key ${diagnosis.key}` : " · no key seen"}
            </p>
          )}
          <p className="mt-0.5 text-amber-700">Only admins see this note.</p>
        </div>
      )}

      {configured && canUpload && suggested && !folderId && (
        <p className="mt-1.5 text-[11px] text-neutral-400">
          Files land in <strong className="font-medium text-neutral-500">{suggested}</strong> — created in the
          drive if it isn't there yet.
        </p>
      )}

      {error && <p role="alert" className="mt-2 whitespace-pre-line rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{error}</p>}

      {progress && (
        <div className="mt-2">
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span className="truncate">{carousel ? `Slide ${progress.index}/${progress.total} · ` : ""}{progress.name}</span>
            <span className="shrink-0 tabular-nums">{progress.pct}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200">
            <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}

      {preview && selectedSlide >= 0 && (
        <figure className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <figcaption className="min-w-0 truncate text-xs text-neutral-600">
              Slide {selectedSlide + 1} of {slides.length} · {slides[selectedSlide].name}
            </figcaption>
            <div className="flex shrink-0 gap-0.5">
              <button type="button" onClick={() => previewSlide(slides[selectedSlide - 1])} disabled={isWorking || selectedSlide === 0} aria-label="Previous slide" className="rounded p-1.5 hover:bg-neutral-100 disabled:opacity-35">
                <ChevronLeft className="size-4" />
              </button>
              <button type="button" onClick={() => previewSlide(slides[selectedSlide + 1])} disabled={isWorking || selectedSlide === slides.length - 1} aria-label="Next slide" className="rounded p-1.5 hover:bg-neutral-100 disabled:opacity-35">
                <ChevronRight className="size-4" />
              </button>
              <button type="button" onClick={() => setPreview(null)} disabled={!!busy} aria-label="Close slide preview" className="rounded p-1.5 hover:bg-neutral-100">
                <X className="size-4" />
              </button>
            </div>
          </div>
          <img
            src={preview.url}
            alt={`Slide ${selectedSlide + 1}: ${slides[selectedSlide].name}`}
            className="mx-auto max-h-[55dvh] max-w-full rounded object-contain"
            onError={() => { setPreview(null); setError("Could not load this preview. Try opening the slide again."); }}
          />
        </figure>
      )}

      {carousel && slides.length > 0 && (
        <ol aria-label="Carousel slide order" className="mt-2 space-y-1.5">
          {slides.map((asset, index) => (
            <li key={asset.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 bg-surface px-2.5 py-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-brand-50 text-xs font-semibold text-brand-700">{index + 1}</span>
              <button
                type="button"
                onClick={() => previewSlide(asset)}
                disabled={isWorking}
                aria-label={`Preview slide ${index + 1}: ${asset.name}`}
                className="flex min-w-20 flex-1 items-center gap-1.5 rounded text-left text-sm font-medium hover:text-brand-700 disabled:opacity-60"
              >
                <Eye aria-hidden="true" className="size-4 shrink-0 text-neutral-500" />
                <span className="truncate">{asset.name}</span>
              </button>
              <div className="ml-auto flex shrink-0 items-center gap-0.5">
                {canUpload && (
                  <>
                    <button type="button" onClick={() => moveSlide(index, -1)} disabled={isWorking || index === 0} aria-label={`Move slide ${index + 1} up`} className="rounded p-1.5 hover:bg-neutral-50 disabled:opacity-35">
                      <ChevronUp className="size-4" />
                    </button>
                    <button type="button" onClick={() => moveSlide(index, 1)} disabled={isWorking || index === slides.length - 1} aria-label={`Move slide ${index + 1} down`} className="rounded p-1.5 hover:bg-neutral-50 disabled:opacity-35">
                      <ChevronDown className="size-4" />
                    </button>
                  </>
                )}
                <button type="button" onClick={() => open(asset, false)} disabled={isWorking} aria-label={`Download slide ${index + 1}`} className="rounded p-1.5 hover:bg-neutral-50 disabled:opacity-60">
                  <Download className="size-4" />
                </button>
                {!readOnly && <button type="button" onClick={() => share(asset)} disabled={isWorking} aria-label={`Copy review link for slide ${index + 1}`} className="rounded p-1.5 hover:bg-neutral-50 disabled:opacity-60">
                  {copied === asset.id ? <Check className="size-4 text-success" /> : <Link2 className="size-4" />}
                </button>}
                {!readOnly && (asset.uploaded_by === user?.id || hasRole(user, "admin", "manager")) && (
                  <button type="button" onClick={() => remove(asset)} disabled={isWorking} aria-label={`Delete slide ${index + 1}`} className="rounded p-1.5 hover:bg-red-50 hover:text-danger disabled:opacity-60">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {carousel && !slides.length && !progress && configured && (
        <p className="mt-2 text-xs text-neutral-500">No carousel slides yet.</p>
      )}

      {carousel && otherFiles.length > 0 && (
        <p className="mt-3 text-xs font-semibold text-neutral-500">Other files on this post</p>
      )}

      {!carousel && !assets.length && !progress && configured && (
        <p className="mt-2 text-xs text-neutral-400">
          {canUpload ? "No final assets yet — upload the deliverable when it's ready." : "No final assets yet."}
        </p>
      )}

      {otherFiles.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {otherFiles.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-neutral-200 bg-surface px-2.5 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{a.name}</div>
                <div className="text-[11px] text-neutral-400">
                  {humanSize(a.size)}
                  {a.expand?.uploaded_by?.full_name ? ` · ${a.expand.uploaded_by.full_name}` : ""}
                  {a.published_at ? ` · live ${format(new Date(a.published_at), "d MMM")}` : ""}
                </div>
              </div>

              <button
                type="button"
                onClick={() => open(a, true)}
                disabled={isWorking}
                title="Open"
                className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <Download className="size-4" />
              </button>
              {!readOnly && <button
                type="button"
                onClick={() => share(a)}
                disabled={isWorking}
                title="Copy a client review link"
                className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                {copied === a.id ? <Check className="size-4 text-success" /> : <Link2 className="size-4" />}
              </button>}
              {!readOnly && (a.uploaded_by === user?.id || hasRole(user, "admin", "manager")) && (
                <button
                  type="button"
                  onClick={() => remove(a)}
                  disabled={isWorking}
                  title="Delete from the drive"
                  className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-danger"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {assets.some((a) => a.share_url) && (
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-neutral-400">
          <Copy className="size-3" /> Review links are copied to your clipboard when created.
        </p>
      )}
    </div>
  );
}
