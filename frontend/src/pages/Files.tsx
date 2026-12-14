import { useEffect, useState } from "react";
import { ArrowDownToLine, FileText, FolderOpen, Search } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { driveDownloadUrl, driveStatus, humanSize } from "../lib/drive";
import { ACTIVE_POST } from "../lib/archive";
import { pb } from "../lib/pb";
import type { CycleRecord, DriveAssetRecord } from "../lib/types";

type LinkedAsset = Pick<DriveAssetRecord, "id" | "name" | "size" | "created" | "content_item" | "project_task"> & {
  expand?: {
    content_item?: { post_concept?: string; heading?: string; publish_date?: string; client?: string; cycle?: string; expand?: { client?: { brand_name: string }; cycle?: Pick<CycleRecord, "label"> } };
    project_task?: { title?: string; project?: string; expand?: { project?: { name?: string; client?: string; expand?: { client?: { brand_name: string } } } } };
  };
};

const PAGE_SIZE = 24;
const control = "w-full rounded-lg border border-neutral-300 bg-surface px-3 py-2 text-sm";
const button = "inline-flex items-center gap-2 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50";
const columns = "id,name,size,created,content_item,project_task,expand.content_item.post_concept,expand.content_item.heading,expand.content_item.client,expand.content_item.cycle,expand.content_item.publish_date,expand.content_item.expand.cycle.label,expand.content_item.expand.client.brand_name,expand.project_task.title,expand.project_task.project,expand.project_task.expand.project.name,expand.project_task.expand.project.client,expand.project_task.expand.project.expand.client.brand_name";

function placement(asset: LinkedAsset) {
  const post = asset.expand?.content_item;
  const task = asset.expand?.project_task;
  const project = task?.expand?.project;
  const content = Boolean(asset.content_item);
  const month = post?.publish_date?.slice(0, 7);
  const clientId = post?.client || project?.client || "";
  const periodKey = content ? post?.cycle ? "cycle:" + post.cycle : month ? "month:" + month : "undated" : asset.project_task ? "projects" : "unlinked";
  const period = content ? post?.cycle ? post.expand?.cycle?.label || "Content cycle" : month ? monthLabel(month) : "Unscheduled content" : asset.project_task ? "Project tasks" : "Unlinked files";
  return {
    groupKey: JSON.stringify([clientId, periodKey]),
    clientId,
    period,
    kind: content ? "Content" : asset.project_task ? "Project task" : "Unlinked",
    client: post?.expand?.client?.brand_name ?? project?.expand?.client?.brand_name,
    title: content ? post?.post_concept || post?.heading || "Content post" : task?.title || "Project task",
    path: content ? "/content/" + encodeURIComponent(asset.content_item) + "?tab=files" : task?.project ? "/projects/" + encodeURIComponent(task.project) : null,
    project: project?.name,
  };
}

function monthLabel(month: string) {
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month + "-01T00:00:00Z"));
}

