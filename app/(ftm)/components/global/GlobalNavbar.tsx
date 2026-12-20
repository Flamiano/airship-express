"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { AppRole, getDashboardRouteForRole } from "../../lib/roleAccess";
import { getAllowedNavPaths, getProfileActions, hasPermission } from "../../lib/permissions";
import { signOut } from "../../lib/auth";
import { getAlerts } from "../../lib/api";
import { useTheme } from "../providers/ThemeProvider";
import FtmProfileAvatar from "./FtmProfileAvatar";
import { FTM_NAV_GROUPS, basePath, type FtmNavChild, type FtmNavGroup, type FtmNavItem } from "./ftmNavConfig";
import { firstNameOf, formatRoleLabel, useFtmProfile } from "./useFtmProfile";
import airshipLogo from "../../../../public/ftm/airship-logo.png";

const ROLE_NAV_PATHS: Record<AppRole, string[]> = {
  fleet_manager: [
    "/dashboard",
    "/alerts",
    "/cost",
    "/driver/overview",
    "/driver/performance",
    "/driver/safety",
    "/driver/leaderboard",
    "/fuel",
    "/fuel/consumption",
    "/fuel/efficiency",
    "/fuel/refueling-log",
    "/fuel/receipts",
    "/fuel/photo-log",
    "/fuel/proof-pickup",
    "/fuel/destination-gallery",
    "/fuel/parcel-history",
    "/fvm",
    "/fvm/inventory",
    "/fvm/analytics",
    "/fvm/maintenance",
    "/vrds/dashboard",
    "/vrds/supply-operations",
    "/vrds/parcels",
    "/vrds/missions",
    "/vrds/route-planning",
    "/vrds/history",
    "/vrds/incoming-requests",
  ],
  admin: [
    "/dashboard",
    "/alerts",
    "/cost",
    "/driver/overview",
    "/driver/performance",
    "/driver/safety",
    "/driver/leaderboard",
    "/fuel",
    "/fuel/consumption",
    "/fuel/efficiency",
    "/fuel/refueling-log",
    "/fuel/receipts",
    "/fuel/photo-log",
    "/fuel/proof-pickup",
    "/fuel/destination-gallery",
    "/fuel/parcel-history",
    "/fvm",
    "/fvm/inventory",
    "/fvm/analytics",
    "/fvm/maintenance",
    "/vrds/dashboard",
    "/vrds/supply-operations",
    "/vrds/parcels",
    "/vrds/missions",
    "/vrds/route-planning",
    "/vrds/history",
    "/vrds/incoming-requests",
  ],
  finance: ["/cost"],
  dispatcher: [
    "/alerts",
    "/driver/overview",
    "/vrds/dashboard",
    "/vrds/supply-operations",
    "/vrds/parcels",
    "/vrds/missions",
    "/vrds/route-planning",
    "/vrds/history",
    "/vrds/incoming-requests",
  ],
  driver: [
    "/dashboard",
    "/driver/overview",
    "/fuel",
    "/fuel/efficiency",
    "/fuel/refueling-log",
    "/alerts",
  ],
  customer: [
    "/customer",
    "/account",
  ],
};

type NavbarAlert = {
  id: string;
  title: string;
  message: string;
  category: string;
  createdAt: string | null;
  actionUrl: string | null;
};

function alertDestination(alert: NavbarAlert) {
  if (alert.actionUrl?.startsWith("/") && !alert.actionUrl.startsWith("//")) return alert.actionUrl;
  const category = alert.category.toLowerCase();
  if (category.includes("maintenance")) return "/fvm/maintenance";
  if (category.includes("safety") || category.includes("incident")) return "/driver/safety";
  if (category.includes("fuel")) return "/fuel";
  if (category.includes("route")) return "/vrds/route-planning";
  if (category.includes("parcel")) return "/vrds/parcels";
  if (category.includes("booking") || category.includes("dispatch") || category.includes("delivery")) return "/vrds/missions?tab=assignment";
  return "/alerts";
}

