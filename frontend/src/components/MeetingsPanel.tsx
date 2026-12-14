import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Lock, Users as UsersIcon } from "lucide-react";
import { format } from "date-fns";
import { pb } from "../lib/pb";
import { MEETING_TYPE_STYLE, isShared, meetingTypeLabel } from "../lib/meetings";
import type { MeetingRecord } from "../lib/types";

/**
 * Meetings linked to one client or CRM lead. Read-only here — editing stays on
 * the Calendar. API rules still apply, so a viewer only sees meetings they own
 * or that were shared with them; if none, the panel simply says so.
 */
export default function MeetingsPanel({
  clientId,
  leadId,
  compact,
}: {
  clientId?: string;
  leadId?: string;
  compact?: boolean;
}) {
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const target = clientId ? `client = "${clientId}"` : leadId ? `lead = "${leadId}"` : "";
    if (!target) return;
    setLoading(true);
    try {
      const list = await pb.collection("meetings").getFullList<MeetingRecord>({
        filter: target,
        sort: "-start",
        expand: "owner,shared_with",
      });
      setMeetings(list);
    } catch {
      setMeetings([]);
    } finally {
      setLoading(false);
    }
  }, [clientId, leadId]);

  useEffect(() => {
    load();
  }, [load]);

  const now = new Date();
  const body = (
    <div className="divide-y divide-neutral-100">
      {meetings.map((m) => {
        const past = new Date(m.start) < now;
        return (
          <div key={m.id} className={`flex items-center gap-3 px-3 py-2.5 ${past ? "opacity-60" : ""}`}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className={`rounded-full px-1.5 py-px text-[10px] font-medium ${MEETING_TYPE_STYLE[m.meeting_type]}`}>
                  {meetingTypeLabel(m)}
                </span>
                {isShared(m) ? (
                  <UsersIcon className="size-3 text-neutral-400" />
                ) : (
                  <Lock className="size-3 text-neutral-300" />
                )}
              </div>
              <div className="mt-0.5 truncate text-sm font-medium">{m.title}</div>
              {m.location && <div className="truncate text-xs text-neutral-400">{m.location}</div>}
            </div>
            <span className="shrink-0 text-xs text-neutral-500">
              {format(new Date(m.start), "d MMM, HH:mm")}
            </span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className={compact ? "" : "rounded-xl border border-neutral-200 bg-surface"}>
      <div className={`flex items-center justify-between ${compact ? "mb-2" : "border-b border-neutral-200 px-4 py-2"}`}>
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
          <CalendarDays className="size-3.5" /> Meetings ({meetings.length})
        </h3>
        <Link to="/calendar" className="text-xs font-medium text-brand-700 hover:underline">
          Calendar
        </Link>
      </div>
      {loading ? (
        <p className="px-3 py-4 text-center text-sm text-neutral-400">Loading…</p>
      ) : meetings.length === 0 ? (
        <p className="px-3 py-4 text-center text-sm text-neutral-400">No meetings linked yet.</p>
      ) : (
        body
      )}
    </div>
  );
}
