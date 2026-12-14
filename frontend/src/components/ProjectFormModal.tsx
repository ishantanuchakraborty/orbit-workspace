import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { ACTIVE_CLIENT } from "../lib/archive";
import { pb } from "../lib/pb";
import { pbErrorMessage } from "../lib/errors";
import {
  PROJECT_STATUS_LABELS,
  type ClientRecord,
  type ProjectRecord,
  type ProjectStatus,
} from "../lib/types";

interface Props {
  existing?: ProjectRecord; // undefined = create
  defaultClient?: string;
  onClose: () => void;
  onSaved: (project: ProjectRecord) => void;
}

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export default function ProjectFormModal({ existing, defaultClient, onClose, onSaved }: Props) {
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [client, setClient] = useState(existing?.client ?? defaultClient ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [status, setStatus] = useState<ProjectStatus>(existing?.status ?? "planning");
  const [startDate, setStartDate] = useState(existing?.start_date?.slice(0, 10) ?? "");
  const [endDate, setEndDate] = useState(existing?.target_end_date?.slice(0, 10) ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pb.collection("clients").getFullList<ClientRecord>({ filter: ACTIVE_CLIENT, sort: "brand_name" }).then(setClients);
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!client || !name.trim()) {
      setError("Client and project name are required.");
      return;
    }
    setBusy(true);
    try {
      const data = {
        client,
        name: name.trim(),
        description: description.trim(),
        status,
        start_date: startDate ? `${startDate} 00:00:00.000Z` : null,
        target_end_date: endDate ? `${endDate} 00:00:00.000Z` : null,
      };
      const saved = existing
        ? await pb.collection("projects").update<ProjectRecord>(existing.id, data)
        : await pb.collection("projects").create<ProjectRecord>(data);
      onSaved(saved);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the project."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-20">
      <form onSubmit={onSubmit} className="w-full max-w-md space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">{existing ? `Edit ${existing.name}` : "New project"}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Client *</label>
          <select value={client} onChange={(e) => setClient(e.target.value)} className={inputCls}>
            <option value="">— pick a client —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.brand_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Project name *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Website revamp" className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Description</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-sm font-medium">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)} className={inputCls}>
              {(Object.keys(PROJECT_STATUS_LABELS) as ProjectStatus[]).map((s) => (
                <option key={s} value={s}>
                  {PROJECT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div />
          <div>
            <label className="mb-1 block text-sm font-medium">Start date</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Target end</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} />
          </div>
        </div>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
          <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
            {busy ? "Saving…" : existing ? "Save changes" : "Create project"}
          </button>
        </div>
      </form>
    </div>
  );
}
