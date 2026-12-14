import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { format } from "date-fns";
import { pb } from "../lib/pb";
import { useAuth } from "../lib/auth";
import type { UserRecord } from "../lib/types";

export interface CommentRecord {
  id: string;
  author: string;
  body: string;
  created: string;
  expand?: { author?: UserRecord };
}

interface Props {
  parentField: "content_item" | "project_task";
  parentId: string;
  readOnly?: boolean;
}

export default function CommentsThread({ parentField, parentId, readOnly = false }: Props) {
  const { user } = useAuth();
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [draft, setDraft] = useState("");

  const load = useCallback(async () => {
    const list = await pb.collection("comments").getFullList<CommentRecord>({
      filter: `${parentField} = "${parentId}"`,
      sort: "created",
      expand: "author",
    });
    setComments(list);
  }, [parentField, parentId]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    if (readOnly || !draft.trim() || !user) return;
    await pb.collection("comments").create({
      author: user.id,
      body: draft.trim(),
      [parentField]: parentId,
    });
    setDraft("");
    load();
  };

  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
        Comments ({comments.length})
      </h3>
      <div className="mt-2 space-y-2.5">
        {comments.map((c) => (
          <div key={c.id} className="flex gap-2.5">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
              {c.expand?.author?.full_name?.[0]?.toUpperCase() ?? "?"}
            </div>
            <div className="min-w-0">
              <div className="text-xs text-neutral-400">
                <span className="font-medium text-neutral-700">{c.expand?.author?.full_name}</span> ·{" "}
                {format(new Date(c.created), "MMM d, HH:mm")}
              </div>
              <p className="whitespace-pre-wrap text-sm">{c.body}</p>
            </div>
          </div>
        ))}
      </div>
      {!readOnly && <div className="mt-3 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // don't submit an enclosing form (task modal)
              add();
            }
          }}
          placeholder="Write a comment…"
          className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          className="rounded-md bg-brand-500 px-3 text-white hover:bg-brand-600 disabled:opacity-50"
        >
          <Send className="size-4" />
        </button>
      </div>}
    </div>
  );
}
