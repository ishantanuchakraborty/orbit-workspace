import { useEffect, useState, type FormEvent } from "react";
import { Download, ExternalLink, FileText, Link2, Trash2 } from "lucide-react";
import { driveStatus, humanSize } from "../lib/drive";
import { addMaterialLink, deleteMaterial, downloadMaterial, listMaterials, safeMaterialUrl, uploadMaterial, type PostMaterial } from "../lib/materials";

const inputCls = "block w-full min-w-0 rounded-md border border-neutral-300 bg-surface px-3 py-2 text-sm";
const buttonCls = "inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-sm disabled:opacity-50";
const message = (err: unknown, fallback: string) => err instanceof Error && err.message ? err.message : fallback;

interface Props {
  postId: string;
  canAdd: boolean;
  manager: boolean;
  userId?: string;
}

export default function PostMaterials({ postId, canAdd, manager, userId }: Props) {
  const [materials, setMaterials] = useState<PostMaterial[]>([]);
  const [storage, setStorage] = useState<"checking" | "on" | "off" | "unavailable">("checking");
  const [selected, setSelected] = useState<File[]>([]);
  const [uploadText, setUploadText] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [listError, setListError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [armed, setArmed] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    driveStatus().then((s) => { if (current) setStorage(s.configured ? "on" : "off"); })
      .catch(() => { if (current) setStorage("unavailable"); });
    return () => { current = false; };
  }, [revision]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setListError(false);
    listMaterials(postId, page).then((res) => {
      if (!current) return;
      setMaterials(res.items);
      setPages(res.totalPages);
      if (page > 1 && page > res.totalPages) setPage(Math.max(1, res.totalPages));
    }).catch(() => { if (current) setListError(true); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [postId, page, revision]);

  const refresh = () => setRevision((value) => value + 1);
  function start(action: string) {
    setBusy(action);
    setError("");
    setNotice("");
    setArmed("");
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected.length || busy || !canAdd || storage !== "on") return;
    const form = event.currentTarget;
    start("upload");
    setFailed([]);
    const failures: string[] = [];
    let uploaded = 0;
    for (const [index, file] of selected.entries()) {
      setUploadText(`Uploading ${index + 1} / ${selected.length}: ${file.name}`);
      try {
        await uploadMaterial(postId, file, (value) => setUploadText(`Uploading ${index + 1} / ${selected.length}: ${file.name} (${Math.floor(value * 100)}%)`));
        uploaded++;
      } catch (err) {
        failures.push(file.name + ": " + message(err, "Upload failed."));
      }
    }
    setFailed(failures);
    if (uploaded) {
      setNotice(`${uploaded} ${uploaded === 1 ? "file" : "files"} added to Materials.`);
      setPage(1);
      refresh();
    }
    setSelected([]);
    form.reset();
    setUploadText("");
    setBusy("");
  }

  async function addLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAdd || busy) return;
    start("link");
    try {
      await addMaterialLink(postId, name.trim(), url.trim());
      setName("");
      setUrl("");
      setNotice("Link added to Materials.");
      setPage(1);
      refresh();
    } catch (err) { setError(message(err, "Couldn’t add this link.")); }
    finally { setBusy(""); }
  }

  async function download(item: PostMaterial) {
    if (busy || storage !== "on") return;
    start(item.id);
    try {
      const { url: signed } = await downloadMaterial(postId, item.id);
      const anchor = document.createElement("a");
      anchor.href = safeMaterialUrl(signed, true).href;
      anchor.download = item.name;
      anchor.rel = "noreferrer";
      anchor.click();
    } catch (err) { setError(message(err, "Couldn’t download this file.")); }
    finally { setBusy(""); }
  }

  async function remove(item: PostMaterial) {
    if (busy || !canAdd) return;
    if (armed !== item.id) { setArmed(item.id); return; }
    start(item.id);
    try {
      await deleteMaterial(postId, item.id);
      setNotice(item.kind === "file" ? "Raw file deleted." : "Link removed.");
      refresh();
    } catch (err) { setError(message(err, "Couldn’t remove this material.")); }
    finally { setBusy(""); }
  }

  return (
    <section aria-label="Post materials" className="space-y-4">
      <div>
        <h2 className="font-display text-base font-semibold">Materials</h2>
        <p className="mt-1 text-sm text-neutral-600">Raw clips, photos, files, and links for the team working on this post. They stay out of final Files, carousel slides, and client review.</p>
      </div>
      {canAdd && (
        <div className="grid gap-3 md:grid-cols-2">
          <form className="min-w-0 space-y-2 rounded-lg border border-neutral-200 p-3" onSubmit={upload}>
            <label className="block text-sm font-medium" htmlFor="material-files">Raw files</label>
            {storage === "on" ? (
              <>
                <input id="material-files" className={inputCls} type="file" multiple disabled={Boolean(busy)} onChange={(event) => setSelected(Array.from(event.currentTarget.files || []))} />
                <button className={buttonCls} type="submit" disabled={!selected.length || Boolean(busy)}>Upload files</button>
              </>
            ) : <p className="text-sm text-neutral-600">{storage === "checking" ? "Checking file storage…" : storage === "off" ? "File uploads need Aquilyn Drive or Cloudflare R2. Links can still be added." : "File storage couldn’t be checked."} {storage === "unavailable" && <button type="button" onClick={refresh} className="underline">Retry</button>}</p>}
          </form>
          <form className="min-w-0 space-y-2 rounded-lg border border-neutral-200 p-3" onSubmit={addLink}>
            <label className="block text-sm font-medium" htmlFor="material-name">Reference link</label>
            <input id="material-name" className={inputCls} placeholder="Link name" value={name} maxLength={300} required onChange={(event) => setName(event.currentTarget.value)} />
            <input className={inputCls} aria-label="HTTPS address" type="url" placeholder="https://…" value={url} maxLength={2048} required onChange={(event) => setUrl(event.currentTarget.value)} />
            <button className={buttonCls} type="submit" disabled={Boolean(busy)}>Add link</button>
            <p className="text-xs text-neutral-600">The link’s sharing settings stay with its provider.</p>
          </form>
        </div>
      )}
      {(uploadText || notice) && <p role="status" className="break-words text-sm text-neutral-600">{uploadText || notice}</p>}
      {error && <p role="alert" className="break-words text-sm text-danger">{error}</p>}
      {failed.length > 0 && (
        <div role="alert" className="break-words text-sm text-danger">
          Some files didn’t upload. Choose just the failed files to retry.
          <ul className="list-disc pl-5">{failed.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>
      )}
      {listError ? (
        <p role="alert" className="text-sm">Couldn’t load the post materials. <button type="button" className="underline" onClick={refresh}>Retry</button></p>
      ) : loading ? <p role="status" className="text-sm text-neutral-600">Loading materials…</p> :
        materials.length ? (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
            {materials.map((item) => {
              const isLink = item.kind === "link";
              let href = "";
              try { if (isLink && item.link_url) href = safeMaterialUrl(item.link_url).href; } catch { /* Old or invalid link. */ }
              const canRemove = canAdd && (manager || Boolean(userId && userId === item.uploaded_by));
              return (
                <li key={item.id} className="flex flex-wrap items-start gap-2 p-3">
                  {isLink ? <Link2 aria-hidden="true" className="mt-1 size-4 shrink-0 text-neutral-500" /> : <FileText aria-hidden="true" className="mt-1 size-4 shrink-0 text-neutral-500" />}
                  <div className="min-w-0 flex-1 basis-28">
                    <p className="break-words text-sm font-medium">{item.name}</p>
                    <p className="text-xs text-neutral-600">{isLink ? href ? new URL(href).hostname : "Link unavailable" : "Raw file · " + humanSize(item.size)}</p>
                  </div>
                  {isLink ? href && <a aria-label={`Open ${item.name}`} href={href} className={buttonCls} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" /> Open</a> :
                    <button type="button" disabled={storage !== "on" || Boolean(busy)} className={buttonCls} aria-label={`Download ${item.name}`} onClick={() => void download(item)}><Download className="size-4" /> Download</button>}
                  {canRemove && (
                    <button type="button" disabled={Boolean(busy)} className={buttonCls} aria-label={armed === item.id ? `Confirm removal of ${item.name}` : `Remove ${item.name}`} onClick={() => void remove(item)}><Trash2 className="size-4" /> {armed === item.id ? item.kind === "file" ? "Confirm delete" : "Confirm remove" : "Remove"}</button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p className="rounded-lg border border-dashed border-neutral-300 p-3 text-sm text-neutral-600">No materials on this post yet.</p>}
      {!loading && !listError && pages > 1 && <nav aria-label="Materials pages" className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonCls} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="text-sm text-neutral-600">Page {page} of {pages}</span>
        <button type="button" className={buttonCls} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
    </section>
  );
}

