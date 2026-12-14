import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import { fmtDay } from "../lib/dates";
import ProjectFormModal from "../components/ProjectFormModal";
import {
  PROJECT_STATUS_LABELS,
  type ProjectRecord,
  type ProjectTaskRecord,
} from "../lib/types";

export const PROJECT_STATUS_STYLE: Record<string, string> = {
  planning: "bg-neutral-100 text-neutral-600",
  active: "bg-green-100 text-green-700",
  on_hold: "bg-amber-100 text-amber-700",
  done: "bg-sky-100 text-sky-700",
};

export default function Projects() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canManage = hasRole(user, "admin", "manager");
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [tasks, setTasks] = useState<ProjectTaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, t] = await Promise.all([
        pb.collection("projects").getFullList<ProjectRecord>({ sort: "-created", expand: "client" }),
        pb.collection("project_tasks").getFullList<ProjectTaskRecord>({ fields: "id,project,status" }),
      ]);
      setProjects(p);
      setTasks(t);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold">Projects</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {projects.length} project{projects.length === 1 ? "" : "s"}
          </p>
        </div>
        {canManage && (
          <button
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
          >
            <Plus className="size-4" /> New project
          </button>
        )}
      </div>

      <div className="mt-5 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <table className="w-full min-w-[600px] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-2.5">Project</th>
              <th className="px-4 py-2.5">Client</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Timeline</th>
              <th className="px-4 py-2.5">Tasks</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-neutral-400">
                  Loading…
                </td>
              </tr>
            ) : projects.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-neutral-400">
                  No projects yet{canManage ? " — create the first one." : "."}
                </td>
              </tr>
            ) : (
              projects.map((p) => {
                const pTasks = tasks.filter((t) => t.project === p.id);
                const done = pTasks.filter((t) => t.status === "done").length;
                return (
                  <tr key={p.id} className="border-b border-neutral-100 last:border-0 hover:bg-neutral-50">
                    <td className="px-4 py-3">
                      <Link to={`/projects/${p.id}`} className="font-medium text-brand-700 hover:underline">
                        {p.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-neutral-600">{p.expand?.client?.brand_name}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${PROJECT_STATUS_STYLE[p.status]}`}>
                        {PROJECT_STATUS_LABELS[p.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {p.start_date ? fmtDay(p.start_date) : "—"} → {p.target_end_date ? fmtDay(p.target_end_date) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      {pTasks.length === 0 ? (
                        <span className="text-neutral-400">—</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-neutral-200">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{ width: `${(done / pTasks.length) * 100}%` }}
                            />
                          </div>
                          <span className="text-xs text-neutral-500">
                            {done}/{pTasks.length}
                          </span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {createOpen && (
        <ProjectFormModal
          onClose={() => setCreateOpen(false)}
          onSaved={(p) => navigate(`/projects/${p.id}`)}
        />
      )}
    </div>
  );
}
