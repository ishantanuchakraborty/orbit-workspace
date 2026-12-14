import { useWorkspaceBrand } from "../lib/branding";
import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { pb } from "../lib/pb";
import type { FormFieldDef, FormRecord } from "../lib/types";

// Public, no-login form page — anyone with the link can fill it.
// Served at /f/:formId; only published forms resolve.

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export default function PublicForm() {
  const brand = useWorkspaceBrand();
  const { formId } = useParams<{ formId: string }>();
  const [form, setForm] = useState<FormRecord | null>(null);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!formId) return;
    pb.collection("forms")
      .getOne<FormRecord>(formId)
      .then(setForm)
      .catch(() => setMissing(true));
  }, [formId]);

  const setAnswer = (id: string, value: string | string[]) =>
    setAnswers((prev) => ({ ...prev, [id]: value }));

  const toggleMulti = (id: string, option: string) => {
    const current = (answers[id] as string[] | undefined) ?? [];
    setAnswer(id, current.includes(option) ? current.filter((o) => o !== option) : [...current, option]);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError("");
    for (const f of form.fields ?? []) {
      const v = answers[f.id];
      if (f.required && (v == null || v === "" || (Array.isArray(v) && v.length === 0))) {
        setError(`Please answer: ${f.label}`);
        return;
      }
    }
    setBusy(true);
    try {
      await pb.collection("form_submissions").create({
        form: form.id,
        name: name.trim(),
        contact: contact.trim(),
        website: honeypot, // hidden — humans leave it empty
        answers: (form.fields ?? []).map((f) => ({
          label: f.label,
          value: Array.isArray(answers[f.id]) ? (answers[f.id] as string[]).join(", ") : ((answers[f.id] as string) ?? ""),
        })),
      });
      setDone(true);
    } catch {
      setError("Could not submit — please try again.");
      setBusy(false);
    }
  };

  const renderField = (f: FormFieldDef) => {
    switch (f.type) {
      case "paragraph":
        return (
          <textarea rows={4} value={(answers[f.id] as string) ?? ""} onChange={(e) => setAnswer(f.id, e.target.value)} className={inputCls} />
        );
      case "dropdown":
        return (
          <select value={(answers[f.id] as string) ?? ""} onChange={(e) => setAnswer(f.id, e.target.value)} className={inputCls}>
            <option value="">— select —</option>
            {(f.options ?? []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        );
      case "multi":
        return (
          <div className="space-y-1.5">
            {(f.options ?? []).map((o) => (
              <label key={o} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={((answers[f.id] as string[]) ?? []).includes(o)}
                  onChange={() => toggleMulti(f.id, o)}
                  className="accent-brand-500"
                />
                {o}
              </label>
            ))}
          </div>
        );
      case "yesno":
        return (
          <div className="flex gap-2">
            {["Yes", "No"].map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setAnswer(f.id, o)}
                className={`rounded-md border px-4 py-1.5 text-sm font-medium ${
                  answers[f.id] === o ? "border-brand-400 bg-brand-50 text-brand-800" : "border-neutral-300 hover:bg-neutral-50"
                }`}
              >
                {o}
              </button>
            ))}
          </div>
        );
      default:
        return (
          <input value={(answers[f.id] as string) ?? ""} onChange={(e) => setAnswer(f.id, e.target.value)} className={inputCls} />
        );
    }
  };

  return (
    <div className="flex min-h-screen items-start justify-center bg-neutral-100 p-4 sm:pt-12">
      <div className="w-full max-w-lg">
        <div className="mb-5 flex justify-center">
          <img src={brand.logoPath} alt={brand.workspaceName} className="h-9 max-w-36 object-contain" />
        </div>

        {missing ? (
          <div className="rounded-xl border border-neutral-200 bg-surface p-8 text-center text-sm text-neutral-500">
            This form isn't available.
          </div>
        ) : !form ? (
          <div className="rounded-xl border border-neutral-200 bg-surface p-8 text-center text-sm text-neutral-400">Loading…</div>
        ) : done ? (
          <div className="rounded-xl border border-neutral-200 bg-surface p-8 text-center">
            <CheckCircle2 className="mx-auto size-10 text-success" />
            <h1 className="mt-3 font-display text-lg font-semibold">Thank you!</h1>
            <p className="mt-1 text-sm text-neutral-500">We've received your response and will get back to you soon.</p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4 rounded-xl border border-neutral-200 bg-surface p-6 shadow-sm">
            <div className="border-b border-neutral-200 pb-4">
              <h1 className="font-display text-xl font-semibold">{form.title}</h1>
              {form.description && <p className="mt-1 text-sm text-neutral-500">{form.description}</p>}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Your name <span className="text-danger">*</span>
              </label>
              <input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">
                Phone / email <span className="text-danger">*</span>
              </label>
              <input value={contact} onChange={(e) => setContact(e.target.value)} required className={inputCls} />
            </div>

            {(form.fields ?? []).map((f) => (
              <div key={f.id}>
                <label className="mb-1 block text-sm font-medium">
                  {f.label} {f.required && <span className="text-danger">*</span>}
                </label>
                {renderField(f)}
              </div>
            ))}

            {/* honeypot — hidden from humans, bots fill it */}
            <input
              type="text"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="absolute -left-[9999px] h-0 w-0 opacity-0"
              name="website"
            />

            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-brand-500 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
            >
              {busy ? "Submitting…" : "Submit"}
            </button>
            <p className="text-center text-[11px] text-neutral-400">{brand.workspaceName} · Powered by Orbit</p>
          </form>
        )}
      </div>
    </div>
  );
}
