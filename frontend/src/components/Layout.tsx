import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  BarChart3,
  Briefcase,
  CalendarDays,
  Video,
  Contact,
  FolderKanban,
  FolderOpen,
  Library,
  Kanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { hasRole, useAuth } from "../lib/auth";
import { DEFAULT_ORBIT_MARK, useWorkspaceBrand } from "../lib/branding";
import NotificationsBell from "./NotificationsBell";
import ThemeControl from "./ThemeControl";
import { INTERNAL_ROLES, type Role } from "../lib/types";

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Role[]; // who sees this item
  section?: "workspace" | "business";
  primary?: boolean; // shown directly in the mobile bottom bar
}

const NAV: NavItem[] = [
  { to: "/", label: "My Work", icon: LayoutDashboard, roles: INTERNAL_ROLES, primary: true },
  { to: "/content", label: "Content", icon: Kanban, roles: INTERNAL_ROLES, primary: true },
  { to: "/clients", label: "Clients", icon: Briefcase, roles: INTERNAL_ROLES, primary: true },
  { to: "/calendar", label: "Calendar", icon: CalendarDays, roles: ["admin", "manager", ...INTERNAL_ROLES] },
  { to: "/files", label: "Files", icon: FolderOpen, roles: INTERNAL_ROLES },
  { to: "/production", label: "Production", icon: Video, roles: INTERNAL_ROLES },
  { to: "/docs", label: "Docs", icon: Library, roles: INTERNAL_ROLES },
  { to: "/projects", label: "Projects", icon: FolderKanban, roles: INTERNAL_ROLES },
  { to: "/team", label: "Team", icon: Users, roles: INTERNAL_ROLES },
  { to: "/reports", section: "business", label: "Reports", icon: BarChart3, roles: ["admin", "manager"] },
  { to: "/ad-accounts", section: "business", label: "Ad accounts", icon: Wallet, roles: ["admin", "manager"] },
  { to: "/settings", section: "business", label: "Settings", icon: Settings, roles: ["admin"] },
  // CRM is walled: admin/manager oversee it, crm salespeople live only here
  { to: "/crm", section: "business", label: "CRM", icon: Contact, roles: ["admin", "manager", "crm"], primary: true },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const brand = useWorkspaceBrand();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const closeMoreButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const nav = NAV.filter((item) => hasRole(user, ...item.roles));
  // mobile: a few primary tabs + a More sheet for the rest
  const primary = nav.filter((i) => i.primary).slice(0, 3);
  const overflow = nav.filter((i) => !primary.includes(i));

  const current = nav.find((i) => i.to === location.pathname || (i.to !== "/" && location.pathname.startsWith(i.to + "/")));
  const overflowActive = !!current && overflow.includes(current);

  function closeMore() {
    setMoreOpen(false);
    moreButton.current?.focus();
  }

  useEffect(() => {
    if (!moreOpen) return;
    closeMoreButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        moreButton.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  // close the sheet on navigation
  useEffect(() => setMoreOpen(false), [location.pathname]);

  return (
    <div className="orbit-workspace flex min-h-dvh">
      <a href="#orbit-main" className="sr-only rounded-lg border border-neutral-200 bg-surface px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60]">
        Skip to content
      </a>
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-neutral-200 bg-surface lg:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white ring-1 ring-neutral-200">
            <img src={brand.logoPath} alt="" className={brand.logoPath === DEFAULT_ORBIT_MARK ? "size-8 object-contain" : "h-6 max-w-8 object-contain"} />
          </span>
          <div className="min-w-0">
            <div className="font-display text-base leading-tight font-semibold">Orbit</div>
            <div className="mt-0.5 break-words text-xs text-neutral-500">{brand.workspaceName}</div>
          </div>
        </div>

        <nav aria-label="Workspace navigation" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-3">
          {(["workspace", "business"] as const).map((section) => {
            const items = nav.filter((item) => (item.section ?? "workspace") === section);
            if (!items.length) return null;
            return (
              <div key={section} className="space-y-0.5">
                <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold tracking-wider text-neutral-500 uppercase">
                  {section === "workspace" ? "Workspace" : "Business"}
                </div>
                {items.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.to === "/"} className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                      isActive ? "bg-brand-50 text-brand-700" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                    }`
                  }>
                    <item.icon aria-hidden="true" className="size-4 shrink-0" />
                    {item.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-neutral-200 p-3">
          <div className="flex items-center gap-2.5 px-1.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">
              {user?.full_name?.[0]?.toUpperCase() ?? "?"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{user?.full_name}</div>
              <div className="truncate text-xs text-neutral-500">{user?.position || user?.username}</div>
            </div>
            <button
              onClick={logout}
              aria-label="Log out"
              title="Log out"
              className="grid size-9 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-50 hover:text-neutral-800"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 lg:ml-60">
        <header className="sticky top-0 z-10 border-b border-neutral-200 bg-surface px-4 pt-[env(safe-area-inset-top)] lg:px-7">
          <div className="flex min-h-14 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-sm font-semibold">
              <span className="hidden shrink-0 text-brand-700 min-[390px]:inline lg:hidden">Orbit</span>
              <span aria-hidden="true" className="hidden text-neutral-400 min-[390px]:inline lg:hidden">/</span>
              <span className="truncate text-neutral-700">{current?.label ?? "Workspace"}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <ThemeControl />
              <NotificationsBell />
              <button
                onClick={logout}
                aria-label="Log out"
                title="Log out"
                className="grid size-9 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 lg:hidden"
              >
                <LogOut className="size-4" />
              </button>
            </div>
          </div>
        </header>
        <main id="orbit-main" tabIndex={-1} className="p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:p-6">
          <Outlet />
        </main>
      </div>

      {/* mobile: More sheet */}
      {moreOpen && (
        <>
          <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={closeMore} aria-hidden="true" />
          <div id="orbit-more" className="orbit-mobile-sheet fixed inset-x-3 z-40 overflow-y-auto rounded-2xl border border-neutral-200 bg-surface p-2 shadow-2xl lg:hidden">
            <div className="flex items-center justify-between px-2 py-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">More from Orbit</span>
              <button ref={closeMoreButton} onClick={closeMore} aria-label="Close menu" className="rounded-md p-2 text-neutral-400 hover:bg-neutral-100">
                <X className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {overflow.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex flex-col items-center gap-1 rounded-xl px-2 py-3 text-[11px] font-medium ${
                      isActive ? "bg-brand-50 text-brand-700" : "text-neutral-600 hover:bg-neutral-100"
                    }`
                  }
                >
                  <item.icon className="size-5" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
            <button
              onClick={logout}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-sm font-medium text-danger hover:bg-red-50"
            >
              <LogOut className="size-4" /> Log out
            </button>
          </div>
        </>
      )}

      {/* mobile bottom nav — a few primary tabs + More */}
      <nav aria-label="Mobile navigation" className="orbit-mobile-nav fixed inset-x-3 z-40 flex items-stretch justify-around rounded-2xl border border-neutral-200 bg-surface/95 px-1 py-1 shadow-lg backdrop-blur lg:hidden">
        {primary.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-[11px] font-medium transition-colors ${
                isActive ? "bg-brand-50 text-brand-700" : "text-neutral-400 hover:text-neutral-600"
              }`
            }
          >
            <item.icon className="size-5" />
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
        {overflow.length > 0 && (
          <button
            ref={moreButton}
            aria-expanded={moreOpen}
            aria-controls={moreOpen ? "orbit-more" : undefined}
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-[11px] font-medium transition-colors ${
              moreOpen || overflowActive ? "bg-brand-50 text-brand-700" : "text-neutral-400 hover:text-neutral-600"
            }`}
          >
            <Menu className="size-5" />
            <span className="truncate">More</span>
          </button>
        )}
      </nav>
    </div>
  );
}
