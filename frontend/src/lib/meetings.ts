import { MEETING_TYPE_LABELS, type MeetingRecord, type MeetingType } from "./types";

export const MEETING_TYPE_STYLE: Record<MeetingType, string> = {
  client: "bg-brand-100 text-brand-800",
  lead: "bg-violet-100 text-violet-700",
  cold: "bg-blue-100 text-blue-700",
  internal: "bg-neutral-200 text-neutral-600",
  other: "bg-neutral-100 text-neutral-600",
};

/**
 * Who the meeting is with: the linked client/lead when there is one, else the
 * free-text label (cold discovery and manual entries have no record behind
 * them). Links survive a client/lead deletion as an empty relation, so the
 * fallback keeps old meetings readable.
 */
export function meetingWith(m: MeetingRecord): string {
  return m.expand?.client?.brand_name || m.expand?.lead?.name || m.with_name || "";
}

export function meetingTypeLabel(m: MeetingRecord): string {
  return MEETING_TYPE_LABELS[m.meeting_type] ?? m.meeting_type;
}

export const isShared = (m: MeetingRecord) => (m.shared_with?.length ?? 0) > 0;
