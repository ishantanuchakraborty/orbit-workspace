import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  addDays,
  addMonths,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import MobilePostCard, { mobilePostTitle } from "./MobilePostCard";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { todayLocal } from "../lib/dates";
import { STAGE_CHIP } from "../lib/stages";
import type { ContentItemRecord } from "../lib/types";

function Chip({ item, draggable, onClick }: { item: ContentItemRecord; draggable: boolean; onClick: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.id,
    disabled: !draggable,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onClick}
      style={{ transform: CSS.Translate.toString(transform) }}
      title={`${item.expand?.post_type?.name} — ${item.expand?.client?.brand_name}`}
      className={`truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${STAGE_CHIP[item.stage]} ${
        draggable ? "cursor-grab" : "cursor-pointer"
      } ${isDragging ? "z-50 opacity-80 ring-2 ring-brand-300" : ""}`}
    >
      {item.expand?.post_type?.name}
      {item.is_extra && " ⚠"} · {item.expand?.client?.brand_name}
    </div>
  );
}

function DayCell({
  day,
  monthRef,
  items,
  draggable,
  onItemClick,
}: {
  day: Date;
  monthRef: Date;
  items: ContentItemRecord[];
  draggable: boolean;
  onItemClick: (id: string) => void;
}) {
  const id = `day-${format(day, "yyyy-MM-dd")}`;
  const { setNodeRef, isOver } = useDroppable({ id });
  const inMonth = isSameMonth(day, monthRef);
  const isToday = isSameDay(day, todayLocal());
  return (
    <div
      ref={setNodeRef}
      className={`min-h-24 border-b border-r border-neutral-200 p-1 ${inMonth ? "bg-surface" : "bg-neutral-50"} ${
        isOver ? "bg-brand-50 ring-1 ring-inset ring-brand-300" : ""
      }`}
    >
      <div
        className={`mb-1 flex size-5 items-center justify-center rounded-full text-[11px] ${
          isToday ? "bg-brand-500 font-semibold text-white" : inMonth ? "text-neutral-600" : "text-neutral-300"
        }`}
      >
        {day.getDate()}
      </div>
      <div className="space-y-0.5">
        {items.map((item) => (
          <Chip key={item.id} item={item} draggable={draggable} onClick={() => onItemClick(item.id)} />
        ))}
      </div>
    </div>
  );
}

function UnscheduledTray({
  items,
  draggable,
  onItemClick,
}: {
  items: ContentItemRecord[];
  draggable: boolean;
  onItemClick: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: "unscheduled" });
  return (
    <div
      ref={setNodeRef}
      className={`mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-dashed px-3 py-2 ${
        isOver ? "border-brand-300 bg-brand-50" : "border-neutral-300 bg-neutral-50"
      }`}
    >
      <span className="text-xs font-medium text-neutral-500">Unscheduled ({items.length})</span>
      {items.map((item) => (
        <Chip key={item.id} item={item} draggable={draggable} onClick={() => onItemClick(item.id)} />
      ))}
    </div>
  );
}

interface Props {
  items: ContentItemRecord[];
  onItemClick: (id: string) => void;
  onChanged: () => void;
  onFlash: (msg: string) => void;
  /** Jump here when the cycle being viewed changes — otherwise picking a past
   *  cycle opens on this month and looks empty. */
  focusMonth?: Date | null;
}

