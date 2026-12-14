import MobilePostCard from "./MobilePostCard";
import { fmtDay, pbToDate, todayLocal } from "../lib/dates";
import { STAGE_CHIP } from "../lib/stages";
import { STAGE_LABELS, type ContentItemRecord } from "../lib/types";

interface Props {
  items: ContentItemRecord[];
  onItemClick: (id: string) => void;
}

export default function ContentList({ items, onItemClick }: Props) {
  const today = todayLocal();
  return (
    <>
    <section aria-label="Mobile content list" className="space-y-2 md:hidden">
      {items.length ? items.map((item) => <MobilePostCard key={item.id} item={item} onOpen={() => onItemClick(item.id)} late={!!item.publish_date && pbToDate(item.publish_date) <= today && !["ready", "scheduled", "published"].includes(item.stage)} />) :
        <p className="rounded-xl border border-dashed border-neutral-300 bg-surface p-4 text-sm text-neutral-600">Nothing matches the current filters.</p>}
    </section>
    <div className="hidden overflow-x-auto rounded-xl border border-neutral-200 bg-surface md:block">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-neutral-200 bg-neutral-50 text-left text-xs font-medium uppercase tracking-wide text-neutral-500">
            <th className="px-4 py-2.5">Post</th>
            <th className="px-4 py-2.5">Client</th>
            <th className="px-4 py-2.5">Stage</th>
            <th className="px-4 py-2.5">Assignee</th>
            <th className="px-4 py-2.5">Due</th>
            <th className="px-4 py-2.5">Publish</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-4 py-8 text-center text-neutral-400">
                Nothing matches the current filters.
              </td>
            </tr>
          ) : (
            items.map((item) => {
              // the spreadsheet-proof warning: publish approaching but the
              // asset isn't even past design yet
              const publishSoonNotReady =
                !!item.publish_date &&
                pbToDate(item.publish_date) <= today &&
                !["ready", "scheduled", "published"].includes(item.stage);
              return (
                <tr
                  key={item.id}
                  onClick={() => onItemClick(item.id)}
                  className="cursor-pointer border-b border-neutral-100 last:border-0 hover:bg-neutral-50"
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5 font-medium">
                      {item.expand?.post_type?.name}
                      {item.is_extra && (
                        <span className="rounded-full bg-red-100 px-1.5 py-px text-[10px] font-semibold text-red-700">
                          EXTRA
                        </span>
                      )}
                    </div>
                    {(item.post_concept || item.heading) && (
                      <div className="max-w-64 truncate text-xs text-neutral-500">{item.post_concept || item.heading}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-neutral-600">
                    {item.expand?.client?.brand_name}
                    {/* which of that client's cycles this belongs to — they all
                        run on different windows, so the client name alone
                        doesn't say which period you're looking at */}
                    <div className="text-xs text-neutral-400">
                      {item.expand?.cycle?.label ?? (item.cycle ? "" : "Ad-hoc")}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_CHIP[item.stage]}`}>
                      {STAGE_LABELS[item.stage]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-neutral-600">{item.expand?.assignee?.full_name ?? "—"}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{item.due_date ? fmtDay(item.due_date) : "—"}</td>
                  <td className={`px-4 py-2.5 ${publishSoonNotReady ? "font-semibold text-danger" : "text-neutral-600"}`}>
                    {item.publish_date ? fmtDay(item.publish_date) : "—"}
                    {publishSoonNotReady && " ⚠"}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
    </>
  );
}
