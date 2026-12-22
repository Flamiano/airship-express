"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bike,
  Boxes,
  CheckCircle2,
  Download,
  Gauge,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Truck,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  ComposedChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import GlobalFooter from "../../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../../components/global/GlobalNavbar";
import RoleRestricted from "../../../../components/global/RoleRestricted";
import { fetchJson } from "../../../../lib/api";
import type {
  FvmAnalyticsGranularity,
  FvmAnalyticsPayload,
  FvmVehicleAnalyticsRow,
  FvmWorkflowMetrics,
} from "../../../../lib/fvmAnalytics";
import FvmSubnavBar from "../../components/FvmSubnavBar";

type ApiResponse = FvmAnalyticsPayload & {
  synced_at?: string;
  warnings?: string[];
};

type AnalyticsTab = "workflows" | "trends" | "barangays" | "vehicles";

const STATUS_COLORS: Record<string, string> = {
  Available: "#10b981",
  "On Trip": "#c2185b",
  "Under Maintenance": "#d97706",
  Inactive: "#64748b",
};

function fmtPct(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : `${value.toFixed(1)}%`;
}

function fmtKg(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "—" : `${value.toLocaleString()} kg`;
}

function WorkflowCard({
  metrics,
  accent,
  icon: Icon,
}: {
  metrics: FvmWorkflowMetrics;
  accent: string;
  icon: typeof Bike;
}) {
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`grid h-9 w-9 place-items-center rounded-xl ${accent}`}>
            <Icon className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2 className="text-sm font-black text-slate-900">{metrics.label}</h2>
            <p className="text-[10px] text-slate-500">
              {metrics.vehicleCount} vehicle{metrics.vehicleCount === 1 ? "" : "s"} · {metrics.availableCount} available · {metrics.fixedDriverLinksCount} fixed links
            </p>
          </div>
        </div>
        <span className="rounded-full border border-pink-200 bg-pink-50 px-2.5 py-0.5 text-[10px] font-black text-[#c2185b]">
          {fmtPct(metrics.deliverySuccessRatePct)} success
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
        <div className="rounded-lg bg-[#fffafd] p-2">
          <p className="text-[8px] font-bold uppercase text-slate-400">Completed Trips</p>
          <p className="text-base font-black tabular-nums text-slate-900">{metrics.completedTrips}</p>
        </div>
        <div className="rounded-lg bg-[#fffafd] p-2">
          <p className="text-[8px] font-bold uppercase text-slate-400">Active Trips</p>
          <p className="text-base font-black tabular-nums text-[#c2185b]">{metrics.activeTrips}</p>
        </div>
        <div className="rounded-lg bg-emerald-50/70 p-2">
          <p className="text-[8px] font-bold uppercase text-emerald-700">Delivered</p>
          <p className="text-base font-black tabular-nums text-emerald-900">{metrics.deliveredCount}</p>
        </div>
        <div className="rounded-lg bg-red-50/70 p-2">
          <p className="text-[8px] font-bold uppercase text-red-700">Failed</p>
          <p className="text-base font-black tabular-nums text-red-900">{metrics.failedCount}</p>
        </div>
        <div className="rounded-lg bg-rose-50/70 p-2">
          <p className="text-[8px] font-bold uppercase text-rose-700">Returned</p>
          <p className="text-base font-black tabular-nums text-rose-900">{metrics.returnedCount}</p>
        </div>
        <div className="rounded-lg bg-pink-50/60 p-2">
          <p className="text-[8px] font-bold uppercase text-[#c2185b]">Cargo Util.</p>
          <p className="text-base font-black tabular-nums text-slate-900">{fmtPct(metrics.cargoUtilizationPct)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-pink-50 pt-2 text-[10px] font-semibold text-slate-600">
        {metrics.workflowMode === "motorcycle_last_mile" ? (
          <>
            <span>Auto-assigned parcels: <strong className="text-slate-900">{metrics.autoAssignedParcels}</strong></span>
            <span>Designated barangays covered: <strong className="text-[#c2185b]">{metrics.designatedBarangaysCount}</strong></span>
          </>
        ) : (
          <>
            <span>Delivered parcels / supplies: <strong className="text-slate-900">{metrics.deliveredParcelsCount} / {metrics.deliveredSuppliesCount}</strong></span>
            <span>Recorded cargo weight: <strong className="text-slate-900">{fmtKg(metrics.recordedWeightKg)}</strong></span>
          </>
        )}
      </div>
    </article>
  );
}

