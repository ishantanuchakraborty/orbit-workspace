import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck } from "lucide-react";
import { format } from "date-fns";
import { pb } from "../lib/pb";
import { useAuth } from "../lib/auth";
import type { NotificationRecord } from "../lib/types";

export default function NotificationsBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    // list rule is user = @request.auth.id — only own notifications come back
    const res = await pb
      .collection("notifications")
      .getList<NotificationRecord>(1, 20, { sort: "-created" });
    setItems(res.items);
  }, [user]);

  useEffect(() => {
    load();
    pb.collection("notifications")
      .subscribe("*", () => load())
      .catch(() => {});
    return () => {
      pb.collection("notifications").unsubscribe("*");
    };
  }, [load]);

  useEffect(() => {
    const onClickAway = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickAway);
    return () => document.removeEventListener("mousedown", onClickAway);
  }, []);

  const unread = items.filter((n) => !n.read).length;

  const openItem = async (n: NotificationRecord) => {
    setOpen(false);
    if (!n.read) {
      pb.collection("notifications").update(n.id, { read: true }).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    }
    if (n.link) navigate(n.link);
  };

  const markAllRead = async () => {
    const unreadItems = items.filter((n) => !n.read);
    setItems((prev) => prev.map((x) => ({ ...x, read: true })));
    await Promise.all(
      unreadItems.map((n) => pb.collection("notifications").update(n.id, { read: true }).catch(() => {})),
    );
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title="Notifications"
        aria-label="Notifications"
        aria-expanded={open}
        className="relative grid size-9 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700"
      >
        <Bell className="size-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-brand-500 text-[9px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-4.75rem))] overflow-hidden rounded-xl border border-neutral-200 bg-surface shadow-xl">
          <div className="flex items-center justify-between border-b border-neutral-200 px-3 py-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Notifications
            </span>
            {unread > 0 && (
              <button
                onClick={markAllRead}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
              >
                <CheckCheck className="size-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-neutral-400">Nothing yet.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  onClick={() => openItem(n)}
                  className={`block w-full border-b border-neutral-100 px-3 py-2.5 text-left last:border-0 hover:bg-neutral-50 ${
                    n.read ? "" : "bg-brand-50/60"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {!n.read && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-500" />}
                    <div className="min-w-0">
                      <p className={`text-sm ${n.read ? "text-neutral-500" : "text-neutral-800"}`}>{n.message}</p>
                      <p className="mt-0.5 text-[11px] text-neutral-400">
                        {format(new Date(n.created), "MMM d, HH:mm")}
                      </p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
