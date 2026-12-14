import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Plus, Trash2, X } from "lucide-react";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { pbErrorMessage } from "../lib/errors";
import { fmtDay, pbToDate, todayLocal } from "../lib/dates";
import RichTextEditor from "../components/RichTextEditor";
import CommentsThread from "../components/CommentsThread";
import DriveAssets from "../components/DriveAssets";
import ProjectFormModal from "../components/ProjectFormModal";
import { PROJECT_STATUS_STYLE } from "./Projects";
import {
  PROJECT_STATUS_LABELS,
  TASK_STATUS_LABELS,
  type ProjectRecord,
  type ProjectTaskRecord,
  type TaskStatus,
  type UserRecord,
} from "../lib/types";

const TASK_STATUS_STYLE: Record<TaskStatus, string> = {
  todo: "bg-neutral-100 text-neutral-600",
  in_progress: "bg-blue-100 text-blue-700",
  review: "bg-violet-100 text-violet-700",
  done: "bg-green-100 text-green-700",
};

const inputCls =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-neutral-50 disabled:text-neutral-500";

function TaskModal({
  project,
  existing,
  milestones,
  onClose,
  onSaved,
}: {
  project: ProjectRecord;
  existing?: ProjectTaskRecord;
  milestones: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user } = useAuth();
  const canManage = hasRole(user, "admin", "manager");
  const isAssignee = !!existing && existing.assignee === user?.id;
  // API rule: update = admin/manager or assignee. Assignees get status only.
  const canEditAll = canManage;
  const canEditStatus = canManage || isAssignee;

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [milestone, setMilestone] = useState(existing?.milestone ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [assignee, setAssignee] = useState(existing?.assignee ?? "");
  const [status, setStatus] = useState<TaskStatus>(existing?.status ?? "todo");
  const [dueDate, setDueDate] = useState(existing?.due_date?.slice(0, 10) ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pb.collection("users").getFullList<UserRecord>({ filter: "active = true", sort: "full_name" }).then(setUsers);
  }, []);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (canEditAll && !title.trim()) {
      setError("Task title is required.");
      return;
    }
    setBusy(true);
    try {
      if (existing) {
        const payload: Record<string, unknown> = canEditAll
          ? {
              title: title.trim(),
              milestone: milestone.trim(),
              description,
              assignee: assignee || null,
              status,
              due_date: dueDate ? `${dueDate} 00:00:00.000Z` : null,
            }
          : { status }; // assignee lane: status only
        await pb.collection("project_tasks").update(existing.id, payload);
      } else {
        await pb.collection("project_tasks").create({
          project: project.id,
          title: title.trim(),
          milestone: milestone.trim(),
          description,
          assignee: assignee || null,
          status,
          due_date: dueDate ? `${dueDate} 00:00:00.000Z` : null,
        });
      }
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the task."));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!existing || !confirm(`Delete task "${existing.title}"?`)) return;
    setBusy(true);
    try {
      await pb.collection("project_tasks").delete(existing.id);
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not delete the task."));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-12">
      <form onSubmit={onSubmit} className="w-full max-w-lg space-y-4 rounded-xl bg-surface p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">
            {existing ? (canEditAll ? "Edit task" : existing.title) : "Add task"}
          </h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-sm font-medium">Title *</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEditAll} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Milestone</label>
            <input
              value={milestone}
              onChange={(e) => setMilestone(e.target.value)}
              disabled={!canEditAll}
              list="milestones"
              placeholder="e.g. Design"
              className={inputCls}
            />
            <datalist id="milestones">
              {milestones.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Assignee</label>
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={!canEditAll} className={inputCls}>
              <option value="">— unassigned —</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)} disabled={!canEditStatus} className={inputCls}>
              {(Object.keys(TASK_STATUS_LABELS) as TaskStatus[]).map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Due date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!canEditAll} className={inputCls} />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">Description</label>
          <RichTextEditor content={description} editable={canEditAll} onChange={setDescription} />
        </div>

        {existing && (
          <div className="border-t border-neutral-200 pt-4">
            <DriveAssets parent={{ project_task: existing.id }} />
          </div>
        )}

        {existing && (
          <div className="border-t border-neutral-200 pt-4">
            <CommentsThread parentField="project_task" parentId={existing.id} />
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex items-center justify-between border-t border-neutral-200 pt-4">
          {existing && canManage ? (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="flex items-center gap-1 rounded-md px-2.5 py-2 text-sm font-medium text-danger hover:bg-red-50"
            >
              <Trash2 className="size-4" /> Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
              Cancel
            </button>
            {(canEditAll || canEditStatus) && (
              <button type="submit" disabled={busy} className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
                {busy ? "Saving…" : "Save"}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const canManage = hasRole(user, "admin", "manager");

  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [tasks, setTasks] = useState<ProjectTaskRecord[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [taskModal, setTaskModal] = useState<{ open: boolean; existing?: ProjectTaskRecord }>({ open: false });

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [p, t] = await Promise.all([
        pb.collection("projects").getOne<ProjectRecord>(id, { expand: "client" }),
        pb.collection("project_tasks").getFullList<ProjectTaskRecord>({
          filter: `project = "${id}"`,
          sort: "due_date",
          expand: "assignee",
        }),
      ]);
      setProject(p);
      setTasks(t);
    } catch {
      setNotFound(true);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (notFound)
    return (
      <div className="text-sm text-neutral-500">
        Project not found or you don't have access.{" "}
        <Link to="/projects" className="text-brand-700 hover:underline">
          Back to projects
        </Link>
      </div>
    );
  if (!project) return <div className="text-sm text-neutral-400">Loading…</div>;

  const milestones = [...new Set(tasks.map((t) => t.milestone).filter(Boolean))];
  const grouped: [string, ProjectTaskRecord[]][] = [
    ...milestones.map((m): [string, ProjectTaskRecord[]] => [m, tasks.filter((t) => t.milestone === m)]),
    ...(tasks.some((t) => !t.milestone) ? [["No milestone", tasks.filter((t) => !t.milestone)] as [string, ProjectTaskRecord[]]] : []),
  ];
  const done = tasks.filter((t) => t.status === "done").length;
  const today = todayLocal();

  return (
    <div>
      <Link to="/projects" className="flex w-fit items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
        <ArrowLeft className="size-4" /> Projects
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">{project.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-neutral-500">
            <Link to={`/clients/${project.client}`} className="text-brand-700 hover:underline">
              {project.expand?.client?.brand_name}
            </Link>
            <span>·</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${PROJECT_STATUS_STYLE[project.status]}`}>
              {PROJECT_STATUS_LABELS[project.status]}
            </span>
            {(project.start_date || project.target_end_date) && (
              <>
                <span>·</span>
                <span>
                  {project.start_date ? fmtDay(project.start_date) : "?"} →{" "}
                  {project.target_end_date ? fmtDay(project.target_end_date, "MMM d, yyyy") : "?"}
                </span>
              </>
            )}
            {tasks.length > 0 && (
              <>
                <span>·</span>
                <span>
                  {done}/{tasks.length} tasks done
                </span>
              </>
            )}
          </div>
          {project.description && <p className="mt-2 max-w-2xl text-sm text-neutral-600">{project.description}</p>}
        </div>
        <div className="flex gap-2">
          {canManage && (
            <>
              <button
                onClick={() => setEditOpen(true)}
                className="flex items-center gap-1.5 rounded-md border border-neutral-300 px-3.5 py-2 text-sm font-medium hover:bg-neutral-50"
              >
                <Pencil className="size-4" /> Edit
              </button>
              <button
                onClick={() => setTaskModal({ open: true })}
                className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
              >
                <Plus className="size-4" /> Add task
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mt-5 space-y-5">
        {tasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 bg-surface p-10 text-center text-sm text-neutral-400">
            No tasks yet{canManage ? " — add the first one." : "."}
          </div>
        ) : (
          grouped.map(([milestone, mTasks]) => (
            <div key={milestone} className="overflow-hidden rounded-xl border border-neutral-200 bg-surface">
              <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-4 py-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{milestone}</h2>
                <span className="text-xs text-neutral-400">
                  {mTasks.filter((t) => t.status === "done").length}/{mTasks.length}
                </span>
              </div>
              <div className="divide-y divide-neutral-100">
                {mTasks.map((task) => {
                  const overdue =
                    !!task.due_date && task.status !== "done" && pbToDate(task.due_date) < today;
                  return (
                    <button
                      key={task.id}
                      onClick={() => setTaskModal({ open: true, existing: task })}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50"
                    >
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${TASK_STATUS_STYLE[task.status]}`}
                      >
                        {TASK_STATUS_LABELS[task.status]}
                      </span>
                      <span className={`min-w-0 flex-1 truncate text-sm ${task.status === "done" ? "text-neutral-400 line-through" : ""}`}>
                        {task.title}
                      </span>
                      {task.due_date && (
                        <span className={`shrink-0 text-xs ${overdue ? "font-semibold text-danger" : "text-neutral-400"}`}>
                          {fmtDay(task.due_date)}
                          {overdue && " ⚠"}
                        </span>
                      )}
                      {task.expand?.assignee && (
                        <span
                          title={task.expand.assignee.full_name}
                          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700"
                        >
                          {task.expand.assignee.full_name?.[0]?.toUpperCase()}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {editOpen && (
        <ProjectFormModal
          existing={project}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            load();
          }}
        />
      )}
      {taskModal.open && (
        <TaskModal
          project={project}
          existing={taskModal.existing}
          milestones={milestones}
          onClose={() => setTaskModal({ open: false })}
          onSaved={() => {
            setTaskModal({ open: false });
            load();
          }}
        />
      )}
    </div>
  );
}
