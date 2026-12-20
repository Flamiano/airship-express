"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  Bike,
  CalendarDays,
  Car,
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  Filter,
  LoaderCircle,
  MapPin,
  Package,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  TrendingUp,
  Truck,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import FtmProfileAvatar from "../../../components/global/FtmProfileAvatar";
import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import { fetchJson } from "../../../lib/api";
import {
  VEHICLE_CATEGORY_ORDER,
  type VehicleCategoryKey,
} from "../../../lib/driverIncentives";
import {
  VEHICLE_CATEGORY_LABELS,
  type DriverOperationalPerformanceSnapshot,
  type DriverOperationalSummary,
  type OperationalPerformanceStatus,
  type ParcelOperationalBucket,
} from "../../../lib/driverOperationalPerformance";
import { getCurrentRole } from "../../../lib/roleAccess";

type Preset = "Today" | "Last 7 Days" | "Last 30 Days" | "This Month" | "Custom Range";
type TabKey = "rankings" | "charts" | "categories";
type WorkflowFilter = "all" | "motorcycle_last_mile" | "truck_bulk_transport";
type TrendWindow = "daily" | "weekly" | "monthly";
type SortKey =
  | "categoryRank"
  | "verifiedCompletedDeliveries"
  | "totalAssignedParcels"
  | "deliverySuccessRatePct"
  | "onTimeDeliveryRatePct"
  | "totalCompletedTrips"
  | "exceptions"
  | "driverName";

function toLocalDateKey(date: Date): string {
  const offsetMs = 8 * 60 * 60_000;
  return new Date(date.getTime() + offsetMs).toISOString().slice(0, 10);
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const ms = Date.parse(`${dateKey}T00:00:00Z`);
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function computePresetRange(preset: Preset, todayKey: string): { start: string; end: string } {
  if (preset === "Today") return { start: todayKey, end: todayKey };
  if (preset === "Last 7 Days") return { start: shiftDateKey(todayKey, -6), end: todayKey };
  if (preset === "Last 30 Days") return { start: shiftDateKey(todayKey, -29), end: todayKey };
  if (preset === "This Month") return { start: `${todayKey.slice(0, 7)}-01`, end: todayKey };
  return { start: shiftDateKey(todayKey, -6), end: todayKey };
}

function categoryIcon(cat: VehicleCategoryKey) {
  if (cat === "motorcycle") return <Bike className="h-4 w-4 text-rose-700" />;
  if (cat === "car") return <Car className="h-4 w-4 text-sky-700" />;
  return <Truck className="h-4 w-4 text-indigo-700" />;
}

function statusBadgeClass(status: OperationalPerformanceStatus): string {
  if (status === "Top Performer") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "On Track") return "border-sky-200 bg-sky-50 text-sky-700";
  if (status === "Needs Review") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-rose-200 bg-rose-50 text-rose-700";
}

