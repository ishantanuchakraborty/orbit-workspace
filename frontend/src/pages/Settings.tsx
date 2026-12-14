import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, ClipboardCheck, Pencil, Plus, Trash2, X } from "lucide-react";
import { pb } from "../lib/pb";
import { pbErrorMessage } from "../lib/errors";
import OrbitIntegrations from "../components/OrbitIntegrations";
import { STAGE_LABELS, STAGE_ORDER, type PostTypeRecord } from "../lib/types";
import { STAGE_CHIP, STAGE_GUIDE } from "../lib/stages";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

function PostTypeModal({
  existing,
  onClose,
  onSaved,
}: {
  existing?: PostTypeRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [active, setActive] = useState(existing?.active ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setBusy(true);
    try {
      const data = { name: name.trim(), active };
      if (existing) await pb.collection("post_types").update(existing.id, data);
      else await pb.collection("post_types").create(data);
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the post type."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-12">
      <form onSubmit={onSubmit} className="w-full max-w-lg space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">{existing ? `Edit ${existing.name}` : "New post type"}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Name *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Reel" className={inputCls} />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-brand-500" />
          Active — selectable for new deliverables and posts
        </label>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
          <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Settings() {
  const [postTypes, setPostTypes] = useState<PostTypeRecord[]>([]);
  const [modal, setModal] = useState<{ open: boolean; existing?: PostTypeRecord }>({ open: false });
  const [flash, setFlash] = useState("");

  const load = useCallback(async () => {
    const list = await pb.collection("post_types").getFullList<PostTypeRecord>({ sort: "name" });
    setPostTypes(list);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (pt: PostTypeRecord) => {
    if (!confirm(`Delete post type "${pt.name}"? If it's referenced by existing content this will fail — deactivate it instead.`)) return;
    try {
      await pb.collection("post_types").delete(pt.id);
      setFlash("");
      load();
    } catch (err) {
      setFlash(pbErrorMessage(err, `Could not delete ${pt.name} — it's probably in use. Deactivate it instead.`));
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="font-display text-2xl font-semibold">Workspace settings</h1>
      <div className="mt-3 flex flex-wrap gap-4 border-b border-neutral-200 pb-3 text-sm font-medium text-brand-700">
        <a href="#pipeline" className="hover:underline">Content pipeline</a>
        <a href="#integrations" className="hover:underline">Integrations</a>
        <a href="#post-types" className="hover:underline">Post types</a>
      </div>

      <section id="pipeline" className="mt-6 scroll-mt-20 space-y-3" aria-labelledby="pipeline-title">
        <div>
          <h2 id="pipeline-title" className="font-display text-lg font-semibold">Content pipeline</h2>
          <p className="mt-1 text-sm text-neutral-600">This is the usual internal path. Reviewers can approve, send work back, or skip a stage when the team has already handled it. Client review remains separate.</p>
        </div>
        <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {STAGE_ORDER.map((stage, index) => {
            const gate = stage === "copy_review" || stage === "final_review";
            return (
              <li key={stage} className={`min-w-0 rounded-xl border p-3 ${gate ? "border-brand-300 bg-brand-50" : "border-neutral-200 bg-surface"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs tabular-nums text-neutral-500">{String(index + 1).padStart(2, "0")}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STAGE_CHIP[stage]}`}>{STAGE_LABELS[stage]}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-neutral-600">{STAGE_GUIDE[stage]}</p>
                {gate && <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-brand-700"><ClipboardCheck className="size-3.5" /> Review checkpoint</p>}
              </li>
            );
          })}
        </ol>
        <p className="flex items-start gap-2 text-xs text-neutral-500"><CheckCircle2 className="size-4 shrink-0 text-success" /> Admins, managers, and social media managers can approve both checkpoints and override the sequence. Scheduling and publishing status are recorded in Orbit, not posted to social accounts.</p>
      </section>

      <div className="mt-8 border-t border-neutral-200 pt-6"><OrbitIntegrations /></div>

      <div id="post-types" className="mt-8 flex scroll-mt-20 flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-6">
        <div>
          <h2 className="text-sm font-semibold">Post types</h2>
          <p className="mt-0.5 text-xs text-neutral-500">The library behind deliverable quotas and available post formats.</p>
        </div>
        <button
          onClick={() => setModal({ open: true })}
          className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
        >
          <Plus className="size-4" /> Add post type
        </button>
      </div>

      {flash && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{flash}</p>}

      <div className="mt-3 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
        <div className="divide-y divide-neutral-100">
          {postTypes.map((pt) => (
            <div key={pt.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex-1 text-sm font-medium">{pt.name}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  pt.active ? "bg-green-100 text-green-700" : "bg-neutral-200 text-neutral-500"
                }`}
              >
                {pt.active ? "Active" : "Inactive"}
              </span>
              <button
                onClick={() => setModal({ open: true, existing: pt })}
                title="Edit"
                className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <Pencil className="size-4" />
              </button>
              <button
                onClick={() => remove(pt)}
                title="Delete"
                className="rounded-md p-1.5 text-neutral-300 hover:bg-red-50 hover:text-danger"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {modal.open && (
        <PostTypeModal
          existing={modal.existing}
          onClose={() => setModal({ open: false })}
          onSaved={() => {
            setModal({ open: false });
            load();
          }}
        />
      )}
    </div>
  );
}
