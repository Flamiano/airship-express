"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bike,
  Boxes,
  CalendarDays,
  Check,
  ChevronDown,
  Eye,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Truck,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import GlobalFooter from "../../components/global/GlobalFooter";
import GlobalNavbar from "../../components/global/GlobalNavbar";
import RoleRestricted from "../../components/global/RoleRestricted";
import { fetchJson } from "../../lib/api";
import { getCurrentRole, hasAppPermission } from "../../lib/roleAccess";
import type {
  FvmFleetOverviewSummary,
  FvmFleetOverviewVehicle,
  FvmFleetVehicleOperationalStatus,
  FvmMaintenanceBadgeStatus,
} from "../../lib/fvmCargoMonitoring";
import FvmSubnavBar from "./components/FvmSubnavBar";

type Row = Record<string, unknown>;
type Range = "7" | "30" | "90";
type OverviewTab = "directory" | "operations" | "charts";
type DrawerTab = "overview" | "cargo" | "maintenance";

type CargoOverviewApiResponse = {
  synced_at?: string;
  summary?: FvmFleetOverviewSummary;
  vehicles?: FvmFleetOverviewVehicle[];
  warnings?: string[];
};

const EMPTY_SUMMARY: FvmFleetOverviewSummary = {
  total: 0,
  available: 0,
  assigned: 0,
  active: 0,
  underMaintenance: 0,
  unavailable: 0,
  withActiveCargo: 0,
  totalAssignedItems: 0,
  totalInVehicleItems: 0,
  totalDeliveredItems: 0,
  totalFailedItems: 0,
  totalReturnedItems: 0,
  totalFragileItems: 0,
  motorcycleCount: 0,
  bulkVehicleCount: 0,
  permanentDesignatedCount: 0,
  maintenanceAttentionCount: 0,
  documentAttentionCount: 0,
};

const STATUS_COLORS: Record<FvmFleetVehicleOperationalStatus, string> = {
  Available: "#16a36a",
  "On Trip": "#c2185b",
  "Under Maintenance": "#d97706",
  Inactive: "#64748b",
  Unverified: "#94a3b8",
};

const STATUS_BADGE: Record<FvmFleetVehicleOperationalStatus, string> = {
  Available: "border-emerald-200 bg-emerald-50 text-emerald-700",
  "On Trip": "border-pink-200 bg-pink-50 text-[#c2185b]",
  "Under Maintenance": "border-amber-200 bg-amber-50 text-amber-800",
  Inactive: "border-slate-200 bg-slate-100 text-slate-600",
  Unverified: "border-slate-200 bg-slate-50 text-slate-500",
};

const MAINT_BADGE: Record<FvmMaintenanceBadgeStatus, string> = {
  in_progress: "border-amber-300 bg-amber-50 text-amber-900",
  overdue: "border-rose-200 bg-rose-50 text-rose-700",
  due_soon: "border-orange-200 bg-orange-50 text-orange-800",
  scheduled: "border-sky-200 bg-sky-50 text-sky-700",
  clear: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

function field(record: Row | null | undefined, ...keys: string[]) {
  for (const key of keys) {
    const value = record?.[key];
    if (value != null && String(value).trim() !== "") return value;
  }
  return null;
}

function dateOf(record: Row, keys: string[]) {
  const value = field(record, ...keys);
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date : null;
}

function formatDate(value: unknown) {
  if (!value) return "Not recorded";
  const date = new Date(String(value));
  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString("en-PH", { day: "2-digit", month: "short", year: "numeric" })
    : "Not recorded";
}

function rangeStart(range: Range, now: Date) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - Number(range) + 1);
  return start;
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="grid h-[190px] place-items-center rounded-lg border border-dashed border-pink-100 bg-[#fffafd] px-4 text-center text-[11px] text-slate-500">
      {message}
    </div>
  );
}

