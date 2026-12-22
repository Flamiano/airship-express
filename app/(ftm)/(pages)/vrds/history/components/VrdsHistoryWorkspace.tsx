"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bike,
  Boxes,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Filter,
  History,
  Package,
  RefreshCw,
  RotateCcw,
  Route,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import GlobalFooter from "../../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../../components/global/GlobalNavbar";
import { fetchJson } from "../../../../lib/api";
import {
  computeVrdsHistorySummary,
  computeVrdsHistoryTabCounts,
  VRDS_HISTORY_TABS,
  type VrdsHistoryPayload,
  type VrdsHistoryRecord,
  type VrdsHistoryTabId,
} from "../../../../lib/vrdsHistory";
import HistoryDetailDrawer, { historyStatusBadgeClass } from "./HistoryDetailDrawer";

type DatePreset = "all" | "today" | "7d" | "30d" | "month" | "custom";
type SortField = "completionDate" | "reference" | "deliveryStatus" | "cargoQuantity" | "branch";

type HistoryApiResponse = VrdsHistoryPayload & {
  synced_at: string;
  warnings?: string[];
};

function VehicleIcon({ category }: { category: VrdsHistoryRecord["vehicleCategory"] }) {
  if (category === "motorcycle") return <Bike className="h-3.5 w-3.5 shrink-0 text-[#c2185b]" />;
  if (category === "car") return <Car className="h-3.5 w-3.5 shrink-0 text-slate-600" />;
  return <Truck className="h-3.5 w-3.5 shrink-0 text-slate-700" />;
}

