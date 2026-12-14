import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Plus } from "lucide-react";
import { ACTIVE_CLIENT, ACTIVE_CLIENT_REL } from "../lib/archive";
import { pb } from "../lib/pb";
import { hasRole, useAuth } from "../lib/auth";
import QuotaBadge from "../components/QuotaBadge";
import {
  ENGAGEMENT_LABELS,
  type ClientRecord,
  type ContentItemRecord,
  type CycleRecord,
} from "../lib/types";

interface Row {
  client: ClientRecord;
  activeCycle?: CycleRecord;
  planned: number;
  published: number;
}

const STATUS_STYLE: Record<string, string> = {
  active: "bg-green-100 text-green-700",
  paused: "bg-amber-100 text-amber-700",
  churned: "bg-neutral-200 text-neutral-500",
};

export default function Clients() {
  const { user } = useAuth();
  const canManage = hasRole(user, "admin", "manager");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [clients, activeCycles] = await Promise.all([
          pb.collection("clients").getFullList<ClientRecord>({
            filter: ACTIVE_CLIENT,
            sort: "brand_name",
            expand: "account_owner,assigned_team",
          }),
          pb.collection("cycles").getFullList<CycleRecord>({ filter: `${ACTIVE_CLIENT_REL} && status = "active"` }),
        ]);

        const cycleIds = activeCycles.map((c) => c.id);
        let items: ContentItemRecord[] = [];
        if (cycleIds.length > 0) {
          items = await pb.collection("content_items").getFullList<ContentItemRecord>({
            filter: cycleIds.map((id) => `cycle = "${id}"`).join(" || "),
            fields: "id,cycle,stage",
          });
        }

        setRows(
          clients.map((client) => {
            const activeCycle = activeCycles.find((c) => c.client === client.id);
            const cycleItems = items.filter((i) => i.cycle === activeCycle?.id);
            return {
              client,
              activeCycle,
              planned: cycleItems.length,
              published: cycleItems.filter((i) => i.stage === "published").length,
            };
          }),
        );
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-semibold">Clients</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {rows.length} client{rows.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <Link to="/archive" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100"><Archive className="size-4" /> Archive</Link>
        {canManage && (
          <Link
            to="/clients/new"
            className="flex items-center gap-1.5 rounded-md bg-brand-500 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-600"
          >
            <Plus className="size-4" /> Add client
          </Link>
        )}
        </div>
      </div>

      <div className="mt-5 overflow-x-auto rounded-xl border border-neutral-200 bg-surface">
        <table className="w-full min-w-[600px] text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
              <th className="px-4 py-2.5">Brand</th>
              <th className="px-4 py-2.5">Engagement</th>
              <th className="px-4 py-2.5">Current cycle</th>
              <th className="px-4 py-2.5">Quota</th>
              <th className="px-4 py-2.5">Team</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                  No clients yet{canManage ? " — add the first one." : "."}
                </td>
              </tr>
            ) : (
              rows.map(({ client, activeCycle, planned }) => (
                <tr key={client.id} className="border-b border-neutral-100 last:border-0 hover:bg-neutral-50">
                  <td className="px-4 py-3">
                    <Link to={`/clients/${client.id}`} className="font-medium text-brand-700 hover:underline">
                      {client.brand_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-neutral-600">{ENGAGEMENT_LABELS[client.engagement_type]}</td>
                  <td className="px-4 py-3 text-neutral-600">{activeCycle?.label ?? "—"}</td>
                  <td className="px-4 py-3">
                    {activeCycle ? <QuotaBadge planned={planned} quota={activeCycle.quota_total} /> : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex -space-x-1.5">
                      {(client.expand?.assigned_team ?? []).slice(0, 5).map((m) => (
                        <div
                          key={m.id}
                          title={m.full_name}
                          className="flex size-6 items-center justify-center rounded-full border-2 border-white bg-brand-100 text-[10px] font-semibold text-brand-700"
                        >
                          {m.full_name?.[0]?.toUpperCase()}
                        </div>
                      ))}
                      {(client.expand?.assigned_team?.length ?? 0) === 0 && (
                        <span className="text-neutral-400">—</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[client.status]}`}>
                      {client.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
