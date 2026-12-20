"use client";

import { useEffect, useMemo, useState } from "react";
import { getTrips } from "../../lib/api";
import { optimizeRoute, SAMPLE_OPTIMIZATION_PAYLOAD } from "../../lib/optimize";
import {
  getTripDisplayStatus,
  isTripCancelledWorkflow,
  isTripClosedHistoryWorkflow,
  isTripCompletedWorkflow,
  isTripMissingWorkflow,
  isTripReturnedWorkflow,
  stripStopMeta,
  tripStatusBadgeClass,
  type TripOutcomeSummary,
  type WorkflowStopRecord,
} from "../../lib/tripWorkflow";
import GlobalNavbar from "../global/GlobalNavbar";
import GlobalFooter from "../global/GlobalFooter";
import { SkeletonBlock } from "../global/PageSkeleton";

type RawTrip = Record<string, unknown> & {
  id?: string;
  bookingId?: string;
  booking_id?: string;
  status?: string | null;
  display_status?: string | null;
  is_active_trip?: boolean | null;
  driverName?: string | null;
  driver_name?: string | null;
  vehiclePlate?: string | null;
  vehicle_plate?: string | null;
  fromLocation?: string | null;
  from_location?: string | null;
  toLocation?: string | null;
  to_location?: string | null;
  stops?: WorkflowStopRecord[] | null;
  archived_stops?: WorkflowStopRecord[] | null;
  outcome_summary?: TripOutcomeSummary | null;
  events?: Array<{ status?: string | null; remarks?: string | null; created_at?: string | null }> | null;
};

type OutcomeFilter = "all" | "completed" | "returned" | "cancelled" | "missing";

type HistoryEntry = {
  id: string;
  rawDate: string | null;
  date: string;
  distanceMi: number | null;
  durationMin: number | null;
  efficiency: number | null;
  status: string;
  category: "completed" | "returned" | "cancelled" | "other";
  hasMissing: boolean;
  reasonSummary: string;
  driverName: string;
  vehiclePlate: string;
  origin: string;
  destination: string;
  raw: RawTrip;
};

