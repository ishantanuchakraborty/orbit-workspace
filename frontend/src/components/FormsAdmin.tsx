import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Check, Copy, ExternalLink, Inbox, Pencil, Plus, Trash2, UserPlus, X } from "lucide-react";
import { format } from "date-fns";
import { pb } from "../lib/pb";
import { pbErrorMessage } from "../lib/errors";
import {
  FORM_DESTINATION_LABELS,
  FORM_FIELD_TYPE_LABELS,
  type FormDestination,
  type FormFieldDef,
  type FormFieldType,
  type FormRecord,
  type FormSubmissionRecord,
} from "../lib/types";

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

function FormBuilderModal({
  existing,
  onClose,
  onSaved,
}: {
  existing?: FormRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(existing?.title ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [published, setPublished] = useState(existing?.published ?? false);
  const [destination, setDestination] = useState<FormDestination>(existing?.destination ?? "crm");
  const [fields, setFields] = useState<FormFieldDef[]>(existing?.fields ?? []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);

  const addField = () =>
    setFields((prev) => [
      ...prev,
      { id: `q${Date.now().toString(36)}`, label: "", type: "short", required: false, options: [] },
    ]);

  const patchField = (i: number, patch: Partial<FormFieldDef>) =>
    setFields((prev) => prev.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));

  const move = (i: number, dir: -1 | 1) =>
    setFields((prev) => {
      const next = [...prev];
      const j = i + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Form title is required.");
      return;
    }
    if (fields.some((f) => !f.label.trim())) {
      setError("Every question needs a label.");
      return;
    }
    setBusy(true);
    try {
      const data = {
        title: title.trim(),
        description: description.trim(),
        published,
        destination,
        fields: fields.map((f) => ({
          ...f,
          label: f.label.trim(),
          options: ["dropdown", "multi"].includes(f.type) ? (f.options ?? []).filter(Boolean) : [],
        })),
      };
      if (existing) await pb.collection("forms").update(existing.id, data);
      else await pb.collection("forms").create(data);
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the form."));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      window.setTimeout(() => setDeleteArmed(false), 4000);
      return;
    }
    setBusy(true);
    try {
      await pb.collection("forms").delete(existing.id); // cascades submissions; leads survive
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not delete."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-8">
      <form onSubmit={onSubmit} className="w-full max-w-xl space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">{existing ? "Edit form" : "New form"}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Title *</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Website enquiry" className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Description</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={inputCls} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">Submissions go to</label>
            <select value={destination} onChange={(e) => setDestination(e.target.value as FormDestination)} className={inputCls}>
              {(Object.keys(FORM_DESTINATION_LABELS) as FormDestination[]).map((d) => (
                <option key={d} value={d}>
                  {FORM_DESTINATION_LABELS[d]}
                </option>
              ))}
            </select>
          </div>
          <label className="flex cursor-pointer items-center gap-2 pt-6 text-sm">
            <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} className="accent-brand-500" />
            Published — anyone with the link can fill it
          </label>
        </div>

        <div className="rounded-lg border border-neutral-200 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Questions</span>
            <span className="text-xs text-neutral-400">Name + Phone/Email are always asked first</span>
          </div>
          <div className="space-y-3">
            {fields.map((f, i) => (
              <div key={f.id} className="rounded-md border border-neutral-200 bg-neutral-50 p-2.5">
                <div className="flex items-center gap-2">
                  <input
                    value={f.label}
                    onChange={(e) => patchField(i, { label: e.target.value })}
                    placeholder="Question label"
                    className="w-full rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500"
                  />
                  <select
                    value={f.type}
                    onChange={(e) => patchField(i, { type: e.target.value as FormFieldType })}
                    className="rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
                  >
                    {(Object.keys(FORM_FIELD_TYPE_LABELS) as FormFieldType[]).map((t) => (
                      <option key={t} value={t}>
                        {FORM_FIELD_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                {["dropdown", "multi"].includes(f.type) && (
                  <input
                    value={(f.options ?? []).join(", ")}
                    onChange={(e) => patchField(i, { options: e.target.value.split(",").map((s) => s.trim()) })}
                    placeholder="Options, separated by commas"
                    className="mt-2 w-full rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-brand-500"
                  />
                )}
                <div className="mt-2 flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-neutral-600">
                    <input type="checkbox" checked={f.required} onChange={(e) => patchField(i, { required: e.target.checked })} className="accent-brand-500" />
                    Required
                  </label>
                  <span className="flex-1" />
                  <button type="button" onClick={() => move(i, -1)} className="rounded p-1 text-neutral-400 hover:bg-neutral-200" title="Move up">
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} className="rounded p-1 text-neutral-400 hover:bg-neutral-200" title="Move down">
                    <ArrowDown className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFields((prev) => prev.filter((_, idx) => idx !== i))}
                    className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-danger"
                    title="Remove"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={addField}
            className="mt-3 flex items-center gap-1 rounded-md border border-dashed border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-600 hover:border-brand-300 hover:text-brand-700"
          >
            <Plus className="size-4" /> Add question
          </button>
        </div>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex items-center justify-between border-t border-neutral-200 pt-4">
          {existing ? (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className={`flex items-center gap-1 rounded-md px-2.5 py-2 text-sm font-medium ${
                deleteArmed ? "bg-red-600 text-white hover:bg-[#a61126]" : "text-danger hover:bg-red-50"
              }`}
            >
              <Trash2 className="size-4" /> {deleteArmed ? "Tap to confirm" : "Delete"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
              {busy ? "Saving…" : "Save form"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function FormsAdmin() {
  const [forms, setForms] = useState<FormRecord[]>([]);
  const [submissions, setSubmissions] = useState<FormSubmissionRecord[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [modal, setModal] = useState<{ open: boolean; existing?: FormRecord }>({ open: false });
  const [copied, setCopied] = useState("");
  const [expanded, setExpanded] = useState<string>("");
  const [converting, setConverting] = useState<string>("");

  const load = useCallback(async () => {
    const [f, s] = await Promise.all([
      pb.collection("forms").getFullList<FormRecord>({ sort: "-created" }),
      pb.collection("form_submissions").getFullList<FormSubmissionRecord>({ sort: "-created" }),
    ]);
    setForms(f);
    setSubmissions(s);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const publicUrl = (id: string) => `${window.location.origin}/f/${id}`;

  const copyLink = async (id: string) => {
    await navigator.clipboard.writeText(publicUrl(id));
    setCopied(id);
    window.setTimeout(() => setCopied(""), 2000);
  };

  const visible = selected ? submissions.filter((s) => s.form === selected) : submissions;
  const formTitle = (id: string) => forms.find((f) => f.id === id)?.title ?? "—";

  const convertToLead = async (id: string) => {
    setConverting(id);
    try {
      await pb.send(`/api/orbit/forms/convert/${id}`, { method: "POST" });
      await load();
    } catch {
      /* stays a submission; a reload keeps state truthful */
    } finally {
      setConverting("");
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="text-sm text-neutral-500">
          {forms.length} form{forms.length === 1 ? "" : "s"} · {submissions.length} submission
          {submissions.length === 1 ? "" : "s"}
        </p>
        <button
          onClick={() => setModal({ open: true })}
          className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
        >
          <Plus className="size-4" /> New form
        </button>
      </div>

      {/* forms list */}
      <div className="mt-3 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-2.5">Form</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Goes to</th>
              <th className="px-4 py-2.5">Submissions</th>
              <th className="px-4 py-2.5">Public link</th>
              <th className="w-12 px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {forms.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  No forms yet — create one and share its link on the website, Wubble or anywhere.
                </td>
              </tr>
            ) : (
              forms.map((f) => {
                const count = submissions.filter((s) => s.form === f.id).length;
                return (
                  <tr key={f.id} className="border-b border-neutral-100 last:border-0 hover:bg-neutral-50">
                    <td className="px-4 py-3">
                      <div className="font-medium">{f.title}</div>
                      {f.description && <div className="max-w-64 truncate text-xs text-neutral-400">{f.description}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          f.published ? "bg-green-100 text-green-700" : "bg-neutral-200 text-neutral-500"
                        }`}
                      >
                        {f.published ? "Published" : "Draft"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          f.destination === "none"
                            ? "bg-neutral-100 text-neutral-500"
                            : "bg-brand-50 text-brand-700"
                        }`}
                      >
                        {f.destination === "crm"
                          ? "CRM"
                          : f.destination === "acs"
                            ? "ACS"
                            : f.destination === "wubble"
                              ? "Wubble"
                              : "Collect only"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setSelected(selected === f.id ? "" : f.id)}
                        className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                          selected === f.id ? "bg-brand-500 text-white" : "bg-brand-50 text-brand-700 hover:bg-brand-100"
                        }`}
                      >
                        <Inbox className="size-3" /> {count}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => copyLink(f.id)}
                          className="flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100"
                        >
                          {copied === f.id ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                          {copied === f.id ? "Copied" : "Copy link"}
                        </button>
                        <a
                          href={publicUrl(f.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-brand-700"
                          title="Open form"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => setModal({ open: true, existing: f })}
                        title="Edit"
                        className="rounded-md p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                      >
                        <Pencil className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* submissions */}
      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-neutral-500">
        Submissions {selected ? `· ${formTitle(selected)}` : "· all forms"}
      </h3>
      <div className="mt-2 overflow-hidden rounded-xl border border-neutral-200 bg-surface">
        {visible.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-400">No submissions yet.</p>
        ) : (
          <div className="divide-y divide-neutral-100">
            {visible.map((s) => (
              <div key={s.id}>
                <button
                  onClick={() => setExpanded(expanded === s.id ? "" : s.id)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{s.name}</span>
                    <span className="block truncate text-xs text-neutral-400">
                      {s.contact} · {formTitle(s.form)}
                    </span>
                  </span>
                  {s.lead ? (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-700">lead</span>
                  ) : (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        convertToLead(s.id);
                      }}
                      className="flex shrink-0 items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-50"
                    >
                      <UserPlus className="size-3" /> {converting === s.id ? "Converting…" : "Convert to lead"}
                    </span>
                  )}
                  <span className="shrink-0 text-xs text-neutral-400">{format(new Date(s.created), "MMM d, HH:mm")}</span>
                </button>
                {expanded === s.id && (s.answers?.length ?? 0) > 0 && (
                  <div className="space-y-1.5 border-t border-neutral-100 bg-neutral-50 px-4 py-3">
                    {s.answers.map((a, i) => (
                      <div key={i} className="text-sm">
                        <span className="text-neutral-500">{a.label}:</span>{" "}
                        <span className="font-medium">{a.value || "—"}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {modal.open && (
        <FormBuilderModal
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
