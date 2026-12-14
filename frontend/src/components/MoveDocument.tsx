import { useEffect, useRef, useState, type FormEvent } from "react";
import { filingClients, filingFolders, DOC_EXPAND, type FilingClient } from "../lib/docFiling";
import { pbErrorMessage } from "../lib/errors";
import { pb } from "../lib/pb";
import type { DocFolderRecord, DocRecord } from "../lib/types";

const input = "mt-1 block w-full min-w-0 rounded-md border border-neutral-300 bg-surface px-3 py-2 text-base";
const button = "rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium enabled:hover:bg-neutral-100 disabled:opacity-50";

export default function MoveDocument({ doc, onDone, onCancel }: { doc: DocRecord; onDone: (doc: DocRecord) => void; onCancel: () => void }) {
  const [clients, setClients] = useState<FilingClient[]>([]);
  const [folders, setFolders] = useState<DocFolderRecord[]>([]);
  const [client, setClient] = useState(doc.client || "");
  const [folder, setFolder] = useState(doc.folder || "");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [listError, setListError] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const submitted = useRef(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setListError(false);
    Promise.all([filingClients(), filingFolders()]).then(([clientRows, folderRows]) => {
      if (alive) { setClients(clientRows); setFolders(folderRows); }
    }).catch(() => { if (alive) setListError(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [revision]);

  const canUseOriginal = !doc.client || clients.some((option) => option.id === doc.client);
  const availableFolders = folders.filter((option) => option.client === client);
  const changed = client !== (doc.client || "") || folder !== (doc.folder || "");
  const canSubmit = !loading && !listError && !busy && canUseOriginal && changed;
  async function move(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || submitted.current) return;
    submitted.current = true;
    setBusy(true);
    setError("");
    try {
      const updated = await pb.collection("docs").update<DocRecord>(doc.id, {
        client: client || null, folder: folder || null,
      }, { expand: DOC_EXPAND });
      onDone(updated);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not move the document."));
    } finally {
      submitted.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="no-print mt-3 space-y-3 rounded-xl border border-neutral-200 bg-surface p-4" onSubmit={move} aria-labelledby="move-document-title">
      <h2 id="move-document-title" className="font-display text-base font-semibold">Move document</h2>
      <p className="text-sm text-neutral-600">Moving only changes where this document is filed. It doesn’t share the document or change who can read it.</p>
      {loading && <p role="status" className="text-sm">Loading clients and folders…</p>}
      {listError && <p role="alert" className="text-sm">Could not load folders. <button type="button" className="underline" onClick={() => setRevision((n) => n + 1)}>Retry</button></p>}
      {!loading && !listError && !canUseOriginal && <p className="text-sm text-neutral-600">You can read this document, but you don’t belong to its current client workspace. Ask a manager to move it.</p>}
      {!loading && !listError && canUseOriginal && <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-sm font-medium">Client
          <select value={client} disabled={busy} className={input} onChange={(event) => { setClient(event.currentTarget.value); setFolder(""); }}>
            <option value="">Workspace (no client)</option>
            {clients.map((option) => <option key={option.id} value={option.id}>{option.brand_name}{option.archived_at ? " (archived)" : ""}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm font-medium">Folder
          <select value={folder} disabled={busy} className={input} onChange={(event) => setFolder(event.currentTarget.value)}>
            <option value="">Unfiled</option>
            {folder && !availableFolders.some((option) => option.id === folder) && <option value={folder}>Current folder</option>}
            {availableFolders.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
      </div>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!canSubmit} className={button}>{busy ? "Moving…" : "Move document"}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={button}>Cancel</button>
      </div>
    </form>
  );
}