function formatDateShort(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function exportCsv(rows: VrdsHistoryRecord[]) {
  const headers = [
    "Reference",
    "Transportation Type",
    "Workflow",
    "Assigned Driver",
    "Assigned Vehicle",
    "Vehicle Type",
    "Branch",
    "Barangay",
    "Cargo / Quantity",
    "Delivery Status",
    "Completion Date",
  ];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [
      esc(r.reference),
      esc(r.transportationType),
      esc(r.workflowMode === "motorcycle_last_mile" ? "Motorcycle Last-Mile" : "Truck Bulk Transport"),
      esc(r.assignedDriverName),
      esc(r.assignedVehiclePlate),
      esc(r.vehicleType),
      esc(r.branch),
      esc(r.barangay),
      esc(r.cargoUnitLabel),
      esc(r.deliveryStatus),
      esc(formatDateShort(r.completionDate)),
    ].join(",")
  );
  const blob = new Blob([[headers.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `vrds-history-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function VrdsHistoryWorkspace() {
  const [data, setData] = useState<HistoryApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<VrdsHistoryTabId>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [driverFilter, setDriverFilter] = useState("all");
  const [vehicleFilter, setVehicleFilter] = useState("all");
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [barangayFilter, setBarangayFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [sortField, setSortField] = useState<SortField>("completionDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedRecord, setSelectedRecord] = useState<VrdsHistoryRecord | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadHistory = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = (await fetchJson("/api/vrds/history", { cache: "no-store" })) as HistoryApiResponse;
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load transportation history.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory(false);
  }, [loadHistory]);

  // Live SSE sync + 30s fallback poll
  useEffect(() => {
    const scheduleRefresh = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void loadHistory(true);
      }, 1500);
    };

    const source = new EventSource("/api/events/assignments");
    source.addEventListener("assignment", scheduleRefresh);
    source.addEventListener("accepted", scheduleRefresh);

    const interval = setInterval(() => {
      void loadHistory(true);
    }, 30_000);

    return () => {
      source.close();
      clearInterval(interval);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [loadHistory]);

  // Date + attribute filtered base (used to recalculate KPIs and tab counts dynamically)
  const baseFilteredRecords = useMemo(() => {
    const records = data?.records || [];
    const q = searchQuery.trim().toLowerCase();

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let rangeStartMs: number | null = null;
    let rangeEndMs: number | null = null;

    if (datePreset === "today") {
      rangeStartMs = todayStart;
      rangeEndMs = todayStart + 86_400_000 - 1;
    } else if (datePreset === "7d") {
      rangeStartMs = todayStart - 6 * 86_400_000;
    } else if (datePreset === "30d") {
      rangeStartMs = todayStart - 29 * 86_400_000;
    } else if (datePreset === "month") {
      rangeStartMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    } else if (datePreset === "custom") {
      if (startDate) rangeStartMs = Date.parse(`${startDate}T00:00:00`);
      if (endDate) rangeEndMs = Date.parse(`${endDate}T23:59:59.999`);
    }

    return records.filter((rec) => {
      if (rangeStartMs != null || rangeEndMs != null) {
        const ms = rec.completionDate ? Date.parse(rec.completionDate) : Number.NaN;
        if (Number.isNaN(ms)) return false;
        if (rangeStartMs != null && ms < rangeStartMs) return false;
        if (rangeEndMs != null && ms > rangeEndMs) return false;
      }
      if (driverFilter !== "all" && rec.assignedDriverName !== driverFilter) return false;
      if (vehicleFilter !== "all" && rec.assignedVehiclePlate !== vehicleFilter) return false;
      if (vehicleTypeFilter !== "all" && rec.vehicleType !== vehicleTypeFilter) return false;
      if (branchFilter !== "all" && rec.branch !== branchFilter) return false;
      if (
        barangayFilter !== "all" &&
        rec.barangay !== barangayFilter &&
        !rec.designatedBarangays.includes(barangayFilter)
      ) {
        return false;
      }
      if (categoryFilter !== "all" && rec.transportationType !== categoryFilter) return false;
      if (statusFilter !== "all" && rec.deliveryStatus !== statusFilter) return false;

      if (q) {
        const haystack = [
          rec.reference,
          rec.requestReference,
          rec.transportationType,
          rec.assignedDriverName,
          rec.assignedVehiclePlate,
          rec.vehicleType,
          rec.branch,
          rec.barangay,
          ...rec.designatedBarangays,
          rec.deliveryStatus,
          rec.failureReason,
          rec.cancellationReason,
          rec.pickupLocation.address,
          ...rec.deliveryLocations.map((l) => `${l.name} ${l.address} ${l.recipientName || ""}`),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    data?.records,
    searchQuery,
    datePreset,
    startDate,
    endDate,
    driverFilter,
    vehicleFilter,
    vehicleTypeFilter,
    branchFilter,
    barangayFilter,
    categoryFilter,
    statusFilter,
  ]);

  const summary = useMemo(() => computeVrdsHistorySummary(baseFilteredRecords), [baseFilteredRecords]);
  const tabCounts = useMemo(() => computeVrdsHistoryTabCounts(baseFilteredRecords), [baseFilteredRecords]);

  const tabRecords = useMemo(
    () =>
      activeTab === "all"
        ? baseFilteredRecords
        : baseFilteredRecords.filter((r) => r.tabs.includes(activeTab)),
    [baseFilteredRecords, activeTab]
  );

  const sortedRecords = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...tabRecords].sort((a, b) => {
      if (sortField === "completionDate") {
        const ta = a.completionDate ? Date.parse(a.completionDate) : 0;
        const tb = b.completionDate ? Date.parse(b.completionDate) : 0;
        return ((Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0)) * dir;
      }
      if (sortField === "cargoQuantity") {
        return (a.cargoQuantity - b.cargoQuantity) * dir;
      }
      return String(a[sortField] || "").localeCompare(String(b[sortField] || "")) * dir;
    });
  }, [tabRecords, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRecords = useMemo(
    () => sortedRecords.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedRecords, safePage, pageSize]
  );

  const advancedFilterCount = [
    datePreset === "custom" && (startDate || endDate) ? 1 : 0,
    driverFilter !== "all" ? 1 : 0,
    vehicleFilter !== "all" ? 1 : 0,
    vehicleTypeFilter !== "all" ? 1 : 0,
    branchFilter !== "all" ? 1 : 0,
    barangayFilter !== "all" ? 1 : 0,
  ].reduce((a, b) => a + b, 0);

  const hasAnyFilter =
    Boolean(searchQuery.trim()) ||
    datePreset !== "all" ||
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    advancedFilterCount > 0;

  const clearFilters = () => {
    setSearchQuery("");
    setDatePreset("all");
    setStartDate("");
    setEndDate("");
    setDriverFilter("all");
    setVehicleFilter("all");
    setVehicleTypeFilter("all");
    setBranchFilter("all");
    setBarangayFilter("all");
    setCategoryFilter("all");
    setStatusFilter("all");
    setPage(1);
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(field);
      setSortDir(field === "completionDate" ? "desc" : "asc");
    }
    setPage(1);
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[#c2185b]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#c2185b]" />
    );
  };

  const options = data?.filterOptions;

  return (
    <div className="flex min-h-screen flex-col bg-[#fffafd] text-slate-900">
      <GlobalNavbar />

      <main className="mx-auto w-full max-w-[1800px] flex-1 space-y-3 px-4 py-3 sm:px-6">
        {/* Compact Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-pink-100 bg-white px-4 py-2.5 shadow-[0_6px_18px_rgba(15,23,42,0.03)]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-pink-50 text-[#c2185b]">
                <History className="h-4 w-4" />
              </span>
              <h1 className="text-lg font-black tracking-tight text-slate-900">
                VRDS Transportation History
              </h1>
              <span className="rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#c2185b]">
                Metro Manila (NCR) Only
              </span>
              {data?.synced_at && (
                <span className="hidden text-[10px] font-medium text-slate-400 sm:inline">
                  Synced {new Date(data.synced_at).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Completed deliveries, closed trips, exceptions, returned parcels/supplies, and cancelled requests synced across FTM.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center rounded-lg border border-pink-100 bg-[#fff7fb] p-0.5 text-[10px] font-bold">
              {(
                [
                  ["all", "All"],
                  ["today", "Today"],
                  ["7d", "7D"],
                  ["30d", "30D"],
                  ["month", "Month"],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setDatePreset(id);
                    setPage(1);
                  }}
                  className={`rounded-md px-2 py-1 transition ${
                    datePreset === id ? "bg-[#c2185b] text-white" : "text-slate-600 hover:text-[#c2185b]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => exportCsv(sortedRecords)}
              disabled={loading || sortedRecords.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-pink-50 px-2.5 text-[11px] font-bold text-[#c2185b] hover:bg-pink-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => void loadHistory(true)}
              disabled={refreshing}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#c2185b] px-3 text-[11px] font-bold text-white hover:bg-[#ad1457] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </header>

        {/* Non-blocking warnings */}
        {data?.warnings && data.warnings.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>{data.warnings.join(" · ")}</span>
          </div>
        )}

        {/* 8 Compact KPI Summary Cards */}
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {(
            [
              { label: "Completed Deliveries", value: summary.completedDeliveries, icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700", tab: "completed_deliveries" as VrdsHistoryTabId },
              { label: "Delivered Parcels", value: summary.deliveredParcels, icon: Package, tone: "bg-pink-50 text-[#c2185b]", tab: "completed_deliveries" as VrdsHistoryTabId },
              { label: "Delivered Supplies", value: summary.deliveredSupplies, icon: Boxes, tone: "bg-violet-50 text-violet-700", tab: "completed_deliveries" as VrdsHistoryTabId },
              { label: "Completed Trips", value: summary.completedTrips, icon: Route, tone: "bg-emerald-50 text-emerald-700", tab: "completed_trips" as VrdsHistoryTabId },
              { label: "Failed Deliveries", value: summary.failedDeliveries, icon: AlertTriangle, tone: "bg-amber-50 text-amber-700", tab: "failed_deliveries" as VrdsHistoryTabId },
              { label: "Returned Parcels", value: summary.returnedParcels, icon: RotateCcw, tone: "bg-sky-50 text-sky-700", tab: "returned_parcels" as VrdsHistoryTabId },
              { label: "Cancelled Requests", value: summary.cancelledRequests, icon: XCircle, tone: "bg-rose-50 text-rose-700", tab: "cancelled_requests" as VrdsHistoryTabId },
              {
                label: "Success Rate",
                value: summary.deliverySuccessRatePct != null ? `${summary.deliverySuccessRatePct.toFixed(1)}%` : "—",
                icon: TrendingUp,
                tone: "bg-pink-50 text-[#c2185b]",
                tab: "all" as VrdsHistoryTabId,
              },
            ] as const
          ).map(({ label, value, icon: Icon, tone, tab }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setActiveTab(tab);
                setPage(1);
              }}
              className="flex items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2 text-left shadow-[0_3px_10px_rgba(15,23,42,0.025)] transition hover:border-pink-300"
            >
              <div className="min-w-0">
                <p className="truncate text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
                <p className="mt-0.5 text-lg font-black tabular-nums text-slate-900">
                  {loading ? "—" : value}
                </p>
              </div>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${tone}`}>
                <Icon className="h-3.5 w-3.5" />
              </span>
            </button>
          ))}
        </section>

        {/* Horizontal Tab Navigation */}
        <nav
          role="tablist"
          aria-label="VRDS history categories"
          className="flex items-center gap-1 overflow-x-auto rounded-xl border border-pink-100 bg-white p-1 shadow-[0_3px_10px_rgba(15,23,42,0.025)]"
        >
          {VRDS_HISTORY_TABS.map((t) => {
            const count = tabCounts[t.id] ?? 0;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(t.id);
                  setPage(1);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition whitespace-nowrap ${
                  active
                    ? "bg-[#c2185b] text-white shadow-xs"
                    : "text-slate-600 hover:bg-pink-50 hover:text-[#c2185b]"
                }`}
              >
                {t.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-black tabular-nums ${
                    active ? "bg-white/25 text-white" : "bg-pink-50 text-[#c2185b]"
                  }`}
                >
                  {loading ? "·" : count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Compact Search & Filter Bar + Table Card */}
        <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
          {/* Primary filter bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-pink-100 bg-[#fffafd] px-3 py-2">
            <label className="relative min-w-[210px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search reference, driver, plate, branch, barangay, reason…"
                aria-label="Search transportation history"
                className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2.5 text-[11px] outline-none focus:border-[#c2185b]"
              />
            </label>

            <select
              aria-label="Delivery category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
            >
              <option value="all">All Categories</option>
              {(options?.categories || ["Parcel Delivery", "Company Supplies", "Mixed Cargo"]).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              aria-label="Final status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
            >
              <option value="all">All Statuses</option>
              {(options?.statuses || []).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold transition ${
                showMoreFilters || advancedFilterCount > 0
                  ? "border-[#c2185b] bg-pink-50 text-[#c2185b]"
                  : "border-pink-200 bg-white text-slate-600 hover:text-[#c2185b]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters
              {advancedFilterCount > 0 && (
                <span className="rounded-full bg-[#c2185b] px-1.5 text-[9px] font-black text-white">
                  {advancedFilterCount}
                </span>
              )}
            </button>

            {hasAnyFilter && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-700"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>

          {/* Collapsible Advanced Filters */}
          {showMoreFilters && (
            <div className="grid gap-2 border-b border-pink-100 bg-pink-50/35 px-3 py-2 sm:grid-cols-4 xl:grid-cols-7">
              <label className="text-[10px] font-bold text-slate-500">
                From Date
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setDatePreset("custom");
                    setPage(1);
                  }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                />
              </label>
              <label className="text-[10px] font-bold text-slate-500">
                To Date
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setDatePreset("custom");
                    setPage(1);
                  }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                />
              </label>
              <label className="text-[10px] font-bold text-slate-500">
                Driver
                <select
                  value={driverFilter}
                  onChange={(e) => { setDriverFilter(e.target.value); setPage(1); }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                >
                  <option value="all">All Drivers</option>
                  {(options?.drivers || []).map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-bold text-slate-500">
                Vehicle
                <select
                  value={vehicleFilter}
                  onChange={(e) => { setVehicleFilter(e.target.value); setPage(1); }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                >
                  <option value="all">All Vehicles</option>
                  {(options?.vehicles || []).map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-bold text-slate-500">
                Vehicle Type
                <select
                  value={vehicleTypeFilter}
                  onChange={(e) => { setVehicleTypeFilter(e.target.value); setPage(1); }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                >
                  <option value="all">All Types</option>
                  {(options?.vehicleTypes || []).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-bold text-slate-500">
                Branch
                <select
                  value={branchFilter}
                  onChange={(e) => { setBranchFilter(e.target.value); setPage(1); }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                >
                  <option value="all">All Branches</option>
                  {(options?.branches || []).map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-bold text-slate-500">
                Barangay
                <select
                  value={barangayFilter}
                  onChange={(e) => { setBarangayFilter(e.target.value); setPage(1); }}
                  className="mt-0.5 h-8 w-full rounded-lg border border-pink-200 bg-white px-2 text-[11px] font-normal text-slate-800"
                >
                  <option value="all">All Barangays</option>
                  {(options?.barangays || []).map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </label>
            </div>
          )}

          {/* Error state */}
          {error ? (
            <div className="m-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          ) : (
            <div className="max-h-[430px] overflow-auto">
              <table className="w-full min-w-[1060px] text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-pink-100 bg-[#fff7fb] text-[9px] font-black uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2">
                      <button type="button" onClick={() => toggleSort("reference")} className="inline-flex items-center gap-1 hover:text-[#c2185b]">
                        Trip / Request Ref <SortIcon field="reference" />
                      </button>
                    </th>
                    <th className="px-3 py-2">Transportation Type</th>
                    <th className="px-3 py-2">Assigned Driver</th>
                    <th className="px-3 py-2">Assigned Vehicle</th>
                    <th className="px-3 py-2">
                      <button type="button" onClick={() => toggleSort("branch")} className="inline-flex items-center gap-1 hover:text-[#c2185b]">
                        Branch <SortIcon field="branch" />
                      </button>
                    </th>
                    <th className="px-3 py-2">Barangay</th>
                    <th className="px-3 py-2 text-center">
                      <button type="button" onClick={() => toggleSort("cargoQuantity")} className="inline-flex items-center gap-1 hover:text-[#c2185b]">
                        Cargo / Qty <SortIcon field="cargoQuantity" />
                      </button>
                    </th>
                    <th className="px-3 py-2">
                      <button type="button" onClick={() => toggleSort("deliveryStatus")} className="inline-flex items-center gap-1 hover:text-[#c2185b]">
                        Delivery Status <SortIcon field="deliveryStatus" />
                      </button>
                    </th>
                    <th className="px-3 py-2">
                      <button type="button" onClick={() => toggleSort("completionDate")} className="inline-flex items-center gap-1 hover:text-[#c2185b]">
                        Completion Date <SortIcon field="completionDate" />
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-pink-50">
                  {loading ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <tr key={`skel-${idx}`}>
                        <td colSpan={10} className="px-3 py-2.5">
                          <div className="h-5 animate-pulse rounded bg-pink-50/70" />
                        </td>
                      </tr>
                    ))
                  ) : pagedRecords.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center">
                        <Filter className="mx-auto mb-1.5 h-5 w-5 text-pink-300" />
                        <p className="text-xs font-bold text-slate-700">No history records match this view.</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Completed parcels, closed trips, exceptions, returned items, and cancelled requests automatically appear here.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    pagedRecords.map((rec) => (
                      <tr
                        key={rec.id}
                        onClick={() => setSelectedRecord(rec)}
                        className="cursor-pointer transition hover:bg-pink-50/45"
                      >
                        <td className="px-3 py-2">
                          <span className="font-mono text-[11px] font-bold text-[#c2185b]">{rec.reference}</span>
                          {rec.tripIsStillActive && (
                            <span className="ml-1.5 rounded bg-amber-50 px-1 py-0.5 text-[9px] font-bold text-amber-700">
                              Active Trip
                            </span>
                          )}
                          <span className="block text-[9px] uppercase tracking-wider text-slate-400">
                            {rec.recordKind}
                            {rec.requestReference && rec.requestReference !== rec.reference ? ` · ${rec.requestReference}` : ""}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {rec.transportationType}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-800 whitespace-nowrap">
                          {rec.assignedDriverName}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                            <VehicleIcon category={rec.vehicleCategory} />
                            {rec.assignedVehiclePlate}
                          </span>
                          <span className="block text-[10px] text-slate-400">{rec.vehicleType}</span>
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">{rec.branch}</td>
                        <td className="px-3 py-2 text-slate-700 max-w-[160px] truncate" title={rec.barangay}>
                          {rec.barangay}
                        </td>
                        <td className="px-3 py-2 text-center font-bold tabular-nums text-slate-900 whitespace-nowrap">
                          {rec.cargoUnitLabel}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${historyStatusBadgeClass(rec.deliveryStatus)}`}>
                            {rec.deliveryStatus}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                          {formatDateShort(rec.completionDate)}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRecord(rec);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-white px-2.5 py-1 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50"
                          >
                            <Eye className="h-3 w-3" />
                            Details
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Footer */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-pink-100 bg-[#fffafd] px-3 py-2 text-[11px] text-slate-500">
            <div className="flex items-center gap-2">
              <span>
                Showing <strong>{sortedRecords.length ? (safePage - 1) * pageSize + 1 : 0}</strong>–
                <strong>{Math.min(safePage * pageSize, sortedRecords.length)}</strong> of{" "}
                <strong>{sortedRecords.length}</strong> records
              </span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-7 rounded border border-pink-200 bg-white px-1.5 text-[10px] font-semibold text-slate-700"
              >
                <option value={10}>10 / page</option>
                <option value={20}>20 / page</option>
                <option value={50}>50 / page</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-pink-200 bg-white px-2 text-[10px] font-bold text-slate-700 hover:bg-pink-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3 w-3" />
                Prev
              </button>
              <span className="px-1 font-bold text-slate-700">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-pink-200 bg-white px-2 text-[10px] font-bold text-slate-700 hover:bg-pink-50 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </footer>
        </section>
      </main>

      <HistoryDetailDrawer record={selectedRecord} onClose={() => setSelectedRecord(null)} />
      <GlobalFooter />
    </div>
  );
}
