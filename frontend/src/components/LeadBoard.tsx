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
import { fmtDay, pbToDate, todayLocal } from "../lib/dates";
import { LEAD_STAGE_LABELS, LEAD_STAGE_ORDER, type LeadRecord, type LeadStage } from "../lib/types";

// column accent per stage (won green, lost red)
const COL_ACCENT: Record<LeadStage, string> = {
  new: "text-neutral-500",
  contacted: "text-blue-700",
  qualified: "text-violet-700",
  proposal: "text-amber-700",
  won: "text-success",
  lost: "text-danger",
};

function Card({ lead, showOwner, onClick }: { lead: LeadRecord; showOwner: boolean; onClick: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: lead.id });
  const overdue =
    !!lead.follow_up_date &&
    pbToDate(lead.follow_up_date) <= todayLocal() &&
    lead.stage !== "won" &&
    lead.stage !== "lost";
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
      <div className="truncate text-sm font-medium">{lead.name}</div>
      {lead.contact && <div className="mt-0.5 truncate text-xs text-neutral-500">{lead.contact}</div>}
      {lead.expand?.source_form && (
        <div className="mt-0.5 truncate text-[11px] text-neutral-400">via {lead.expand.source_form.title}</div>
      )}
      <div className="mt-1.5 flex items-center justify-between">
        <span className={`text-[11px] ${overdue ? "font-semibold text-danger" : "text-neutral-400"}`}>
          {lead.follow_up_date ? fmtDay(lead.follow_up_date) : "no follow-up"}
          {overdue && " ⚠"}
        </span>
        {showOwner && lead.expand?.owner && (
          <span
            title={lead.expand.owner.full_name}
            className="flex size-5 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700"
          >
            {lead.expand.owner.full_name?.[0]?.toUpperCase()}
          </span>
        )}
      </div>
    </div>
  );
}

function Column({
  stage,
  leads,
  showOwner,
  onLeadClick,
}: {
  stage: LeadStage;
  leads: LeadRecord[];
  showOwner: boolean;
  onLeadClick: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <div className="flex w-60 shrink-0 flex-col">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className={`text-xs font-semibold uppercase tracking-wide ${COL_ACCENT[stage]}`}>
          {LEAD_STAGE_LABELS[stage]}
        </span>
        <span className="rounded-full bg-neutral-200 px-1.5 text-xs font-medium text-neutral-600">{leads.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={`min-h-24 flex-1 space-y-2 rounded-xl border p-2 transition-colors ${
          isOver ? "border-brand-300 bg-brand-50" : "border-transparent bg-neutral-200/50"
        }`}
      >
        {leads.map((lead) => (
          <Card key={lead.id} lead={lead} showOwner={showOwner} onClick={() => onLeadClick(lead.id)} />
        ))}
      </div>
    </div>
  );
}

interface Props {
  leads: LeadRecord[];
  showOwner: boolean; // owner avatars for admin/manager
  onLeadClick: (id: string) => void;
  onChanged: () => void;
}

export default function LeadBoard({ leads, showOwner, onLeadClick, onChanged }: Props) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [pending, setPending] = useState(false);
  const dragEndAt = useRef(0);

  // a drop's pointerup still fires a click on the card — swallow it
  const handleClick = (id: string) => {
    if (Date.now() - dragEndAt.current < 250) return;
    onLeadClick(id);
  };

  const onDragEnd = async (e: DragEndEvent) => {
    dragEndAt.current = Date.now();
    const target = e.over?.id as LeadStage | undefined;
    const lead = leads.find((l) => l.id === e.active.id);
    if (!target || !lead || target === lead.stage || pending) return;
    setPending(true);
    try {
      // PB enforces who may update (admin/manager or the lead's owner)
      await pb.collection("leads").update(lead.id, { stage: target });
      onChanged();
    } finally {
      setPending(false);
    }
  };

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-3">
        {LEAD_STAGE_ORDER.map((stage) => (
          <Column
            key={stage}
            stage={stage}
            leads={leads.filter((l) => l.stage === stage)}
            showOwner={showOwner}
            onLeadClick={handleClick}
          />
        ))}
      </div>
    </DndContext>
  );
}
