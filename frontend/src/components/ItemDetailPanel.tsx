import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Check, ClipboardCheck, ChevronDown, ExternalLink, FileText, FolderOpen, MessageSquare, Paperclip, Trash2 } from "lucide-react";
import { setArchive } from "../lib/archive";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import { briefForEditor } from "../lib/brief";
import { allowedMoves, stageAction, STAGE_CHIP, STAGE_GUIDE } from "../lib/stages";
import { countInCycle, reslotDate } from "../lib/cycles";
import { dateToPb, fmtDay } from "../lib/dates";
import RichTextEditor from "./RichTextEditor";
import CommentsThread from "./CommentsThread";
import DriveAssets from "./DriveAssets";
import PostMaterials from "./PostMaterials";
import {
  STAGE_LABELS,
  type ContentItemRecord,
  type CycleRecord,
  type Platform,
  type Priority,
  type Stage,
  type UserRecord,
} from "../lib/types";

const PLATFORMS: Platform[] = ["instagram", "facebook", "youtube", "linkedin"];

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-neutral-50 disabled:text-neutral-500";

const labelCls = "mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500";

/** "August 2026 (Aug 1 – Aug 31)", but just "Aug 11 – Sep 10" when the label
 *  is already the window — which is how rolling-30 clients label a cycle. */
function cycleWhen(c: CycleRecord): string {
  const window = `${fmtDay(c.start_date)} – ${fmtDay(c.end_date)}`;
  return c.label && c.label !== window ? `${c.label} (${window})` : window;
}

interface Props {
  itemId: string;
  backLabel: string;
  onBack: () => void;
}

const EXPAND = "post_type,assignee,client,cycle";
const sections = [
  { id: "writing", label: "Brief & copy", icon: FileText },
  { id: "materials", label: "Materials", icon: Paperclip },
  { id: "files", label: "Files", icon: FolderOpen },
  { id: "comments", label: "Comments", icon: MessageSquare },
] as const;
type Section = typeof sections[number]["id"];