export default function FvmWorkspace() {
  const [role, setRole] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<FvmFleetOverviewVehicle[]>([]);
  const [summary, setSummary] = useState<FvmFleetOverviewSummary>(EMPTY_SUMMARY);
  const [trips, setTrips] = useState<Row[]>([]);
  const [maintenance, setMaintenance] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const [activeTab, setActiveTab] = useState<OverviewTab>("directory");
  const [range, setRange] = useState<Range>("30");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [driverFilter, setDriverFilter] = useState("all");
  const [workflowFilter, setWorkflowFilter] = useState<"all" | "motorcycle_last_mile" | "truck_bulk_transport">("all");
  const [assignedOnlyFilter, setAssignedOnlyFilter] = useState(false);

  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("overview");

  useEffect(() => {
    const timer = window.setTimeout(() => setRole(getCurrentRole()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const canCreate = hasAppPermission(role, "fvm", "create");
  const canAssign = hasAppPermission(role, "vrds", "update");

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);

    const results = await Promise.allSettled([
      fetchJson("/api/fvm/cargo-monitoring", { cache: "no-store" }),
      fetchJson("/api/trips?all=true", { cache: "no-store" }),
      fetchJson("/api/maintenance", { cache: "no-store" }),
    ]);

    const nextIssues: string[] = [];
    const overviewResult = results[0];
    if (overviewResult.status === "fulfilled" && overviewResult.value && typeof overviewResult.value === "object") {
      const payload = overviewResult.value as CargoOverviewApiResponse;
      setVehicles(Array.isArray(payload.vehicles) ? payload.vehicles : []);
      setSummary(payload.summary || EMPTY_SUMMARY);
      if (Array.isArray(payload.warnings) && payload.warnings.length) nextIssues.push(...payload.warnings);
    } else if (overviewResult.status === "rejected") {
      nextIssues.push(`Fleet overview: ${overviewResult.reason instanceof Error ? overviewResult.reason.message : "unavailable"}`);
    }

    const tripResult = results[1];
    setTrips(tripResult.status === "fulfilled" && Array.isArray(tripResult.value) ? (tripResult.value as Row[]) : []);
    if (tripResult.status === "rejected") {
      nextIssues.push(`Trip records: ${tripResult.reason instanceof Error ? tripResult.reason.message : "unavailable"}`);
    }

    const maintResult = results[2];
    setMaintenance(maintResult.status === "fulfilled" && Array.isArray(maintResult.value) ? (maintResult.value as Row[]) : []);
    if (maintResult.status === "rejected") {
      nextIssues.push(`Maintenance records: ${maintResult.reason instanceof Error ? maintResult.reason.message : "unavailable"}`);
    }

    setIssues(nextIssues);
    setUpdatedAt(new Date());
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void loadData(), 0);
    const interval = window.setInterval(() => void loadData(true), 30_000);
    const source = new EventSource("/api/events/assignments");
    let refreshTimer = 0;
    const refreshSoon = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadData(true), 500);
    };
    source.addEventListener("assignment", refreshSoon);
    source.addEventListener("tracking", refreshSoon);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
      source.close();
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [loadData]);

  const now = useMemo(() => updatedAt ?? new Date(), [updatedAt]);
  const periodStart = rangeStart(range, now);

  const typeOptions = useMemo(
    () => [...new Set(vehicles.map((v) => v.vehicleType).filter(Boolean))].sort(),
    [vehicles]
  );
  const driverOptions = useMemo(
    () => [...new Set(vehicles.map((v) => v.driverName).filter((n): n is string => Boolean(n)))].sort(),
    [vehicles]
  );
  const statusOptions = useMemo(
    () => [...new Set(vehicles.map((v) => v.operationalStatus))].sort(),
    [vehicles]
  );

  const filteredVehicles = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (assignedOnlyFilter && !v.isAssigned) return false;
      if (statusFilter !== "all" && v.operationalStatus !== statusFilter) return false;
      if (typeFilter !== "all" && v.vehicleType !== typeFilter) return false;
      if (driverFilter !== "all") {
        if (driverFilter === "__unassigned__" && v.driverName) return false;
        if (driverFilter !== "__unassigned__" && v.driverName !== driverFilter) return false;
      }
      if (workflowFilter !== "all" && v.workflowMode !== workflowFilter) return false;
      if (!needle) return true;
      const hay = [
        v.plateNumber,
        v.id,
        v.vehicleType,
        v.manufacturer,
        v.model,
        v.driverName,
        v.activeTripId,
        v.activeTripDestination,
        ...v.designatedBarangays,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [vehicles, query, typeFilter, statusFilter, driverFilter, workflowFilter, assignedOnlyFilter]);

  const selectedVehicle = selectedVehicleId ? vehicles.find((v) => v.id === selectedVehicleId) || null : null;
  const selectedVehicleMaintenance = useMemo(
    () =>
      selectedVehicle
        ? maintenance
            .filter((r) => String(field(r, "vehicle_id", "vehicleId") ?? "") === selectedVehicle.id)
            .sort(
              (a, b) =>
                (dateOf(b, ["performed_at", "scheduled_at"])?.getTime() || 0) -
                (dateOf(a, ["performed_at", "scheduled_at"])?.getTime() || 0)
            )
        : [],
    [selectedVehicle, maintenance]
  );

  const activeOperations = useMemo(
    () => vehicles.filter((v) => v.operationalStatus === "On Trip" || v.cargo.hasActiveCargo),
    [vehicles]
  );

  const vehiclesById = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const upcomingMaintenance = useMemo(() => {
    const end = now.getTime() + 30 * 86_400_000;
    return maintenance
      .filter((r) => {
        const s = String(r.status || "").toLowerCase();
        if (s === "cancelled" || s === "completed") return false;
        const due = dateOf(r, ["scheduled_at", "next_due_date"]);
        return Boolean(due && due.getTime() <= end && vehiclesById.has(String(r.vehicle_id || "")));
      })
      .sort(
        (a, b) =>
          (dateOf(a, ["scheduled_at", "next_due_date"])?.getTime() || 0) -
          (dateOf(b, ["scheduled_at", "next_due_date"])?.getTime() || 0)
      )
      .slice(0, 8);
  }, [maintenance, now, vehiclesById]);

  const docAttentionVehicles = useMemo(
    () => vehicles.filter((v) => v.documentAttention).slice(0, 8),
    [vehicles]
  );

  // Charts data
  const statusData = useMemo(() => {
    const counts = new Map<FvmFleetVehicleOperationalStatus, number>();
    vehicles.forEach((v) => counts.set(v.operationalStatus, (counts.get(v.operationalStatus) || 0) + 1));
    return [...counts.entries()].map(([name, value]) => ({ name, value, fill: STATUS_COLORS[name] }));
  }, [vehicles]);

  const typeData = useMemo(() => {
    const counts = new Map<string, number>();
    vehicles.forEach((v) => counts.set(v.vehicleType, (counts.get(v.vehicleType) || 0) + 1));
    return [...counts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [vehicles]);

  const activityData = useMemo(() => {
    const counts = new Map<string, number>();
    trips.forEach((trip) => {
      const d = dateOf(trip, ["actual_arrival", "delivered_at", "completed_at", "updated_at", "created_at"]);
      if (!d || d < periodStart || d > now) return;
      const vid = String(field(trip, "vehicle_id", "vehicleId") ?? "");
      if (!vid || !vehiclesById.has(vid)) return;
      counts.set(vid, (counts.get(vid) || 0) + 1);
    });
    return [...counts.entries()]
      .map(([id, value]) => ({ name: vehiclesById.get(id)?.plateNumber || id, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [trips, periodStart, now, vehiclesById]);

  const maintenanceTrend = useMemo(() => {
    const counts = new Map<string, number>();
    maintenance.forEach((r) => {
      if (!/^(completed|complete)$/i.test(String(r.status || ""))) return;
      const d = dateOf(r, ["performed_at"]);
      if (!d || d < periodStart || d > now) return;
      const key = d.toISOString().slice(0, 10);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({
        date: new Date(`${date}T12:00:00`).toLocaleDateString("en-PH", { month: "short", day: "numeric" }),
        value,
      }));
  }, [maintenance, periodStart, now]);

  const clearFilters = () => {
    setQuery("");
    setTypeFilter("all");
    setStatusFilter("all");
    setDriverFilter("all");
    setWorkflowFilter("all");
    setAssignedOnlyFilter(false);
  };

  const hasFilters =
    Boolean(query.trim()) ||
    typeFilter !== "all" ||
    statusFilter !== "all" ||
    driverFilter !== "all" ||
    workflowFilter !== "all" ||
    assignedOnlyFilter;

  const kpiCards = [
    {
      label: "Total Vehicles",
      value: summary.total,
      icon: Truck,
      accent: "bg-pink-50 text-[#c2185b]",
      active: !hasFilters,
      onClick: clearFilters,
    },
    {
      label: "Available",
      value: summary.available,
      icon: Check,
      accent: "bg-emerald-50 text-emerald-700",
      active: statusFilter === "Available" && !assignedOnlyFilter,
      onClick: () => {
        setAssignedOnlyFilter(false);
        setStatusFilter((c) => (c === "Available" ? "all" : "Available"));
        setActiveTab("directory");
      },
    },
    {
      label: "Assigned",
      value: summary.assigned,
      icon: UserCheck,
      accent: "bg-violet-50 text-violet-700",
      active: assignedOnlyFilter,
      onClick: () => {
        setStatusFilter("all");
        setAssignedOnlyFilter((c) => !c);
        setActiveTab("directory");
      },
    },
    {
      label: "Active (On Trip)",
      value: summary.active,
      icon: Activity,
      accent: "bg-sky-50 text-sky-700",
      active: statusFilter === "On Trip",
      onClick: () => {
        setAssignedOnlyFilter(false);
        setStatusFilter((c) => (c === "On Trip" ? "all" : "On Trip"));
        setActiveTab("directory");
      },
    },
    {
      label: "In Maintenance",
      value: summary.underMaintenance,
      icon: Wrench,
      accent: "bg-amber-50 text-amber-700",
      active: statusFilter === "Under Maintenance",
      onClick: () => {
        setAssignedOnlyFilter(false);
        setStatusFilter((c) => (c === "Under Maintenance" ? "all" : "Under Maintenance"));
        setActiveTab("directory");
      },
    },
    {
      label: "Unavailable",
      value: summary.unavailable,
      icon: ShieldAlert,
      accent: "bg-rose-50 text-rose-700",
      active: statusFilter === "Inactive",
      onClick: () => {
        setAssignedOnlyFilter(false);
        setStatusFilter((c) => (c === "Inactive" ? "all" : "Inactive"));
        setActiveTab("directory");
      },
    },
  ];

  return (
    <RoleRestricted permission={{ module: "fvm", action: "view" }} hideWhenRestricted>
      <div className="fvm-page-shell flex min-h-screen flex-col bg-[#fffafd] text-slate-800">
        <GlobalNavbar />
        <main className="mx-auto flex w-full max-w-[1720px] flex-1 flex-col gap-3 px-3 py-3.5 sm:px-5 lg:px-6">
          {/* Compact Header + Subnav */}
          <div className="flex flex-col gap-2.5">
            <header className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-pink-100 bg-white px-4 py-3 shadow-[0_6px_20px_rgba(236,72,153,0.05)]">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#c2185b]">Fleet &amp; Vehicle Management</p>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-black tracking-tight text-slate-900">Fleet Overview</h1>
                  {updatedAt && (
                    <span className="text-[10px] font-medium text-slate-400">
                      Updated {updatedAt.toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Link
                  href="/fvm/cargo"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-pink-50/70 px-2.5 text-[11px] font-bold text-[#c2185b] transition hover:bg-pink-100"
                >
                  <Boxes className="h-3.5 w-3.5" />
                  Cargo Monitoring
                </Link>
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  disabled={refreshing}
                  aria-label="Refresh fleet data"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-pink-300 hover:bg-pink-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                </button>
                {canCreate && (
                  <Link
                    href="/fvm/inventory"
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#c2185b] px-3 text-[11px] font-bold text-white transition hover:bg-[#a9134d]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Vehicle
                  </Link>
                )}
              </div>
            </header>

            <FvmSubnavBar />
          </div>

          {issues.length > 0 && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Some fleet data could not be verified: {issues.join(" · ")}</span>
            </div>
          )}

          {/* Compact 6-Card Interactive KPI Row */}
          <section aria-label="Fleet status summary" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {kpiCards.map(({ label, value, icon: Icon, accent, active, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className={`flex items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2.5 text-left shadow-[0_4px_12px_rgba(15,23,42,0.03)] transition hover:border-pink-300 ${
                  active ? "border-[#c2185b] ring-2 ring-pink-100" : "border-pink-100"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
                  <p className="mt-0.5 text-xl font-black tabular-nums text-slate-900">{loading ? "—" : value}</p>
                </div>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${accent}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            ))}
          </section>

          {/* Compact Workflow & Cargo Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2 text-[10px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Bike className="h-3.5 w-3.5 text-[#c2185b]" />
                Motorcycle Last-Mile: <strong className="text-slate-900">{summary.motorcycleCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Truck className="h-3.5 w-3.5 text-slate-700" />
                Truck Bulk Transport: <strong className="text-slate-900">{summary.bulkVehicleCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                Fixed Vehicle Links: <strong className="text-slate-900">{summary.permanentDesignatedCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Package className="h-3.5 w-3.5 text-[#c2185b]" />
                Recorded Cargo Onboard: <strong className="text-[#c2185b]">{summary.totalInVehicleItems}</strong>
                <span className="text-slate-400">({summary.totalDeliveredItems} delivered)</span>
              </span>
            </div>

            {/* Section Tabs */}
            <div role="tablist" aria-label="Fleet overview views" className="flex items-center gap-1 rounded-lg bg-pink-50/70 p-0.5">
              {[
                { id: "directory", label: `Fleet Directory (${filteredVehicles.length})` },
                { id: "operations", label: `Active Ops & Alerts (${activeOperations.length + upcomingMaintenance.length})` },
                { id: "charts", label: "Fleet Charts" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id as OverviewTab)}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition whitespace-nowrap ${
                    activeTab === tab.id
                      ? "bg-[#c2185b] text-white shadow-xs"
                      : "text-slate-600 hover:text-[#c2185b]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-[380px] animate-pulse rounded-2xl border border-pink-100 bg-white" />
          ) : activeTab === "directory" ? (
            <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.03)]">
              {/* Compact Multi-Filter Toolbar */}
              <div className="flex flex-wrap items-center gap-2 border-b border-pink-100 bg-[#fffafd] px-3 py-2.5">
                <label className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search plate, type, driver, barangay, destination…"
                    className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b] focus:ring-2 focus:ring-pink-100"
                  />
                </label>
                <select
                  aria-label="Filter by vehicle type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#c2185b]"
                >
                  <option value="all">All types</option>
                  {typeOptions.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter by operational status"
                  value={statusFilter}
                  onChange={(e) => {
                    setAssignedOnlyFilter(false);
                    setStatusFilter(e.target.value);
                  }}
                  className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#c2185b]"
                >
                  <option value="all">All statuses</option>
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter by assigned driver"
                  value={driverFilter}
                  onChange={(e) => setDriverFilter(e.target.value)}
                  className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#c2185b]"
                >
                  <option value="all">All drivers</option>
                  <option value="__unassigned__">Unassigned</option>
                  {driverOptions.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter by workflow mode"
                  value={workflowFilter}
                  onChange={(e) => setWorkflowFilter(e.target.value as typeof workflowFilter)}
                  className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#c2185b]"
                >
                  <option value="all">All workflows</option>
                  <option value="motorcycle_last_mile">Motorcycle Last-Mile</option>
                  <option value="truck_bulk_transport">Truck Bulk Transport</option>
                </select>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50"
                  >
                    <X className="h-3 w-3" /> Clear
                  </button>
                )}
              </div>

              {/* Compact Fleet Directory Table */}
              <div className="max-h-[calc(100vh-305px)] overflow-auto">
                <table className="w-full min-w-[1060px] text-left text-[11px]">
                  <thead className="sticky top-0 z-10 border-b border-pink-100 bg-[#fff7fb] text-[9px] font-black uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Vehicle</th>
                      <th className="px-3 py-2.5">Driver &amp; Area</th>
                      <th className="px-3 py-2.5">Capacity &amp; Load</th>
                      <th className="px-3 py-2.5">Active Trip / Destination</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Maintenance</th>
                      <th className="px-3 py-2.5 text-center">Trips (C/P)</th>
                      <th className="px-3 py-2.5 text-center">Cargo (A/D/R)</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pink-50">
                    {filteredVehicles.map((v) => {
                      const isMoto = v.workflowMode === "motorcycle_last_mile";
                      return (
                        <tr
                          key={v.id}
                          onClick={() => {
                            setSelectedVehicleId(v.id);
                            setDrawerTab("overview");
                          }}
                          className="cursor-pointer transition hover:bg-pink-50/40"
                        >
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              {isMoto ? (
                                <Bike className="h-3.5 w-3.5 shrink-0 text-[#c2185b]" />
                              ) : (
                                <Truck className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                              )}
                              <span className="font-mono font-black text-[#c2185b]">{v.plateNumber}</span>
                            </div>
                            <p className="mt-0.5 text-[9px] font-semibold text-slate-500">
                              {v.vehicleType} · {isMoto ? "Last-Mile" : "Bulk"}
                            </p>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <span className="font-bold text-slate-800">{v.driverName || "Unassigned"}</span>
                              {v.isPermanentDesignated && (
                                <span title="Fixed driver-to-vehicle link" className="rounded bg-emerald-50 px-1 py-0.5 text-[8px] font-bold text-emerald-700">
                                  Fixed
                                </span>
                              )}
                            </div>
                            {v.designatedBarangays.length > 0 && (
                              <p className="truncate text-[9px] text-[#c2185b]">{v.designatedBarangays.join(", ")}</p>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-semibold tabular-nums text-slate-800">
                              {v.cargo.recordedWeightKg != null ? `${v.cargo.recordedWeightKg} kg` : "—"} /{" "}
                              {v.capacityKg != null ? `${v.capacityKg} kg` : "—"}
                            </p>
                            <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-pink-50">
                              <div
                                className="h-full rounded-full bg-[#c2185b]"
                                style={{ width: `${v.cargo.utilizationPct ?? 0}%` }}
                              />
                            </div>
                          </td>
                          <td className="max-w-[200px] px-3 py-2">
                            {v.activeTripId ? (
                              <>
                                <p className="truncate font-semibold text-slate-800">
                                  {v.activeTripDestination || "Destination not recorded"}
                                </p>
                                <p className="truncate text-[9px] text-slate-500">{v.activeTripStatus || "Active"}</p>
                              </>
                            ) : (
                              <span className="text-[10px] text-slate-400">No active trip</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[9px] font-bold ${STATUS_BADGE[v.operationalStatus]}`}>
                              {v.operationalStatus}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[9px] font-bold ${MAINT_BADGE[v.maintenanceStatus]}`}>
                              {v.maintenanceLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center font-semibold tabular-nums text-slate-700">
                            <span className="text-emerald-700">{v.completedTripsCount}</span>
                            <span className="mx-0.5 text-slate-300">/</span>
                            <span className="text-amber-700">{v.pendingTripsCount}</span>
                          </td>
                          <td className="px-3 py-2 text-center font-semibold tabular-nums text-slate-700">
                            <span>{v.assignedParcelsCount}</span>
                            <span className="mx-0.5 text-slate-300">/</span>
                            <span className="text-emerald-700">{v.deliveredParcelsCount}</span>
                            <span className="mx-0.5 text-slate-300">/</span>
                            <span className="text-[#c2185b]">{v.remainingParcelsCount}</span>
                          </td>
                          <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1">
                              <Link
                                href={`/fvm/cargo?vehicleId=${encodeURIComponent(v.id)}`}
                                className="inline-flex items-center gap-1 rounded-md border border-pink-200 bg-pink-50/60 px-2 py-1 text-[9px] font-bold text-[#c2185b] hover:bg-pink-100"
                              >
                                <Boxes className="h-3 w-3" />
                                Cargo
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedVehicleId(v.id);
                                  setDrawerTab("overview");
                                }}
                                aria-label={`Inspect ${v.plateNumber}`}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[9px] font-bold text-slate-600 hover:border-pink-300 hover:text-[#c2185b]"
                              >
                                <Eye className="h-3 w-3" />
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredVehicles.length === 0 && (
                  <div className="py-10 text-center text-xs text-slate-500">
                    <Truck className="mx-auto mb-2 h-6 w-6 text-pink-200" />
                    No vehicles match the active filters.
                  </div>
                )}
              </div>
              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-pink-100 bg-[#fffafd] px-3 py-1.5 text-[9px] text-slate-500">
                <span>Legend: Trips (C/P) = Completed / Pending · Cargo (A/D/R) = Assigned / Delivered / Remaining</span>
                <span>Showing {filteredVehicles.length} of {vehicles.length} vehicles</span>
              </footer>
            </section>
          ) : activeTab === "operations" ? (
            <section className="grid gap-3 lg:grid-cols-2">
              <article className="rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">Active Transportation ({activeOperations.length})</h2>
                    <p className="text-[10px] text-slate-500">Live trips and recorded onboard cargo synchronized with the Driver App.</p>
                  </div>
                  <Link href="/vrds/missions" className="inline-flex items-center gap-1 text-[10px] font-bold text-[#c2185b] hover:underline">
                    Trip Monitor <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                {activeOperations.length ? (
                  <div className="divide-y divide-pink-50">
                    {activeOperations.slice(0, 10).map((v) => (
                      <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[11px]">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">
                            <span className="font-mono text-[#c2185b]">{v.plateNumber}</span> · {v.driverName || "Unassigned"}
                          </p>
                          <p className="truncate text-[10px] text-slate-500">
                            {v.activeTripDestination || "Destination not recorded"} · {v.cargo.remainingInVehicleCount} onboard / {v.cargo.deliveredCount} delivered
                          </p>
                        </div>
                        <Link
                          href={`/fvm/cargo?vehicleId=${encodeURIComponent(v.id)}`}
                          className="rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1 text-[10px] font-bold text-[#c2185b] hover:bg-pink-100"
                        >
                          Inspect Cargo
                        </Link>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-[#fffafd] py-8 text-center text-[11px] text-slate-500">
                    No active vehicle trips are currently in progress.
                  </p>
                )}
              </article>

              <article className="space-y-3 rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">Maintenance &amp; Compliance Alerts</h2>
                    <p className="text-[10px] text-slate-500">Upcoming services (30 days) and expiring registration or insurance dates.</p>
                  </div>
                  <Link href="/fvm/maintenance" className="inline-flex items-center gap-1 text-[10px] font-bold text-[#c2185b] hover:underline">
                    Maintenance <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
                {upcomingMaintenance.length ? (
                  <div className="divide-y divide-pink-50">
                    {upcomingMaintenance.map((r, i) => {
                      const v = vehiclesById.get(String(r.vehicle_id || ""));
                      return (
                        <div key={String(r.id || i)} className="flex items-center justify-between gap-2 py-2 text-[11px]">
                          <div className="min-w-0">
                            <p className="truncate font-bold text-slate-800">
                              {v?.plateNumber || String(r.vehicle_id)} · {String(r.maintenance_type || "Service")}
                            </p>
                            <p className="text-[9px] text-slate-500">{String(r.status || "scheduled").replace(/_/g, " ")}</p>
                          </div>
                          <span className="shrink-0 text-[10px] font-semibold text-amber-700">
                            {formatDate(r.scheduled_at || r.next_due_date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="rounded-lg bg-[#fffafd] py-4 text-center text-[10px] text-slate-500">No upcoming maintenance within 30 days.</p>
                )}

                {docAttentionVehicles.length > 0 && (
                  <div className="border-t border-pink-100 pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="text-[10px] font-black uppercase tracking-wider text-rose-700">
                        Document Attention ({summary.documentAttentionCount})
                      </p>
                      <Link href="/fvm/inventory" className="text-[10px] font-bold text-[#c2185b] hover:underline">
                        Open Inventory
                      </Link>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {docAttentionVehicles.map((v) => (
                        <span key={v.id} className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[9px] font-bold text-rose-700">
                          {v.plateNumber}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            </section>
          ) : (
            <section className="space-y-3">
              <div className="flex items-center justify-end">
                <label className="relative">
                  <span className="sr-only">Activity date range</span>
                  <CalendarDays className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#c2185b]" />
                  <select
                    value={range}
                    onChange={(e) => setRange(e.target.value as Range)}
                    className="h-8 appearance-none rounded-lg border border-pink-200 bg-white pl-8 pr-7 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#c2185b]"
                  >
                    <option value="7">Last 7 days</option>
                    <option value="30">Last 30 days</option>
                    <option value="90">Last 90 days</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                </label>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <article className="rounded-2xl border border-pink-100 bg-white p-4">
                  <h3 className="mb-2 text-xs font-black text-slate-800">Fleet Status Distribution</h3>
                  {statusData.length ? (
                    <div className="grid items-center gap-2 sm:grid-cols-[170px_1fr]">
                      <div className="h-[180px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={46} outerRadius={70} paddingAngle={2}>
                              {statusData.map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        {statusData.map((entry) => (
                          <div key={entry.name} className="flex items-center justify-between rounded-lg bg-[#fffafd] px-2.5 py-1.5">
                            <span className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: entry.fill }} />
                              {entry.name}
                            </span>
                            <strong className="tabular-nums text-slate-900">{entry.value}</strong>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <EmptyChart message="No vehicle status records available." />
                  )}
                </article>

                <article className="rounded-2xl border border-pink-100 bg-white p-4">
                  <h3 className="mb-2 text-xs font-black text-slate-800">Registered Vehicle Types</h3>
                  {typeData.length ? (
                    <div className="h-[190px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={typeData} layout="vertical" margin={{ left: 4, right: 12 }}>
                          <CartesianGrid stroke="#fce7f3" horizontal={false} />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 9 }} />
                          <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 9 }} />
                          <Tooltip />
                          <Bar dataKey="value" name="Vehicles" fill="#db2777" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyChart message="No vehicle type data available." />
                  )}
                </article>

                <article className="rounded-2xl border border-pink-100 bg-white p-4">
                  <h3 className="mb-2 text-xs font-black text-slate-800">Trip Activity by Vehicle (Last {range}d)</h3>
                  {activityData.length ? (
                    <div className="h-[190px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activityData} layout="vertical" margin={{ left: 4, right: 12 }}>
                          <CartesianGrid stroke="#fce7f3" horizontal={false} />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 9 }} />
                          <YAxis type="category" dataKey="name" width={88} tick={{ fontSize: 9 }} />
                          <Tooltip />
                          <Bar dataKey="value" name="Trips" fill="#c2185b" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyChart message="No trips recorded in this date range." />
                  )}
                </article>

                <article className="rounded-2xl border border-pink-100 bg-white p-4">
                  <h3 className="mb-2 text-xs font-black text-slate-800">Completed Maintenance (Last {range}d)</h3>
                  {maintenanceTrend.length ? (
                    <div className="h-[190px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={maintenanceTrend}>
                          <CartesianGrid stroke="#fce7f3" vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 9 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 9 }} />
                          <Tooltip />
                          <Bar dataKey="value" name="Completed" fill="#d97706" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyChart message="No completed maintenance records in this range." />
                  )}
                </article>
              </div>
            </section>
          )}
        </main>
        <GlobalFooter />

        {/* Compact Tabbed Side Drawer */}
        {selectedVehicle && (
          <div
            className="fixed inset-0 z-[1300] flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelectedVehicleId(null);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="fleet-vehicle-drawer-title"
              className="flex h-full w-full max-w-lg flex-col overflow-hidden border-l border-pink-100 bg-[#fffafd] shadow-2xl"
            >
              <header className="flex items-start justify-between gap-3 border-b border-pink-100 bg-white px-4 py-3.5">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-wider text-[#c2185b]">{selectedVehicle.workflowLabel}</p>
                  <h2 id="fleet-vehicle-drawer-title" className="font-mono text-lg font-black text-slate-900">
                    {selectedVehicle.plateNumber}
                  </h2>
                  <p className="text-[10px] text-slate-500">
                    {selectedVehicle.vehicleType} · {[selectedVehicle.manufacturer, selectedVehicle.model].filter(Boolean).join(" ") || selectedVehicle.id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedVehicleId(null)}
                  aria-label="Close vehicle details"
                  className="rounded-lg border border-pink-100 p-1.5 text-slate-500 hover:bg-pink-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>

              <div className="flex items-center gap-1 border-b border-pink-100 bg-white px-4 py-2">
                {[
                  { id: "overview", label: "Overview" },
                  { id: "cargo", label: `Cargo & Trip (${selectedVehicle.cargo.totalAssignedCount})` },
                  { id: "maintenance", label: `Maintenance (${selectedVehicleMaintenance.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrawerTab(t.id as DrawerTab)}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
                      drawerTab === t.id ? "bg-[#c2185b] text-white" : "text-slate-600 hover:bg-pink-50"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                {drawerTab === "overview" && (
                  <>
                    <dl className="grid grid-cols-2 gap-2 rounded-xl border border-pink-100 bg-white p-3 text-[11px]">
                      <div>
                        <dt className="text-[9px] font-bold uppercase text-slate-400">Status</dt>
                        <dd className="mt-0.5 font-bold text-slate-900">{selectedVehicle.operationalStatus}</dd>
                      </div>
                      <div>
                        <dt className="text-[9px] font-bold uppercase text-slate-400">Capacity</dt>
                        <dd className="mt-0.5 font-bold text-slate-900">
                          {selectedVehicle.capacityKg != null ? `${selectedVehicle.capacityKg} kg` : "Not recorded"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[9px] font-bold uppercase text-slate-400">Assigned Driver</dt>
                        <dd className="mt-0.5 font-bold text-slate-900">{selectedVehicle.driverName || "Unassigned"}</dd>
                      </div>
                      <div>
                        <dt className="text-[9px] font-bold uppercase text-slate-400">Permanent Link</dt>
                        <dd className="mt-0.5 font-bold text-slate-900">
                          {selectedVehicle.isPermanentDesignated ? "Fixed Designated" : "Standard Pool"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[9px] font-bold uppercase text-slate-400">Trips Completed / Pending</dt>
                        <dd className="mt-0.5 font-bold text-slate-900">
                          {selectedVehicle.completedTripsCount} / {selectedVehicle.pendingTripsCount}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[9px] font-bold uppercase text-slate-400">Odometer</dt>
                        <dd className="mt-0.5 font-bold text-slate-900">
                          {selectedVehicle.mileage != null ? `${selectedVehicle.mileage.toLocaleString()} km` : "Not recorded"}
                        </dd>
                      </div>
                      {selectedVehicle.designatedBarangays.length > 0 && (
                        <div className="col-span-2">
                          <dt className="text-[9px] font-bold uppercase text-[#c2185b]">Designated Barangays</dt>
                          <dd className="mt-0.5 font-bold text-slate-800">{selectedVehicle.designatedBarangays.join(" · ")}</dd>
                        </div>
                      )}
                    </dl>
                  </>
                )}

                {drawerTab === "cargo" && (
                  <div className="space-y-3 rounded-xl border border-pink-100 bg-white p-3">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-pink-50/70 p-2">
                        <p className="text-[9px] font-bold uppercase text-[#c2185b]">Assigned</p>
                        <p className="text-lg font-black text-slate-900">{selectedVehicle.assignedParcelsCount}</p>
                      </div>
                      <div className="rounded-lg bg-emerald-50 p-2">
                        <p className="text-[9px] font-bold uppercase text-emerald-700">Delivered</p>
                        <p className="text-lg font-black text-emerald-900">{selectedVehicle.deliveredParcelsCount}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2">
                        <p className="text-[9px] font-bold uppercase text-slate-500">Remaining</p>
                        <p className="text-lg font-black text-slate-900">{selectedVehicle.remainingParcelsCount}</p>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      <strong>Active Trip:</strong> {selectedVehicle.activeTripId || "No active trip"}
                      {selectedVehicle.activeTripDestination ? ` → ${selectedVehicle.activeTripDestination}` : ""}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      <strong>Recorded Load:</strong>{" "}
                      {selectedVehicle.cargo.recordedWeightKg != null
                        ? `${selectedVehicle.cargo.recordedWeightKg} kg`
                        : "Weight not recorded"}
                      {selectedVehicle.cargo.utilizationPct != null ? ` (${selectedVehicle.cargo.utilizationPct}% used)` : ""}
                    </p>
                    <Link
                      href={`/fvm/cargo?vehicleId=${encodeURIComponent(selectedVehicle.id)}`}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#c2185b] px-3 py-2 text-[11px] font-bold text-white hover:bg-[#a9134d]"
                    >
                      <Boxes className="h-3.5 w-3.5" />
                      Open Full Recorded Cargo Load
                    </Link>
                  </div>
                )}

                {drawerTab === "maintenance" && (
                  <div className="rounded-xl border border-pink-100 bg-white p-3">
                    <p className="mb-2 text-[10px] font-bold text-slate-600">
                      Status: <span className="font-black text-slate-900">{selectedVehicle.maintenanceLabel}</span>
                      {selectedVehicle.nextMaintenanceDate ? ` · Next due ${formatDate(selectedVehicle.nextMaintenanceDate)}` : ""}
                    </p>
                    {selectedVehicleMaintenance.length ? (
                      <div className="divide-y divide-pink-50">
                        {selectedVehicleMaintenance.slice(0, 6).map((m, idx) => (
                          <div key={String(m.id || idx)} className="flex items-center justify-between py-2 text-[11px]">
                            <div>
                              <p className="font-bold text-slate-800">{String(m.maintenance_type || "Service")}</p>
                              <p className="text-[9px] text-slate-500">{String(m.status || "").replace(/_/g, " ")}</p>
                            </div>
                            <span className="text-[10px] text-slate-500">{formatDate(m.performed_at || m.scheduled_at)}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="py-4 text-center text-[10px] text-slate-500">No linked maintenance records.</p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href={`/fvm/cargo?vehicleId=${encodeURIComponent(selectedVehicle.id)}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-white px-3 py-1.5 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50"
                  >
                    Cargo Monitoring <ArrowRight className="h-3 w-3" />
                  </Link>
                  <Link
                    href="/fvm/inventory"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-pink-50"
                  >
                    Vehicle Inventory <ArrowRight className="h-3 w-3" />
                  </Link>
                  {canAssign && (
                    <Link
                      href="/vrds/missions?tab=assignment"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#c2185b] px-3 py-1.5 text-[10px] font-bold text-white hover:bg-[#a9134d]"
                    >
                      Manage Assignments <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </RoleRestricted>
  );
}
