import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, MessageCircle } from "lucide-react";
import { hasInternalRole, hasRole, useAuth } from "../lib/auth";
import { pb } from "../lib/pb";
import type { UserRecord } from "../lib/types";

type Choice = "on" | "off";
type AlertState = {
  preference: Choice | "unset";
  legacy_opt_in: boolean;
  has_active_work_number: boolean;
  consent_matches_number: boolean;
  transport_enabled: boolean;
  transport_configured: boolean;
};

const input = "mt-1 block w-full min-w-0 rounded-md border border-neutral-300 bg-surface px-3 py-2 text-base";
const plain = "min-h-10 rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50";

function statusText(state: AlertState) {
  if (state.preference === "off") return "Off";
  if (state.preference === "on") {
    return state.consent_matches_number ? "Opted in" : "Paused · work number needs confirmation";
  }
  return state.legacy_opt_in ? "Opted in via previous setup" : "Not opted in";
}

export default function TeamReviewWhatsApp({ members }: { members: UserRecord[] }) {
  const { user } = useAuth();
  const canManage = hasRole(user, "admin", "manager");
  const [open, setOpen] = useState(false);
  const [member, setMember] = useState("");
  const [state, setState] = useState<AlertState | null>(null);
  const [choice, setChoice] = useState<Choice | "">("");
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const saving = useRef(false);
  const id = canManage && member ? member : user?.id || "";
  const own = id === user?.id;
  const endpoint = "/api/orbit/team/" + encodeURIComponent(id) + "/review-whatsapp";

  useEffect(() => {
    if (!open || !id) return;
    let alive = true;
    setState(null);
    setChoice("");
    setConsent(false);
    setError("");
    setNotice("");
    setLoading(true);
    pb.send<AlertState>(endpoint, { requestKey: null }).then((result) => {
      if (alive) setState(result);
    }).catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : "Couldn’t load review alerts.");
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, id, endpoint, revision]);

  const changes = !!choice && !!state && (choice !== state.preference || (choice === "on" && !state.consent_matches_number));
  const valid = !!state && changes && (choice === "off" || (choice === "on" && state.has_active_work_number && consent));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || saving.current) return;
    saving.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await pb.send<AlertState>(endpoint, {
        method: "POST", body: { preference: choice, consent: choice === "on" && consent }, requestKey: null,
      });
      setState(result);
      setChoice("");
      setConsent(false);
      setNotice(result.preference === "off"
        ? "Turned off. Queued alerts were skipped; an alert already sending may still arrive."
        : "Opt-in saved. Only eligible future reviews can send alerts.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save the preference.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (!user || !hasInternalRole(user)) return null;
  return (
    <section className="mt-4 min-w-0 rounded-xl border border-neutral-200 bg-surface" aria-label="Review alerts on WhatsApp">
      <button type="button" disabled={busy} aria-expanded={open} aria-controls="team-review-whatsapp-settings"
        onClick={() => setOpen((value) => !value)} className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-500">
        <MessageCircle className="size-4 shrink-0 text-brand-700" aria-hidden="true" />
        <span className="min-w-0 flex-1">Review alerts on WhatsApp</span>
        <ChevronDown className={"size-4 shrink-0 text-neutral-500 " + (open ? "rotate-180" : "")} aria-hidden="true" />
      </button>
      {open && (
        <form id="team-review-whatsapp-settings" onSubmit={save} className="space-y-3 border-t border-neutral-200 p-3 text-sm sm:p-4">
          <p className="text-neutral-600">Get a WhatsApp message for client approvals or change requests you’re allowed to see. This doesn’t change assignment reminders.</p>
          {canManage && <label className="block min-w-0 font-medium">Staff member
            <select className={input} value={id} disabled={busy} onChange={(event) => setMember(event.currentTarget.value)}>
              <option value={user.id}>Me · {user.full_name}</option>
              {members.filter((staff) => staff.id !== user.id && hasInternalRole(staff)).map((staff) =>
                <option key={staff.id} value={staff.id}>{staff.full_name}{staff.active ? "" : " (inactive)"}</option>)}
            </select>
          </label>}
          {loading && <p role="status" className="text-neutral-600">Loading alert preferences…</p>}
          {state && <>
            <div className="space-y-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2">
              <p className="font-semibold">{statusText(state)}</p>
              {!state.transport_configured && <p className="text-neutral-600">
                {state.transport_enabled ? "Workspace WhatsApp delivery isn’t fully configured yet." : "Workspace WhatsApp review alerts are switched off. You can still save a preference."}
              </p>}
              {!state.has_active_work_number && <p className="text-neutral-600">An active account and a valid saved work WhatsApp number are needed to turn alerts on.</p>}
            </div>
            <label className="block font-medium">Alert preference
              <select className={input} value={choice} disabled={busy} onChange={(event) => { setChoice(event.currentTarget.value as Choice | ""); setConsent(false); setNotice(""); }}>
                <option value="">Choose On or Off</option>
                <option value="on" disabled={!state.has_active_work_number}>On</option>
                <option value="off">Off</option>
              </select>
            </label>
            {choice === "on" && <label className="flex items-start gap-2 rounded-lg border border-neutral-200 p-3">
              <input type="checkbox" checked={consent} disabled={busy} className="mt-0.5 size-4 shrink-0 accent-brand-500"
                onChange={(event) => setConsent(event.currentTarget.checked)} />
              <span>{own ? "I opt in to review alerts on my saved work WhatsApp number." : "I confirmed this staff member explicitly opted in on their saved work WhatsApp number."}</span>
            </label>}
            <button type="submit" disabled={!valid || busy} className={plain}>{busy ? "Saving…" : "Save alert preference"}</button>
          </>}
          {notice && <p role="status" className="text-success">{notice}</p>}
          {error && <p role="alert" className="text-danger">{error} {!state && !loading && <button type="button" onClick={() => setRevision((n) => n + 1)} className="underline">Retry</button>}</p>}
        </form>
      )}
    </section>
  );
}