export default function Files() {
  const [params, setParams] = useSearchParams();
  const query = (params.get("q") || "").slice(0, 120).trim();
  const selected = params.get("client") || "";
  const kind = params.get("source") || "";
  const period = params.get("period") || "";
  const rawMonth = params.get("month") || "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) && rawMonth >= "1900-01" && rawMonth < "9999-01" ? rawMonth : "";
  const noClient = selected === "none";
  const [cycles, setCycles] = useState<Pick<CycleRecord, "id" | "label" | "client">[]>([]);
  const [cycleError, setCycleError] = useState(false);
  const page = Math.min(100000, Math.max(1, parseInt(params.get("page") || "1", 10) || 1));
  const [clients, setClients] = useState<{ id: string; brand_name: string }[]>([]);
  const [assets, setAssets] = useState<LinkedAsset[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [pending, setPending] = useState("");
  const [pickPost, setPickPost] = useState(false);
  const [postQuery, setPostQuery] = useState("");
  const [post, setPost] = useState("");
  const [postOptions, setPostOptions] = useState<{ id: string; post_concept?: string; heading?: string; publish_date?: string }[]>([]);
  const [postHint, setPostHint] = useState("");
  const [revision, setRevision] = useState(0);
  const [storage, setStorage] = useState<"checking" | "configured" | "off" | "unavailable">("checking");

  useEffect(() => {
    let active = true;
    driveStatus().then((info) => { if (active) setStorage(info.configured ? "configured" : "off"); })
      .catch(() => { if (active) setStorage("unavailable"); });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    let active = true;
    pb.collection("clients").getFullList<{ id: string; brand_name: string }>({ fields: "id,brand_name", sort: "brand_name" })
      .then((rows) => { if (active) setClients(rows); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const where: string[] = [];
    if (query) where.push(pb.filter("name ~ {:query}", { query }));
    if (noClient) where.push('(content_item = "" || content_item.client = "") && (project_task = "" || project_task.project = "" || project_task.project.client = "")');
    else if (selected) {
      where.push(pb.filter("(content_item.client = {:client} || project_task.project.client = {:client})", { client: selected }));
    }
    if (kind === "content") where.push('content_item != ""');
    if (kind === "projects") where.push('project_task != ""');
    if (kind === "unlinked") where.push('content_item = "" && project_task = ""');
    if (period === "no-cycle") where.push('content_item != "" && content_item.cycle = ""');
    if (period.startsWith("cycle:")) where.push(pb.filter("content_item.cycle = {:cycle}", { cycle: period.slice(6) }));
    if (month) {
      const start = new Date(month + "-01T00:00:00Z");
      start.setUTCMonth(start.getUTCMonth() + 1);
      const next = start.toISOString().slice(0, 10);
      where.push(pb.filter('content_item != "" && content_item.publish_date >= {:from} && content_item.publish_date < {:to}', {
        from: month + "-01 00:00:00.000Z", to: next + " 00:00:00.000Z",
      }));
    }
    setLoading(true);
    setError("");
    pb.collection("drive_assets").getList<LinkedAsset>(page, PAGE_SIZE, {
      filter: where.join(" && "),
      sort: "-created,-id",
      expand: "content_item.client,content_item.cycle,project_task.project.client",
      fields: columns,
    }).then((result) => {
      if (!active) return;
      setAssets(result.items);
      setTotal(result.totalItems);
      setPages(result.totalPages);
    }).catch(() => {
      if (active) setError("Couldn’t load files. Try again.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [query, selected, noClient, kind, period, month, page, revision]);

  useEffect(() => {
    let active = true;
    setCycles([]);
    setCycleError(false);
    if (noClient) return;
    pb.collection("cycles").getFullList<Pick<CycleRecord, "id" | "label" | "client">>({
      ...(selected && { filter: pb.filter("client = {:client}", { client: selected }) }),
      fields: "id,label,client", sort: "-start_date,-id",
    }).then((rows) => { if (active) setCycles(rows); })
      .catch(() => { if (active) setCycleError(true); });
    return () => { active = false; };
  }, [selected, noClient, revision]);

  useEffect(() => {
    if (!pickPost) return;
    let active = true;
    const where: string[] = [ACTIVE_POST];
    if (selected && !noClient) where.push(pb.filter("client = {:client}", { client: selected }));
    if (period.startsWith("cycle:")) where.push(pb.filter("cycle = {:cycle}", { cycle: period.slice(6) }));
    if (postQuery) where.push(pb.filter("(heading ~ {:q} || post_concept ~ {:q})", { q: postQuery }));
    setPost("");
    setPostOptions([]);
    setPostHint("Loading posts…");
    pb.collection("content_items").getList<(typeof postOptions)[number]>(1, 30, {
      fields: "id,heading,post_concept,publish_date",
      filter: where.join(" && "),
      sort: "-publish_date,-created",
    }).then(({ items, totalItems }) => {
      if (!active) return;
      setPostOptions(items);
      setPostHint(!items.length ? "No matching posts." : totalItems > items.length ? "Showing the first 30 posts. Search by title to narrow the list." : "");
    }).catch(() => { if (active) setPostHint("Couldn’t load posts."); });
    return () => { active = false; };
  }, [pickPost, selected, noClient, period, postQuery]);

  function filter(key: string, value: string) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete("page");
      if (key === "client") next.delete("period");
      return next;
    });
    setDownloadError("");
  }

  function changePage(nextPage: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (nextPage === 1) next.delete("page");
      else next.set("page", String(nextPage));
      return next;
    });
  }

  async function download(asset: LinkedAsset) {
    if (pending || storage !== "configured") return;
    setPending(asset.id);
    setDownloadError("");
    try {
      const { url } = await driveDownloadUrl(asset.id);
      const target = new URL(url);
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) &&
        ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
      if (target.username || target.password || (target.protocol !== "https:" && !(local && target.protocol === "http:"))) {
        throw new Error("Drive returned an invalid download link.");
      }
      const anchor = document.createElement("a");
      anchor.href = target.href;
      anchor.download = asset.name;
      anchor.rel = "noreferrer";
      anchor.click();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Couldn’t download this file.");
    } finally {
      setPending("");
    }
  }

  const filtered = Boolean(query || selected || kind || period || rawMonth);
  const grouped = new Map<string, { assets: LinkedAsset[]; source: ReturnType<typeof placement> }>();
  for (const asset of assets) {
    const source = placement(asset);
    const group = grouped.get(source.groupKey);
    if (group) group.assets.push(asset);
    else grouped.set(source.groupKey, { source, assets: [asset] });
  }

  return (
    <section aria-labelledby="files-title" className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><FolderOpen className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h1 id="files-title" className="font-display text-2xl font-semibold">Files</h1>
          <p className="mt-1 text-sm text-neutral-600">Find files by client, content cycle, or publish month. Project and unlinked files are shown separately.</p>
        </div>
        <button type="button" className={button} aria-expanded={pickPost} onClick={() => setPickPost((open) => !open)}>Attach to post</button>
      </header>

      {pickPost && (
        <section aria-label="Find a post to attach files" className="space-y-3 rounded-xl border border-neutral-200 bg-surface p-3">
          <p className="text-sm text-neutral-600">Choose a post to open its Files tab. Anything you upload there will show both on the post in Content and here.</p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            setPostQuery(String(new FormData(event.currentTarget).get("post-query") || "").trim());
          }}>
            <label className="min-w-0 flex-1 text-xs font-medium text-neutral-600">Post title
              <input className={control + " mt-1 min-w-0"} type="search" name="post-query" maxLength={120} placeholder="Find a post" />
            </label>
            <button type="submit" className={button}>Find post</button>
          </form>
          {postHint && <p role="status" className="text-xs text-neutral-600">{postHint}</p>}
          {postOptions.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 text-xs font-medium text-neutral-600">Post
                <select className={control + " mt-1 min-w-0"} value={post} onChange={(event) => setPost(event.currentTarget.value)}>
                  <option value="">Select a post</option>
                  {postOptions.map((option) => <option key={option.id} value={option.id}>{option.post_concept || option.heading || "Untitled post"}{option.publish_date && " · " + option.publish_date.slice(0, 10)}</option>)}
                </select>
              </label>
              {post && <Link className={button} state={{ returnViaHistory: true, backTo: "/files?" + params.toString() }} to={"/content/" + encodeURIComponent(post) + "?tab=files"}>Open post Files</Link>}
            </div>
          )}
        </section>
      )}

      {(storage === "off" || storage === "unavailable") && (
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm">
          <p className="font-semibold">{storage === "off" ? "File storage isn’t configured" : "Couldn’t check file storage"}</p>
          <p className="mt-1 text-neutral-600">
            {storage === "off" ? "Your workspace can use Aquilyn Drive or its own Cloudflare R2 bucket. Existing links remain listed, but downloads are disabled until storage is available." : "Existing links remain listed. Retry before downloading."}
          </p>
          {storage === "off" ? (
            <p className="mt-1 text-sm text-neutral-600">Ask an administrator to configure storage for this Orbit installation.</p>
          ) : (
            <button type="button" className={button + " mt-2"} onClick={() => setRevision((n) => n + 1)}>Retry storage check</button>
          )}
        </div>
      )}

      <div className="grid gap-3 rounded-xl border border-neutral-200 bg-surface p-3 sm:grid-cols-2 lg:grid-cols-3">
        <form key={query} className="min-w-0 space-y-1" onSubmit={(event) => {
          event.preventDefault();
          const field = new FormData(event.currentTarget).get("q");
          filter("q", typeof field === "string" ? field.trim() : "");
        }}>
          <label htmlFor="file-search" className="text-xs font-medium text-neutral-600">Filename</label>
          <div className="flex gap-1.5">
            <input id="file-search" name="q" type="search" maxLength={120} defaultValue={query} placeholder="Search files" className={control + " min-w-0"} />
            <button type="submit" aria-label="Search filenames" className={button}><Search className="size-4" /></button>
          </div>
        </form>
        <label className="min-w-0 space-y-1 text-xs font-medium text-neutral-600">
          <span>Client</span><select className={control} value={selected} onChange={(e) => filter("client", e.currentTarget.value)}>
            <option value="">All clients</option><option value="none">No linked client</option>
            {selected && !noClient && !clients.some((client) => client.id === selected) && <option value={selected}>Selected client</option>}
            {clients.map((client) => <option key={client.id} value={client.id}>{client.brand_name}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium text-neutral-600">
          <span>Attached to</span><select className={control} value={kind} onChange={(e) => filter("source", e.currentTarget.value)}>
            <option value="">All sources</option><option value="content">Content posts</option><option value="projects">Project tasks</option><option value="unlinked">Unlinked files</option>
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium text-neutral-600">
          <span>Content cycle</span><select className={control} value={period} onChange={(e) => filter("period", e.currentTarget.value)}>
            <option value="">Any cycle</option><option value="no-cycle">Content without a cycle</option>
            {period.startsWith("cycle:") && !cycles.some((cycle) => "cycle:" + cycle.id === period) && <option value={period}>Selected cycle</option>}
            {cycles.map((cycle) => <option key={cycle.id} value={"cycle:" + cycle.id}>
              {!selected && (clients.find((client) => client.id === cycle.client)?.brand_name || "Client") + " / "}{cycle.label}
            </option>)}
          </select>
          {cycleError && <span className="block">Cycle choices unavailable. You can still filter by publish month.</span>}
        </label>
        <label className="min-w-0 space-y-1 text-xs font-medium text-neutral-600">
          <span>Publish month</span><input className={control + " min-w-0"} type="month" value={month} min="1900-01" max="9998-12" onChange={(e) => filter("month", e.currentTarget.value)} />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm text-neutral-600">{loading ? "Loading files…" : error ? "Files unavailable" : total + (total === 1 ? " file" : " files")}</p>
        {filtered && <button type="button" className={button} onClick={() => { setParams({}); setDownloadError(""); }}>Clear filters</button>}
      </div>
      {downloadError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{downloadError}</p>}
      {error ? (
        <div role="alert" className="rounded-lg border border-neutral-200 bg-surface p-4 text-sm text-danger">
          {error} <button type="button" className={button + " ml-2"} onClick={() => setRevision((n) => n + 1)}>Retry</button>
        </div>
      ) : !loading && (
        assets.length ? (
          <div className="space-y-4">
          {[...grouped].map(([key, group]) => (
          <section key={key} className="overflow-hidden rounded-xl border border-neutral-200 bg-surface">
            <h2 className="break-words border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-sm font-semibold">
              {group.source.client || (group.source.clientId ? "Client" : "No linked client")} <span className="text-neutral-500">/</span> {group.source.period}
            </h2>
            <ul className="divide-y divide-neutral-200">
            {group.assets.map((asset) => {
              const source = placement(asset);
              return (
                <li key={asset.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
                  <FileText className="mt-1 size-5 shrink-0 text-neutral-500 sm:mt-0" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold">{asset.name}</p>
                    <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-neutral-500">
                      <span>{source.kind}</span>{source.project && <span>· {source.project}</span>}<span>· {humanSize(asset.size)}</span>
                    </p>
                    {source.path && <Link className="mt-1 block break-words text-xs font-medium text-brand-700 hover:underline" state={source.path.startsWith("/content/") ? { returnViaHistory: true, backTo: "/files?" + params.toString() } : undefined} to={source.path}>{source.title}</Link>}
                  </div>
                  <button type="button" className={button + " col-start-2 justify-self-start sm:col-start-3"} aria-label={"Download " + asset.name} disabled={storage !== "configured" || Boolean(pending)} onClick={() => void download(asset)}>
                    <ArrowDownToLine className="size-4" /> {pending === asset.id ? "Preparing…" : "Download"}
                  </button>
                </li>
              );
            })}
            </ul>
          </section>
          ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-6 text-center">
            <h2 className="text-sm font-semibold">{filtered ? "No matching files" : "No linked files yet"}</h2>
            <p className="mt-1 text-sm text-neutral-500">{filtered ? "Try a different filename, client, period, or source." : "Upload final assets from a content post or project task to see them here. Files stored only in Drive are not listed."}</p>
          </div>
        )
      )}
      {!loading && !error && (pages > 1 || page > 1) && (
        <nav aria-label="File pagination" className="flex justify-end gap-3">
          <button type="button" className={button} disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
          <button type="button" className={button} disabled={page >= pages} onClick={() => changePage(page + 1)}>Next</button>
        </nav>
      )}
    </section>
  );
}
