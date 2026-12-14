import { useEffect, useState, type FormEvent } from "react";
import { Archive as ArchiveIcon, RotateCcw } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { hasRole, useAuth } from "../lib/auth";
import { ARCHIVED_POST, setArchive } from "../lib/archive";
import { fmtDay } from "../lib/dates";
import { pb } from "../lib/pb";
import type { ClientRecord, ContentItemRecord } from "../lib/types";

const ctl = "inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-surface px-3 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50";
const PAGE_SIZE = 25;
type Client = Pick<ClientRecord, "id" | "brand_name" | "status" | "archived_at">;
type Post = Pick<ContentItemRecord, "id" | "archived_at" | "client" | "post_concept" | "heading" | "publish_date" | "expand">;

export default function Archive() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "posts" ? "posts" : "clients";
  const query = (params.get("q") || "").trim().slice(0, 120);
  const scopedId = params.get("client") || "";
  const clientId = /^[a-z0-9]{15}$/i.test(scopedId) && tab === "posts" ? scopedId : "";
  const current = Math.min(100000, Math.max(1, Number.parseInt(params.get("page") || "", 10) || 1));
  const { user } = useAuth();
  const canRestore = hasRole(user, "admin", "manager");
  const [clients, setClients] = useState<Client[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [pages, setPages] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setListError("");
    const where = [tab === "clients" ? 'archived_at != ""' : ARCHIVED_POST];
    if (clientId) where.push(pb.filter("client = {:client}", { client: clientId }));
    if (query) where.push(pb.filter(tab === "clients" ? "brand_name ~ {:q}" :
      "(post_concept ~ {:q} || heading ~ {:q} || client.brand_name ~ {:q})", { q: query }));
    const load = async () => {
      try {
        const opts = { filter: where.join(" && "), sort: "-archived_at,-created" };
        if (tab === "clients") {
          const list = await pb.collection("clients").getList<Client>(current, PAGE_SIZE, { ...opts, fields: "id,brand_name,status,archived_at" });
          if (alive) { setClients(list.items); setPosts([]); setPages(list.totalPages); }
        } else {
          const list = await pb.collection("content_items").getList<Post>(current, PAGE_SIZE, {
            ...opts, expand: "client,post_type", fields: "id,archived_at,client,post_concept,heading,publish_date,expand.client.id,expand.client.brand_name,expand.client.archived_at,expand.post_type.name",
          });
          if (alive) { setPosts(list.items); setClients([]); setPages(list.totalPages); }
        }
      } catch {
        if (alive) setListError("Could not load the archive.");
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    return () => { alive = false; };
  }, [tab, clientId, query, current, revision]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams(params);
    const value = String(new FormData(event.currentTarget).get("q") || "").trim();
    if (value) next.set("q", value);
    else next.delete("q");
    next.delete("page");
    setParams(next);
  }

  function paginate(page: number) {
    const next = new URLSearchParams(params);
    if (page === 1) next.delete("page");
    else next.set("page", String(page));
    setParams(next);
  }

  async function restore(id: string, label: string) {
    if (!canRestore || busy) return;
    setBusy(id);
    setActionError("");
    setNotice("");
    try {
      await setArchive(tab, id, false);
      setNotice(label + " restored." + (tab === "clients" ? " Individually archived posts stay in the archive." : ""));
      paginate(1);
      setRevision((n) => n + 1);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not restore this record.");
    } finally { setBusy(""); }
  }

  const backTo = "/archive?" + params.toString();
  return (
    <section aria-labelledby="archive-title" className="mx-auto max-w-5xl space-y-4">
      <header>
        <h1 id="archive-title" className="flex items-center gap-2 font-display text-xl font-semibold"><ArchiveIcon className="size-5 text-brand-700" aria-hidden="true" /> Archive</h1>
        <p className="mt-1 text-sm text-neutral-600">Archived client and post history stays here. Nothing is deleted.</p>
      </header>
      <nav aria-label="Archive views" className="flex flex-wrap gap-2">
        <Link aria-current={tab === "clients" ? "page" : undefined} className={ctl + (tab === "clients" ? " border-brand-300 text-brand-700" : "")} to="/archive">Clients</Link>
        <Link aria-current={tab === "posts" ? "page" : undefined} className={ctl + (tab === "posts" ? " border-brand-300 text-brand-700" : "")} to="/archive?tab=posts">Posts</Link>
      </nav>
      <form key={tab + query} className="flex flex-wrap items-end gap-2" onSubmit={search}>
        <label className="min-w-0 flex-1 basis-40 text-sm font-medium">Search {tab === "clients" ? "clients" : "posts"}
          <input name="q" type="search" maxLength={120} defaultValue={query} placeholder={tab === "clients" ? "Client name" : "Post or client name"} className="mt-1 block w-full rounded-md border border-neutral-300 bg-surface px-3 py-2 text-sm" />
        </label>
        <button type="submit" className={ctl}>Search</button>
        {clientId && <Link className={ctl} to="/archive?tab=posts">All archived posts</Link>}
      </form>
      {notice && <p className="text-sm text-success" role="status">{notice}</p>}
      {actionError && <p className="text-sm text-danger" role="alert">{actionError}</p>}
      {loading ? <p role="status" className="text-sm text-neutral-600">Loading archive…</p> : listError ?
        <p role="alert" className="text-sm">{listError} <button type="button" className="underline" onClick={() => setRevision((n) => n + 1)}>Retry</button></p> :
        (!clients.length && !posts.length) ? <p className="rounded-lg border border-neutral-200 bg-surface p-5 text-sm text-neutral-600">No matching archived {tab}.</p> :
        <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-surface">
          {clients.map((client) => <li key={client.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1 basis-40">
              <Link className="break-words font-medium text-brand-700 hover:underline" to={"/clients/" + encodeURIComponent(client.id)}>{client.brand_name}</Link>
              <p className="text-xs text-neutral-600">Archived {fmtDay(client.archived_at || "")} · Was {client.status}</p>
            </div>
            <Link className={ctl} to={"/archive?tab=posts&client=" + encodeURIComponent(client.id)}>View posts</Link>
            {canRestore && <button type="button" className={ctl} disabled={!!busy} onClick={() => void restore(client.id, client.brand_name)}><RotateCcw className="size-4" /> Restore client</button>}
          </li>)}
          {posts.map((post) => {
            const client = post.expand?.client;
            const inherited = Boolean(client?.archived_at) || !post.archived_at;
            const title = post.post_concept || post.heading || post.expand?.post_type?.name || "Untitled post";
            return <li key={post.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1 basis-40">
                <Link className="break-words font-medium text-brand-700 hover:underline" to={"/content/" + encodeURIComponent(post.id)} state={{ backTo }}>{title}</Link>
                <p className="break-words text-xs text-neutral-600">
                  {client?.brand_name || "Client"} · {inherited ? post.archived_at ? "Post and client archived" : "Archived with client" : "Individually archived"}
                  {post.publish_date && " · " + fmtDay(post.publish_date)}
                </p>
              </div>
              {canRestore && (inherited ?
                <Link className={ctl} to={"/clients/" + encodeURIComponent(post.client)}>Open client</Link> :
                <button type="button" className={ctl} disabled={!!busy} onClick={() => void restore(post.id, title)}><RotateCcw className="size-4" /> Restore post</button>)}
            </li>;
          })}
        </ul>}
      {!loading && !listError && (pages > 1 || current > 1) && <nav aria-label="Archive pages" className="flex flex-wrap items-center gap-2">
        <button type="button" className={ctl} disabled={current <= 1} onClick={() => paginate(current - 1)}>Previous</button>
        <button type="button" className={ctl} disabled={current >= pages} onClick={() => paginate(current + 1)}>Next</button>
      </nav>}
    </section>
  );
}
