"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const navigation = [
  { label: "Dashboard", href: "/recruitment-core-hub-dashboard/dashboard" },
  { label: "Job Postings", href: "/recruitment-core-hub-dashboard/job-posting" },
  { label: "Manpower Requests", href: "/recruitment-core-hub-dashboard/manpower-requests" },
  { label: "Applicants", href: "/recruitment-core-hub-dashboard/applicants" },
  { label: "Recruitment", href: "/recruitment-core-hub-dashboard/recruitment" },
  { label: "Onboarding", href: "/recruitment-core-hub-dashboard/onboarding" },
  { label: "Job Offers", href: "/recruitment-core-hub-dashboard/recruitment/job-offers" },
  { label: "Employees", href: "/recruitment-core-hub-dashboard/employees" },
  { label: "Departments", href: "/recruitment-core-hub-dashboard/departments" },
  { label: "Job Positions", href: "/recruitment-core-hub-dashboard/job-positions" },
  { label: "Reports", href: "/recruitment-core-hub-dashboard/reports" },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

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

  const sidebarWidth = collapsed ? "w-16" : "w-64";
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
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-lg p-1.5 text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f] lg:inline-flex"
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d={collapsed ? "M12 6L8 10L12 14" : "M8 6L12 10L8 14"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-4">
          {navigation.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/recruitment-core-hub-dashboard/dashboard" &&
                pathname.startsWith(`${item.href}/`));

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}

                className={`flex items-center rounded-lg px-2.5 py-2 text-[13px] transition ${collapsed ? "justify-center" : ""} ${active ? "bg-[#e5167e] font-semibold text-white shadow-sm shadow-[#e5167e]/25" : "font-medium text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f]"}`}
              >span>
                {collapsed && <span className="text-xs font-semibold">{item.label.slice(0, 2)}</span>}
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
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M3 5H17M3 10H17M3 15H17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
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

        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      <div className={contentPad}>
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#eaeaea] bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
                <span className={collapsed ? "sr-only" : "truncate"}>{item.label}</
              onClick={() => setMobileOpen(true)}
              className="inline-flex rounded-lg p-2 text-[#6b6b76] hover:bg-black/[0.04] hover:text-[#1c1b1f] lg:hidden"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3./2000/svg">
                <path d="M3 5H17M3 10H17M3 15H17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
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
            <Link
              href="/recruitment-core-hub-dashboard/dashboard"
              className="hidden rounded-lg border border-[#eaeaea] bg-white px-3 py-2 text-xs font-semibold text-[#1c1b1f] shadow-sm transition hover:border-[#e5167e] hover:text-[#e5167e] sm:inline-flex"
            >
              ← Dashboardorg
            </Link>
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-[#1c1b1f]">Super Admin</p>
              <p className="text-xs text-[#6b6b76]">Administrator</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e5167e] text-sm font-bold text-white">SA</div>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