function alertAge(value: string | null) {
  if (!value) return "Recently";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Recently";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const SIDEBAR_STORAGE_KEY = "ftm.sidebarCollapsed";
const DASHBOARD_PATHS = ["/dashboard", "/ftm-dashboard"];

export type DashboardView = "overview" | "live-map" | "activity" | "analytics";
export type DashboardMode = "focus" | "scroll";
export type DashboardNavigation = { view: DashboardView; mode: DashboardMode };
type DashboardTab = { label: string; target: DashboardView };
const DASHBOARD_TABS: DashboardTab[] = [
  { label: "Overview", target: "overview" },
  { label: "Live Map", target: "live-map" },
  { label: "Activity", target: "activity" },
  { label: "Analytics", target: "analytics" },
];
const DASHBOARD_SECTION_IDS: Record<DashboardView, string> = {
  overview: "ftm-dashboard-top",
  "live-map": "ftm-live-map",
  activity: "ftm-mission-logs",
  analytics: "ftm-analytics",
};
const DASHBOARD_SCROLL_ORDER: DashboardView[] = ["overview", "live-map", "analytics", "activity"];

function Icon({ name, className = "" }: { name: string; className?: string }) {
  return <span aria-hidden="true" className={`material-symbols-outlined shrink-0 text-[20px] leading-none ${className}`}>{name}</span>;
}

function greeting(now: Date) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function GlobalNavbar() {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const profile = useFtmProfile();
  const currentRole = profile.role;

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const [alertCount, setAlertCount] = useState(0);
  const [notifications, setNotifications] = useState<NavbarAlert[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [dashboardTab, setDashboardTab] = useState(DASHBOARD_TABS[0].target);
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>("focus");
  const [greetingText, setGreetingText] = useState("Welcome");
  const searchRef = useRef<HTMLDivElement | null>(null);
  const notificationsRef = useRef<HTMLDivElement | null>(null);

  const homeDashboardPath = getDashboardRouteForRole(currentRole) || "/ftmAuth";
  const profileActions = getProfileActions(currentRole);
  const canViewAlerts = hasPermission(currentRole, "alerts", "view");
  const isDashboard = DASHBOARD_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));

  // Visible menu = same rule as the old top navbar: getAllowedNavPaths(role).
  const visibleGroups = useMemo<FtmNavGroup[]>(() => {
    const allowedPaths = currentRole ? getAllowedNavPaths(currentRole) : [];
    const allowed = (path: string) => allowedPaths.includes(basePath(path));
    return FTM_NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items
        .map((item) => {
          const children = item.children?.filter((child) => allowed(child.path));
          if (allowed(item.path)) return children ? { ...item, children } : item;
          return children?.length ? { ...item, path: children[0].path, children } : null;
        })
        .filter((item): item is FtmNavItem => item !== null),
    })).filter((group) => group.items.length > 0);
  }, [currentRole]);

  const flatLinks = useMemo(() => visibleGroups.flatMap((group) => group.items.flatMap((item) => (
    item.children?.length
      ? item.children.map((child) => ({ label: child.label, path: child.path, section: item.label, icon: item.icon }))
      : [{ label: item.label, path: item.path, section: group.title, icon: item.icon }]
  ))), [visibleGroups]);

  // Longest matching route wins, so /fuel/receipts lights up Gallery, not Fuel Management.
  const active = useMemo(() => {
    const current = isDashboard ? "/dashboard" : pathname;
    const tab = searchParams?.get("tab");
    let best: { key: string; childPath: string | null; length: number } | null = null;
    for (const group of visibleGroups) {
      for (const item of group.items) {
        const candidates: Array<{ path: string; child: FtmNavChild | null }> = [
          { path: item.path, child: null },
          ...(item.children ?? []).map((child) => ({ path: child.path, child })),
        ];
        for (const candidate of candidates) {
          const candidateBase = basePath(candidate.path);
          if (current !== candidateBase && !current.startsWith(`${candidateBase}/`)) continue;
          const candidateTab = new URLSearchParams(candidate.path.split("?")[1] ?? "").get("tab");
          const tabScore = candidateTab ? (candidateTab === (tab ?? "active") ? 1 : -1) : 0;
          if (tabScore < 0) continue;
          const length = candidateBase.length * 2 + tabScore + (candidate.child ? 0 : -1);
          if (!best || length > best.length) {
            best = { key: item.key, childPath: candidate.child?.path ?? null, length };
          }
        }
      }
    }
    return best;
  }, [isDashboard, pathname, searchParams, visibleGroups]);

  const activeItem = visibleGroups.flatMap((group) => group.items).find((item) => item.key === active?.key) ?? null;

  useEffect(() => {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    startTransition(() => {
      setCollapsed(stored === "true");
      setGreetingText(greeting(new Date()));
    });
  }, []);

  useEffect(() => {
    startTransition(() => {
      setMobileOpen(false);
      setSearchOpen(false);
      setQuery("");
      if (active?.key) setOpenKeys((keys) => (keys.has(active.key) ? keys : new Set([...keys, active.key])));
    });
  }, [pathname, active?.key]);

  // Real badge: number of ACTIVE alerts from /api/alerts (same source as the Alerts page).
  useEffect(() => {
    if (!canViewAlerts) return;
    let alive = true;
    const load = () => {
      getAlerts({ status: "ACTIVE" })
        .then((items: unknown) => {
          if (!alive) return;
          const records = Array.isArray(items) ? items as Array<Record<string, unknown>> : [];
          setAlertCount(records.length);
          setNotifications(records.slice(0, 8).map((record, index) => ({
            id: String(record.id ?? `alert-${index}`),
            title: String(record.title || record.alert_type || "Operational alert"),
            message: String(record.message || record.description || "Review this active alert for more details."),
            category: String(record.category || record.alert_type || "Operations"),
            createdAt: typeof record.created_at === "string" ? record.created_at : null,
            actionUrl: typeof record.action_url === "string" ? record.action_url : null,
          })));
        })
        .catch(() => { if (alive) { setAlertCount(0); setNotifications([]); } });
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => { alive = false; window.clearInterval(id); };
  }, [canViewAlerts]);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) setSearchOpen(false);
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) setNotificationsOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(!value));
      return !value;
    });
  };

  const toggleOpen = (key: string) => {
    setOpenKeys((keys) => {
      const next = new Set(keys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleLogout = async () => {
    await signOut();
    router.replace("/ftmAuth");
  };

  const searchResults = query.trim()
    ? flatLinks.filter((link) => `${link.label} ${link.section}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8)
    : [];

  const selectDashboardView = (target: DashboardView) => {
    setDashboardTab(target);
    window.dispatchEvent(new CustomEvent<DashboardNavigation>("ftm-dashboard-view-change", { detail: { view: target, mode: dashboardMode } }));
  };

  const toggleDashboardMode = () => {
    const nextMode: DashboardMode = dashboardMode === "focus" ? "scroll" : "focus";
    setDashboardMode(nextMode);
    window.dispatchEvent(new CustomEvent<DashboardNavigation>("ftm-dashboard-view-change", { detail: { view: dashboardTab, mode: nextMode } }));
  };

  useEffect(() => {
    if (!isDashboard || dashboardMode !== "scroll") return;
    let frame = 0;
    let lastActiveView: DashboardView | null = null;
    const updateActiveTab = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const activationLine = (document.querySelector<HTMLElement>(".ftm-topbar")?.offsetHeight ?? 76) + 20;
        let activeView: DashboardView = "overview";
        for (const view of DASHBOARD_SCROLL_ORDER) {
          const section = document.getElementById(DASHBOARD_SECTION_IDS[view]);
          if (section && section.getBoundingClientRect().top <= activationLine) activeView = view;
        }
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) activeView = "activity";
        if (lastActiveView !== activeView) {
          lastActiveView = activeView;
          setDashboardTab(activeView);
          window.dispatchEvent(new CustomEvent<DashboardView>("ftm-dashboard-active-section", { detail: activeView }));
        }
      });
    };
    updateActiveTab();
    window.addEventListener("scroll", updateActiveTab, { passive: true });
    window.addEventListener("resize", updateActiveTab);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updateActiveTab);
      window.removeEventListener("resize", updateActiveTab);
    };
  }, [dashboardMode, isDashboard]);

  const canPlanRoute = currentRole ? getAllowedNavPaths(currentRole).includes("/vrds/route-planning") : false;
  const sectionTabs = !isDashboard && activeItem?.children && activeItem.children.length > 1 ? activeItem.children : null;

  const renderNav = (isCollapsed: boolean) => (
    <nav aria-label="Main navigation" className="ftm-sidebar-scroll -mx-1 flex-1 overflow-y-auto px-1">
      {visibleGroups.map((group, groupIndex) => (
        <div key={group.title}>
          {isCollapsed ? (
            groupIndex > 0 && <div className="mx-[18px] my-2.5 h-px bg-[#ead3dc] dark:bg-slate-700" />
          ) : group.title === "Freight Operations & Shipment Execution" || group.title === "Fleet & Transportation" ? null : (
            <div className={`px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-[.18em] text-[#a8939c] ${groupIndex ? "mt-4" : "mt-1"}`}>{group.title}</div>
          )}
          {group.items.map((item) => {
            const isActive = active?.key === item.key;
            const children = item.children ?? [];
            const hasChildren = children.length > 1;
            const isOpen = hasChildren && openKeys.has(item.key) && !isCollapsed;
            const badge = item.key === "alerts" && alertCount > 0 ? alertCount : null;
            const rowClass = `ftm-nav-item relative flex h-11 w-full items-center gap-3 rounded-xl text-sm font-semibold transition-[background-color,color,box-shadow,transform] duration-200 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b80049]/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 ${isCollapsed ? "justify-center px-0" : "px-3"} ${isActive
              ? "bg-[#fff0f6] text-[#a30040] shadow-[inset_3px_0_0_#b80049,0_2px_8px_rgba(184,0,73,0.08)] hover:-translate-y-px dark:bg-[#3b1528] dark:text-[#ff8ab7]"
              : "text-[#526273] hover:bg-[#fff7fa] hover:text-[#a30040] dark:text-slate-300 dark:hover:bg-slate-800"}`;
            const inner = (
              <>
                <Icon name={item.icon} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
                {badge != null && (isCollapsed
                  ? <span className="absolute right-[18px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-500" aria-label={`${badge} active alerts`} />
                  : <span className={`ml-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold ${isActive ? "bg-[#b80049] text-white" : "bg-red-500 text-white"}`}>{badge > 99 ? "99+" : badge}</span>)}
                {hasChildren && !isCollapsed && (
                  <Icon name="expand_more" className={`${badge != null ? "ml-2" : "ml-auto"} text-[18px] transition-transform ${isOpen ? "rotate-180" : ""}`} />
                )}
              </>
            );
            return (
              <div key={item.key} className="mb-0.5">
                {hasChildren && !isCollapsed ? (
                  <button type="button" data-active={isActive} className={rowClass} onClick={() => toggleOpen(item.key)} aria-expanded={isOpen}>{inner}</button>
                ) : (
                  <Link href={item.path} data-active={isActive} className={rowClass} title={isCollapsed ? item.label : undefined} aria-label={isCollapsed ? item.label : undefined} aria-current={isActive ? "page" : undefined}>{inner}</Link>
                )}
                {isOpen && (
                  <div className="mb-2 mt-1 origin-top animate-[ftm-subnav-in_180ms_ease-out_both] motion-reduce:animate-none">
                    {children.map((child) => {
                      const childActive = isActive && active?.childPath === child.path;
                      return (
                        <Link
                          key={child.path}
                          href={child.path}
                          aria-current={childActive ? "page" : undefined}
                          className={`ml-[22px] flex h-[34px] items-center rounded-r-lg border-l-2 pl-[22px] pr-3 text-[13px] transition-[background-color,color,border-color,transform] duration-200 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b80049]/40 ${childActive
                            ? "border-[#b80049] bg-[#fff0f6] font-bold text-[#a30040] dark:bg-[#3b1528] dark:text-[#ff8ab7]"
                            : "border-[#f1e4ea] font-medium text-[#5b6b79] hover:bg-[#fff7fa] hover:text-[#a30040] dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"}`}
                        >
                          {child.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const renderSidebarBody = (isCollapsed: boolean, inDrawer: boolean) => (
    <>
      <div className="mb-3 flex h-12 items-center gap-3 px-1">
        {isCollapsed ? (
          <button
            type="button"
            onClick={inDrawer ? () => setMobileOpen(false) : toggleCollapsed}
            title={inDrawer ? "Close menu" : "Expand sidebar"}
            aria-label={inDrawer ? "Close menu" : "Expand sidebar"}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-pink-100 bg-white shadow-[0_3px_10px_rgba(81,16,48,0.08)] transition hover:border-pink-200 hover:bg-pink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b80049]/50"
          >
            <span className="relative block h-[14px] w-10 overflow-hidden" aria-hidden="true">
              <Image src={airshipLogo} alt="" width={44} height={30} priority className="absolute left-0 top-0 h-auto w-10 max-w-none" />
            </span>
          </button>
        ) : (
          <>
            <Link href={homeDashboardPath} className="flex min-w-0 items-center gap-2" aria-label="Go to your home dashboard">
              <Image src={airshipLogo} alt="Airship Express" priority className="h-11 w-[105px] shrink-0 object-contain" />
              <span className="min-w-0 text-[9px] font-bold leading-tight tracking-[.12em] text-[#b80049]">FLEET &amp; TRANSPORT</span>
            </Link>
            <button
              type="button"
              onClick={inDrawer ? () => setMobileOpen(false) : toggleCollapsed}
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-xl text-[#5b6b79] hover:bg-[#fff0f6] dark:text-slate-400 dark:hover:bg-slate-800"
              aria-label={inDrawer ? "Close menu" : "Collapse sidebar"}
            >
              <Icon name={inDrawer ? "close" : "left_panel_close"} />
            </button>
          </>
        )}
      </div>

      {renderNav(isCollapsed)}

      <div className="mt-2 space-y-1 border-t border-[#f1e4ea] pt-3 dark:border-slate-700">
        <button
          type="button"
          onClick={toggleTheme}
          title={isCollapsed ? "Dark mode" : undefined}
          aria-label="Toggle dark mode"
          className={`flex h-11 w-full items-center gap-3 rounded-[14px] text-sm font-semibold text-[#5b6b79] transition-colors hover:bg-[#fff0f6] hover:text-[#b80049] dark:text-slate-300 dark:hover:bg-slate-800 ${isCollapsed ? "justify-center" : "px-3"}`}
        >
          <Icon name={theme === "dark" ? "light_mode" : "dark_mode"} />
          {!isCollapsed && (
            <>
              <span>Dark mode</span>
              <span className={`relative ml-auto h-5 w-9 rounded-full transition-colors ${theme === "dark" ? "bg-[#b80049]" : "bg-[#f1e4ea]"}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#ffffff] shadow transition-all ${theme === "dark" ? "left-[18px]" : "left-0.5"}`} />
              </span>
            </>
          )}
        </button>
        {profileActions.settings && (
          <Link
            href="/account/settings?tab=overview"
            title={isCollapsed ? "System Settings" : undefined}
            aria-label={isCollapsed ? "System Settings" : undefined}
            className={`flex h-11 w-full items-center gap-3 rounded-[14px] text-sm font-semibold transition-colors ${pathname.startsWith("/account/settings") ? "bg-[#fff0f6] text-[#b80049]" : "text-[#5b6b79] hover:bg-[#fff0f6] hover:text-[#b80049] dark:text-slate-300 dark:hover:bg-slate-800"} ${isCollapsed ? "justify-center" : "px-3"}`}
          >
            <Icon name="settings" />
            {!isCollapsed && <span>System Settings</span>}
          </Link>
        )}
        <div className={`mt-2 flex items-center gap-3 rounded-2xl ${isCollapsed ? "flex-col bg-transparent p-0" : "bg-[#fff0f6] p-2 dark:bg-slate-800"}`}>
          <Link href="/account/profile" title="Profile" aria-label="Open profile" className="relative shrink-0">
            <FtmProfileAvatar name={profile.name} className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-[#b80049] text-sm font-extrabold text-white" />
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" aria-label="Online" />
          </Link>
          {!isCollapsed && (
            <Link href="/account/profile" className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-bold text-[#141d23] dark:text-white">{profile.name}</div>
              <div className="truncate text-[10px] font-extrabold uppercase tracking-[.16em] text-[#b80049]">{formatRoleLabel(currentRole)}</div>
            </Link>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Logout"
            aria-label="Logout"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#b80049] hover:bg-[#ffffff] dark:hover:bg-slate-700 ${isCollapsed ? "" : "ml-auto"}`}
          >
            <Icon name="logout" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <aside
        className="ftm-sidebar fixed inset-y-0 left-0 z-[1102] hidden flex-col border-r border-[#f1e4ea] bg-[#ffffff] px-3 py-4 transition-[width] duration-200 ease-out dark:border-slate-800 dark:bg-slate-950 lg:flex"
        data-collapsed={collapsed ? "true" : "false"}
        style={{ width: collapsed ? 84 : 272 }}
      >
        {renderSidebarBody(collapsed, false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-[1200] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-slate-900/40" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
          <aside className="ftm-mobile-sidebar relative flex h-full w-[min(86vw,300px)] flex-col bg-[#ffffff] px-3 py-4 shadow-2xl dark:bg-slate-950">
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}

      <header className="ftm-topbar sticky top-0 z-[1101] w-full bg-[#fbf6f8]/95 backdrop-blur-md dark:bg-slate-950/90">
        <div className="flex h-[76px] items-center gap-3 px-4 sm:px-6 lg:gap-4 lg:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#f1e4ea] bg-[#ffffff] text-[#141d23] lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            aria-label="Open menu"
          >
            <Icon name="menu" />
          </button>

          {(isDashboard || sectionTabs) && (
            <div className={isDashboard ? "hidden max-w-[58%] shrink-0 items-center gap-1.5 overflow-x-auto md:flex" : "ftm-topbar-tabs hidden max-w-[46%] shrink-0 items-center overflow-x-auto rounded-full bg-[#f6e9ef] p-1 md:flex dark:bg-slate-800"}>
              {isDashboard ? (
                <>
                  <div className="ftm-section-switcher flex min-w-0 items-center overflow-x-auto rounded-full bg-[#f6e9ef] p-1 dark:bg-slate-800">
                    {DASHBOARD_TABS.map((tab) => (
                      <button
                        key={tab.target}
                        type="button"
                        aria-current={dashboardTab === tab.target ? "location" : undefined}
                        onClick={() => selectDashboardView(tab.target)}
                        className={`whitespace-nowrap rounded-full px-3 py-2 text-[13px] font-semibold transition-colors ${dashboardTab === tab.target ? "bg-[#ffffff] text-[#b80049] shadow-[0_2px_8px_rgba(184,0,73,0.12)] dark:bg-slate-900" : "text-[#5b6b79] hover:text-[#b80049] dark:text-slate-300"}`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={toggleDashboardMode} aria-label={dashboardMode === "scroll" ? "Switch to focused view" : "Show the full scrollable dashboard"} aria-pressed={dashboardMode === "scroll"} title={dashboardMode === "scroll" ? "Switch to focused view" : "Show the full scrollable dashboard"} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b80049]/40 ${dashboardMode === "scroll" ? "border-[#b80049]/20 bg-white text-[#b80049] shadow-sm" : "border-[#f1e4ea] bg-white/70 text-[#5b6b79] hover:border-pink-200 hover:text-[#b80049]"}`}>
                    <Icon name={dashboardMode === "scroll" ? "view_agenda" : "view_day"} className="text-[17px]" />
                    <span className="hidden xl:inline">{dashboardMode === "scroll" ? "Focus view" : "Full page"}</span>
                  </button>
                </>
              ) : (
                sectionTabs?.map((child) => {
                  const on = active?.childPath === child.path;
                  return (
                    <Link
                      key={child.path}
                      href={child.path}
                      aria-current={on ? "page" : undefined}
                      className={`whitespace-nowrap rounded-full px-4 py-2 text-[13px] font-semibold ${on ? "bg-[#ffffff] text-[#b80049] shadow-[0_2px_8px_rgba(184,0,73,0.12)] dark:bg-slate-900" : "text-[#5b6b79] hover:text-[#b80049] dark:text-slate-300"}`}
                    >
                      {child.label}
                    </Link>
                  );
                })
              )}
            </div>
          )}

          <div ref={searchRef} className="relative min-w-0 max-w-md flex-1 lg:ml-2">
            <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#5b6b79]" />
            <input
              value={query}
              onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && searchResults[0]) router.push(searchResults[0].path);
                if (event.key === "Escape") setSearchOpen(false);
              }}
              placeholder="Search modules and pages…"
              aria-label="Search FTM modules"
              className="h-11 w-full rounded-full border border-[#f1e4ea] bg-[#ffffff] pl-12 pr-4 text-sm text-[#141d23] outline-none placeholder:text-[#94a3b8] focus:border-[#b80049] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            {searchOpen && query.trim() && (
              <div className="absolute left-0 right-0 top-full z-[1203] mt-2 overflow-hidden rounded-2xl border border-[#f1e4ea] bg-[#ffffff] p-1.5 shadow-[0_18px_45px_rgba(20,29,35,0.16)] dark:border-slate-700 dark:bg-slate-900">
                {searchResults.length ? searchResults.map((result) => (
                  <Link key={result.path} href={result.path} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-[#fff0f6] dark:hover:bg-slate-800">
                    <Icon name={result.icon} className="text-[#b80049]" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-[#141d23] dark:text-white">{result.label}</span>
                      <span className="block truncate text-[11px] text-[#5b6b79] dark:text-slate-400">{result.section}</span>
                    </span>
                  </Link>
                )) : <div className="px-3 py-2 text-xs text-[#5b6b79]">No matching page.</div>}
              </div>
            )}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-3">
            <span className="hidden h-9 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-[11px] font-bold uppercase tracking-wider text-[#5b6b79] lg:flex dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.2)]" />
              Live
            </span>
            {canViewAlerts && (
              <div ref={notificationsRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((open) => !open)}
                  className="relative flex h-11 w-11 items-center justify-center rounded-full border border-[#f1e4ea] bg-[#ffffff] text-[#141d23] transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-[#b80049] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b80049]/40 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  aria-label={alertCount > 0 ? `${alertCount} active notifications` : "Notifications"}
                  aria-expanded={notificationsOpen}
                  aria-haspopup="dialog"
                  title="Notifications"
                >
                  <Icon name="notifications" />
                  {alertCount > 0 && <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-rose-600 px-1 text-[9px] font-bold leading-none text-white dark:border-slate-900">{alertCount > 99 ? "99+" : alertCount}</span>}
                </button>
                {notificationsOpen && (
                  <div role="dialog" aria-label="Notifications" className="absolute right-0 top-full z-[1204] mt-2 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_18px_48px_rgba(15,23,42,0.18)] dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                      <div><h2 className="text-sm font-bold text-slate-900 dark:text-white">Notifications</h2><p className="mt-0.5 text-[11px] text-slate-500">{alertCount} active {alertCount === 1 ? "alert" : "alerts"}</p></div>
                      <span className="rounded-full bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">Live</span>
                    </div>
                    <div className="max-h-[min(420px,65vh)] overflow-y-auto p-1.5">
                      {notifications.length ? notifications.map((alert) => (
                        <Link key={alert.id} href={alertDestination(alert)} onClick={() => setNotificationsOpen(false)} className="block rounded-xl px-3 py-2.5 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-300 dark:hover:bg-slate-800">
                          <span className="flex items-start justify-between gap-3"><span className="min-w-0 truncate text-[13px] font-semibold text-slate-900 dark:text-white">{alert.title}</span><span className="shrink-0 text-[10px] text-slate-400">{alertAge(alert.createdAt)}</span></span>
                          <span className="mt-1 line-clamp-2 block text-[11px] leading-4 text-slate-600 dark:text-slate-300">{alert.message}</span>
                          <span className="mt-1.5 block text-[10px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">{alert.category}</span>
                        </Link>
                      )) : <p className="px-3 py-8 text-center text-xs text-slate-500">No active notifications.</p>}
                    </div>
                    <Link href="/alerts" onClick={() => setNotificationsOpen(false)} className="block border-t border-slate-100 px-4 py-3 text-center text-xs font-bold text-rose-700 transition-colors hover:bg-rose-50 dark:border-slate-800 dark:text-rose-300 dark:hover:bg-slate-800">View all alerts</Link>
                  </div>
                )}
              </div>
            )}
            {canPlanRoute && (
              <Link
                href="/vrds/route-planning"
                className="hidden h-11 items-center gap-2 rounded-full bg-[#b80049] px-5 text-sm font-bold text-white shadow-lg shadow-[#b80049]/30 hover:bg-[#9a003c] sm:flex"
              >
                <Icon name="add" />
                Plan Route
              </Link>
            )}
            <Link href="/account/profile" className="flex items-center gap-3 pl-1" aria-label="Open profile">
              <FtmProfileAvatar name={profile.name} className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-[#b80049] text-sm font-extrabold text-white" />
              <span className="hidden leading-tight 2xl:block">
                <span className="block text-[11px] text-[#5b6b79] dark:text-slate-400">{greetingText}</span>
                <span className="block max-w-[140px] truncate text-sm font-bold text-[#141d23] dark:text-white">{firstNameOf(profile.name)}</span>
              </span>
            </Link>
          </div>
        </div>
        {isDashboard && (
          <nav aria-label="Dashboard sections" className="border-t border-[#f1e4ea] px-3 py-1.5 md:hidden dark:border-slate-800">
            <div className="flex items-center gap-1 overflow-x-auto">
              {DASHBOARD_TABS.map((tab) => (
                <button
                  key={tab.target}
                  type="button"
                  aria-current={dashboardTab === tab.target ? "location" : undefined}
                  onClick={() => selectDashboardView(tab.target)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${dashboardTab === tab.target ? "bg-white text-[#b80049] shadow-sm dark:bg-slate-800" : "text-[#5b6b79] hover:bg-white/70 hover:text-[#b80049] dark:text-slate-300"}`}
                >
                  {tab.label}
                </button>
              ))}
              <button type="button" onClick={toggleDashboardMode} aria-label={dashboardMode === "scroll" ? "Switch to focused view" : "Show the full scrollable dashboard"} aria-pressed={dashboardMode === "scroll"} className={`ml-auto shrink-0 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${dashboardMode === "scroll" ? "border-[#b80049]/20 bg-white text-[#b80049]" : "border-[#f1e4ea] bg-white/60 text-[#5b6b79]"}`}>
                {dashboardMode === "scroll" ? "Focus" : "Full page"}
              </button>
            </div>
          </nav>
        )}
      </header>
    </>
  );
}