export default function TripHistoryAuditWorkspace({
  showRouteOptTools = false,
}: {
  showRouteOptTools?: boolean;
}) {
  const [dateSortDirection, setDateSortDirection] = useState<"asc" | "desc">("desc");
  const [selectedDriverGroup, setSelectedDriverGroup] = useState<"All Drivers" | "Senior Drivers" | "Backup Drivers">("All Drivers");
  const [selectedDateRange, setSelectedDateRange] = useState<"All Time" | "Last 30 Days" | "Last 7 Days" | "This Month">("Last 30 Days");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [optimizationMessage, setOptimizationMessage] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<HistoryEntry | null>(null);

  const dateRanges = ["All Time", "Last 30 Days", "Last 7 Days", "This Month"] as const;
  const driverGroups = ["All Drivers", "Senior Drivers", "Backup Drivers"] as const;

  useEffect(() => {
    let active = true;

    getTrips({ all: true })
      .then((trips) => {
        if (!active) return;
        const rows = (Array.isArray(trips) ? trips : []) as RawTrip[];
        const closed = rows.filter((trip) => isTripClosedHistoryWorkflow(trip));
        setHistory(closed.map(mapTripToHistory));
      })
      .catch((error) => {
        if (!active) return;
        console.error("Failed to load delivery history:", error);
        setLoadError("Unable to load delivery history. Please try again later.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedEntry(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedEntry]);

  const dateFilteredHistory = useMemo(() => {
    if (selectedDateRange === "All Time") return history;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let startDate: Date;

    if (selectedDateRange === "This Month") {
      startDate = new Date(today.getFullYear(), today.getMonth(), 1);
    } else {
      const days = selectedDateRange === "Last 7 Days" ? 7 : 30;
      startDate = new Date(today);
      startDate.setDate(startDate.getDate() - (days - 1));
    }

    return history.filter((item) => {
      const parsed = item.rawDate ? new Date(item.rawDate) : new Date(item.date);
      if (Number.isNaN(parsed.getTime())) return false;
      const itemDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
      return itemDay >= startDate && itemDay <= today;
    });
  }, [history, selectedDateRange]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateFilteredHistory.filter((item) => {
      const matchesOutcome =
        outcomeFilter === "all" ||
        (outcomeFilter === "completed" && item.category === "completed") ||
        (outcomeFilter === "returned" && item.category === "returned") ||
        (outcomeFilter === "cancelled" && item.category === "cancelled") ||
        (outcomeFilter === "missing" && item.hasMissing);
      if (!matchesOutcome) return false;
      if (!q) return true;
      const outcome = item.raw.outcome_summary;
      const haystack = [
        item.id,
        item.status,
        item.reasonSummary,
        item.driverName,
        item.vehiclePlate,
        item.origin,
        item.destination,
        outcome?.return_receiver_name,
        outcome?.cancellation_reason,
        outcome?.delivery_issue_reason,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [dateFilteredHistory, outcomeFilter, searchQuery]);

  const historySummary = useMemo(() => {
    const totalRecords = dateFilteredHistory.length;
    const completedHistory = dateFilteredHistory.filter((item) => item.category === "completed");
    const returnedHistory = dateFilteredHistory.filter((item) => item.category === "returned");
    const cancelledHistory = dateFilteredHistory.filter((item) => item.category === "cancelled");
    const missingHistory = dateFilteredHistory.filter((item) => item.hasMissing);

    const efficiencyValues = completedHistory
      .map((item) => item.efficiency)
      .filter((value): value is number => value != null && !Number.isNaN(value));

    const averageEfficiency = efficiencyValues.length
      ? efficiencyValues.reduce((sum, value) => sum + value, 0) / efficiencyValues.length
      : null;

    const averageDriverRating = averageEfficiency != null
      ? Math.round((averageEfficiency / 20) * 10) / 10
      : null;

    return {
      totalDeliveries: totalRecords,
      completedCount: completedHistory.length,
      returnedCount: returnedHistory.length,
      cancelledCount: cancelledHistory.length,
      missingCount: missingHistory.length,
      averageDriverRating,
      averageEfficiency,
      recordCount: totalRecords,
    };
  }, [dateFilteredHistory]);

  const sortedHistory = useMemo(() => {
    const direction = dateSortDirection === "asc" ? 1 : -1;
    return [...filteredHistory].sort((a, b) => {
      const dateA = new Date(a.rawDate || a.date).getTime() || 0;
      const dateB = new Date(b.rawDate || b.date).getTime() || 0;
      return (dateA - dateB) * direction;
    });
  }, [dateSortDirection, filteredHistory]);

  const toggleDateSort = () => setDateSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));

  const handleReroute = async () => {
    setOptimizing(true);
    setOptimizationMessage(null);
    try {
      const result = await optimizeRoute(SAMPLE_OPTIMIZATION_PAYLOAD);
      const optimizerName = result.engine === "or-tools" ? "OR-Tools" : "Local heuristic";
      setOptimizationMessage(
        `${optimizerName} reroute ready — ETA ${result.etaMinutes} min, ${result.distanceMi.toFixed(1)} mi.${result.fallbackReason ? ` ${result.fallbackReason}` : ""}`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown optimization error.";
      setOptimizationMessage(`OR-Tools reroute failed: ${message}`);
    } finally {
      setOptimizing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-inherit font-sans">
      <GlobalNavbar />

      <main className="flex-1 w-full max-w-[1850px] mx-auto px-4 sm:px-6 lg:px-10 py-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/80 backdrop-blur-md rounded-2xl p-6 border border-pink-100 shadow-sm shadow-pink-500/5">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                Trip History &amp; Audit Logs
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-pink-50 px-3 py-1 text-xs font-semibold text-pink-700 border border-pink-200/80">
                <span className="material-symbols-outlined text-[15px] text-pink-600">history</span>
                Archival Records
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Completed dispatches, returned-to-origin handovers with proof, and pre-pickup cancelled trips.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            {showRouteOptTools && (
              <div className="relative">
                <label className="sr-only">Driver Group</label>
                <div className={`rounded-xl border px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 transition-all shadow-sm ${selectedDriverGroup === "All Drivers" ? "border-pink-200 bg-pink-50 text-pink-700" : "border-slate-200 bg-white text-slate-700"}`}>
                  <span className="material-symbols-outlined text-[16px] text-pink-600">group</span>
                  <span className="truncate">{selectedDriverGroup}</span>
                  <span className="material-symbols-outlined ml-2">expand_more</span>
                </div>
                <select
                  aria-label="Driver Group"
                  value={selectedDriverGroup}
                  onChange={(e) => setSelectedDriverGroup(e.target.value as typeof selectedDriverGroup)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                >
                  {driverGroups.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative">
              <label className="sr-only">Date Range</label>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 transition-all shadow-sm">
                <span className="material-symbols-outlined text-[16px] text-pink-600">calendar_today</span>
                <span className="truncate">{selectedDateRange}</span>
                <span className="material-symbols-outlined ml-2">expand_more</span>
              </div>
              <select
                aria-label="Date Range"
                value={selectedDateRange}
                onChange={(e) => setSelectedDateRange(e.target.value as typeof selectedDateRange)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              >
                {dateRanges.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            {showRouteOptTools && (
              <button
                type="button"
                onClick={handleReroute}
                disabled={optimizing}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md shadow-pink-600/20 hover:from-pink-700 hover:to-rose-700 transition-all active:scale-[0.98] disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[16px]">
                  {optimizing ? "sync" : "alt_route"}
                </span>
                {optimizing ? "Recalculating..." : "Test Route Optimization"}
              </button>
            )}
          </div>
        </div>

        {optimizationMessage && (
          <div className="rounded-xl border border-pink-200 bg-pink-50/90 backdrop-blur-sm px-5 py-3.5 text-pink-900 text-sm font-medium flex items-center justify-between shadow-sm">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-pink-600 text-[20px]">info</span>
              <span>{optimizationMessage}</span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-3 space-y-6">
            <div className="bg-white/90 backdrop-blur-md rounded-2xl p-6 border border-pink-100 shadow-sm shadow-pink-500/5 flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                  <div className="p-2 rounded-xl bg-pink-50 text-pink-600 border border-pink-100">
                    <span className="material-symbols-outlined text-[20px] block">analytics</span>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Outcome Summary</h3>
                    <p className="text-xs text-slate-500">{selectedDateRange}</p>
                  </div>
                </div>

                <div className="mt-5 space-y-4">
                  <div className="rounded-xl bg-gradient-to-br from-pink-50/50 to-rose-50/30 p-4 border border-pink-100/80 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Archived Trips
                      </div>
                      <div className="text-3xl font-black text-slate-900 mt-0.5">{historySummary.totalDeliveries}</div>
                      <span className="text-[11px] text-slate-600 font-medium inline-block mt-1">
                        {historySummary.completedCount} completed · {historySummary.returnedCount} returned · {historySummary.cancelledCount} cancelled
                      </span>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-pink-600/10 text-pink-600 flex items-center justify-center">
                      <span className="material-symbols-outlined text-[22px]">local_shipping</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Returned</p>
                      <p className="mt-1 text-xl font-black text-slate-900">{historySummary.returnedCount}</p>
                      <p className="text-[10px] text-slate-500">Origin handover verified</p>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Cancelled</p>
                      <p className="mt-1 text-xl font-black text-slate-900">{historySummary.cancelledCount}</p>
                      <p className="text-[10px] text-slate-500">Pre-pickup cancelled</p>
                    </div>
                  </div>

                  <div className="rounded-xl bg-gradient-to-br from-pink-50/50 to-rose-50/30 p-4 border border-pink-100/80 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Completion Score
                      </div>
                      <div className="text-3xl font-black text-slate-900 mt-0.5 flex items-center gap-1.5">
                        {historySummary.averageDriverRating ?? "—"} <span className="text-amber-500 text-2xl">★</span>
                      </div>
                      <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                        Across {historySummary.completedCount} completed records
                      </span>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                      <span className="material-symbols-outlined text-[22px]">star</span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-gradient-to-br from-pink-50/50 to-rose-50/30 p-4 border border-pink-100/80 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Avg Completion Progress
                      </div>
                      <div className="text-3xl font-black text-slate-900 mt-0.5">
                        {historySummary.averageEfficiency != null ? `${historySummary.averageEfficiency.toFixed(1)}%` : "—"}
                      </div>
                      <span className="text-[11px] text-slate-500 font-medium mt-1 block">
                        {historySummary.missingCount > 0 ? `${historySummary.missingCount} missing parcel report(s)` : "No missing parcel reports"}
                      </span>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-pink-600/10 text-pink-600 flex items-center justify-center">
                      <span className="material-symbols-outlined text-[22px]">speed</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500 text-center">
                Historical pickup, issue, cancellation &amp; return proof records remain preserved.
              </div>
            </div>
          </div>

          <div className="lg:col-span-9 bg-white/90 backdrop-blur-md rounded-2xl p-6 border border-pink-100 shadow-sm shadow-pink-500/5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 flex-wrap gap-3">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-pink-600">table_chart</span>
                  <h3 className="text-lg font-bold text-slate-900">Dispatch Audit Log</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ID, driver, reason, receiver..."
                    aria-label="Search trip history"
                    className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 outline-none focus:border-pink-400"
                  />
                  <button
                    type="button"
                    onClick={() => exportCsv(sortedHistory)}
                    disabled={loading || sortedHistory.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-pink-50 hover:bg-pink-100/80 px-4 py-2 text-xs font-bold text-pink-700 border border-pink-200/80 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <span className="material-symbols-outlined text-[16px]">download</span>
                    Export CSV Report
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {([
                  { id: "all", label: `All (${dateFilteredHistory.length})` },
                  { id: "completed", label: `Completed (${historySummary.completedCount})` },
                  { id: "returned", label: `Returned to Origin (${historySummary.returnedCount})` },
                  { id: "cancelled", label: `Cancelled (${historySummary.cancelledCount})` },
                  { id: "missing", label: `Missing Parcel (${historySummary.missingCount})` },
                ] as const).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setOutcomeFilter(pill.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                      outcomeFilter === pill.id
                        ? "border-pink-600 bg-pink-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-600 hover:border-pink-200 hover:text-pink-700"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {loadError ? (
                <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-6 text-sm text-rose-700">
                  {loadError}
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto custom-scrollbar">
                  <table className="w-full text-left border-collapse min-w-[780px]">
                    <thead>
                      <tr className="bg-pink-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-pink-100">
                        <th className="px-4 py-3.5 rounded-l-xl">Trip ID</th>
                        <th className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={toggleDateSort}
                            className="inline-flex items-center gap-1.5 font-bold hover:text-pink-600 transition-colors"
                          >
                            Date
                            <span className="material-symbols-outlined text-[16px]">
                              {dateSortDirection === "asc" ? "arrow_upward" : "arrow_downward"}
                            </span>
                          </button>
                        </th>
                        <th className="px-4 py-3.5">Driver / Vehicle</th>
                        <th className="px-4 py-3.5">Distance</th>
                        <th className="px-4 py-3.5">Outcome</th>
                        <th className="px-4 py-3.5">Reason / Audit Evidence</th>
                        <th className="px-4 py-3.5 rounded-r-xl text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                      {loading ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-6"><div className="space-y-3">{Array.from({ length: 4 }, (_, index) => <SkeletonBlock key={index} className="h-8 w-full" />)}</div></td>
                        </tr>
                      ) : sortedHistory.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                            No closed trip history records match your filters.
                          </td>
                        </tr>
                      ) : (
                        sortedHistory.map((h) => (
                          <tr key={h.id} className="hover:bg-pink-50/30 transition-colors group">
                            <td className="px-4 py-4 font-mono font-bold text-pink-600">#{h.id}</td>
                            <td className="px-4 py-4 text-slate-600 whitespace-nowrap">{h.date}</td>
                            <td className="px-4 py-4">
                              <div className="font-semibold text-slate-800">{h.driverName}</div>
                              <div className="text-[11px] text-slate-400">{h.vehiclePlate}</div>
                            </td>
                            <td className="px-4 py-4 whitespace-nowrap">
                              {h.distanceMi !== null ? `${h.distanceMi} mi` : "—"}
                              {h.durationMin !== null ? <span className="block text-[11px] text-slate-400">{h.durationMin} min</span> : null}
                            </td>
                            <td className="px-4 py-4 whitespace-nowrap">
                              <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1.5 ${tripStatusBadgeClass(h.status)}`}>
                                {h.status}
                              </span>
                              {h.hasMissing && (
                                <span className="ml-1.5 rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                                  Missing Parcel
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-4 max-w-[260px]">
                              <p className="line-clamp-2 text-[11px] text-slate-600">{h.reasonSummary}</p>
                            </td>
                            <td className="px-4 py-4 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedEntry(h)}
                                className="rounded-lg border border-pink-200 bg-white px-3 py-1.5 text-[11px] font-bold text-pink-700 hover:bg-pink-50 transition"
                              >
                                Audit Log
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 flex-wrap gap-3">
              <span>Showing {sortedHistory.length} of {history.length} closed trips</span>
              <span>Active &amp; Returning trips appear in Active Dispatch</span>
            </div>
          </div>
        </div>
      </main>

      {selectedEntry && (
        <div
          className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm sm:p-5"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelectedEntry(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="history-audit-heading"
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-pink-100 bg-white p-5 shadow-2xl space-y-5"
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="history-audit-heading" className="font-mono text-base font-extrabold text-slate-900">
                    Trip #{selectedEntry.id}
                  </h2>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${tripStatusBadgeClass(selectedEntry.status)}`}>
                    {selectedEntry.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {selectedEntry.origin} → {selectedEntry.destination} · {selectedEntry.driverName} ({selectedEntry.vehiclePlate})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </header>

            {selectedEntry.raw.outcome_summary && (
              <div className="grid gap-3 sm:grid-cols-2">
                {selectedEntry.raw.outcome_summary.cancellation_reason && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-xs">
                    <p className="text-[10px] font-bold uppercase text-rose-700">Pre-Pickup Cancellation</p>
                    <p className="mt-1 font-semibold text-slate-900">{selectedEntry.raw.outcome_summary.cancellation_reason}</p>
                    {selectedEntry.raw.outcome_summary.cancelled_at && (
                      <p className="mt-1 text-[11px] text-slate-500">Cancelled at {formatHistoryDate(selectedEntry.raw.outcome_summary.cancelled_at)}</p>
                    )}
                  </div>
                )}

                {selectedEntry.raw.outcome_summary.delivery_issue_reason && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs">
                    <p className="text-[10px] font-bold uppercase text-amber-800">Delivery Failure Reason</p>
                    <p className="mt-1 font-semibold text-slate-900">{selectedEntry.raw.outcome_summary.delivery_issue_reason}</p>
                  </div>
                )}

                {(selectedEntry.raw.outcome_summary.return_receiver_name ||
                  selectedEntry.raw.outcome_summary.return_proof_url ||
                  selectedEntry.raw.outcome_summary.return_scan_result ||
                  selectedEntry.raw.outcome_summary.scan_fallback_reason) && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs sm:col-span-2">
                    <p className="text-[10px] font-bold uppercase text-sky-800">Return-to-Origin Verification Proof</p>
                    <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-slate-700">
                      {selectedEntry.raw.outcome_summary.return_receiver_name && (
                        <span>Receiver: <strong>{selectedEntry.raw.outcome_summary.return_receiver_name}</strong></span>
                      )}
                      {selectedEntry.raw.outcome_summary.return_scan_result && (
                        <span>Scan verification: <strong>{selectedEntry.raw.outcome_summary.return_scan_result}</strong></span>
                      )}
                      {selectedEntry.raw.outcome_summary.scan_fallback_reason && (
                        <span>Scan fallback: <strong>{selectedEntry.raw.outcome_summary.scan_fallback_reason}</strong></span>
                      )}
                      {selectedEntry.raw.outcome_summary.returned_at && (
                        <span>Confirmed: <strong>{formatHistoryDate(selectedEntry.raw.outcome_summary.returned_at)}</strong></span>
                      )}
                      {selectedEntry.raw.outcome_summary.return_proof_url && (
                        <a
                          href={selectedEntry.raw.outcome_summary.return_proof_url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold text-pink-700 underline"
                        >
                          Open Return Photo
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {(selectedEntry.raw.stops?.length || selectedEntry.raw.archived_stops?.length) ? (
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Stop Sequence &amp; Evidence</h3>
                <ol className="space-y-2">
                  {(selectedEntry.raw.stops && selectedEntry.raw.stops.length > 0
                    ? selectedEntry.raw.stops
                    : selectedEntry.raw.archived_stops || []
                  ).map((stop, idx) => (
                    <li key={`hist-stop-${idx}`} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          Stop #{stop.sequence ?? idx + 1} · {stop.name || stop.address || "Stop"} ({String(stop.stop_type || "stop").toUpperCase()})
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${tripStatusBadgeClass(String(stop.display_status || stop.status || "recorded"))}`}>
                          {String(stop.display_status || stop.status || "recorded")}
                        </span>
                      </div>
                      {stop.address && <p className="mt-1 text-[11px] text-slate-500">{stop.address}</p>}
                      {(stop.failure_reason || stop.remarks) && (
                        <p className="mt-1 text-[11px] font-semibold text-rose-700">Reason: {stop.failure_reason || stop.remarks}</p>
                      )}
                      <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-600">
                        {stop.receiver_name && <span>Receiver: {stop.receiver_name}</span>}
                        {stop.proof_url && (
                          <a href={stop.proof_url} target="_blank" rel="noreferrer" className="font-semibold text-pink-700 underline">
                            View proof photo
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}

            {selectedEntry.raw.events && selectedEntry.raw.events.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Event Timeline</h3>
                <div className="space-y-1.5">
                  {selectedEntry.raw.events.map((evt, idx) => (
                    <div key={`hist-evt-${idx}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2 text-xs">
                      <span className="font-medium text-slate-800">{evt.status}{evt.remarks ? ` · ${stripStopMeta(evt.remarks)}` : ""}</span>
                      {evt.created_at && <span className="text-[11px] text-slate-400 whitespace-nowrap">{formatHistoryDate(evt.created_at)}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <GlobalFooter />
    </div>
  );
}

function exportCsv(history: HistoryEntry[]) {
  const header = ["Trip ID", "Date", "Driver", "Vehicle", "Status", "Reason / Audit Summary", "Distance", "Duration", "Completion %"];
  const rows = history.map((h) => {
    const safe = (v: string) => `"${String(v || "").replace(/"/g, '""')}"`;
    return [
      safe(h.id),
      safe(h.date),
      safe(h.driverName),
      safe(h.vehiclePlate),
      safe(h.status),
      safe(h.reasonSummary),
      safe(h.distanceMi !== null ? `${h.distanceMi} mi` : "—"),
      safe(h.durationMin !== null ? `${h.durationMin} min` : "—"),
      safe(h.efficiency !== null ? `${h.efficiency}%` : "—"),
    ];
  });
  const csv = [header, ...rows].map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "delivery-history.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function formatHistoryDate(value: string | null | undefined) {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function convertKmToMiles(km: number | null | undefined) {
  if (km == null || Number.isNaN(Number(km))) return null;
  return Math.round(Number(km) * 0.621371 * 10) / 10;
}

function haversineKm(a: { lat: number; lng: number } | null, b: { lat: number; lng: number } | null) {
  if (!a || !b) return null;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const aVal = sinDLat * sinDLat + sinDLon * sinDLon * Math.cos(lat1) * Math.cos(lat2);
  const c = 2 * Math.atan2(Math.sqrt(aVal), Math.sqrt(1 - aVal));
  return R * c;
}

function getPoint(value: unknown, fallbackLat: unknown, fallbackLng: unknown) {
  const candidate = typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : { lat: fallbackLat, lng: fallbackLng };
  const lat = Number(candidate.lat);
  const lng = Number(candidate.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

function mapTripToHistory(trip: RawTrip): HistoryEntry {
  const displayStatus = getTripDisplayStatus(trip);
  const returned = isTripReturnedWorkflow(trip);
  const cancelled = isTripCancelledWorkflow(trip);
  const completed = isTripCompletedWorkflow(trip);
  const hasMissing = isTripMissingWorkflow(trip);
  const category: HistoryEntry["category"] = returned
    ? "returned"
    : cancelled
      ? "cancelled"
      : completed
        ? "completed"
        : "other";

  const rawDistanceMi = trip.distanceMi;
  const rawDistanceKm = trip.distanceKm ?? trip.distance_km;
  let distanceMi = rawDistanceMi == null
    ? convertKmToMiles(rawDistanceKm == null ? null : Number(rawDistanceKm))
    : Number(rawDistanceMi);
  if (distanceMi == null) {
    const from = getPoint(trip.fromCoords, trip.from_latitude, trip.from_longitude);
    const to = getPoint(trip.toCoords, trip.to_latitude, trip.to_longitude);
    const km = haversineKm(from, to);
    if (km != null) distanceMi = convertKmToMiles(km);
  }

  const rawDuration = trip.durationMin ?? trip.durationMinutes ?? trip.duration_minutes;
  let durationMin = rawDuration == null ? null : Number(rawDuration);
  if (durationMin == null) {
    const start = trip.actualDeparture ?? trip.actual_departure ?? trip.estimatedDeparture ?? trip.estimated_departure ?? trip.createdAt ?? trip.created_at ?? null;
    const end = trip.actualArrival ?? trip.actual_arrival ?? trip.estimatedArrival ?? trip.estimated_arrival ?? trip.updatedAt ?? trip.updated_at ?? null;
    if (typeof start === "string" && typeof end === "string") {
      const s = new Date(start).getTime();
      const e = new Date(end).getTime();
      if (!Number.isNaN(s) && !Number.isNaN(e) && e > s) {
        durationMin = Math.round((e - s) / 60000);
      }
    }
  }

  const rawDate = [
    trip.actualArrival, trip.actual_arrival, trip.updatedAt, trip.updated_at,
    trip.createdAt, trip.created_at, trip.estimatedArrival, trip.estimated_arrival,
  ].find((value): value is string => typeof value === "string" && value.trim().length > 0) || null;

  const outcome = trip.outcome_summary;
  const reasonParts: string[] = [];
  if (outcome?.cancellation_reason) reasonParts.push(`Cancelled: ${outcome.cancellation_reason}`);
  if (outcome?.delivery_issue_reason) reasonParts.push(`Issue: ${outcome.delivery_issue_reason}`);
  if (outcome?.return_receiver_name) reasonParts.push(`Returned to ${outcome.return_receiver_name}`);
  if (hasMissing) reasonParts.push(`Missing parcel(s): ${(outcome?.missing_parcel_ids || []).join(", ") || "recorded"}`);
  if (reasonParts.length === 0) {
    reasonParts.push(completed ? "Completed without exception" : displayStatus);
  }

  return {
    id: String(trip.id || trip.bookingId || trip.booking_id || "unknown"),
    rawDate,
    date: formatHistoryDate(rawDate),
    distanceMi,
    durationMin,
    efficiency: trip.progress != null ? Number(trip.progress) : null,
    status: displayStatus,
    category,
    hasMissing,
    reasonSummary: reasonParts.join(" · "),
    driverName: String(trip.driverName || trip.driver_name || "Driver unrecorded"),
    vehiclePlate: String(trip.vehiclePlate || trip.vehicle_plate || "Vehicle unrecorded"),
    origin: String(trip.fromLocation || trip.from_location || "Origin"),
    destination: String(trip.toLocation || trip.to_location || "Destination"),
    raw: trip,
  };
}
