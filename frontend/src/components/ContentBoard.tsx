import { useRef, useState } from "react";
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
import { pb } from "../lib/pb";
import MobileContentBoard from "./MobileContentBoard";
import { useAuth } from "../lib/auth";
import { canMove } from "../lib/stages";
import { fmtDay } from "../lib/dates";
import {
  STAGE_LABELS,
  STAGE_ORDER,
  type ContentItemRecord,
  type Stage,
} from "../lib/types";

const PRIORITY_DOT: Record<string, string> = {
  high: "bg-red-500",
  normal: "bg-amber-400",
  low: "bg-neutral-300",
};

function Card({ item, onClick }: { item: ContentItemRecord; onClick: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onClick}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={`cursor-grab rounded-lg border border-neutral-200 bg-surface p-2.5 shadow-sm transition-shadow hover:shadow ${
        isDragging ? "z-50 opacity-80 shadow-lg" : ""
      }`}
    >
      <div className="flex items-center gap-1.5">
        {item.priority && <span className={`size-1.5 rounded-full ${PRIORITY_DOT[item.priority]}`} />}
        <span className="text-xs font-semibold">{item.expand?.post_type?.name}</span>
        {item.is_extra && (
          <span className="rounded-full bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-700">EXTRA</span>
        )}
      </div>
      <div className="mt-0.5 truncate text-xs text-neutral-500">{item.expand?.client?.brand_name}</div>
      {(item.post_concept || item.heading) && (
        <div className="mt-1 line-clamp-2 text-xs text-neutral-700">{item.post_concept || item.heading}</div>
      )}
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-[11px] text-neutral-400">
          {item.publish_date ? `↑ ${fmtDay(item.publish_date)}` : "no date"}
        </span>
        {item.expand?.assignee && (
          <span
            title={item.expand.assignee.full_name}
            className="flex size-5 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700"
          >
            {item.expand.assignee.full_name?.[0]?.toUpperCase()}
          </span>
        )}
      </div>
    </div>
  );
}

function Column({ stage, items, onItemClick }: { stage: Stage; items: ContentItemRecord[]; onItemClick: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <div className="flex w-64 shrink-0 flex-col">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{STAGE_LABELS[stage]}</span>
        <span className="rounded-full bg-neutral-200 px-1.5 text-xs font-medium text-neutral-600">{items.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={`flex-1 space-y-2 rounded-xl border p-2 transition-colors ${
          isOver ? "border-brand-300 bg-brand-50" : "border-transparent bg-neutral-200/50"
        }`}
      >
        {items.map((item) => (
          <Card key={item.id} item={item} onClick={() => onItemClick(item.id)} />
        ))}
      </div>
    </div>
  );
}

interface Props {
  items: ContentItemRecord[];
  onItemClick: (id: string) => void;
  onChanged: () => void;
  onFlash: (msg: string) => void;
  mobileStage: Stage | "";
  onMobileStage: (stage: Stage) => void;
  loading?: boolean;
  onResetMobile?: () => void;
}

export default function ContentBoard({ items, onItemClick, onChanged, onFlash, mobileStage, onMobileStage, loading, onResetMobile }: Props) {
  const { user } = useAuth();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [pending, setPending] = useState(false);
  const moving = useRef(false);
  // a drop's pointerup still fires a click on the card — swallow it
  const dragEndAt = useRef(0);

  const handleItemClick = (id: string) => {
    if (Date.now() - dragEndAt.current < 250) return;
    onItemClick(id);
  };

  const moveStage = async (item: ContentItemRecord, target: Stage) => {
    if (moving.current || target === item.stage) return;
    if (!canMove(user, item.stage, target, item.assignee === user?.id)) {
      onFlash(`Your role can't move ${STAGE_LABELS[item.stage]} → ${STAGE_LABELS[target]}.`);
      return;
    }
    moving.current = true;
    setPending(true);
    try {
      await pb.collection("content_items").update(item.id, { stage: target });
      await onChanged();
    } catch {
      onFlash("Could not move that post. Refresh the page and try again.");
    } finally {
      moving.current = false;
      setPending(false);
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    dragEndAt.current = Date.now();
    const target = event.over?.id as Stage | undefined;
    const item = items.find((entry) => entry.id === event.active.id);
    if (target && item) void moveStage(item, target);
  };

  return (
    <>
    <div className="md:hidden">
      <MobileContentBoard items={items} selection={mobileStage} onSelect={onMobileStage} onOpen={onItemClick} onMove={(item, stage) => void moveStage(item, stage)} pending={pending} loading={loading} onReset={onResetMobile} />
    </div>
    <div className="hidden md:block">
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-3">
        {STAGE_ORDER.map((stage) => (
          <Column key={stage} stage={stage} items={items.filter((i) => i.stage === stage)} onItemClick={handleItemClick} />
        ))}
      </div>
    </DndContext>
    </div>
    </>
  );
}