export default function FvmAnalyticsDashboard() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [granularity, setGranularity] = useState<FvmAnalyticsGranularity>("daily");
  const [vehicleFilter, setVehicleFilter] = useState("all");
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("workflows");

  const [vehicleQuery, setVehicleQuery] = useState("");
  const [workflowFilter, setWorkflowFilter] = useState<"all" | "motorcycle_last_mile" | "truck_bulk_transport">("all");
  const [barangayQuery, setBarangayQuery] = useState("");
  const [sortKey, setSortKey] = useState<"completedTrips" | "deliveredItems" | "cargoUtilizationPct" | "deliverySuccessRatePct" | "downtimeHours">("completedTrips");
  const [page, setPage] = useState(1);
  const [selectedVehicle, setSelectedVehicle] = useState<FvmVehicleAnalyticsRow | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const url = `/api/fvm/analytics?granularity=${encodeURIComponent(granularity)}&vehicle_id=${encodeURIComponent(vehicleFilter)}`;
      const payload = (await fetchJson(url, { cache: "no-store" })) as ApiResponse;
      setData(payload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load operational fleet analytics.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [granularity, vehicleFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadData(false), 0);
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
      window.clearTimeout(t);
      window.clearInterval(interval);
      source.close();
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [loadData]);

  const summary = data?.summary;
  const allVehicles = data?.vehicleRows || [];

  const filteredVehicleRows = useMemo(() => {
    const q = vehicleQuery.trim().toLowerCase();
    return [...allVehicles]
      .filter((r) => {
        if (workflowFilter !== "all" && r.workflowMode !== workflowFilter) return false;
        if (!q) return true;
        return [r.plate, r.type, r.driverName, r.status, ...r.designatedBarangays]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1));
  }, [allVehicles, vehicleQuery, workflowFilter, sortKey]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filteredVehicleRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedVehicles = filteredVehicleRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const filteredBarangays = useMemo(() => {
    const q = barangayQuery.trim().toLowerCase();
    return (data?.barangayCoverage || []).filter((b) => !q || b.barangay.toLowerCase().includes(q));
  }, [data?.barangayCoverage, barangayQuery]);

  const exportCsv = () => {
    if (!filteredVehicleRows.length) return;
    const headers = [
      "plate",
      "type",
      "workflow",
      "driver",
      "fixed_link",
      "designated_barangays",
      "status",
      "completed_trips",
      "delivered_items",
      "failed_or_returned_items",
      "delivery_success_rate_pct",
      "capacity_kg",
      "recorded_load_kg",
      "cargo_utilization_pct",
      "downtime_hours",
    ];
    const csv = [
      headers,
      ...filteredVehicleRows.map((r) => [
        r.plate,
        r.type,
        r.workflowLabel,
        r.driverName || "",
        r.isPermanentDesignated ? "yes" : "no",
        r.designatedBarangays.join("; "),
        r.status,
        r.completedTrips,
        r.deliveredItems,
        r.failedOrReturnedItems,
        r.deliverySuccessRatePct ?? "",
        r.capacityKg ?? "",
        r.recordedLoadKg ?? "",
        r.cargoUtilizationPct ?? "",
        r.downtimeHours ?? "",
      ]),
    ]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ftm-fleet-analytics-${granularity}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <RoleRestricted permission={{ module: "fvm", action: "view" }} hideWhenRestricted>
      <div className="fvm-page-shell flex min-h-screen flex-col bg-[#fffafd] text-slate-800">
        <GlobalNavbar />
        <main className="mx-auto flex w-full max-w-[1720px] flex-1 flex-col gap-3 px-3 py-3.5 sm:px-5 lg:px-6">
          {/* Compact Header + Subnav */}
          <div className="flex flex-col gap-2.5">
            <header className="flex flex-col gap-2.5 rounded-xl border border-pink-100 bg-white px-4 py-3 shadow-[0_6px_20px_rgba(236,72,153,0.05)] xl:flex-row xl:items-center xl:justify-between">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#c2185b]">Fleet &amp; Vehicle Management · Analytics</p>
                <h1 className="flex flex-wrap items-center gap-2 text-lg font-black tracking-tight text-slate-900">
                  Fleet Analytics
                  <span className="rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#c2185b]">
                    Metro Manila (NCR) Only
                  </span>
                </h1>
                <p className="text-[11px] text-slate-500">
                  Operational utilization, dual-workflow performance, delivery success rates, and barangay coverage from Supabase records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 self-start xl:self-auto">
                <div className="flex rounded-lg bg-pink-50/70 p-0.5">
                  {(["daily", "weekly", "monthly"] as FvmAnalyticsGranularity[]).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGranularity(g)}
                      className={`rounded-md px-2.5 py-1 text-[10px] font-bold capitalize transition ${
                        granularity === g ? "bg-[#c2185b] text-white shadow-xs" : "text-slate-600 hover:text-[#c2185b]"
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[10px] font-semibold">
                  <Truck className="h-3.5 w-3.5 text-[#c2185b]" />
                  <select
                    aria-label="Filter analytics by vehicle"
                    value={vehicleFilter}
                    onChange={(e) => setVehicleFilter(e.target.value)}
                    className="bg-transparent outline-none"
                  >
                    <option value="all">All vehicles</option>
                    {allVehicles.map((v) => (
                      <option key={v.id} value={v.id}>{v.plate}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={exportCsv}
                  disabled={!filteredVehicleRows.length}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-pink-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-pink-50 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  disabled={refreshing}
                  aria-label="Refresh analytics"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-pink-200 bg-white text-slate-600 hover:bg-pink-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            </header>
            <FvmSubnavBar />
          </div>

          {(error || (data?.warnings && data.warnings.length > 0)) && (
            <div role={error ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error || data?.warnings?.join(" · ")}</span>
            </div>
          )}

          {/* Compact 6-KPI Strip */}
          <section aria-label="Operational fleet KPIs" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {[
              { label: "Fleet Utilization", value: fmtPct(summary?.fleetUtilizationPct), note: "Active trip time / available", icon: Gauge, tone: "bg-pink-50 text-[#c2185b]" },
              { label: "Vehicle Availability", value: fmtPct(summary?.vehicleAvailabilityPct), note: `${summary?.availableVehicles ?? 0} avail · ${summary?.activeVehicles ?? 0} on trip`, icon: Truck, tone: "bg-emerald-50 text-emerald-700" },
              { label: "Completed Trips", value: loading ? "—" : summary?.completedTrips ?? 0, note: `${summary?.activeTrips ?? 0} currently active`, icon: CheckCircle2, tone: "bg-sky-50 text-sky-700" },
              { label: "Delivery Success Rate", value: fmtPct(summary?.deliverySuccessRatePct), note: `${summary?.deliveredItems ?? 0} deliv · ${(summary?.failedItems ?? 0) + (summary?.returnedItems ?? 0)} fail/ret`, icon: Activity, tone: "bg-emerald-50 text-emerald-700" },
              { label: "Cargo Utilization", value: fmtPct(summary?.cargoUtilizationPct), note: "Recorded load vs capacity", icon: Package, tone: "bg-violet-50 text-violet-700" },
              { label: "Auto-Assigned / Areas", value: loading ? "—" : `${summary?.autoAssignedParcels ?? 0} / ${summary?.coveredBarangaysCount ?? 0}`, note: `Parcels · covered barangays`, icon: Sparkles, tone: "bg-amber-50 text-amber-700" },
            ].map(({ label, value, note, icon: Icon, tone }) => (
              <div key={label} className="flex items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2 shadow-[0_4px_12px_rgba(15,23,42,0.03)]">
                <div className="min-w-0">
                  <p className="truncate text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
                  <p className="mt-0.5 text-lg font-black tabular-nums text-slate-900">{loading ? "—" : value}</p>
                  <p className="truncate text-[9px] text-slate-400">{note}</p>
                </div>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
            ))}
          </section>

          {/* Compact Tab Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2 text-[10px]">
            <div className="flex flex-wrap items-center gap-3 font-semibold text-slate-600">
              <span>Granularity: <strong className="capitalize text-[#c2185b]">{granularity}</strong></span>
              <span>Downtime: <strong className="text-amber-700">{summary?.downtimeHours ?? 0}h</strong></span>
              <span>Auto-Assignment Share: <strong className="text-slate-900">{fmtPct(summary?.autoAssignmentRatePct)}</strong></span>
            </div>
            <div role="tablist" aria-label="Fleet analytics tabs" className="flex flex-wrap items-center gap-1 rounded-lg bg-pink-50/70 p-0.5">
              {[
                { id: "workflows", label: "Workflows & Status" },
                { id: "trends", label: `${granularity.charAt(0).toUpperCase() + granularity.slice(1)} Trends` },
                { id: "barangays", label: `Barangay Coverage (${data?.barangayCoverage.length ?? 0})` },
                { id: "vehicles", label: `Vehicle Rankings (${filteredVehicleRows.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === t.id}
                  onClick={() => setActiveTab(t.id as AnalyticsTab)}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition whitespace-nowrap ${
                    activeTab === t.id ? "bg-[#c2185b] text-white shadow-xs" : "text-slate-600 hover:text-[#c2185b]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="h-[340px] animate-pulse rounded-2xl border border-pink-100 bg-white" />
          ) : activeTab === "workflows" && data ? (
            <section className="grid gap-3 xl:grid-cols-[1fr_1fr_320px]">
              <WorkflowCard
                metrics={data.workflows.motorcycleLastMile}
                accent="bg-pink-50 text-[#c2185b]"
                icon={Bike}
              />
              <WorkflowCard
                metrics={data.workflows.truckBulkTransport}
                accent="bg-slate-100 text-slate-700"
                icon={Truck}
              />
              <article className="rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">Vehicle Availability</h2>
                <div className="mt-2 h-[170px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data.statusDistribution} dataKey="vehicles" nameKey="status" innerRadius={42} outerRadius={66} paddingAngle={2}>
                        {data.statusDistribution.map((entry) => (
                          <Cell key={entry.status} fill={STATUS_COLORS[entry.status] || "#94a3b8"} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1 text-[10px]">
                  {data.statusDistribution.map((item) => (
                    <div key={item.status} className="flex items-center justify-between rounded bg-[#fffafd] px-2 py-1">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: STATUS_COLORS[item.status] || "#94a3b8" }} />
                        {item.status}
                      </span>
                      <strong className="tabular-nums text-slate-900">{item.vehicles}</strong>
                    </div>
                  ))}
                </div>
              </article>
            </section>
          ) : activeTab === "trends" && data ? (
            <section className="grid gap-3 xl:grid-cols-2">
              <article className="rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">Deliveries by Workflow ({granularity})</h2>
                    <p className="text-[10px] text-slate-500">Motorcycle Last-Mile vs. Truck Bulk Transport vs. Failed/Returned</p>
                  </div>
                  <BarChart3 className="h-4 w-4 text-[#c2185b]" />
                </div>
                <div className="h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.trends}>
                      <CartesianGrid stroke="#fce7f3" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                      <YAxis yAxisId="left" allowDecimals={false} tick={{ fontSize: 9 }} />
                      <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 9 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "10px" }} />
                      <Bar yAxisId="left" dataKey="motorcycleDelivered" name="Moto Delivered" stackId="a" fill="#c2185b" />
                      <Bar yAxisId="left" dataKey="bulkDelivered" name="Bulk Delivered" stackId="a" fill="#334155" />
                      <Bar yAxisId="left" dataKey="failedOrReturned" name="Failed/Returned" fill="#fb7185" />
                      <Line yAxisId="right" type="monotone" dataKey="deliverySuccessRatePct" name="Success %" stroke="#10b981" strokeWidth={2} connectNulls />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </article>

              <article className="rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">Completed Trips &amp; Downtime ({granularity})</h2>
                    <p className="text-[10px] text-slate-500">Recorded completed trips alongside maintenance hours</p>
                  </div>
                  <Activity className="h-4 w-4 text-amber-600" />
                </div>
                <div className="h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.trends}>
                      <CartesianGrid stroke="#fce7f3" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                      <YAxis yAxisId="left" allowDecimals={false} tick={{ fontSize: 9 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 9 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: "10px" }} />
                      <Bar yAxisId="left" dataKey="completedTrips" name="Completed Trips" fill="#db2777" radius={[4, 4, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="downtimeHours" name="Downtime (h)" stroke="#d97706" strokeWidth={2} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </article>
            </section>
          ) : activeTab === "barangays" ? (
            <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-100 bg-[#fffafd] px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#c2185b]" />
                  <div>
                    <h2 className="text-xs font-black text-slate-900">Designated Barangay Coverage &amp; Auto-Assignment</h2>
                    <p className="text-[10px] text-slate-500">Metro Manila (NCR) rider coverage areas (max 2/day) matched with parcel delivery outcomes.</p>
                  </div>
                </div>
                <label className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={barangayQuery}
                    onChange={(e) => setBarangayQuery(e.target.value)}
                    placeholder="Filter barangay…"
                    className="h-8 rounded-lg border border-pink-200 bg-white pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b]"
                  />
                </label>
              </div>
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="sticky top-0 border-b border-pink-100 bg-[#fff7fb] text-[9px] font-black uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Barangay / Area</th>
                      <th className="px-3 py-2 text-center">Assigned Riders</th>
                      <th className="px-3 py-2 text-center">Total Parcels</th>
                      <th className="px-3 py-2 text-center">Delivered</th>
                      <th className="px-3 py-2 text-center">Failed / Returned</th>
                      <th className="px-3 py-2 text-right">Success Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pink-50">
                    {filteredBarangays.length ? (
                      filteredBarangays.map((row) => (
                        <tr key={row.barangay} className="hover:bg-pink-50/40">
                          <td className="px-3 py-2 font-bold text-slate-900">{row.barangay}</td>
                          <td className="px-3 py-2 text-center font-semibold text-[#c2185b]">{row.assignedRidersCount}</td>
                          <td className="px-3 py-2 text-center tabular-nums">{row.totalParcels}</td>
                          <td className="px-3 py-2 text-center font-semibold text-emerald-700 tabular-nums">{row.deliveredParcels}</td>
                          <td className="px-3 py-2 text-center font-semibold text-rose-700 tabular-nums">{row.failedOrReturnedParcels}</td>
                          <td className="px-3 py-2 text-right font-black tabular-nums text-slate-900">{fmtPct(row.deliverySuccessRatePct)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-3 py-8 text-center text-[11px] text-slate-500">
                          No barangay coverage or parcel records found yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center gap-2 border-b border-pink-100 bg-[#fffafd] px-3 py-2.5">
                <label className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={vehicleQuery}
                    onChange={(e) => { setVehicleQuery(e.target.value); setPage(1); }}
                    placeholder="Search plate, type, driver, barangay…"
                    className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b]"
                  />
                </label>
                <select
                  value={workflowFilter}
                  onChange={(e) => { setWorkflowFilter(e.target.value as typeof workflowFilter); setPage(1); }}
                  className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">All workflows</option>
                  <option value="motorcycle_last_mile">Motorcycle Last-Mile</option>
                  <option value="truck_bulk_transport">Truck Bulk Transport</option>
                </select>
                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
                  className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="completedTrips">Sort: Completed trips</option>
                  <option value="deliveredItems">Sort: Delivered items</option>
                  <option value="deliverySuccessRatePct">Sort: Success rate</option>
                  <option value="cargoUtilizationPct">Sort: Cargo utilization</option>
                  <option value="downtimeHours">Sort: Downtime</option>
                </select>
              </div>
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full min-w-[940px] text-left text-[11px]">
                  <thead className="sticky top-0 border-b border-pink-100 bg-[#fff7fb] text-[9px] font-black uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Vehicle</th>
                      <th className="px-3 py-2">Workflow</th>
                      <th className="px-3 py-2">Driver / Area</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-center">Trips (Comp/All)</th>
                      <th className="px-3 py-2 text-center">Delivered / Fail·Ret</th>
                      <th className="px-3 py-2 text-right">Success Rate</th>
                      <th className="px-3 py-2 text-right">Cargo Util.</th>
                      <th className="px-3 py-2 text-right">Downtime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pink-50">
                    {pagedVehicles.map((r) => (
                      <tr key={r.id} onClick={() => setSelectedVehicle(r)} className="cursor-pointer hover:bg-pink-50/40">
                        <td className="px-3 py-2">
                          <span className="font-mono font-black text-[#c2185b]">{r.plate}</span>
                          <p className="text-[9px] text-slate-500">{r.type}</p>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${r.workflowMode === "motorcycle_last_mile" ? "bg-pink-50 text-[#c2185b]" : "bg-slate-100 text-slate-700"}`}>
                            {r.workflowLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-semibold text-slate-800">{r.driverName || "Unassigned"}</span>
                          {r.designatedBarangays.length > 0 && (
                            <p className="truncate text-[9px] text-[#c2185b]">{r.designatedBarangays.join(", ")}</p>
                          )}
                        </td>
                        <td className="px-3 py-2"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-700">{r.status}</span></td>
                        <td className="px-3 py-2 text-center tabular-nums">{r.completedTrips} / {r.trips}</td>
                        <td className="px-3 py-2 text-center tabular-nums"><span className="font-semibold text-emerald-700">{r.deliveredItems}</span> / <span className="font-semibold text-rose-700">{r.failedOrReturnedItems}</span></td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums">{fmtPct(r.deliverySuccessRatePct)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtPct(r.cargoUtilizationPct)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.downtimeHours ?? 0}h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer className="flex items-center justify-between border-t border-pink-100 bg-[#fffafd] px-3 py-1.5 text-[10px] text-slate-500">
                <span>Page {currentPage} of {totalPages} · {filteredVehicleRows.length} vehicles</span>
                <div className="flex gap-1.5">
                  <button type="button" disabled={currentPage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded border border-pink-200 bg-white px-2 py-0.5 font-bold disabled:opacity-40">Prev</button>
                  <button type="button" disabled={currentPage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="rounded border border-pink-200 bg-white px-2 py-0.5 font-bold disabled:opacity-40">Next</button>
                </div>
              </footer>
            </section>
          )}
        </main>
        <GlobalFooter />

        {selectedVehicle && (
          <div className="fixed inset-0 z-[1300] flex justify-end bg-slate-950/35 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelectedVehicle(null); }}>
            <section role="dialog" aria-modal="true" className="flex h-full w-full max-w-md flex-col overflow-hidden border-l border-pink-100 bg-[#fffafd] shadow-2xl">
              <header className="flex items-center justify-between gap-2 border-b border-pink-100 bg-white px-4 py-3.5">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-wider text-[#c2185b]">{selectedVehicle.workflowLabel}</p>
                  <h3 className="font-mono text-lg font-black text-slate-900">{selectedVehicle.plate}</h3>
                </div>
                <button type="button" onClick={() => setSelectedVehicle(null)} aria-label="Close vehicle analytics drawer" className="rounded-lg border border-pink-100 p-1.5 text-slate-500 hover:bg-pink-50">
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                <dl className="grid grid-cols-2 gap-2 rounded-xl border border-pink-100 bg-white p-3 text-[11px]">
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Vehicle Type</dt><dd className="mt-0.5 font-bold">{selectedVehicle.type}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Status</dt><dd className="mt-0.5 font-bold">{selectedVehicle.status}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Driver</dt><dd className="mt-0.5 font-bold">{selectedVehicle.driverName || "Unassigned"}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Fixed Link</dt><dd className="mt-0.5 font-bold">{selectedVehicle.isPermanentDesignated ? "Yes" : "No"}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Delivery Success</dt><dd className="mt-0.5 font-bold text-emerald-700">{fmtPct(selectedVehicle.deliverySuccessRatePct)}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Cargo Utilization</dt><dd className="mt-0.5 font-bold text-[#c2185b]">{fmtPct(selectedVehicle.cargoUtilizationPct)}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Recorded Load / Cap</dt><dd className="mt-0.5 font-bold">{fmtKg(selectedVehicle.recordedLoadKg)} / {fmtKg(selectedVehicle.capacityKg)}</dd></div>
                  <div><dt className="text-[9px] font-bold uppercase text-slate-400">Downtime</dt><dd className="mt-0.5 font-bold text-amber-700">{selectedVehicle.downtimeHours ?? 0}h</dd></div>
                  {selectedVehicle.designatedBarangays.length > 0 && (
                    <div className="col-span-2">
                      <dt className="text-[9px] font-bold uppercase text-[#c2185b]">Designated Barangays</dt>
                      <dd className="mt-0.5 font-bold">{selectedVehicle.designatedBarangays.join(" · ")}</dd>
                    </div>
                  )}
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/fvm/cargo?vehicleId=${encodeURIComponent(selectedVehicle.id)}`} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#c2185b] px-3 py-2 text-[11px] font-bold text-white hover:bg-[#a9134d]">
                    <Boxes className="h-3.5 w-3.5" /> Cargo Monitoring
                  </Link>
                  <Link href="/driver/performance" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-pink-200 bg-white px-3 py-2 text-[11px] font-bold text-[#c2185b] hover:bg-pink-50">
                    Driver Performance
                  </Link>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </RoleRestricted>
  );
}
