import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { pb } from "../lib/pb";
import { pbErrorMessage } from "../lib/errors";
import { currentWindow, generateCycle } from "../lib/cycles";
import { fmtDay } from "../lib/dates";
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

const RETAINER_CYCLE_TYPES: CycleType[] = ["calendar_monthly", "date_to_date", "rolling_30"];

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export default function ClientWizard() {
  const navigate = useNavigate();
  const [postTypes, setPostTypes] = useState<PostTypeRecord[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);

  const [brandName, setBrandName] = useState("");
  const [status, setStatus] = useState<ClientStatus>("active");
  const [engagement, setEngagement] = useState<EngagementType>("retainer");
  const [cycleType, setCycleType] = useState<CycleType>("calendar_monthly");
  const [anchorDay, setAnchorDay] = useState(1);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [team, setTeam] = useState<string[]>([]);
  const [owner, setOwner] = useState("");
  const [notes, setNotes] = useState("");

  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const isRetainer = engagement !== "project";
  const steps = isRetainer
    ? ["Basics", "Engagement", "Cycle", "Deliverables", "Team & review"]
    : ["Basics", "Engagement", "Team & review"];

  useEffect(() => {
    pb.collection("post_types")
      .getFullList<PostTypeRecord>({ filter: "active = true", sort: "name" })
      .then(setPostTypes);
    pb.collection("users")
      .getFullList<UserRecord>({ filter: "active = true", sort: "full_name" })
      .then(setUsers);
  }, []);

  const totalPosts = useMemo(
    () => Object.values(quantities).reduce((sum, q) => sum + (q || 0), 0),
    [quantities],
  );

  const firstWindow = useMemo(
    () => (isRetainer ? currentWindow(cycleType, anchorDay) : null),
    [isRetainer, cycleType, anchorDay],
  );

  const validateStep = (): string => {
    const label = steps[step];
    if (label === "Basics" && !brandName.trim()) return "Brand name is required.";
    if (label === "Cycle" && cycleType === "date_to_date" && (anchorDay < 1 || anchorDay > 31))
      return "Anchor day must be between 1 and 31.";
    if (label === "Deliverables" && totalPosts < 1)
      return "A retainer needs at least one deliverable per cycle.";
    return "";
  };

  const next = () => {
    const msg = validateStep();
    if (msg) {
      setError(msg);
      return;
    }
    setError("");
    setStep((s) => Math.min(s + 1, steps.length - 1));
  };

  const toggleTeam = (id: string) =>
    setTeam((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  const create = async () => {
    const msg = validateStep();
    if (msg) {
      setError(msg);
      return;
    }
    setError("");
    setBusy(true);
    try {
      const client = await pb.collection("clients").create<ClientRecord>({
        brand_name: brandName.trim(),
        engagement_type: engagement,
        cycle_type: isRetainer ? cycleType : "project_based",
        cycle_anchor_day: isRetainer && cycleType === "date_to_date" ? anchorDay : null,
        account_owner: owner || null,
        assigned_team: team,
        status,
        notes: notes.trim(),
      });

      if (isRetainer) {
        const batch = pb.createBatch();
        for (const [postType, qty] of Object.entries(quantities)) {
          if (qty > 0) {
            batch.collection("client_deliverables").create({ client: client.id, post_type: postType, quantity: qty });
          }
        }
        const created = await batch.send();
        const deliverables = created.map((r) => r.body as unknown as DeliverableRecord);

        const window = currentWindow(cycleType, anchorDay);
        if (window) await generateCycle(client, deliverables, window);
      }

      navigate(`/clients/${client.id}`);
    } catch (err) {
      setError(pbErrorMessage(err, "Could not create the client."));
      setBusy(false);
    }
  };

  const stepLabel = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-display text-xl font-semibold">Add client</h1>

      {/* stepper */}
      <div className="mt-4 flex items-center gap-1.5">
        {steps.map((label, i) => (
          <div key={label} className="flex flex-1 items-center gap-1.5">
            <div
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                i < step
                  ? "bg-brand-500 text-white"
                  : i === step
                    ? "border-2 border-brand-500 bg-surface text-brand-700"
                    : "border border-neutral-300 bg-surface text-neutral-400"
              }`}
            >
              {i < step ? <Check className="size-3.5" /> : i + 1}
            </div>
            <span className={`hidden text-xs font-medium sm:block ${i === step ? "text-brand-700" : "text-neutral-400"}`}>
              {label}
            </span>
            {i < steps.length - 1 && <div className="h-px flex-1 bg-neutral-200" />}
          </div>
        ))}
      </div>

      <div className="mt-5 rounded-xl border border-neutral-200 bg-surface p-6">
        {stepLabel === "Basics" && (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium">Brand name *</label>
              <input value={brandName} onChange={(e) => setBrandName(e.target.value)} autoFocus className={inputCls} placeholder="Dr. Anita Rao" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as ClientStatus)} className={inputCls}>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Notes</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={inputCls} />
            </div>
          </div>
        )}

        {stepLabel === "Engagement" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(Object.keys(ENGAGEMENT_LABELS) as EngagementType[]).map((type) => (
              <button
                key={type}
                onClick={() => setEngagement(type)}
                className={`rounded-lg border p-4 text-left transition-colors ${
                  engagement === type
                    ? "border-brand-400 bg-brand-50 ring-2 ring-brand-100"
                    : "border-neutral-200 hover:border-neutral-300"
                }`}
              >
                <div className="text-sm font-semibold">{ENGAGEMENT_LABELS[type]}</div>
                <div className="mt-1 text-xs text-neutral-500">
                  {type === "retainer" && "Recurring cycles with a deliverable quota"}
                  {type === "project" && "One-off scope, no content cycles"}
                  {type === "both" && "Retainer cycles plus project work"}
                </div>
              </button>
            ))}
          </div>
        )}

        {stepLabel === "Cycle" && (
          <div className="space-y-4">
            <div>
              <span className="mb-1.5 block text-sm font-medium">Cycle type</span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {RETAINER_CYCLE_TYPES.map((type) => (
                  <button
                    key={type}
                    onClick={() => setCycleType(type)}
                    className={`rounded-lg border p-4 text-left transition-colors ${
                      cycleType === type
                        ? "border-brand-400 bg-brand-50 ring-2 ring-brand-100"
                        : "border-neutral-200 hover:border-neutral-300"
                    }`}
                  >
                    <div className="text-sm font-semibold">{CYCLE_TYPE_LABELS[type]}</div>
                    <div className="mt-1 text-xs text-neutral-500">
                      {type === "calendar_monthly" && "1st to end of month"}
                      {type === "date_to_date" && "e.g. 10th to 10th"}
                      {type === "rolling_30" && "30 days from onboarding"}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {cycleType === "date_to_date" && (
              <div>
                <label className="mb-1 block text-sm font-medium">Anchor day (1–31)</label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={anchorDay}
                  onChange={(e) => setAnchorDay(Number(e.target.value))}
                  className={`${inputCls} max-w-32`}
                />
                <p className="mt-1 text-xs text-neutral-500">
                  {anchorDay >= 1 && anchorDay <= 31 ? `Cycles run ${anchorDay}th-to-${anchorDay}th.` : ""}
                </p>
              </div>
            )}

            {firstWindow && (
              <div className="rounded-md bg-brand-50 px-3 py-2 text-sm text-brand-800">
                First cycle: <strong>{firstWindow.label}</strong> ({fmtDay(firstWindow.start, "MMM d")} →{" "}
                {fmtDay(firstWindow.end, "MMM d, yyyy")})
              </div>
            )}
          </div>
        )}

        {stepLabel === "Deliverables" && (
          <div>
            <p className="text-sm text-neutral-500">Deliverables per cycle — this is the quota.</p>
            <div className="mt-3 space-y-2">
              {postTypes.map((pt) => (
                <div key={pt.id} className="flex items-center justify-between rounded-md border border-neutral-200 px-3 py-2">
                  <span className="text-sm font-medium">{pt.name}</span>
                  <input
                    type="number"
                    min={0}
                    value={quantities[pt.id] ?? 0}
                    onChange={(e) => setQuantities((q) => ({ ...q, [pt.id]: Math.max(0, Number(e.target.value)) }))}
                    className="w-20 rounded-md border border-neutral-300 px-2 py-1.5 text-center text-sm outline-none focus:border-brand-500"
                  />
                </div>
              ))}
            </div>
            <div className="mt-3 text-right text-sm font-semibold">
              Total: {totalPosts} post{totalPosts === 1 ? "" : "s"} / cycle
            </div>
          </div>
        )}

        {stepLabel === "Team & review" && (
          <div className="space-y-5">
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
            <div>
              <span className="mb-1.5 block text-sm font-medium">Assigned team</span>
              <p className="mb-2 text-xs text-neutral-500">
                Only these people (plus admins/managers) can see this client's work.
              </p>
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
                    <span>
                      {u.full_name}
                      {u.position ? <span className="text-neutral-400"> · {u.position}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="rounded-md bg-neutral-50 px-4 py-3 text-sm">
              <div className="font-semibold">{brandName || "—"}</div>
              <div className="mt-1 text-neutral-600">
                {ENGAGEMENT_LABELS[engagement]}
                {isRetainer && ` · ${CYCLE_TYPE_LABELS[cycleType]}${cycleType === "date_to_date" ? ` (day ${anchorDay})` : ""}`}
                {isRetainer && ` · ${totalPosts} posts/cycle`}
              </div>
              {isRetainer && firstWindow && (
                <div className="mt-1 text-neutral-600">
                  On create: cycle <strong>{firstWindow.label}</strong> is generated and {totalPosts} slots are
                  auto-distributed across it.
                </div>
              )}
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-neutral-200 pt-4">
          <button
            onClick={() => (step === 0 ? navigate("/clients") : setStep((s) => s - 1))}
            className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50"
          >
            <ArrowLeft className="size-4" /> {step === 0 ? "Cancel" : "Back"}
          </button>
          {isLast ? (
            <button
              onClick={create}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
            >
              {busy ? "Creating…" : "Create client"}
            </button>
          ) : (
            <button
              onClick={next}
              className="flex items-center gap-1.5 rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
            >
              Next <ArrowRight className="size-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