function bucketBadge(bucket: ParcelOperationalBucket): { label: string; className: string } {
  switch (bucket) {
    case "verified_completed":
      return { label: "Completed (POD)", className: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "unverified_completed":
      return { label: "Unverified POD", className: "bg-amber-50 text-amber-800 border-amber-200" };
    case "in_transit":
      return { label: "In Transit", className: "bg-sky-50 text-sky-700 border-sky-200" };
    case "pending":
      return { label: "Pending", className: "bg-slate-100 text-slate-700 border-slate-200" };
    case "returned":
      return { label: "Returned", className: "bg-orange-50 text-orange-700 border-orange-200" };
    case "failed":
      return { label: "Failed", className: "bg-rose-50 text-rose-700 border-rose-200" };
    case "cancelled":
      return { label: "Cancelled", className: "bg-slate-200 text-slate-700 border-slate-300" };
  }
}

function formatPct(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value.toFixed(1)}%` : "—";
}

function csvCell(value: unknown): string {
  const str = String(value ?? "");
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export default function DriverPerformancePage() {
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    setRole(getCurrentRole());
  }, []);
  const isManager = role === "admin" || role === "dispatcher" || role === "fleet_manager";

  const [preset, setPreset] = useState<Preset>("Last 30 Days");
  const [startDate, setStartDate] = useState(() => shiftDateKey(todayKey, -29));
  const [endDate, setEndDate] = useState(todayKey);
  const [categoryFilter, setCategoryFilter] = useState<VehicleCategoryKey | "all">("all");
  const [perfStatusFilter, setPerfStatusFilter] = useState<OperationalPerformanceStatus | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("rankings");
  const [workflowFilter, setWorkflowFilter] = useState<WorkflowFilter>("all");
  const [trendWindow, setTrendWindow] = useState<TrendWindow>("daily");
  const [sortKey, setSortKey] = useState<SortKey>("verifiedCompletedDeliveries");
  const [sortAsc, setSortAsc] = useState(false);

  const [snapshot, setSnapshot] = useState<DriverOperationalPerformanceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [selectedDriver, setSelectedDriver] = useState<DriverOperationalSummary | null>(null);

  const loadPerformance = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          date: endDate,
          startDate,
          endDate,
          category: categoryFilter,
          performanceStatus: perfStatusFilter,
        });
        const data = (await fetchJson(`/api/vrds/driver-performance?${params.toString()}`, {
          cache: "no-store",
        })) as DriverOperationalPerformanceSnapshot;
        setSnapshot(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load driver performance records.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [categoryFilter, endDate, perfStatusFilter, startDate]
  );

  useEffect(() => {
    void loadPerformance();
  }, [loadPerformance]);

  const applyPreset = (nextPreset: Preset) => {
    setPreset(nextPreset);
    if (nextPreset !== "Custom Range") {
      const range = computePresetRange(nextPreset, todayKey);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const toggleSort = (nextKey: SortKey) => {
    if (sortKey === nextKey) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(nextKey);
      setSortAsc(nextKey === "driverName" || nextKey === "categoryRank");
    }
  };

  const displayedDrivers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (snapshot?.drivers || []).filter((d) => {
      if (!q) return true;
      return [
        d.driverName,
        d.employeeId,
        d.vehiclePlate,
        d.vehicleType,
        d.vehicleCategoryLabel,
        ...d.designatedAreas.map((a) => `${a.barangay} ${a.city} ${a.label}`),
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });

    const dir = sortAsc ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "driverName") return a.driverName.localeCompare(b.driverName) * dir;
      if (sortKey === "categoryRank") {
        return (a.overallRank - b.overallRank) * dir;
      }
      if (sortKey === "exceptions") {
        const ae = a.returnedParcels + a.failedDeliveries + a.cancelledDeliveries;
        const be = b.returnedParcels + b.failedDeliveries + b.cancelledDeliveries;
        return (ae - be) * dir;
      }
      if (sortKey === "deliverySuccessRatePct") {
        return ((a.deliverySuccessRatePct ?? -1) - (b.deliverySuccessRatePct ?? -1)) * dir;
      }
      if (sortKey === "onTimeDeliveryRatePct") {
        return ((a.onTimeDeliveryRatePct ?? -1) - (b.onTimeDeliveryRatePct ?? -1)) * dir;
      }
      return (Number(a[sortKey]) - Number(b[sortKey])) * dir;
    });
  }, [searchQuery, snapshot?.drivers, sortAsc, sortKey]);

  const motorcycleDrivers = useMemo(
    () => displayedDrivers.filter((d) => d.workflowMode === "motorcycle_last_mile"),
    [displayedDrivers]
  );
  const truckDrivers = useMemo(
    () => displayedDrivers.filter((d) => d.workflowMode === "truck_bulk_transport"),
    [displayedDrivers]
  );

  const exportCsv = () => {
    if (!displayedDrivers.length) return;
    const headers = [
      "Category Rank",
      "Driver Name",
      "Employee ID",
      "Assigned Vehicle",
      "Vehicle Type",
      "Vehicle Category",
      "Designated Areas",
      "Performance Status",
      "Total Assigned Parcels",
      "Completed (POD Verified)",
      "Unverified Delivered",
      "Pending",
      "In Transit",
      "Returned",
      "Failed",
      "Cancelled",
      "On-Time Delivery Rate (%)",
      "Delivery Success Rate (%)",
      "Completed Trips",
      "Active Trips",
      "Active Workload Parcels",
      "Completed Workload Parcels",
      "Daily Completed (POD)",
      "Weekly Completed (POD)",
      "Monthly Completed (POD)",
    ];
    const rows = displayedDrivers.map((d) => [
      `${d.categoryRank} of ${d.categoryPeerCount}`,
      d.driverName,
      d.employeeId || "",
      d.vehiclePlate,
      d.vehicleType,
      d.vehicleCategoryLabel,
      d.designatedAreas.map((a) => a.label).join(" | "),
      d.performanceStatus,
      d.totalAssignedParcels,
      d.verifiedCompletedDeliveries,
      d.unverifiedCompletedCount,
      d.pendingDeliveries,
      d.inTransitDeliveries,
      d.returnedParcels,
      d.failedDeliveries,
      d.cancelledDeliveries,
      d.onTimeDeliveryRatePct ?? "",
      d.deliverySuccessRatePct ?? "",
      d.totalCompletedTrips,
      d.activeTripsCount,
      d.workload.activeParcels,
      d.workload.completedParcels,
      d.periodBreakdown.daily.verifiedCompletedDeliveries,
      d.periodBreakdown.weekly.verifiedCompletedDeliveries,
      d.periodBreakdown.monthly.verifiedCompletedDeliveries,
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `driver-performance-${startDate}-to-${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const kpis = snapshot?.kpis;
  const totalExceptions =
    (kpis?.returnedParcels ?? 0) + (kpis?.failedDeliveries ?? 0) + (kpis?.cancelledDeliveries ?? 0);
  const trendData = snapshot?.trends?.[trendWindow] || [];
  const statusPieData = (snapshot?.statusDistribution || []).filter((item) => item.count > 0);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortAsc ? (
      <ArrowUp className="inline h-3 w-3 text-rose-700" />
    ) : (
      <ArrowDown className="inline h-3 w-3 text-rose-700" />
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <GlobalNavbar />

      <main className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-5 flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-rose-700">
              <Award className="h-4 w-4" />
              <span>Fleet Operational Monitoring</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Driver Performance
            </h1>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
              Operational delivery metrics across all vehicle types. Completed counts include only deliveries verified through proof of delivery (POD), with duplicate records excluded.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isManager && (
              <>
                <Link
                  href="/vrds/parcels?tab=area_rules"
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700"
                >
                  <Bike className="h-4 w-4" />
                  Parcel Ops Zones
                </Link>
                <Link
                  href="/vrds/supply-operations"
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700"
                >
                  <Package className="h-4 w-4" />
                  Supply Ops
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={exportCsv}
              disabled={!displayedDrivers.length}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void loadPerformance(true)}
              disabled={refreshing}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-rose-700 px-4 text-xs font-semibold text-white shadow-xs hover:bg-rose-800 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </header>

        {/* Filters */}
        <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-bold text-slate-500">
                <CalendarDays className="h-3.5 w-3.5" />
                Range:
              </span>
              {(["Today", "Last 7 Days", "Last 30 Days", "This Month", "Custom Range"] as Preset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    preset === p
                      ? "bg-rose-700 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-300"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            {preset === "Custom Range" && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5"
                />
              </div>
            )}
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="relative sm:col-span-2 lg:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search driver name, employee ID, vehicle plate, or barangay…"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
              />
            </label>
            <label className="relative">
              <Filter className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <select
                aria-label="Filter by vehicle type"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as VehicleCategoryKey | "all")}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs font-medium text-slate-700 outline-none focus:border-rose-400"
              >
                <option value="all">All Vehicle Types</option>
                {VEHICLE_CATEGORY_ORDER.map((cat) => (
                  <option key={cat} value={cat}>
                    {VEHICLE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>
            <select
              aria-label="Filter by performance status"
              value={perfStatusFilter}
              onChange={(e) => setPerfStatusFilter(e.target.value as OperationalPerformanceStatus | "all")}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 outline-none focus:border-rose-400"
            >
              <option value="all">All Performance Statuses</option>
              <option value="Top Performer">Top Performer</option>
              <option value="On Track">On Track</option>
              <option value="Needs Review">Needs Review</option>
              <option value="At Risk">At Risk</option>
            </select>
          </div>
        </section>

        {error && (
          <div role="alert" className="mb-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Summary KPI Cards */}
        <section className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Completed (POD)</span>
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-950">
              {loading ? "—" : kpis?.verifiedCompletedDeliveries ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              of {kpis?.totalAssignedParcels ?? 0} assigned
              {(kpis?.duplicateParcelsExcluded ?? 0) > 0 && ` · ${kpis?.duplicateParcelsExcluded} dup skipped`}
            </p>
          </article>

          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Success Rate</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {loading ? "—" : formatPct(kpis?.avgDeliverySuccessRatePct)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              POD-verified / resolved
            </p>
          </article>

          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>On-Time Rate</span>
              <Clock3 className="h-4 w-4 text-sky-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-sky-700">
              {loading ? "—" : formatPct(kpis?.avgOnTimeDeliveryRatePct)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Completed within ETA
            </p>
          </article>

          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Workload</span>
              <Package className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-950">
              {loading ? "—" : `${kpis?.activeWorkloadParcels ?? 0} / ${kpis?.completedWorkloadParcels ?? 0}`}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Active vs completed parcels
            </p>
          </article>

          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Completed Trips</span>
              <Route className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-950">
              {loading ? "—" : kpis?.totalCompletedTrips ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {kpis?.activeTripsCount ?? 0} active · {kpis?.totalDistanceKm ?? 0} km
            </p>
          </article>

          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Exceptions</span>
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-rose-700">
              {loading ? "—" : totalExceptions}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {kpis?.returnedParcels ?? 0} ret · {kpis?.failedDeliveries ?? 0} fail · {kpis?.cancelledDeliveries ?? 0} canc
            </p>
          </article>
        </section>

        {/* Daily / Weekly / Monthly Period Strip */}
        <section className="mb-5 grid gap-3 md:grid-cols-3">
          {(
            [
              { title: "Daily Performance", subtitle: `Today (${endDate})`, m: snapshot?.periodComparison.daily },
              { title: "Weekly Performance", subtitle: "Last 7 Days", m: snapshot?.periodComparison.weekly },
              { title: "Monthly Performance", subtitle: "Last 30 Days", m: snapshot?.periodComparison.monthly },
            ] as const
          ).map((card) => (
            <article key={card.title} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">{card.title}</h2>
                  <p className="text-[11px] text-slate-400">{card.subtitle}</p>
                </div>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                  {formatPct(card.m?.deliverySuccessRatePct)}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
                <div className="rounded-lg bg-emerald-50/70 p-2">
                  <span className="block text-[10px] font-semibold text-emerald-700">POD Done</span>
                  <span className="font-bold text-emerald-900">{card.m?.verifiedCompletedDeliveries ?? 0}</span>
                </div>
                <div className="rounded-lg bg-sky-50/70 p-2">
                  <span className="block text-[10px] font-semibold text-sky-700">Trips</span>
                  <span className="font-bold text-sky-900">{card.m?.completedTrips ?? 0}</span>
                </div>
                <div className="rounded-lg bg-amber-50/70 p-2">
                  <span className="block text-[10px] font-semibold text-amber-800">Active</span>
                  <span className="font-bold text-amber-900">
                    {(card.m?.pendingDeliveries ?? 0) + (card.m?.inTransitDeliveries ?? 0)}
                  </span>
                </div>
                <div className="rounded-lg bg-rose-50/70 p-2">
                  <span className="block text-[10px] font-semibold text-rose-700">Issues</span>
                  <span className="font-bold text-rose-900">
                    {(card.m?.returnedParcels ?? 0) + (card.m?.failedDeliveries ?? 0) + (card.m?.cancelledDeliveries ?? 0)}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </section>

        {/* Tabs */}
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          {(
            [
              { key: "rankings", label: `Driver Rankings & Metrics (${displayedDrivers.length})`, icon: Award },
              { key: "charts", label: "Charts & Trends", icon: BarChart3 },
              { key: "categories", label: "Vehicle Type Overview", icon: Truck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                  activeTab === tab.key
                    ? "bg-rose-700 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:text-rose-700"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
          {(kpis?.unverifiedCompletedCount ?? 0) > 0 && (
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5" />
              {kpis?.unverifiedCompletedCount} delivered parcel(s) excluded (missing POD)
            </span>
          )}
        </div>

        {loading ? (
          <div className="flex h-64 items-center justify-center rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-500">
              <LoaderCircle className="h-5 w-5 animate-spin text-rose-700" />
              Calculating operational driver metrics…
            </div>
          </div>
        ) : activeTab === "rankings" ? (
          <div className="space-y-5">
            {/* Workflow Split Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                {(
                  [
                    { key: "all", label: `Split View (${displayedDrivers.length})` },
                    { key: "motorcycle_last_mile", label: `Motorcycle Riders – Last-Mile (${motorcycleDrivers.length})` },
                    { key: "truck_bulk_transport", label: `Truck Drivers – Bulk Transport (${truckDrivers.length})` },
                  ] as const
                ).map((wf) => (
                  <button
                    key={wf.key}
                    type="button"
                    onClick={() => setWorkflowFilter(wf.key)}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      workflowFilter === wf.key
                        ? wf.key === "truck_bulk_transport"
                          ? "bg-indigo-700 text-white"
                          : "bg-rose-700 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-300"
                    }`}
                  >
                    {wf.label}
                  </button>
                ))}
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                {startDate} → {endDate}
              </span>
            </div>

            {/* 1. Motorcycle Riders – Last-Mile Delivery Table */}
            {(workflowFilter === "all" || workflowFilter === "motorcycle_last_mile") && (
              <section className="overflow-hidden rounded-xl border border-rose-200 bg-white shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-100 bg-rose-50/60 px-4 py-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-950">
                      <Bike className="h-4 w-4 text-rose-700" />
                      Motorcycle Riders – Last-Mile Delivery ({motorcycleDrivers.length})
                    </h2>
                    <p className="text-[11px] text-slate-600">
                      Evaluated by designated barangays, POD-verified parcel deliveries, and daily planning targets (not mandatory quotas).
                    </p>
                  </div>
                </div>
                {motorcycleDrivers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No motorcycle riders match the selected filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1200px] border-collapse text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="cursor-pointer px-3 py-3" onClick={() => toggleSort("categoryRank")}>
                            Rank {renderSortIcon("categoryRank")}
                          </th>
                          <th className="cursor-pointer px-4 py-3" onClick={() => toggleSort("driverName")}>
                            Rider &amp; Designated Motorcycle {renderSortIcon("driverName")}
                          </th>
                          <th className="px-3 py-3">Designated Barangays</th>
                          <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSort("totalAssignedParcels")}>
                            Assigned {renderSortIcon("totalAssignedParcels")}
                          </th>
                          <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSort("verifiedCompletedDeliveries")}>
                            Completed (POD) {renderSortIcon("verifiedCompletedDeliveries")}
                          </th>
                          <th className="px-3 py-3 text-center">Pending / Transit</th>
                          <th className="px-3 py-3 text-center">Failed / Returned</th>
                          <th className="px-3 py-3">Daily Target &amp; Progress</th>
                          <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSort("deliverySuccessRatePct")}>
                            Success Rate {renderSortIcon("deliverySuccessRatePct")}
                          </th>
                          <th className="px-3 py-3 text-center">D / W / M</th>
                          <th className="px-3 py-3 text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {motorcycleDrivers.map((d) => (
                          <tr key={d.driverId} className="hover:bg-rose-50/20">
                            <td className="px-3 py-3.5 align-top">
                              <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                                #{d.categoryRank}/{d.categoryPeerCount}
                              </span>
                              <span className={`mt-1 block w-fit rounded-full border px-2 py-0.5 text-[9px] font-bold ${statusBadgeClass(d.performanceStatus)}`}>
                                {d.performanceStatus}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 align-top">
                              <div className="flex items-start gap-2.5">
                                <FtmProfileAvatar src={d.avatarUrl} name={d.driverName} className="h-9 w-9 shrink-0 rounded-full" />
                                <div>
                                  <p className="font-bold text-slate-950">{d.driverName}</p>
                                  <p className="font-mono text-[10px] text-rose-700">
                                    {d.vehiclePlate} · {d.vehicleType}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="max-w-[180px] px-3 py-3.5 align-top">
                              {d.designatedAreas.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {d.designatedAreas.map((a) => (
                                    <span key={a.areaKey || a.label} className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                                      {a.barangay || a.label}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[10px] italic text-slate-400">Unassigned zone</span>
                              )}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-semibold">{d.totalAssignedParcels}</td>
                            <td className="px-3 py-3.5 text-right align-top font-bold text-emerald-700">{d.verifiedCompletedDeliveries}</td>
                            <td className="px-3 py-3.5 text-center align-top">
                              <span className="font-semibold text-amber-700">{d.pendingDeliveries}</span>
                              <span className="mx-1 text-slate-300">/</span>
                              <span className="font-semibold text-sky-700">{d.inTransitDeliveries}</span>
                            </td>
                            <td className="px-3 py-3.5 text-center align-top">
                              <span className="font-semibold text-rose-700">{d.failedDeliveries}</span>
                              <span className="mx-1 text-slate-300">/</span>
                              <span className="font-semibold text-orange-700">{d.returnedParcels}</span>
                            </td>
                            <td className="min-w-[160px] px-3 py-3.5 align-top">
                              <div className="flex items-center justify-between text-[10px] font-semibold">
                                <span>
                                  {d.motorcycleMetrics?.todayVerifiedDeliveries ?? 0} / {d.motorcycleMetrics?.dailyDeliveryTarget ?? 80}
                                </span>
                                <span className="text-rose-700">{d.motorcycleMetrics?.dailyTargetProgressPct ?? 0}%</span>
                              </div>
                              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-rose-600"
                                  style={{ width: `${Math.min(100, d.motorcycleMetrics?.dailyTargetProgressPct ?? 0)}%` }}
                                />
                              </div>
                              <span className="mt-0.5 block text-[9px] font-semibold text-slate-500">
                                {d.motorcycleMetrics?.workloadTierLabel || "Low Workload"}
                              </span>
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-bold text-emerald-700">
                              {formatPct(d.deliverySuccessRatePct)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3.5 text-center align-top font-semibold text-slate-700">
                              {d.periodBreakdown.daily.verifiedCompletedDeliveries} / {d.periodBreakdown.weekly.verifiedCompletedDeliveries} / {d.periodBreakdown.monthly.verifiedCompletedDeliveries}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top">
                              <button
                                type="button"
                                onClick={() => setSelectedDriver(d)}
                                className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                Details
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* 2. Truck Drivers – Bulk Transportation Table */}
            {(workflowFilter === "all" || workflowFilter === "truck_bulk_transport") && (
              <section className="overflow-hidden rounded-xl border border-indigo-200 bg-white shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/60 px-4 py-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-950">
                      <Truck className="h-4 w-4 text-indigo-700" />
                      Truck Drivers – Bulk Transportation ({truckDrivers.length})
                    </h2>
                    <p className="text-[11px] text-slate-600">
                      Evaluated by completed trips, transported cargo (kg), delivered supply quantities, completed shipments, and returned cargo.
                    </p>
                  </div>
                </div>
                {truckDrivers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No truck/van drivers match the selected filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-3">Rank</th>
                          <th className="px-4 py-3">Driver &amp; Assigned Truck/Van</th>
                          <th className="px-3 py-3 text-right">Completed Trips</th>
                          <th className="px-3 py-3 text-right">Pending Trips</th>
                          <th className="px-3 py-3 text-right">Active Trips</th>
                          <th className="px-3 py-3 text-right">Transported Cargo</th>
                          <th className="px-3 py-3 text-right">Delivered Supply Qty</th>
                          <th className="px-3 py-3 text-right">Completed Shipments</th>
                          <th className="px-3 py-3 text-right">Returned Cargo</th>
                          <th className="px-3 py-3 text-right">Success Rate</th>
                          <th className="px-3 py-3 text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {truckDrivers.map((d) => (
                          <tr key={d.driverId} className="hover:bg-indigo-50/20">
                            <td className="px-3 py-3.5 align-top">
                              <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                                #{d.categoryRank}/{d.categoryPeerCount}
                              </span>
                              <span className={`mt-1 block w-fit rounded-full border px-2 py-0.5 text-[9px] font-bold ${statusBadgeClass(d.performanceStatus)}`}>
                                {d.performanceStatus}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 align-top">
                              <div className="flex items-start gap-2.5">
                                <FtmProfileAvatar src={d.avatarUrl} name={d.driverName} className="h-9 w-9 shrink-0 rounded-full" />
                                <div>
                                  <p className="font-bold text-slate-950">{d.driverName}</p>
                                  <p className="font-mono text-[10px] text-indigo-700">
                                    {d.vehiclePlate} · {d.vehicleType}
                                    {d.capacityKg ? ` (${d.capacityKg} kg)` : ""}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-bold text-emerald-700">
                              {d.truckMetrics?.completedTrips ?? d.totalCompletedTrips}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-semibold text-amber-700">
                              {d.truckMetrics?.pendingTrips ?? 0}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-semibold text-sky-700">
                              {d.truckMetrics?.activeTrips ?? d.activeTripsCount}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-semibold text-slate-900">
                              {d.truckMetrics?.transportedCargoKg ?? d.workload.completedWeightKg} kg
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-semibold text-indigo-700">
                              {d.truckMetrics?.deliveredSupplyQuantity ?? 0} units
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-bold text-emerald-700">
                              {d.truckMetrics?.completedShipments ?? d.verifiedCompletedDeliveries}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-semibold text-orange-700">
                              {d.truckMetrics?.returnedCargoCount ?? d.returnedParcels}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top font-bold text-emerald-700">
                              {formatPct(d.truckMetrics?.deliverySuccessRatePct ?? d.deliverySuccessRatePct)}
                            </td>
                            <td className="px-3 py-3.5 text-right align-top">
                              <button
                                type="button"
                                onClick={() => setSelectedDriver(d)}
                                className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                              >
                                Details
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>
        ) : activeTab === "charts" ? (
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Delivery Status Breakdown */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-950">Delivery Status Distribution</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Verified completions vs pending, in-transit, returned, failed, and cancelled parcels.
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:items-center">
                <div className="h-64 w-full">
                  {statusPieData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={statusPieData}
                          dataKey="count"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={86}
                          paddingAngle={2}
                        >
                          {statusPieData.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400">
                      No parcel activity in this range
                    </div>
                  )}
                </div>
                <div className="space-y-2.5">
                  {(snapshot?.statusDistribution || []).map((item) => {
                    const total = Math.max(1, kpis?.totalAssignedParcels ?? 0);
                    const pct = Math.round((item.count / total) * 100);
                    return (
                      <div key={item.key} className="text-xs">
                        <div className="flex justify-between font-semibold">
                          <span className="flex items-center gap-2 text-slate-700">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                            {item.label}
                          </span>
                          <span className="text-slate-900">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: item.color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Vehicle Category Comparison */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-950">Performance by Vehicle Category</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Completed (POD), active workload, and exceptions across all fleet vehicle types.
              </p>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={(snapshot?.vehicleCategoryStats || []).map((c) => ({
                      name: c.label.split(" / ")[0],
                      completed: c.verifiedCompletedDeliveries,
                      active: c.activeWorkloadParcels,
                      exceptions: c.returnedParcels + c.failedDeliveries + c.cancelledDeliveries,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="completed" name="Completed (POD)" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="active" name="Active Workload" fill="#0284c7" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="exceptions" name="Exceptions" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Daily / Weekly / Monthly Trends */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-slate-950">
                    <TrendingUp className="h-4 w-4 text-rose-700" />
                    Delivery Performance Trends
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Verified completed deliveries, exceptions, and completed trips over time.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
                  {(["daily", "weekly", "monthly"] as TrendWindow[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setTrendWindow(w)}
                      className={`rounded-md px-3 py-1 capitalize transition ${
                        trendWindow === w ? "bg-rose-700 text-white" : "text-slate-600 hover:text-rose-700"
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={trendData.map((pt) => ({
                      ...pt,
                      exceptions: pt.returned + pt.failed + pt.cancelled,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="verifiedCompleted" name="Completed (POD)" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="exceptions" name="Returned / Failed / Cancelled" fill="#e11d48" radius={[4, 4, 0, 0]} />
                    <Line type="monotone" dataKey="completedTrips" name="Completed Trips" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        ) : (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(snapshot?.vehicleCategoryStats || []).map((cat) => (
              <article key={cat.category} className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {categoryIcon(cat.category)}
                    <h3 className="text-sm font-bold text-slate-950">{cat.label}</h3>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                    {cat.activeDrivers} driver{cat.activeDrivers === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {cat.registeredVehicles} registered fleet unit(s)
                  {cat.topDriverName ? ` · Top: ${cat.topDriverName}` : ""}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg bg-emerald-50 p-2.5">
                    <span className="block text-[10px] font-semibold text-emerald-700">Completed (POD)</span>
                    <span className="text-lg font-bold text-emerald-900">{cat.verifiedCompletedDeliveries}</span>
                  </div>
                  <div className="rounded-lg bg-sky-50 p-2.5">
                    <span className="block text-[10px] font-semibold text-sky-700">Completed Trips</span>
                    <span className="text-lg font-bold text-sky-900">{cat.totalCompletedTrips}</span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <span className="block text-[10px] font-semibold text-slate-500">Avg Success Rate</span>
                    <span className="text-sm font-bold text-slate-900">{formatPct(cat.avgSuccessRatePct)}</span>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <span className="block text-[10px] font-semibold text-slate-500">Avg On-Time Rate</span>
                    <span className="text-sm font-bold text-slate-900">{formatPct(cat.avgOnTimeRatePct)}</span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
                  <span>Active workload: <b>{cat.activeWorkloadParcels}</b></span>
                  <span>
                    Ret <b>{cat.returnedParcels}</b> · Fail <b>{cat.failedDeliveries}</b> · Canc <b>{cat.cancelledDeliveries}</b>
                  </span>
                </div>
              </article>
            ))}
          </section>
        )}
      </main>

      <GlobalFooter />

      {selectedDriver && (
        <DriverDetailsModal
          driver={selectedDriver}
          isManager={isManager}
          onClose={() => setSelectedDriver(null)}
        />
      )}
    </div>
  );
}

function DriverDetailsModal({
  driver,
  isManager,
  onClose,
}: {
  driver: DriverOperationalSummary;
  isManager: boolean;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${driver.driverName} performance details`}
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <FtmProfileAvatar src={driver.avatarUrl} name={driver.driverName} className="h-12 w-12 rounded-full" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-950">{driver.driverName}</h2>
                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(driver.performanceStatus)}`}>
                  {driver.performanceStatus}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                  Rank #{driver.categoryRank} of {driver.categoryPeerCount} ({driver.vehicleCategoryLabel})
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {driver.employeeId || driver.jobPosition || "Company Driver"} ·{" "}
                <span className="font-mono font-semibold text-slate-700">{driver.vehiclePlate}</span> ({driver.vehicleType})
                {driver.capacityKg ? ` · Cap ${driver.capacityKg} kg` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-5 text-xs">
          {/* Designated Areas (read-only) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase text-slate-500">Designated Delivery Areas:</span>
              {driver.designatedAreas.length > 0 ? (
                driver.designatedAreas.map((a) => (
                  <span
                    key={a.areaKey || a.label}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-800"
                  >
                    <MapPin className="h-3 w-3" />
                    {a.label}
                  </span>
                ))
              ) : (
                <span className="italic text-slate-500">
                  {driver.vehicleCategory === "motorcycle" ? "No designated barangay assigned yet" : "Multi-district / Regional coverage"}
                </span>
              )}
            </div>
            {isManager && (
              <Link
                href="/vrds/parcels?tab=area_rules"
                className="inline-flex items-center gap-1 font-bold text-rose-700 hover:underline"
              >
                Manage in Parcel Ops <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>

          {/* Workflow-Specific Operational Summary */}
          {driver.workflowMode === "motorcycle_last_mile" ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase text-rose-800">
                  Motorcycle Rider – Last-Mile Delivery Target (Planning Target)
                </p>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                  {driver.motorcycleMetrics?.workloadTierLabel || "Low Workload"}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between font-bold text-slate-900">
                <span>
                  {driver.motorcycleMetrics?.todayVerifiedDeliveries ?? 0} / {driver.motorcycleMetrics?.dailyDeliveryTarget ?? 80} daily target
                </span>
                <span className="text-rose-700">{driver.motorcycleMetrics?.dailyTargetProgressPct ?? 0}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-rose-600"
                  style={{ width: `${Math.min(100, driver.motorcycleMetrics?.dailyTargetProgressPct ?? 0)}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-slate-600">
                Suggested daily limit: {driver.motorcycleMetrics?.suggestedDailyLimit ?? 100} parcels (safe capacity &amp; working hours enforced).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 sm:grid-cols-4">
              <div>
                <span className="block text-[10px] font-bold uppercase text-indigo-700">Completed Trips</span>
                <span className="text-lg font-bold text-slate-950">{driver.truckMetrics?.completedTrips ?? driver.totalCompletedTrips}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-indigo-700">Transported Cargo</span>
                <span className="text-lg font-bold text-slate-950">{driver.truckMetrics?.transportedCargoKg ?? driver.workload.completedWeightKg} kg</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-indigo-700">Supply Qty Delivered</span>
                <span className="text-lg font-bold text-slate-950">{driver.truckMetrics?.deliveredSupplyQuantity ?? 0} units</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase text-indigo-700">Returned Cargo</span>
                <span className="text-lg font-bold text-orange-700">{driver.truckMetrics?.returnedCargoCount ?? driver.returnedParcels}</span>
              </div>
            </div>
          )}

          {/* 7-Metric Parcel Breakdown */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: "Total Assigned", value: driver.totalAssignedParcels, cls: "bg-slate-50 text-slate-900" },
              { label: "Completed (POD)", value: driver.verifiedCompletedDeliveries, cls: "bg-emerald-50 text-emerald-800" },
              { label: "Pending", value: driver.pendingDeliveries, cls: "bg-amber-50 text-amber-800" },
              { label: "In Transit", value: driver.inTransitDeliveries, cls: "bg-sky-50 text-sky-800" },
              { label: "Returned", value: driver.returnedParcels, cls: "bg-orange-50 text-orange-800" },
              { label: "Failed", value: driver.failedDeliveries, cls: "bg-rose-50 text-rose-800" },
              { label: "Cancelled", value: driver.cancelledDeliveries, cls: "bg-slate-200 text-slate-800" },
            ].map((item) => (
              <div key={item.label} className={`rounded-xl p-3 text-center ${item.cls}`}>
                <span className="block text-[10px] font-semibold opacity-80">{item.label}</span>
                <span className="mt-1 block text-lg font-bold">{item.value}</span>
              </div>
            ))}
          </div>

          {driver.unverifiedCompletedCount > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-semibold text-amber-900">
              {driver.unverifiedCompletedCount} parcel(s) marked delivered were excluded from Completed (POD) because proof of delivery is missing.
            </p>
          )}

          {/* Active vs Completed Workload + Rates */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <p className="text-[11px] font-bold uppercase text-amber-800">Active Workload</p>
              <p className="mt-1 text-xl font-bold text-slate-950">
                {driver.workload.activeParcels} parcels · {driver.workload.activeTrips} active trip(s)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Total active cargo weight: <b>{driver.workload.activeWeightKg} kg</b>
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="text-[11px] font-bold uppercase text-emerald-800">Completed Workload</p>
              <p className="mt-1 text-xl font-bold text-slate-950">
                {driver.workload.completedParcels} parcels · {driver.workload.completedTrips} completed trip(s)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600">
                On-Time: <b>{formatPct(driver.onTimeDeliveryRatePct)}</b> · Success: <b>{formatPct(driver.deliverySuccessRatePct)}</b> · {driver.workload.completedWeightKg} kg delivered
              </p>
            </div>
          </div>

          {/* Daily / Weekly / Monthly Table */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Daily / Weekly / Monthly Delivery Performance
            </h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Period</th>
                    <th className="px-3 py-2 text-right">Assigned</th>
                    <th className="px-3 py-2 text-right">Completed (POD)</th>
                    <th className="px-3 py-2 text-right">Pending</th>
                    <th className="px-3 py-2 text-right">In Transit</th>
                    <th className="px-3 py-2 text-right">Returned</th>
                    <th className="px-3 py-2 text-right">Failed</th>
                    <th className="px-3 py-2 text-right">Cancelled</th>
                    <th className="px-3 py-2 text-right">Trips</th>
                    <th className="px-3 py-2 text-right">Success</th>
                    <th className="px-3 py-2 text-right">On-Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(
                    [
                      { label: "Daily (Today)", data: driver.periodBreakdown.daily },
                      { label: "Weekly (7 Days)", data: driver.periodBreakdown.weekly },
                      { label: "Monthly (30 Days)", data: driver.periodBreakdown.monthly },
                    ] as const
                  ).map((row) => (
                    <tr key={row.label}>
                      <td className="px-3 py-2 font-bold text-slate-800">{row.label}</td>
                      <td className="px-3 py-2 text-right">{row.data.totalAssignedParcels}</td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">{row.data.verifiedCompletedDeliveries}</td>
                      <td className="px-3 py-2 text-right">{row.data.pendingDeliveries}</td>
                      <td className="px-3 py-2 text-right">{row.data.inTransitDeliveries}</td>
                      <td className="px-3 py-2 text-right">{row.data.returnedParcels}</td>
                      <td className="px-3 py-2 text-right">{row.data.failedDeliveries}</td>
                      <td className="px-3 py-2 text-right">{row.data.cancelledDeliveries}</td>
                      <td className="px-3 py-2 text-right">{row.data.completedTrips}</td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-700">{formatPct(row.data.deliverySuccessRatePct)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-sky-700">{formatPct(row.data.onTimeDeliveryRatePct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Parcels */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Recent Assigned Parcels ({driver.recentParcels.length})
            </h3>
            {driver.recentParcels.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-slate-400">
                No parcel records in the selected date range.
              </p>
            ) : (
              <div className="max-h-56 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Tracking #</th>
                      <th className="px-3 py-2">Destination</th>
                      <th className="px-3 py-2">Operational Status</th>
                      <th className="px-3 py-2 text-right">Weight</th>
                      <th className="px-3 py-2 text-center">POD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {driver.recentParcels.map((p) => {
                      const badge = bucketBadge(p.operationalBucket);
                      return (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono font-bold text-slate-800">{p.trackingNumber}</td>
                          <td className="max-w-[240px] truncate px-3 py-2 text-slate-600">{p.destinationAddress}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right">{p.weightKg ? `${p.weightKg} kg` : "—"}</td>
                          <td className="px-3 py-2 text-center">
                            {p.podVerified ? (
                              <span className="font-bold text-emerald-700">Verified</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
