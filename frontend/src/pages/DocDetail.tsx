import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileText,
  FileUp,
  Globe,
  Pencil,
  Printer,
  Trash2,
  X,
} from "lucide-react";
import { format } from "date-fns";
import MoveDocument from "../components/MoveDocument";
import { DOC_EXPAND, filingPath, UNFILED_DOCS } from "../lib/docFiling";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import DocEditor from "../components/DocEditor";
import { DocPrintFooter, DocPrintHeader } from "../components/DocPrintChrome";
import { docToMarkdown, downloadText, slugify } from "../lib/docExport";
import { importDocFile } from "../lib/docImport";
import { VisibilityIcon, shareSummary } from "./Docs";
import {
  DOC_CATEGORY_LABELS,
  DOC_VISIBILITY_LABELS,
  type DocCategory,
  type DocRecord,
  type DocVisibility,
  type UserRecord,
} from "../lib/types";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

export default function DocDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const shoot=searchParams.get("fromShoot")||"", shootClient=searchParams.get("shootClient")||"";
  const canReturnToShoot=/^[a-z0-9]{15}$/.test(shoot)&&/^[a-z0-9]{15}$/.test(shootClient);
  // anything the importer had to simplify, handed over on the way in
  const [importNotes, setImportNotes] = useState<string[]>(
    (location.state as { importWarnings?: string[] } | null)?.importWarnings ?? [],
  );

  const [doc, setDoc] = useState<DocRecord | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(searchParams.get("edit") === "1");
  const [shareOpen, setShareOpen] = useState(false);
  const [people, setPeople] = useState<UserRecord[]>([]);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveNotice, setMoveNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [deleteArmed, setDeleteArmed] = useState(false);

  // draft
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<DocCategory>("sop");
  const [visibility, setVisibility] = useState<DocVisibility>("private");
  const [published, setPublished] = useState(false);
  const [shared, setShared] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [allTags, setAllTags] = useState<string[]>([]);

  const draft = useRef({ title, summary, content, category, visibility, published, shared, tags });
  draft.current = { title, summary, content, category, visibility, published, shared, tags };
  const saveTimer = useRef<number>();

  const hydrate = (d: DocRecord) => {
    setTitle(d.title);
    setSummary(d.summary ?? "");
    setContent(d.content ?? "");
    setCategory(d.category);
    setVisibility(d.visibility);
    setPublished(!!d.published);
    setShared(d.shared_with ?? []);
    setTags(d.tags ?? []);
  };

  useEffect(() => {
    if (!id) return;
    pb.collection("docs")
      .getOne<DocRecord>(id, { expand: DOC_EXPAND })
      .then((d) => {
        setDoc(d);
        hydrate(d);
      })
      .catch(() => setNotFound(true));
  }, [id]);

  useEffect(() => {
    if (!editing && !shareOpen) return;
    pb.collection("users").getFullList<UserRecord>({ filter: "active = true", sort: "full_name" }).then(setPeople);
    // suggest folders that already exist, so people reuse them instead of
    // inventing "Clients" and "clients" side by side
    pb.collection("docs")
      .getFullList<DocRecord>({ fields: "tags" })
      .then((all) => setAllTags([...new Set(all.flatMap((d) => d.tags ?? []))].sort()))
      .catch(() => setAllTags([]));
  }, [editing, shareOpen]);

  const canEdit = !!doc && (doc.owner === user?.id || hasRole(user, "admin", "manager"));
  const canDelete = !!doc && (doc.owner === user?.id || hasRole(user, "admin"));

  const save = useCallback(async () => {
    if (!id) return;
    const d = draft.current;
    setSaveState("saving");
    try {
      const updated = await pb.collection("docs").update<DocRecord>(
        id,
        {
          title: d.title.trim() || "Untitled document",
          summary: d.summary.trim(),
          content: d.content,
          category: d.category,
          visibility: d.visibility,
          published: d.published,
          shared_with: d.shared,
          tags: d.tags,
        },
        { expand: DOC_EXPAND },
      );
      setDoc(updated);
      setSaveState("saved");
      setError("");
    } catch (err) {
      setSaveState("error");
      setError(pbErrorMessage(err, "Could not save."));
    }
  }, [id]);

  /** Google-Docs-style autosave: a beat after you stop typing. */
  const touch = useCallback(() => {
    setSaveState("dirty");
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(save, 1200);
  }, [save]);

  // never leave a keystroke behind when the editor closes or the page unmounts
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  const closeEditor = async () => {
    window.clearTimeout(saveTimer.current);
    if (saveState === "dirty" || saveState === "saving") await save();
    setEditing(false);
    setSearchParams((p) => { p.delete("edit"); return p; }, { replace: true });
  };

  /** Uploads into the doc's own `images` field and returns the served URL. */
  const uploadImage = async (file: File): Promise<string> => {
    if (!id) return "";
    const form = new FormData();
    form.append("images+", file); // append, don't replace what's already there
    const updated = await pb.collection("docs").update<DocRecord>(id, form);
    const filename = updated.images[updated.images.length - 1];
    return pb.files.getURL(updated, filename);
  };

  /** Insert-a-file from the editor: pictures land in this doc's own uploads. */
  const importIntoDoc = async (file: File): Promise<string> => {
    const { html, warnings } = await importDocFile(file, async (blob, filename) =>
      uploadImage(new File([blob], filename, { type: blob.type })),
    );
    setImportNotes(warnings);
    return html;
  };

  const remove = async () => {
    if (!doc) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      window.setTimeout(() => setDeleteArmed(false), 4000);
      return;
    }
    try {
      await pb.collection("docs").delete(doc.id);
      navigate("/docs");
    } catch (err) {
      setError(pbErrorMessage(err, "Could not delete."));
    }
  };

  const publicUrl = doc ? `${window.location.origin}/d/${doc.id}` : "";
  const copyLink = async () => {
    await navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  if (notFound)
    return (
      <div className="text-sm text-neutral-500">
        This document doesn't exist or isn't shared with you.{" "}
        <Link to={canReturnToShoot?"/production?"+new URLSearchParams({client:shootClient,shoot,step:"2"}):"/docs"} className="text-brand-700 hover:underline">
          {canReturnToShoot?"Back to shoot":"Back to Docs"}
        </Link>
      </div>
    );
  if (!doc) return <div className="text-sm text-neutral-400">Loading…</div>;

  const savedLabel: Record<SaveState, string> = {
    idle: "",
    dirty: "Unsaved changes",
    saving: "Saving…",
    saved: "All changes saved",
    error: "Save failed",
  };

  // what the reader (and the PDF) is currently looking at — the draft while
  // editing, the saved record otherwise
  const shown = editing
    ? { title, summary, category, published, client: doc.expand?.client?.brand_name }
    : {
        title: doc.title,
        summary: doc.summary,
        category: doc.category,
        published: doc.published,
        client: doc.expand?.client?.brand_name,
      };

  return (
    <div>
      {/* ------------------------------------------------------------- bar */}
      <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link to={!doc.client || doc.expand?.client ? filingPath(doc.client, doc.expand?.folder?.id || "") : "/docs"} className="flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
          <ArrowLeft className="size-4" /> Docs
        </Link>

        <button
          onClick={() => canEdit && setShareOpen(true)}
          disabled={!canEdit || moveOpen}
          className="flex items-center gap-1.5 rounded-full border border-neutral-300 px-2.5 py-1 text-xs text-neutral-600 enabled:hover:bg-neutral-100 disabled:cursor-default"
        >
          <VisibilityIcon doc={doc} />
          {shareSummary(doc)}
        </button>

        {doc.published && (
          <button
            onClick={copyLink}
            className="flex items-center gap-1 rounded-full border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100"
          >
            {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy link"}
          </button>
        )}

        {canEdit && !editing && !shareOpen && <button type="button" aria-expanded={moveOpen} onClick={() => { setMoveNotice(""); setMoveOpen((open) => !open); }} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100">Move</button>}
        {editing && <span className="text-xs text-neutral-400">{savedLabel[saveState]}</span>}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            onClick={() => downloadText(`${slugify(doc.title)}.md`, docToMarkdown(doc, doc.expand?.owner?.full_name))}
            className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
          >
            <Download className="size-4" /> .md
          </button>
          <button
            onClick={() => window.print()}
            title="Opens your browser's print dialog — choose 'Save as PDF'"
            className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
          >
            <Printer className="size-4" /> PDF
          </button>
          {canEdit &&
            (editing ? (
              <button
                onClick={closeEditor}
                className="rounded-md bg-brand-500 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-brand-600"
              >
                Done
              </button>
            ) : (
              <button
                onClick={() => { setMoveOpen(false); setEditing(true); }}
                className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-brand-600"
              >
                <Pencil className="size-4" /> Edit
              </button>
            ))}
        </div>
      </div>

      {moveOpen && canEdit && <MoveDocument doc={doc} onCancel={() => setMoveOpen(false)} onDone={(updated) => {
        setDoc(updated); setMoveOpen(false); setMoveNotice("Document moved.");
      }} />}
      {moveNotice && <p role="status" className="no-print mt-3 text-sm text-success">{moveNotice}</p>}

      {error && <p className="no-print mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {importNotes.length > 0 && (
        <div className="no-print mt-3 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <FileUp className="mt-0.5 size-4 shrink-0" />
          <span className="flex-1">Imported. {importNotes.join(" ")}</span>
          <button onClick={() => setImportNotes([])} className="shrink-0 rounded p-0.5 hover:bg-amber-100">
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* ------------------------------------------------------------ title */}
      <div className="no-print mt-3">
        {editing ? (
          <>
            <input
              value={title}
              onChange={(e) => { setTitle(e.target.value); touch(); }}
              placeholder="Document title"
              className="w-full border-0 bg-transparent p-0 font-display text-2xl font-semibold outline-none placeholder:text-neutral-300"
            />
            <input
              value={summary}
              onChange={(e) => { setSummary(e.target.value); touch(); }}
              placeholder="Add a one-line summary…"
              className="mt-1 w-full border-0 bg-transparent p-0 text-sm text-neutral-500 outline-none placeholder:text-neutral-300"
            />
          </>
        ) : (
          <>
            <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-medium text-neutral-600">
                {DOC_CATEGORY_LABELS[doc.category]}
              </span>
              {doc.expand?.client && (
                <Link to={`/clients/${doc.client}`} className="text-brand-700 hover:underline">
                  {doc.expand.client.brand_name}
                </Link>
              )}
              {(!doc.client || doc.expand?.client) && <Link to={filingPath(doc.client, doc.folder || UNFILED_DOCS)} className="text-brand-700 hover:underline">{doc.expand?.folder?.name || (doc.folder ? "Folder" : "Unfiled")}</Link>}
              <span className="text-neutral-400">
                {doc.expand?.owner?.full_name ? `${doc.expand.owner.full_name} · ` : ""}
                Updated {format(new Date(doc.updated), "d MMM yyyy")}
              </span>
            </div>
            <h1 className="font-display text-2xl font-semibold">{doc.title}</h1>
            {doc.summary && <p className="mt-1 text-sm text-neutral-500">{doc.summary}</p>}
          </>
        )}
      </div>

      {/* Letterhead lives outside the mode switch so Ctrl+P works identically
          whether you're reading or halfway through a sentence. */}
      <DocPrintHeader
        title={shown.title}
        summary={shown.summary}
        category={shown.category}
        client={shown.client}
        author={doc.expand?.owner?.full_name}
        updated={doc.updated}
      />

      {/* ------------------------------------------------------------- page */}
      {editing ? (
        <div className="mt-3">
          <DocEditor
            content={content}
            onUploadImage={uploadImage}
            onImportFile={importIntoDoc}
            onChange={(html) => { setContent(html); touch(); }}
          />
        </div>
      ) : (
        <div className="doc-canvas mt-4">
          <article className="doc-page print-area">
            {doc.content ? (
              <div className="doc-body" dangerouslySetInnerHTML={{ __html: doc.content }} />
            ) : (
              <p className="flex items-center gap-2 py-6 text-sm text-neutral-400">
                <FileText className="size-4" /> This document is empty{canEdit ? " — hit Edit to start writing." : "."}
              </p>
            )}
          </article>
        </div>
      )}

      {/* after the body, so it prints at the foot of the last page */}
      <DocPrintFooter title={shown.title} published={shown.published} />

      {/* ------------------------------------------------------------ share */}
      {shareOpen && (
        <>
          <div className="no-print fixed inset-0 z-40 bg-black/30" onClick={() => setShareOpen(false)} />
          <div className="no-print fixed inset-x-4 top-16 z-50 mx-auto max-w-lg rounded-xl border border-neutral-200 bg-surface p-5 shadow-2xl sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Share this document</h2>
              <button onClick={() => setShareOpen(false)} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 max-h-[65vh] space-y-5 overflow-y-auto pr-1">
              {/* 1 — base audience */}
              <div>
                <label className="mb-1 block text-sm font-medium">Who can see this</label>
                <select
                  value={visibility}
                  onChange={(e) => { setVisibility(e.target.value as DocVisibility); touch(); }}
                  className={inputCls}
                >
                  {(Object.keys(DOC_VISIBILITY_LABELS) as DocVisibility[]).map((v) => (
                    <option key={v} value={v}>
                      {DOC_VISIBILITY_LABELS[v]}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2 — named people, on top of the base audience */}
              <div>
                <span className="mb-1.5 block text-sm font-medium">
                  Also share with specific people
                  {shared.length > 0 && <span className="ml-1 font-normal text-neutral-400">({shared.length})</span>}
                </span>
                <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                  {people
                    .filter((p) => p.id !== doc.owner)
                    .map((p) => (
                      <label
                        key={p.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                          shared.includes(p.id)
                            ? "border-brand-300 bg-brand-50 text-brand-800"
                            : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={shared.includes(p.id)}
                          onChange={() => {
                            setShared((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]));
                            touch();
                          }}
                          className="accent-brand-500"
                        />
                        {p.full_name}
                      </label>
                    ))}
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  These people get access whatever the setting above says.
                </p>
              </div>

              {/* 3 — link sharing, on top of everything else */}
              <div className="rounded-lg border border-neutral-200 p-3">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={published}
                    onChange={(e) => { setPublished(e.target.checked); touch(); }}
                    className="mt-0.5 accent-brand-500"
                  />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      <Globe className="size-4 text-neutral-400" /> Publish to the web
                    </span>
                    <span className="mt-0.5 block text-xs text-neutral-500">
                      Anyone with the link can read it without logging in. Don't publish
                      client-confidential notes.
                    </span>
                  </span>
                </label>

                {published && (
                  <div className="mt-2.5 flex items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-2">
                    <input readOnly value={publicUrl} className="min-w-0 flex-1 bg-transparent text-xs text-neutral-600 outline-none" />
                    <button onClick={copyLink} className="shrink-0 text-xs font-semibold text-brand-700 hover:underline">
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                )}
              </div>

              {/* filing */}
              <div>
                <label className="mb-1 block text-sm font-medium">Tags</label>
                <div className="flex flex-wrap gap-1.5 rounded-md border border-neutral-300 p-2">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800"
                    >
                      {t}
                      <button
                        onClick={() => { setTags(tags.filter((x) => x !== t)); touch(); }}
                        className="text-brand-400 hover:text-brand-700"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        const t = tagDraft.trim().replace(/^\/+|\/+$/g, "");
                        if (t && !tags.includes(t)) { setTags([...tags, t]); touch(); }
                        setTagDraft("");
                      } else if (e.key === "Backspace" && !tagDraft && tags.length) {
                        setTags(tags.slice(0, -1));
                        touch();
                      }
                    }}
                    list="doc-folder-suggestions"
                    placeholder={tags.length ? "" : "Brand/Guidelines — Enter to add"}
                    className="min-w-40 flex-1 bg-transparent text-sm outline-none"
                  />
                  <datalist id="doc-folder-suggestions">
                    {allTags.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  Use “/” to nest tags. Use Move to change the document’s client or folder.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium">Category</label>
                  <select
                    value={category}
                    onChange={(e) => { setCategory(e.target.value as DocCategory); touch(); }}
                    className={inputCls}
                  >
                    {(Object.keys(DOC_CATEGORY_LABELS) as DocCategory[]).map((c) => (
                      <option key={c} value={c}>
                        {DOC_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>

              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-neutral-200 pt-4">
              {canDelete ? (
                <button
                  onClick={remove}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-2 text-sm font-medium ${
                    deleteArmed ? "bg-red-600 text-white hover:bg-[#a61126]" : "text-danger hover:bg-red-50"
                  }`}
                >
                  <Trash2 className="size-4" /> {deleteArmed ? "Tap to confirm" : "Delete document"}
                </button>
              ) : (
                <span />
              )}
              <button
                onClick={async () => { await save(); setShareOpen(false); }}
                className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
              >
                Done
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