/** Edit a post’s creative content and planning details together. */
export default function ItemDetailPanel({ itemId, backLabel, onBack }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [item, setItem] = useState<ContentItemRecord | null>(null);
  const archivedByClient = Boolean(item?.expand?.client?.archived_at);
  const archived = archivedByClient || Boolean(item?.archived_at);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [cycles, setCycles] = useState<CycleRecord[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [params, setParams] = useSearchParams();
  const { state: routeState } = useLocation();
  const section = sections.find(({ id }) => id === params.get("tab"))?.id ?? "writing";
  function setSection(next: Section) {
    const query = new URLSearchParams(params);
    if (next === "writing") query.delete("tab");
    else query.set("tab", next);
    setParams(query, { replace: true, preventScrollReset: true, state: routeState });
  }
  const [planExpanded, setPlanExpanded] = useState(false);

  // form state
  const [topic, setTopic] = useState("");
  const [stage, setStage] = useState<Stage>("concept");
  const [assignee, setAssignee] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [publishDate, setPublishDate] = useState("");
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [priority, setPriority] = useState<Priority | "">("");
  const [cycleId, setCycleId] = useState("");
  const [brief, setBrief] = useState("");
  const [body, setBody] = useState("");
  const [caption, setCaption] = useState("");
  const [heading, setHeading] = useState("");
  const [subheading, setSubheading] = useState("");
  const [referenceUrl, setReferenceUrl] = useState("");
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [remarks, setRemarks] = useState("");

  // Field-level locks are UI-enforced (PB rules are record-level, §8):
  // designers/editors open the brief read-only and only handle reference,
  // remarks and their stage moves.
  const canEditCopy = hasRole(user, "admin", "manager", "smm", "copywriter");
  // the brief is direction, not words — it comes from whoever planned the post
  const canEditBrief = hasRole(user, "admin", "manager", "smm");
  const canEditMeta = hasRole(user, "admin", "manager", "smm");
  // whoever actually produces the deliverable — designers and editors included,
  // since they're the ones with the finished file
  const canAddAssets = hasRole(user, "admin", "manager", "smm", "designer", "editor");
  // which cycle a post counts against is a commercial call, not a workflow one
  const canMoveCycle = hasRole(user, "admin", "manager");

  const stageOptions = useMemo(
    () => (item ? [item.stage, ...allowedMoves(user, item.stage, item.assignee === user?.id)] : []),
    [item, user],
  );

  const hydrate = useCallback((rec: ContentItemRecord) => {
    setItem(rec);
    setTopic(rec.post_concept ?? "");
    setStage(rec.stage);
    setAssignee(rec.assignee ?? "");
    setDueDate(rec.due_date?.slice(0, 10) ?? "");
    setPublishDate(rec.publish_date?.slice(0, 10) ?? "");
    setPlatforms(rec.platform ?? []);
    setPriority(rec.priority ?? "");
    setCycleId(rec.cycle ?? "");
    setBrief(briefForEditor(rec.brief_richtext ?? ""));
    setBody(rec.body_richtext ?? "");
    setCaption(rec.caption ?? "");
    setHeading(rec.heading ?? "");
    setSubheading(rec.subheading ?? "");
    setReferenceUrl(rec.reference_url ?? "");
    setRemarks(rec.remarks ?? "");
    setReferenceFile(null);
    setRemoveFile(false);
  }, []);

  useEffect(() => {
    let live = true;
    pb.collection("content_items").getOne<ContentItemRecord>(itemId, { expand: EXPAND })
      .then((rec) => { if (live) hydrate(rec); })
      .catch((err) => { if (live) setError(pbErrorMessage(err, "Could not load this post.")); });
    pb.collection("users").getFullList<UserRecord>({ filter: "active = true", sort: "full_name" })
      .then((list) => { if (live) setUsers(list); }).catch(() => {});
    return () => { live = false; };
  }, [itemId, hydrate]);

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  function goBack() {
    if (!busy && (!dirty || window.confirm("Leave this post without saving your changes?"))) onBack();
  }

  useEffect(() => {
    if (!item) return;
    pb.collection("cycles")
      .getFullList<CycleRecord>({ filter: `client = "${item.client}"`, sort: "-start_date" })
      .then(setCycles)
      .catch(() => setCycles([]));
  }, [item]);

  // What moving this post would actually do, spelled out before it's saved.
  const targetCycle = cycles.find((c) => c.id === cycleId);
  const moving = canMoveCycle && !!item && cycleId !== (item.cycle ?? "");
  const [targetCount, setTargetCount] = useState<number | null>(null);
  useEffect(() => {
    if (!moving || !cycleId) return setTargetCount(null);
    let live = true;
    countInCycle(cycleId).then((n) => live && setTargetCount(n));
    return () => {
      live = false;
    };
  }, [moving, cycleId]);

  const reslot = moving && targetCycle ? reslotDate(publishDate, targetCycle) : null;
  const willBeExtra =
    !!targetCycle && targetCount !== null && targetCycle.quota_total > 0 && targetCount + 1 > targetCycle.quota_total;

  const markDirty = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const togglePlatform = (p: Platform) => {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
    setDirty(true);
  };

  const save = async () => {
    if (!item || busy || !dirty || archived) return;
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      const payload: Record<string, unknown> = { stage, remarks: remarks.trim() };
      if (canEditCopy) {
        Object.assign(payload, {
          post_concept: topic.trim(),
          heading: heading.trim(),
          subheading: subheading.trim(),
          body_richtext: body,
          caption,
        });
      }
      if (canEditBrief) payload.brief_richtext = brief;
      if (canEditMeta) {
        Object.assign(payload, {
          assignee: assignee || null,
          due_date: dueDate ? `${dueDate} 00:00:00.000Z` : null,
          publish_date: publishDate ? `${publishDate} 00:00:00.000Z` : null,
          platform: platforms,
          priority: priority || null,
        });
      }

      // Carrying a post to another cycle: the quota flag and the publish date
      // follow it, so a July slot pulled into August doesn't sit on a July
      // calendar square reading as overdue forever.
      if (moving) {
        if (!cycleId) {
          payload.cycle = null;
          payload.is_extra = false;
        } else if (targetCycle) {
          const existing = await countInCycle(targetCycle.id);
          payload.cycle = targetCycle.id;
          payload.is_extra = targetCycle.quota_total > 0 && existing + 1 > targetCycle.quota_total;
          const when = reslotDate(publishDate, targetCycle);
          if (when) payload.publish_date = dateToPb(when);
        }
      }

      payload.reference_url = referenceUrl.trim();
      if (referenceFile) payload.reference_file = referenceFile;
      else if (removeFile) payload.reference_file = null;

      const updated = await pb.collection("content_items").update<ContentItemRecord>(item.id, payload, { expand: EXPAND });
      hydrate(updated);
      setDirty(false);
      setSaved(true);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save."));
    } finally {
      setBusy(false);
    }
  };

  const canManageArchive = hasRole(user, "admin", "manager");
  async function togglePostArchive() {
    if (!item || busy || !canManageArchive || archivedByClient) return;
    if (!item.archived_at && !window.confirm(dirty
      ? "Archive this post without saving your edits? Its last saved version, files and reviews are kept."
      : "Archive this post? It leaves active Content, but its history, files and reviews are kept.")) return;
    setBusy(true);
    setError("");
    try {
      const result = await setArchive("posts", item.id, !item.archived_at);
      hydrate({ ...item, archived_at: result.archived_at });
      setDirty(false);
      setSaved(false);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not change the post archive."));
    } finally { setBusy(false); }
  }

  if (!item) {
    return (
      <div className="mx-auto max-w-7xl space-y-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-brand-700"><ArrowLeft className="size-4" /> {backLabel}</button>
        <p role={error ? "alert" : "status"} className="rounded-xl border border-neutral-200 bg-surface p-6 text-sm text-neutral-600">{error || "Loading post…"}</p>
      </div>
    );
  }

  /* ----------------------------------------------------------------- plan */
  const plan = (
    <div className="space-y-3">
      <div>
        <label htmlFor="post-plan-stage" className={labelCls}>Stage</label>
        <select id="post-plan-stage" value={stage} onChange={(e) => markDirty(setStage)(e.target.value as Stage)} className={inputCls}>
          {stageOptions.map((s) => (
            <option key={s} value={s}>
              {s === item?.stage ? STAGE_LABELS[s] : `${stageAction(item?.stage ?? stage, s)} · ${STAGE_LABELS[s]}`}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-neutral-500">{STAGE_GUIDE[stage]}</p>
      </div>
      <div>
        <label htmlFor="post-plan-assignee" className={labelCls}>Assignee</label>
        <select id="post-plan-assignee" value={assignee} onChange={(e) => markDirty(setAssignee)(e.target.value)} disabled={!canEditMeta} className={inputCls}>
          <option value="">— unassigned —</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-1 gap-2 min-[385px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <div>
          <label htmlFor="post-plan-due" className={labelCls}>Due</label>
          <input id="post-plan-due" type="date" value={dueDate} onChange={(e) => markDirty(setDueDate)(e.target.value)} disabled={!canEditMeta} className={inputCls} />
        </div>
        <div>
          <label htmlFor="post-plan-publish" className={labelCls}>Publish</label>
          <input id="post-plan-publish" type="date" value={publishDate} onChange={(e) => markDirty(setPublishDate)(e.target.value)} disabled={!canEditMeta} className={inputCls} />
        </div>
      </div>
      <div>
        <label htmlFor="post-plan-priority" className={labelCls}>Priority</label>
        <select id="post-plan-priority" value={priority} onChange={(e) => markDirty(setPriority)(e.target.value as Priority | "")} disabled={!canEditMeta} className={inputCls}>
          <option value="">— none —</option>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
        </select>
      </div>
      <div>
        <span className={labelCls}>Platforms</span>
        <div className="flex flex-wrap gap-1">
          {PLATFORMS.map((p) => (
            <button
              key={p}
              type="button"
              disabled={!canEditMeta}
              onClick={() => togglePlatform(p)}
              className={`rounded-full border px-2 py-0.5 text-xs font-medium capitalize disabled:opacity-60 ${
                platforms.includes(p)
                  ? "border-brand-300 bg-brand-50 text-brand-800"
                  : "border-neutral-200 text-neutral-500"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {!canMoveCycle || cycles.length === 0 ? (
        <dl className="border-t border-neutral-200 pt-3 text-sm">
          <dt className={labelCls}>Cycle</dt>
          <dd className="break-words">{item.expand?.cycle?.label || "Ad hoc"}</dd>
        </dl>
      ) : (
        <div className="border-t border-neutral-200 pt-3">
          <label htmlFor="post-plan-cycle" className={labelCls}>Cycle</label>
          <select id="post-plan-cycle" value={cycleId} onChange={(e) => markDirty(setCycleId)(e.target.value)} className={inputCls}>
            <option value="">— ad-hoc (no cycle) —</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} ({c.status})
              </option>
            ))}
          </select>
          {moving && (
            <p className="mt-1.5 text-xs text-neutral-500">
              {!cycleId ? (
                "Becomes ad-hoc — it won't count towards any cycle's quota."
              ) : (
                <>
                  Moves into {cycleWhen(targetCycle!)}.
                  {reslot && <> Publish date becomes {fmtDay(reslot)}.</>}
                  {willBeExtra && (
                    <span className="font-medium text-red-700">
                      {" "}
                      Past the quota of {targetCycle!.quota_total} — it'll be flagged EXTRA.
                    </span>
                  )}
                </>
              )}
            </p>
          )}
        </div>
      )}

      <div className="border-t border-neutral-200 pt-3">
        <label htmlFor="post-plan-reference" className={labelCls}>Reference</label>
        <div className="flex items-center gap-2">
          <input id="post-plan-reference" value={referenceUrl} onChange={(e) => markDirty(setReferenceUrl)(e.target.value)} placeholder="Drive / Canva / IG link" className={inputCls} />
          {referenceUrl && (
            <a href={referenceUrl} target="_blank" rel="noreferrer" className="rounded-md p-2 text-neutral-400 hover:bg-neutral-100 hover:text-brand-700">
              <ExternalLink className="size-4" />
            </a>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2 text-sm">
          <Paperclip className="size-4 shrink-0 text-neutral-400" />
          {item.reference_file && !removeFile && !referenceFile ? (
            <>
              <a
                href={pb.files.getURL(item, item.reference_file)}
                target="_blank"
                rel="noreferrer"
                className="truncate text-xs text-brand-700 hover:underline"
              >
                {item.reference_file}
              </a>
              <button
                type="button"
                onClick={() => {
                  setRemoveFile(true);
                  setDirty(true);
                }}
                className="shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-danger"
                title="Remove file"
              >
                <Trash2 className="size-3.5" />
              </button>
            </>
          ) : (
            <input
              type="file"
              aria-label="Reference file"
              onChange={(e) => {
                setReferenceFile(e.target.files?.[0] ?? null);
                setDirty(true);
              }}
              className="min-w-0 text-xs text-neutral-500 file:mr-2 file:rounded-md file:border-0 file:bg-neutral-100 file:px-2.5 file:py-1.5 file:text-xs file:font-medium hover:file:bg-neutral-200"
            />
          )}
        </div>
      </div>

      <div>
        <label htmlFor="post-plan-remarks" className={labelCls}>Remarks</label>
        <textarea id="post-plan-remarks" value={remarks} onChange={(e) => markDirty(setRemarks)(e.target.value)} placeholder="Anything the next person needs to know" rows={3} className={inputCls} />
      </div>
    </div>
  );

  /* ---------------------------------------------------------------- words */
  const words = (
    <div className="space-y-5">
      <div>
        <label className={labelCls}>Topic</label>
        <input
          value={topic}
          onChange={(e) => markDirty(setTopic)(e.target.value)}
          disabled={!canEditCopy}
          placeholder="One line — this is what the card says"
          className={`${inputCls} text-base font-medium`}
        />
      </div>

      <div>
        <label className={labelCls}>
          Brief {!canEditBrief && <span className="font-normal normal-case">(read-only for your role)</span>}
        </label>
        <p className="mb-1.5 text-xs text-neutral-500">Add the direction, audience, or references the team needs. No format is required.</p>
        <RichTextEditor content={brief} editable={canEditBrief && !busy && !archived} label="Post brief" onChange={markDirty(setBrief)} />
      </div>

      <div>
        <label className={labelCls}>
          Copy {!canEditCopy && <span className="font-normal normal-case">(read-only for your role)</span>}
        </label>
        <p className="mb-1.5 text-xs text-neutral-500">What we're actually saying. Write it however the post needs.</p>
        <RichTextEditor content={body} editable={canEditCopy && !busy && !archived} label="Post copy" onChange={markDirty(setBody)} />
      </div>

      <div>
        <label className={labelCls}>Caption</label>
        <p className="mb-1.5 text-xs text-neutral-500">Published as written — the client sees this one.</p>
        <textarea value={caption} onChange={(e) => markDirty(setCaption)(e.target.value)} disabled={!canEditCopy} rows={4} className={inputCls} />
      </div>

      {/* the words that go ON the artwork — the designer's fields, out of the
          way of the writing but not gone */}
      <details className="rounded-lg border border-neutral-200 px-3 py-2" open={!!heading || !!subheading}>
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-neutral-500">
          On-asset text
        </summary>
        <div className="mt-2 space-y-2 pb-1">
          <input value={heading} onChange={(e) => markDirty(setHeading)(e.target.value)} disabled={!canEditCopy} placeholder="Heading on the design" className={inputCls} />
          <input value={subheading} onChange={(e) => markDirty(setSubheading)(e.target.value)} disabled={!canEditCopy} placeholder="Subheading" className={inputCls} />
        </div>
      </details>

    </div>
  );

  const title = item.post_concept?.trim() || item.heading?.trim() || item.expand?.post_type?.name || "Untitled post";
  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-3">
      <button type="button" onClick={goBack} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-neutral-600 hover:text-brand-700">
        <ArrowLeft className="size-4" /> {backLabel}
      </button>

      <header className="overflow-hidden rounded-2xl border border-neutral-200 bg-surface">
        <div className="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-6">
          <div className="min-w-0 flex-1 basis-56">
            <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-neutral-600">
              <span>{item.expand?.client?.brand_name || "Content"}</span><span aria-hidden="true">/</span>
              <span>{item.expand?.post_type?.name || "Post"}</span>
            </p>
            <h1 className="mt-1.5 break-words font-display text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STAGE_CHIP[item.stage]}`}>{STAGE_LABELS[item.stage]}</span>
              {archived && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">{archivedByClient ? "Archived with client" : "Archived"}</span>}
              {item.is_extra && <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">Extra post</span>}
            </div>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {canEditMeta && <button type="button" disabled={busy} onClick={() => { if (!dirty || window.confirm("Open client review without saving your changes? The review uses the last saved caption.")) navigate("/content/" + encodeURIComponent(itemId) + "/review"); }} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-surface px-3 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50"><ClipboardCheck aria-hidden="true" className="size-4" /> Client review</button>}
            <span role="status" className="inline-flex items-center gap-1 text-xs text-neutral-600">
              {dirty ? "Unsaved changes" : saved ? <><Check className="size-3.5 text-success" /> Saved</> : ""}
            </span>
            <button type="button" onClick={save} hidden={archived} disabled={busy || !dirty || archived} className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold whitespace-nowrap text-white hover:bg-brand-600 disabled:opacity-50">
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
        <nav aria-label="Post workspace" className="grid grid-cols-3 gap-1 border-t border-neutral-200 px-2 py-2 sm:flex sm:flex-wrap sm:px-5">
          {sections.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} aria-pressed={section === id} onClick={() => setSection(id)}
              className={`inline-flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-center text-[10px] font-medium sm:flex-row sm:gap-1.5 sm:px-2.5 sm:py-2 sm:text-sm ${section === id ? "bg-brand-50 text-brand-700" : "text-neutral-600 hover:bg-neutral-50"}`}>
              <Icon aria-hidden="true" className="size-4" /> {label}
            </button>
          ))}
        </nav>
      </header>

      {archived && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{archivedByClient ? "This post is archived with its client. Restore the client before editing it." : "This post is outside active Content. Restore it to continue editing."}</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-danger">{error}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
        <section aria-label={sections.find((tab) => tab.id === section)?.label} className="order-2 min-w-0 lg:order-1 rounded-2xl border border-neutral-200 bg-surface p-4 sm:p-6">
          <h2 className="mb-4 font-display text-lg font-semibold">{sections.find((tab) => tab.id === section)?.label}</h2>
          {section === "writing" && <fieldset disabled={busy || archived} className="min-w-0">{words}</fieldset>}
          {section === "materials" && <PostMaterials postId={itemId} canAdd={canAddAssets && !archived} manager={hasRole(user, "admin", "manager")} userId={user?.id} />}
          {section === "files" && <DriveAssets parent={{ content_item: itemId }} canUpload={canAddAssets && !archived} readOnly={archived} carousel={item.expand?.post_type?.name?.trim().toLowerCase() === "carousel"} />}
          {section === "comments" && <CommentsThread parentField="content_item" parentId={itemId} readOnly={archived} />}
        </section>

        <aside aria-label="Post overview" className="order-1 min-w-0 rounded-2xl border border-neutral-200 bg-surface lg:order-2">
          <div className="hidden border-b border-neutral-200 px-4 py-3.5 lg:block">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><CalendarDays aria-hidden="true" className="size-4 text-neutral-500" /> Post overview</h2>
          </div>
          <h2 className="lg:hidden">
            <button type="button" onClick={() => setPlanExpanded(!planExpanded)} aria-expanded={planExpanded} aria-controls="post-plan-fields" className="flex w-full items-center gap-2 rounded-2xl p-4 text-left text-sm font-semibold">
              <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-neutral-500" /> Post overview
              <span className="ml-auto text-xs font-medium text-neutral-500">Plan</span>
              <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-neutral-500 transition-transform ${planExpanded ? "rotate-180" : ""}`} />
            </button>
          </h2>
          <div id="post-plan-fields" className={planExpanded ? "block border-t border-neutral-200 p-4 lg:border-0" : "hidden p-4 lg:block"}>
            <fieldset disabled={busy} className="min-w-0">{plan}</fieldset>
            {canManageArchive && !archivedByClient && (
              <div className="mt-4 border-t border-neutral-200 pt-3">
                <button type="button" onClick={() => void togglePostArchive()} disabled={busy} className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50">
                  {item.archived_at ? "Restore post" : "Archive post"}
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

