"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Truck,
  Wrench,
} from "lucide-react";

const FVM_TABS = [
  { href: "/fvm", label: "Fleet Overview", icon: LayoutDashboard, exact: true },
  { href: "/fvm/cargo", label: "Cargo Monitoring", icon: Boxes, exact: false },
  { href: "/fvm/inventory", label: "Vehicle Inventory", icon: Truck, exact: false },
  { href: "/fvm/analytics", label: "Fleet Analytics", icon: BarChart3, exact: false },
  { href: "/fvm/maintenance", label: "Maintenance", icon: Wrench, exact: false },
  { href: "/fvm/supplies", label: "Supply Management", icon: ClipboardList, exact: false },
] as const;

export default function FvmSubnavBar() {
  const pathname = usePathname() || "";
  const normalized = pathname.replace(/\/+$/, "") || "/fvm";

  return (
    <nav
      aria-label="Fleet and Vehicle Management sections"
      className="flex items-center gap-1 overflow-x-auto rounded-xl border border-pink-100 bg-white p-1 shadow-[0_4px_14px_rgba(236,72,153,0.04)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {FVM_TABS.map(({ href, label, icon: Icon, exact }) => {
        const active = exact
          ? normalized === href
          : normalized === href || normalized.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition whitespace-nowrap ${
              active
                ? "bg-[#c2185b] text-white shadow-xs"
                : "text-slate-600 hover:bg-pink-50 hover:text-[#c2185b]"
            }`}
            aria-current={active ? "page" : undefined}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