export default function ContentCalendar({ items, onItemClick, onChanged, onFlash, focusMonth }: Props) {
  const { user } = useAuth();
  // The SMM owns the calendar (§8); designers/editors view it read-only.
  const canReschedule = hasRole(user, "admin", "manager", "smm");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const saving = useRef(false);
  const [pendingDate, setPendingDate] = useState(false);
  const [month, setMonth] = useState(() => startOfMonth(focusMonth ?? todayLocal()));

  // keyed on the month string so manual month-stepping isn't undone by a re-render
  const focusKey = focusMonth ? format(focusMonth, "yyyy-MM") : "";
  useEffect(() => {
    // back to "no focus" (the live cycle) means back to today
    setMonth(startOfMonth(focusKey ? new Date(`${focusKey}-01T00:00:00`) : todayLocal()));
  }, [focusKey]);
  // a drop's pointerup still fires a click on the chip — swallow it
  const dragEndAt = useRef(0);

  const handleItemClick = (id: string) => {
    if (Date.now() - dragEndAt.current < 250) return;
    onItemClick(id);
  };

  const days = useMemo(() => {
    const first = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
    return Array.from({ length: 42 }, (_, i) => addDays(first, i));
  }, [month]);

  const byDay = useMemo(() => {
    const map: Record<string, ContentItemRecord[]> = {};
    for (const item of items) {
      if (!item.publish_date) continue;
      (map[item.publish_date.slice(0, 10)] ??= []).push(item);
    }
    return map;
  }, [items]);

  const unscheduled = items.filter((i) => !i.publish_date);

  const moveDate = async (item: ContentItemRecord, date: string | null) => {
    if (!canReschedule || saving.current) return;
    const current = item.publish_date ? item.publish_date.slice(0, 10) : null;
    if (date === current) return;
    saving.current = true;
    setPendingDate(true);
    try {
      await pb.collection("content_items").update(item.id, {
        publish_date: date ? `${date} 00:00:00.000Z` : null,
      });
      await onChanged();
    } catch {
      onFlash("Could not reschedule that item.");
    } finally {
      saving.current = false;
      setPendingDate(false);
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    dragEndAt.current = Date.now();
    const over = event.over?.id as string | undefined;
    const item = items.find((entry) => entry.id === event.active.id);
    if (over && item) void moveDate(item, over === "unscheduled" ? null : over.replace("day-", ""));
  };

  const mobileDates = days.filter((day) => isSameMonth(day, month) && byDay[format(day, "yyyy-MM-dd")]?.length);
  const mobileCard = (item: ContentItemRecord) => <MobilePostCard key={item.id} item={item} onOpen={() => onItemClick(item.id)}>
    {canReschedule && <label className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)] items-center gap-2 text-xs font-medium">
      <span>Publish date</span>
      <input type="date" value={item.publish_date?.slice(0, 10) || ""} aria-label={"Publish date for " + mobilePostTitle(item)} disabled={pendingDate}
        onChange={(event) => void moveDate(item, event.currentTarget.value || null)} className="w-full min-w-0 rounded-md border border-neutral-300 bg-surface p-1.5 text-base disabled:opacity-50" />
    </label>}
  </MobilePostCard>;

  return (
    <>
    <section aria-label="Mobile content calendar" className="space-y-3 md:hidden">
      <div className="flex items-center justify-between gap-1 rounded-xl border border-neutral-200 bg-surface p-2">
        <h2 aria-live="polite" className="min-w-0 flex-1 pl-1 font-display text-sm font-semibold">{format(month, "MMMM yyyy")}</h2>
        <button type="button" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))} className="grid size-10 shrink-0 place-items-center rounded-md border border-neutral-200"><ChevronLeft aria-hidden="true" className="size-4" /></button>
        <button type="button" onClick={() => setMonth(startOfMonth(todayLocal()))} className="min-h-10 shrink-0 rounded-md border border-neutral-200 px-2 text-sm">Today</button>
        <button type="button" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))} className="grid size-10 shrink-0 place-items-center rounded-md border border-neutral-200"><ChevronRight aria-hidden="true" className="size-4" /></button>
      </div>
      {mobileDates.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 bg-surface p-4 text-sm text-neutral-600">No scheduled posts this month match these filters.</p>}
      {mobileDates.map((day) => {
        const key = format(day, "yyyy-MM-dd");
        return <section key={key} aria-label={format(day, "EEEE, d MMMM")} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">{format(day, "EEE, d MMM")}</h3>
          {byDay[key].map(mobileCard)}
        </section>;
      })}
      {unscheduled.length > 0 && <section aria-label="Unscheduled" className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">Unscheduled ({unscheduled.length})</h3>
        {unscheduled.map(mobileCard)}
      </section>}
    </section>
    <div className="hidden md:block">
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      {(unscheduled.length > 0 || canReschedule) && (
        <UnscheduledTray items={unscheduled} draggable={canReschedule} onItemClick={handleItemClick} />
      )}

      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-2.5">
          <h2 className="font-display text-sm font-semibold">{format(month, "MMMM yyyy")}</h2>
          <div className="flex items-center gap-1">
            <button onClick={() => setMonth((m) => addMonths(m, -1))} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100">
              <ChevronLeft className="size-4" />
            </button>
            <button onClick={() => setMonth(startOfMonth(todayLocal()))} className="rounded-md px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100">
              Today
            </button>
            <button onClick={() => setMonth((m) => addMonths(m, 1))} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100">
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
        <div className="grid min-w-[640px] grid-cols-7 border-b border-neutral-200 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="py-1.5">
              {d}
            </div>
          ))}
        </div>
        <div className="grid min-w-[640px] grid-cols-7">
          {days.map((day) => (
            <DayCell
              key={day.toISOString()}
              day={day}
              monthRef={month}
              items={byDay[format(day, "yyyy-MM-dd")] ?? []}
              draggable={canReschedule}
              onItemClick={handleItemClick}
            />
          ))}
        </div>
      </div>
    </DndContext>
    </div>
    </>
  );
}
