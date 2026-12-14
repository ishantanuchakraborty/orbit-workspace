import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { pb } from "../lib/pb";
import { pbErrorMessage } from "../lib/errors";
import {
  CYCLE_TYPE_LABELS,
  ENGAGEMENT_LABELS,
  type ClientRecord,
  type ClientStatus,
  type CycleType,
  type DeliverableRecord,
  type EngagementType,
  type PostTypeRecord,
  type UserRecord,
} from "../lib/types";

interface Props {
  client: ClientRecord;
  deliverables: DeliverableRecord[];
  onClose: () => void;
  onSaved: () => void;
}

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export default function ClientEditModal({ client, deliverables, onClose, onSaved }: Props) {
  const [postTypes, setPostTypes] = useState<PostTypeRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);

  const [brandName, setBrandName] = useState(client.brand_name);
  const [status, setStatus] = useState<ClientStatus>(client.status);
  const [engagement, setEngagement] = useState<EngagementType>(client.engagement_type);
  const [cycleType, setCycleType] = useState<CycleType>((client.cycle_type as CycleType) || "calendar_monthly");
  const [anchorDay, setAnchorDay] = useState(client.cycle_anchor_day || 1);
  const [owner, setOwner] = useState(client.account_owner ?? "");
  const [team, setTeam] = useState<string[]>(client.assigned_team ?? []);
  const [notes, setNotes] = useState(client.notes ?? "");
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(deliverables.map((d) => [d.post_type, d.quantity])),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const isRetainer = engagement !== "project";

  /**
   * A project-only client is stored as `project_based`, which isn't one of the
   * three options in the dropdown below. A <select> whose value matches no
   * option renders the *first* one — so turning a project client into a
   * retainer showed "Calendar month" while still holding `project_based`, and
   * saved that back. Cycle generation then had no window to work from and the
   * button did nothing at all.
   */
  const effectiveCycleType: CycleType = cycleType === "project_based" ? "calendar_monthly" : cycleType;

  useEffect(() => {
    pb.collection("post_types")
      .getFullList<PostTypeRecord>({ filter: "active = true", sort: "name" })
      .then(setPostTypes);
    pb.collection("users")
      .getFullList<UserRecord>({ filter: "active = true", sort: "full_name" })
      .then(setUsers);
  }, []);

  const toggleTeam = (id: string) =>
    setTeam((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!brandName.trim()) {
      setError("Brand name is required.");
      return;
    }
    setBusy(true);
    try {
      await pb.collection("clients").update(client.id, {
        brand_name: brandName.trim(),
        engagement_type: engagement,
        cycle_type: isRetainer ? effectiveCycleType : "project_based",
        cycle_anchor_day: isRetainer && effectiveCycleType === "date_to_date" ? anchorDay : null,
        account_owner: owner || null,
        assigned_team: team,
        status,
        notes: notes.trim(),
      });

      // sync the deliverable template (affects future cycles only)
      if (isRetainer) {
        const batch = pb.createBatch();
        let ops = 0;
        for (const pt of postTypes) {
          const qty = quantities[pt.id] ?? 0;
          const existing = deliverables.find((d) => d.post_type === pt.id);
          if (existing && qty <= 0) {
            batch.collection("client_deliverables").delete(existing.id);
            ops++;
          } else if (existing && qty !== existing.quantity) {
            batch.collection("client_deliverables").update(existing.id, { quantity: qty });
            ops++;
          } else if (!existing && qty > 0) {
            batch.collection("client_deliverables").create({ client: client.id, post_type: pt.id, quantity: qty });
            ops++;
          }
        }
        if (ops > 0) await batch.send();
      }
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the client."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-12">
      <div className="w-full max-w-xl rounded-xl bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5">
          <h2 className="font-display text-base font-semibold">Edit {client.brand_name}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 px-5 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Brand name *</label>
              <input value={brandName} onChange={(e) => setBrandName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as ClientStatus)} className={inputCls}>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="churned">Churned</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Engagement</label>
              <select value={engagement} onChange={(e) => setEngagement(e.target.value as EngagementType)} className={inputCls}>
                {(Object.keys(ENGAGEMENT_LABELS) as EngagementType[]).map((t) => (
                  <option key={t} value={t}>
                    {ENGAGEMENT_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            {isRetainer && (
              <div>
                <label className="mb-1 block text-sm font-medium">Cycle type</label>
                <select value={effectiveCycleType} onChange={(e) => setCycleType(e.target.value as CycleType)} className={inputCls}>
                  {(["calendar_monthly", "date_to_date", "rolling_30"] as CycleType[]).map((t) => (
                    <option key={t} value={t}>
                      {CYCLE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {isRetainer && effectiveCycleType === "date_to_date" && (
              <div>
                <label className="mb-1 block text-sm font-medium">Anchor day (1–31)</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={anchorDay}
                  onChange={(e) => setAnchorDay(Number(e.target.value))}
                  className={inputCls}
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-sm font-medium">Account owner</label>
              <select value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls}>
                <option value="">— none —</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium">Assigned team</span>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {users.map((u) => (
                <label
                  key={u.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                    team.includes(u.id)
                      ? "border-brand-300 bg-brand-50 text-brand-800"
                      : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                  }`}
                >
                  <input type="checkbox" checked={team.includes(u.id)} onChange={() => toggleTeam(u.id)} className="accent-brand-500" />
                  {u.full_name}
                </label>
              ))}
            </div>
          </div>

          {isRetainer && (
            <div>
              <span className="mb-1.5 block text-sm font-medium">Deliverables per cycle</span>
              <p className="mb-2 text-xs text-neutral-500">Changes apply to future cycles; existing cycles keep their quota snapshot.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {postTypes.map((pt) => (
                  <label key={pt.id} className="flex items-center justify-between gap-2 rounded-md border border-neutral-200 px-2.5 py-1.5 text-sm">
                    {pt.name}
                    <input
                      type="number"
                      min={0}
                      value={quantities[pt.id] ?? 0}
                      onChange={(e) => setQuantities((q) => ({ ...q, [pt.id]: Math.max(0, Number(e.target.value)) }))}
                      className="w-14 rounded border border-neutral-300 px-1.5 py-1 text-center text-sm outline-none focus:border-brand-500"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium">Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputCls} />
          </div>

          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
