import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FileText, Folder, Globe, Lock, Plus, Search, Upload, Users as UsersIcon } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { UNFILED_DOCS, WORKSPACE_DOCS, filingClients, filingFolders, type FilingClient } from "../lib/docFiling";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import { IMPORT_ACCEPT, importDocFile, type ImageSink } from "../lib/docImport";
import DocFolderRail, { matchesTag } from "../components/DocFolderRail";
import {
  DOC_CATEGORY_LABELS,
  DOC_VISIBILITY_LABELS,
  type DocCategory,
  type DocFolderRecord,
  type DocRecord,
} from "../lib/types";

const CATEGORY_STYLE: Record<DocCategory, string> = {
  sop: "bg-brand-100 text-brand-800",
  brand: "bg-violet-100 text-violet-700",
  client_notes: "bg-blue-100 text-blue-700",
  process: "bg-teal-100 text-teal-700",
  other: "bg-neutral-100 text-neutral-600",
};

type Shareable = Pick<DocRecord, "visibility" | "published" | "shared_with">;

export function VisibilityIcon({ doc }: { doc: Shareable }) {
  if (doc.published) return <Globe className="size-3.5 text-success" />;
  if (doc.visibility === "private" && (doc.shared_with?.length ?? 0) === 0)
    return <Lock className="size-3.5 text-neutral-400" />;
  return <UsersIcon className="size-3.5 text-neutral-400" />;
}

/** One line covering all three switches, e.g. "Only me · 2 people · Published". */
export function shareSummary(doc: Shareable) {
  const parts = [DOC_VISIBILITY_LABELS[doc.visibility]];
  const n = doc.shared_with?.length ?? 0;
  if (n > 0) parts.push(`${n} ${n === 1 ? "person" : "people"}`);
  if (doc.published) parts.push("Published");
  return parts.join(" · ");
}

