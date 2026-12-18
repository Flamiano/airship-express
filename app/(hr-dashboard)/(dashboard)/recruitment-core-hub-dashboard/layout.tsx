"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Briefcase,
  Users,
  UserCheck,
  Target,
  ClipboardCheck,
  FileText,
  Building2,
  BarChart3,
  Search,
  Bell,
  Menu,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

const navigation = [
  { label: "Dashboard", href: "/recruitment-core-hub-dashboard/dashboard", icon: LayoutDashboard },
  { label: "Job Postings", href: "/recruitment-core-hub-dashboard/job-posting", icon: Briefcase },
  { label: "Manpower Requests", href: "/recruitment-core-hub-dashboard/manpower-requests", icon: Users },
  { label: "Applicants", href: "/recruitment-core-hub-dashboard/applicants", icon: UserCheck },
  { label: "Recruitment", href: "/recruitment-core-hub-dashboard/recruitment", icon: Target },
  { label: "Onboarding", href: "/recruitment-core-hub-dashboard/onboarding", icon: ClipboardCheck },
  { label: "Job Offers", href: "/recruitment-core-hub-dashboard/recruitment/job-offers", icon: FileText },
  { label: "Employees", href: "/recruitment-core-hub-dashboard/employees", icon: Users },
  { label: "Departments", href: "/recruitment-core-hub-dashboard/departments", icon: Building2 },
  { label: "Job Positions", href: "/recruitment-core-hub-dashboard/job-positions", icon: Briefcase },
  { label: "Reports", href: "/recruitment-core-hub-dashboard/reports", icon: BarChart3 },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("hr1-sidebar-collapsed");
      if (saved === "true") {
        const t = setTimeout(() => setCollapsed(true), 0);
        return () => clearTimeout(t);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("hr1-sidebar-collapsed", collapsed ? "true" : "false");
    } catch {}
  }, [collapsed]);

  useEffect(() => {
    const t = setTimeout(() => setMobileOpen(false), 0);
    return () => clearTimeout(t);
  }, [pathname]);

  const sidebarWidth = mobileOpen ? "w-64" : collapsed ? "w-16" : "w-64";
  const contentPad = collapsed ? "lg:pl-16" : "lg:pl-64";

  return (
    <div className="min-h-screen bg-[#fcfbf9] font-rethink text-[#1c1b1f]">
      {/* Mobile overlay */}
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[#eaeaea] bg-[#fcfbf9] transition-all duration-200 ${sidebarWidth} ${mobileOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0`}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-[#eaeaea] px-3">
          <Link href="/recruitment-core-hub-dashboard/dashboard" className="flex items-center gap-2 overflow-hidden">
            <Image
              src="/images/logo-remove-bg.png"
              alt="Airship Express"
              width={130}
              height={36}
              priority
              className="h-8 w-auto object-contain"
            />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold tracking-tight text-[#1c1b1f]">Airship Express</p>
                <p className="mt-0.5 truncate text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#e5167e]">Recruitment &amp; Employee Records</p>
              </div>
            )}
          </Link>
          <button
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-lg p-1.5 text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f] lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-4">
          {navigation.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/recruitment-core-hub-dashboard/dashboard" &&
                pathname.startsWith(`${item.href}/`));

            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] transition ${collapsed ? "justify-center" : ""} ${active ? "bg-[#e5167e] font-semibold text-white shadow-sm shadow-[#e5167e]/25" : "font-medium text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f]"}`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-[#6b6b76]"}`} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className={contentPad}>
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#eaeaea] bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
              className="inline-flex rounded-lg p-2 text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link href="/recruitment-core-hub-dashboard/dashboard" className="flex items-center gap-2 lg:hidden">
              <Image
                src="/images/logo-remove-bg.png"
                alt="Airship Express"
                width={110}
                height={30}
                className="h-7 w-auto object-contain"
              />
            </Link>
            <div className="hidden sm:block">
              <p className="text-[13px] text-[#6b6b76]">Human Resource Department</p>
              <h2 className="text-base font-bold tracking-tight text-[#1c1b1f]">Recruitment &amp; Employee Records</h2>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Search */}
            <div className="hidden items-center gap-2 rounded-lg border border-[#eaeaea] bg-[#fcfbf9] px-3 py-2 sm:flex">
              <Search className="h-4 w-4 text-[#6b6b76]" />
              <input
                type="text"
                placeholder="Search..."
                className="w-40 bg-transparent text-sm text-[#1c1b1f] outline-none placeholder:text-[#6b6b76]"
              />
            </div>

            {/* Notification bell - visual only */}
            <button
              type="button"
              aria-label="Notifications"
              className="relative inline-flex rounded-lg p-2 text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f]"
            >
              <Bell className="h-5 w-5" />
            </button>

            <Link
              href="/recruitment-core-hub-dashboard/dashboard"
              className="hidden rounded-lg border border-[#eaeaea] bg-white px-3 py-2 text-xs font-semibold text-[#1c1b1f] shadow-sm transition hover:border-[#e5167e] hover:text-[#e5167e] sm:inline-flex"
            >
              ← Dashboard
            </Link>
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-[#1c1b1f]">Super Admin</p>
              <p className="text-xs text-[#6b6b76]">Administrator</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e5167e] text-sm font-bold text-white">SA</div>
          </div>
        </header>

        <main className="overflow-x-hidden p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