export default function Docs() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [docs, setDocs] = useState<DocRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<"" | DocCategory>("");
  const [params, setParams] = useSearchParams();
  const scope = params.get("client") || "";
  const folder = params.get("folder") || "";
  const [tag, setTag] = useState("");
  const [clients, setClients] = useState<FilingClient[]>([]);
  const [folders, setFolders] = useState<DocFolderRecord[]>([]);
  const [filingError, setFilingError] = useState("");
  const [filingReady, setFilingReady] = useState(false);
  const [folderEdit, setFolderEdit] = useState<"new" | "rename" | null>(null);
  const [folderName, setFolderName] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState("");
  const [folderNotice, setFolderNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // API rules scope this to docs you're an audience for
      const list = await pb.collection("docs").getFullList<DocRecord>({
        sort: "-updated",
        expand: "owner,client,folder",
      });
      setDocs(list);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not load the documents."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadFiling = useCallback(async () => {
    setFilingReady(false);
    setFilingError("");
    try {
      const [clientRows, folderRows] = await Promise.all([filingClients(), filingFolders()]);
      setClients(clientRows);
      setFolders(folderRows);
      setFilingReady(true);
    } catch {
      setFilingError("Client and folder choices couldn’t load. Existing documents are still readable.");
    }
  }, []);

  useEffect(() => { void loadFiling(); }, [loadFiling]);

  const scopeClient = scope === WORKSPACE_DOCS ? "" : scope;
  const scopeAllowed = !scope || scope === WORKSPACE_DOCS || clients.some((client) => client.id === scope);
  const scopeFolders = folders.filter((item) => item.client === scopeClient);
  const selectedFolder = scopeFolders.find((item) => item.id === folder);
  const canManageFolders = filingReady && Boolean(scope) && scopeAllowed && hasRole(user, "admin", "manager");
  const canCreateHere = !scope || (filingReady && scopeAllowed && (!folder || folder === UNFILED_DOCS || Boolean(selectedFolder)));
  const scopeDocs = useMemo(() => docs.filter((doc) => !scope || (doc.client || "") ===
    (scope === WORKSPACE_DOCS ? "" : scope)), [docs, scope]);

  function selectFiling(nextScope: string, nextFolder = "") {
    const next = new URLSearchParams(params);
    if (nextScope) next.set("client", nextScope);
    else next.delete("client");
    if (nextScope && nextFolder) next.set("folder", nextFolder);
    else next.delete("folder");
    setParams(next);
    setFolderEdit(null);
    setFolderError("");
    setTag("");
  }

  async function saveFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageFolders || folderBusy || !folderEdit || !folderName.trim()) return;
    setFolderBusy(true);
    setFolderError("");
    setFolderNotice("");
    try {
      const saved = folderEdit === "rename" && selectedFolder
        ? await pb.collection("doc_folders").update<DocFolderRecord>(selectedFolder.id, { name: folderName.trim() })
        : await pb.collection("doc_folders").create<DocFolderRecord>({ client: scopeClient || null, name: folderName.trim() });
      setFolders((current) => [...current.filter((row) => row.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setFolderNotice(folderEdit === "rename" ? "Folder renamed." : "Folder created.");
      selectFiling(scope, saved.id);
    } catch (err) {
      setFolderError(pbErrorMessage(err, "Could not save the folder."));
    } finally { setFolderBusy(false); }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return scopeDocs.filter(
      (d) =>
        (!cat || d.category === cat) &&
        (!scope || !folder || (folder === UNFILED_DOCS ? !d.folder : d.folder === folder)) &&
        matchesTag(d, tag) &&
        (!needle ||
          d.title.toLowerCase().includes(needle) ||
          (d.summary ?? "").toLowerCase().includes(needle) ||
          (d.tags ?? []).some((t) => t.toLowerCase().includes(needle)) ||
          (d.expand?.client?.brand_name ?? "").toLowerCase().includes(needle) ||
          (d.expand?.folder?.name ?? "").toLowerCase().includes(needle)),
    );
  }, [scopeDocs, scope, q, cat, folder, tag]);

  const grouped = useMemo(() => {
    if (scope) {
      const order: DocCategory[] = ["sop", "process", "brand", "client_notes", "other"];
      return order.map((key) => ({ key, title: DOC_CATEGORY_LABELS[key], items: filtered.filter((doc) => doc.category === key) }))
        .filter((group) => group.items.length > 0);
    }
    const groups = new Map<string, { key: string; title: string; items: DocRecord[] }>();
    for (const doc of filtered) {
      const client = doc.expand?.client;
      const key = client?.id || (doc.client ? "other" : WORKSPACE_DOCS);
      const current = groups.get(key) || {
        key, title: client?.brand_name || (doc.client ? "Other client documents" : "Workspace"), items: [],
      };
      current.items.push(doc);
      groups.set(key, current);
    }
    return [...groups.values()].sort((a, b) => a.key === WORKSPACE_DOCS ? -1 : b.key === WORKSPACE_DOCS ? 1 : a.title.localeCompare(b.title));
  }, [filtered, scope]);

  const blankDoc = (title: string) =>
    pb.collection("docs").create<DocRecord>({
      title,
      content: "",
      category: "sop",
      owner: user!.id,
      visibility: "private", // starts private; filing never changes access
      ...(scope && canCreateHere ? { client: scopeClient || null, folder: selectedFolder?.id || null } : {}),
    });

  const createDoc = async () => {
    if (!user || !canCreateHere) return;
    setCreating(true);
    setError("");
    try {
      const created = await blankDoc("Untitled document");
      navigate(`/docs/${created.id}?edit=1`);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not create the document."));
      setCreating(false);
    }
  };

  /**
   * Import lands as a new doc. The record is created first because embedded
   * pictures upload into its own `images` field — they need somewhere to go
   * before the HTML that references them can be saved.
   */
  const runImport = async (file: File) => {
    if (!user || !canCreateHere) return;
    setImporting(true);
    setError("");
    let docId = "";
    try {
      const created = await blankDoc(`Importing ${file.name}…`);
      docId = created.id;

      const sink: ImageSink = async (blob, filename) => {
        const form = new FormData();
        form.append("images+", new File([blob], filename, { type: blob.type }));
        const up = await pb.collection("docs").update<DocRecord>(docId, form);
        return pb.files.getURL(up, up.images[up.images.length - 1]);
      };

      const { title, html, warnings } = await importDocFile(file, sink);
      await pb.collection("docs").update(docId, { title, content: html });
      navigate(`/docs/${docId}`, { state: { importWarnings: warnings } });
    } catch (err) {
      // don't strand a half-built "Importing…" record in the library
      if (docId) await pb.collection("docs").delete(docId).catch(() => {});
      setError(err instanceof Error ? err.message : pbErrorMessage(err, "Could not import that file."));
      setImporting(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Docs</h1>
          <p className="mt-1 text-sm text-neutral-500">
            SOPs, brand guidelines, client notes and how we do things.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fileInput.current?.click()}
            disabled={importing || !canCreateHere}
            title="Bring in a Markdown or Word file"
            className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-60"
          >
            <Upload className="size-4" /> {importing ? "Importing…" : "Import"}
          </button>
          <button
            onClick={createDoc}
            disabled={creating || !canCreateHere}
            className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
          >
            <Plus className="size-4" /> {creating ? "Creating…" : "New doc"}
          </button>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept={IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) runImport(f);
          e.target.value = ""; // same file twice in a row should still fire
        }}
      />

      {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <section aria-label="Browse documents by client and folder" className="mt-4 space-y-3 rounded-xl border border-neutral-200 bg-surface p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0 text-sm font-medium">Client workspace
            <select className="mt-1 block w-full rounded-md border border-neutral-300 bg-surface px-3 py-2 text-base" value={scope} disabled={folderBusy} onChange={(event) => selectFiling(event.currentTarget.value)}>
              <option value="">All docs</option>
              <option value={WORKSPACE_DOCS}>Workspace (no client)</option>
              {scope && !scopeAllowed && <option value={scope}>Selected client</option>}
              {clients.map((client) => <option key={client.id} value={client.id}>{client.brand_name}{client.archived_at ? " (archived)" : ""}</option>)}
            </select>
          </label>
          {scope && <label className="min-w-0 text-sm font-medium">Folder
            <select className="mt-1 block w-full rounded-md border border-neutral-300 bg-surface px-3 py-2 text-base" value={folder} disabled={folderBusy} onChange={(event) => selectFiling(scope, event.currentTarget.value)}>
              <option value="">All folders</option><option value={UNFILED_DOCS}>Unfiled</option>
              {folder && folder !== UNFILED_DOCS && !selectedFolder && <option value={folder}>Selected folder</option>}
              {scopeFolders.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>}
        </div>
        {filingError && <p role="alert" className="text-sm">{filingError} <button type="button" onClick={() => void loadFiling()} className="underline">Retry</button></p>}
        {canManageFolders && <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" disabled={folderBusy} onClick={() => { setFolderName(""); setFolderError(""); setFolderNotice(""); setFolderEdit("new"); }} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 font-medium"><Folder className="size-4" aria-hidden="true" /> New folder</button>
          {selectedFolder && <button type="button" disabled={folderBusy} onClick={() => { setFolderName(selectedFolder.name); setFolderError(""); setFolderNotice(""); setFolderEdit("rename"); }} className="rounded-md border border-neutral-300 px-3 py-1.5 font-medium">Rename folder</button>}
        </div>}
        {folderEdit && canManageFolders && <form className="flex flex-wrap items-end gap-2" onSubmit={saveFolder}>
          <label className="min-w-0 flex-1 basis-40 text-sm font-medium">Folder name
            <input className="mt-1 block w-full rounded-md border border-neutral-300 bg-surface px-3 py-2 text-base" value={folderName} onChange={(event) => setFolderName(event.currentTarget.value)} maxLength={80} required disabled={folderBusy} />
          </label>
          <button type="submit" className="rounded-md bg-brand-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!folderName.trim() || folderBusy}>{folderBusy ? "Saving…" : folderEdit === "new" ? "Create folder" : "Save name"}</button>
          <button type="button" onClick={() => { setFolderEdit(null); setFolderError(""); }} disabled={folderBusy} className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium">Cancel</button>
        </form>}
        {folderError && <p role="alert" className="text-sm text-danger">{folderError}</p>}
        {folderNotice && <p role="status" className="text-sm text-success">{folderNotice}</p>}
      </section>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search docs" placeholder="Search docs…"
            className="w-56 rounded-md border border-neutral-300 py-1.5 pl-8 pr-3 text-sm outline-none focus:border-brand-500"
          />
        </div>
        <select
          aria-label="Category"
          value={cat}
          onChange={(e) => setCat(e.target.value as "" | DocCategory)}
          className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500"
        >
          <option value="">All categories</option>
          {(Object.keys(DOC_CATEGORY_LABELS) as DocCategory[]).map((c) => (
            <option key={c} value={c}>
              {DOC_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <span className="text-xs text-neutral-400">
          {filtered.length} doc{filtered.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="mt-5 gap-6 lg:flex">
        {/* folders live in a rail on desktop, a scrolling strip on mobile */}
        <aside className="mb-4 shrink-0 lg:mb-0 lg:w-52">
          <details open={tag ? true : undefined}>
            <summary className="cursor-pointer text-sm font-medium">Filter by tag</summary>
            <DocFolderRail docs={scopeDocs} selected={tag} onSelect={setTag} />
          </details>
        </aside>

        <div className="min-w-0 flex-1">
      {loading ? (
        <p className="mt-8 text-center text-sm text-neutral-400">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-10 text-center text-sm text-neutral-400">
          {docs.length === 0
            ? "No docs yet — write the first SOP or brand guideline."
            : "Nothing here yet."}
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(({ key, title, items }) => (
            <div key={key}>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {title} ({items.length})
              </h2>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((d) => (
                  <Link
                    key={d.id}
                    to={`/docs/${d.id}`}
                    className="rounded-xl border border-neutral-200 bg-surface p-4 transition-colors hover:border-brand-300"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <FileText className="size-4 shrink-0 text-neutral-400" />
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${CATEGORY_STYLE[d.category]}`}>
                        {DOC_CATEGORY_LABELS[d.category]}
                      </span>
                    </div>
                    <h3 className="mt-2 line-clamp-2 font-medium">{d.title}</h3>
                    {d.summary && <p className="mt-1 line-clamp-2 text-xs text-neutral-500">{d.summary}</p>}
                    {d.expand?.client && (
                      <p className="mt-1 truncate text-xs text-brand-700">{d.expand.client.brand_name}</p>
                    )}
                    {d.expand?.folder && <p className="mt-1 truncate text-xs text-neutral-600">Folder: {d.expand.folder.name}</p>}
                    {(d.tags?.length ?? 0) > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {d.tags.slice(0, 3).map((t) => (
                          <span key={t} className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-1.5 text-[11px] text-neutral-400">
                      <VisibilityIcon doc={d} />
                      <span className="truncate">{shareSummary(d)}</span>
                      <span className="ml-auto shrink-0">
                        {formatDistanceToNow(new Date(d.updated), { addSuffix: true })}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
