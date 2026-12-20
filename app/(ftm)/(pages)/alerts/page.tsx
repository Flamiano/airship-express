"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import GlobalNavbar from "../../components/global/GlobalNavbar";
import GlobalFooter from "../../components/global/GlobalFooter";
import { getAlerts, updateAlertStatus } from "../../lib/api";
import { useAutoDismissNotice } from "../../lib/useAutoDismissNotice";
import { supabase } from "../../lib/supabase/supabaseClient";
import { MaintenanceNotificationsPage, SafetyEventsPage, SystemHistoryPage } from "./MonitoringPages";

// Types & Data Definitions
type AlertTab = "active" | "maintenance" | "safety" | "history";
type Severity = "critical" | "high" | "medium" | "low" | "info";

interface ActiveAlert {
  id: string;
  title: string;
  reason: string;
  severity: Severity;
  label: string;
  subsystem: string;
  time: string;
  vessel: string;
  message: string;
  actions: Array<"acknowledge" | "details">;
  status?: string;
  category?: string;
  actionUrl?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  driverId?: string | null;
  tripId?: string | null;
  vehicleId?: string | null;
  bookingId?: string | null;
  assignedTo?: string | null;
  location?: string | null;
  recommendation?: string | null;
}
interface CanonicalAlertRecord {
  id: string;
  alert_type?: string | null;
  category?: string | null;
  severity?: string | null;
  title?: string | null;
  message?: string | null;
  status?: string | null;
  vehicle_id?: string | null;
  driver_id?: string | null;
  trip_id?: string | null;
  booking_id?: string | null;
  created_at?: string | null;
  action_required?: boolean | null;
  assigned_to?: string | null;
  metadata?: Record<string, unknown> | null;
  action_url?: string | null;
  source_type?: string | null;
  source_id?: string | null;
}

function mapCanonicalAlert(alert: CanonicalAlertRecord): ActiveAlert {
  const rawSeverity = String(alert.severity || "MEDIUM").toLowerCase();
  const severity: Severity = ["critical", "high", "medium", "low", "info"].includes(rawSeverity) ? rawSeverity as Severity : "low";
  const label =
    severity === "critical"
      ? "Critical"
      : severity === "high"
        ? "High"
        : severity === "medium"
          ? "Medium"
        : severity === "info" ? "Info" : "Low";
  const metadataReason =
    typeof alert.metadata?.reason === "string" ? alert.metadata.reason : null;
  const reason =
    metadataReason ||
    alert.message ||
    (alert.alert_type
      ? `${alert.alert_type.replace(/_/g, " ")} was reported.`
      : "The source event did not provide a reason.");
  return {
    id: alert.id,
    title: alert.title || alert.alert_type || "Operational alert",
    reason,
    severity,
    label,
    subsystem: alert.category || alert.alert_type || "Operations",
    time: (typeof alert.metadata?.reported_at === "string" ? alert.metadata.reported_at : alert.created_at)
      ? new Date(typeof alert.metadata?.reported_at === "string" ? alert.metadata.reported_at : alert.created_at || "").toLocaleString()
      : "Recent",
    vessel:
      alert.vehicle_id ||
      (alert.trip_id ? `Trip ${alert.trip_id}` : "Operational Unit"),
    message: alert.message || alert.title || "Alert details are unavailable.",
    actions: ["acknowledge", "details"],
    status: alert.status ?? undefined,
    category: alert.category ?? undefined,
    actionUrl:
      alert.action_url ||
      (alert.category === "MAINTENANCE"
        ? "/fvm/maintenance"
        : alert.category === "SAFETY"
          ? "/driver/safety"
          : alert.category === "FLEET"
            ? "/fvm"
            : "/vrds/missions?tab=assignment"),
    sourceType: alert.source_type ?? undefined,
    sourceId: alert.source_id,
    driverId: alert.driver_id,
    tripId: alert.trip_id,
    vehicleId: alert.vehicle_id,
    bookingId: alert.booking_id,
    assignedTo: alert.assigned_to,
    location: typeof alert.metadata?.location === "string" ? alert.metadata.location : null,
    recommendation: typeof alert.metadata?.recommended_action === "string" ? alert.metadata.recommended_action : null,
  };
}

// Styling Helper Mappings
const severityBadge: Record<Severity, string> = {
  critical: "bg-rose-100 text-rose-700 border-rose-200",
  high: "bg-pink-100 text-pink-700 border-pink-200",
  medium: "bg-amber-100 text-amber-700 border-amber-200",
  low: "bg-slate-100 text-slate-700 border-slate-200",
  info: "bg-blue-50 text-blue-700 border-blue-200",
};

const severityBorder: Record<Severity, string> = {
  critical: "border-l-rose-500",
  high: "border-l-pink-500",
  medium: "border-l-amber-500",
  low: "border-l-slate-400",
  info: "border-l-blue-400",
};

// Root Component
export default function AlertsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-50/50 p-6">
          <div className="mx-auto max-w-[1800px] animate-pulse space-y-5">
            <div className="h-10 w-64 rounded-lg bg-slate-200" />
            <div className="h-24 rounded-2xl bg-white" />
            <div className="grid gap-5 md:grid-cols-2">
              <div className="h-40 rounded-2xl bg-white" />
              <div className="h-40 rounded-2xl bg-white" />
            </div>
          </div>
        </main>
      }
    >
      <AlertsPageContent />
    </Suspense>
  );
}
function AlertsPageContent() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const tab: AlertTab =
    requestedTab === "active" ||
      requestedTab === "maintenance" ||
      requestedTab === "safety" ||
      requestedTab === "history"
      ? requestedTab
      : "active";

  return (
    <div className="min-h-screen flex flex-col bg-slate-50/50 text-slate-800 font-sans selection:bg-pink-500 selection:text-white">
      <GlobalNavbar />

      {/* Main Content Area - Maximized Width */}
      <main className="flex-1 w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-10 py-8">
        {tab === "active" && <ActiveAlerts />}
        {tab === "maintenance" && <MaintenanceNotificationsPage />}
        {tab === "safety" && <SafetyEventsPage />}
        {tab === "history" && <SystemHistoryPage />}
      </main>

      {/* Footer */}
      <GlobalFooter />
    </div>
  );
}

function AlertHero({
  badge,
  icon,
  title,
  description,
  metrics = [],
}: {
  badge: string;
  icon: string;
  title: string;
  description: string;
  metrics?: Array<{
    label: string;
    value: string;
    description: string;
    tone?: string;
  }>;
}) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_3px_12px_rgba(15,23,42,.05)] md:p-6">
    <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
      <div className="max-w-2xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-pink-100 bg-pink-50 px-3 py-1 text-[11px] font-bold uppercase tracking-[.14em] text-pink-700"><span className="material-symbols-outlined text-[15px]">{icon}</span>{badge}</div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
        <p className="mt-1.5 text-sm leading-6 text-slate-600">{description}</p>
      </div>
      {!!metrics.length && <div className="grid w-full grid-cols-2 gap-2.5 xl:max-w-[820px] xl:grid-cols-5">
        {metrics.map((metric) => <div key={metric.label} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">{metric.label}</span>
          <strong className={`mt-1 block text-2xl font-bold ${metric.tone || "text-slate-900"}`}>{metric.value}</strong>
          <span className="mt-0.5 block text-[11px] text-slate-500">{metric.description}</span>
        </div>)}
      </div>}
    </div>
  </section>;
}

// Active Alerts Tab Component
function ActiveAlerts() {
  const PRIORITIES = ["All Priorities", "Critical", "High", "Medium", "Low", "Info"];
  const SUBSYSTEMS = ["All Categories", "FLEET", "MAINTENANCE", "OPERATIONS", "SAFETY"];

  const [priority, setPriority] = useState(PRIORITIES[0]);
  const [subsystem, setSubsystem] = useState(SUBSYSTEMS[0]);
  const [searchText, setSearchText] = useState("");
  const [alerts, setAlerts] = useState<ActiveAlert[]>([]);
  const [page, setPage] = useState(0);
  const pageSize = 20;
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modals & Notices
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  useAutoDismissNotice(noticeMessage, setNoticeMessage, null);
  const [detailsTarget, setDetailsTarget] = useState<ActiveAlert | null>(null);
  const [confirmAcknowledge, setConfirmAcknowledge] =
    useState<ActiveAlert | null>(null);

  useEffect(() => {
    let active = true;

    const loadAlerts = () =>
      getAlerts({ status: "ACTIVE", limit: 200 })
        .then((items: CanonicalAlertRecord[]) => {
          if (!active) return;
          const mappedAlerts = (Array.isArray(items) ? items : []).map(
            mapCanonicalAlert
          );
          setAlerts(mappedAlerts);
          setLastUpdated(new Date().toLocaleString());
          setLoadError(null);
        })
        .catch((error: unknown) => {
          console.error("Failed to load alerts data:", error);
          if (active) {
            setAlerts([]);
            setLoadError("Unable to load alerts. Please try again.");
          }
        })
        .finally(() => { if (active) setLoading(false); });

    void loadAlerts();
    const intervalId = window.setInterval(() => void loadAlerts(), 30000);
    const channel = supabase
      .channel("ftm-alerts-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "alerts" },
        () => void loadAlerts()
      )
      .subscribe();

    return () => {
      active = false;
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
    };
  }, []);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      const priorityMatch =
        priority === "All Priorities" || alert.label === priority;
      const subsystemMatch =
        subsystem === "All Categories" || String(alert.category || alert.subsystem).toUpperCase() === subsystem;
      const needle = searchText.trim().toLowerCase();
      const searchMatch = !needle || `${alert.id} ${alert.title} ${alert.reason} ${alert.vessel} ${alert.driverId || ""} ${alert.tripId || ""} ${alert.sourceId || ""} ${alert.assignedTo || ""} ${alert.location || ""} ${alert.recommendation || ""}`.toLowerCase().includes(needle);
      return priorityMatch && subsystemMatch && searchMatch;
    });
  }, [priority, subsystem, searchText, alerts]);
  const pageCount = Math.max(1, Math.ceil(filteredAlerts.length / pageSize));
  const visibleAlerts = filteredAlerts.slice(page * pageSize, (page + 1) * pageSize);

  const categoryChart = useMemo(() => {
    const counts = new Map<string, number>();
    alerts.forEach((alert) => {
      const category = alert.category || alert.subsystem || "Uncategorized";
      counts.set(category, (counts.get(category) || 0) + 1);
    });
    const rows = Array.from(counts, ([category, count]) => ({
      category,
      count,
    })).sort(
      (a, b) => b.count - a.count || a.category.localeCompare(b.category)
    );
    const max = rows[0]?.count || 1;
    return rows.map((row) => ({
      ...row,
      width: `${Math.max(8, Math.round((row.count / max) * 100))}%`,
    }));
  }, [alerts]);

  const confirmAcknowledgeNow = async (alert: ActiveAlert) => {
    try {
      await updateAlertStatus(alert.id, "ACKNOWLEDGED");
      setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
      showNotice(`Alert ${alert.id} acknowledged.`);
    } catch (error) {
      showNotice(
        error instanceof Error
          ? error.message
          : "Unable to acknowledge alert."
      );
    } finally {
      setConfirmAcknowledge(null);
    }
  };

  const resolveAlert = async (alert: ActiveAlert) => {
    try {
      await updateAlertStatus(alert.id, "RESOLVED");
      setAlerts((previous) => previous.filter((item) => item.id !== alert.id));
      showNotice(`Alert ${alert.id} resolved.`);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Unable to resolve alert.");
    }
  };

  const showNotice = (msg: string) => {
    setNoticeMessage(msg);
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {noticeMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 border border-slate-700 animate-bounce">
          <span className="w-2 h-2 rounded-full bg-pink-400" />
          <span className="text-sm font-medium">{noticeMessage}</span>
        </div>
      )}

      <AlertHero
        badge="FTM Active Alert Operations"
        icon="notifications_active"
        title="Active Operational Alerts"
        description={
          lastUpdated
            ? `Live alerts fetched from connected FTM modules. Updated ${lastUpdated}.`
            : "Live alerts fetched from connected FTM modules."
        }
        metrics={[
          {
            label: "Critical alerts",
            value: loading ? "..." : String(
              alerts.filter((alert) => alert.severity === "critical").length
            ),
            description: "Immediate intervention",
            tone: "text-rose-600",
          },
          {
            label: "High alerts",
            value: loading ? "..." : String(
              alerts.filter((alert) => alert.severity === "high").length
            ),
            description: "Important problems",
            tone: "text-pink-600",
          },
          {
            label: "Medium alerts",
            value: loading ? "..." : String(
              alerts.filter((alert) => alert.severity === "medium").length
            ),
            description: "Require attention",
            tone: "text-amber-600",
          },
          {
            label: "Low alerts",
            value: loading ? "..." : String(
              alerts.filter((alert) => alert.severity === "low").length
            ),
            description: "Minor issues",
            tone: "text-slate-600",
          },
          {
            label: "Informational",
            value: loading ? "..." : String(alerts.filter((alert) => alert.severity === "info").length),
            description: "For awareness",
            tone: "text-blue-600",
          },
        ]}
      />

      {/* Filter Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-pink-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-[220px] flex-1"><span className="sr-only">Search active alerts</span><input value={searchText} onChange={(event) => { setSearchText(event.target.value); setPage(0); }} placeholder="Search alerts, vehicle, driver, trip..." className="w-full rounded-xl border border-pink-100 bg-white px-3 py-2 text-xs outline-none focus:border-pink-500 focus:ring-2 focus:ring-pink-100" /></label>
          <select
            value={priority}
            onChange={(e) => { setPriority(e.target.value); setPage(0); }}
            className="rounded-xl border border-pink-100 bg-pink-50/30 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-pink-500 focus:outline-none"
          >
            {PRIORITIES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <select
            value={subsystem}
            onChange={(e) => { setSubsystem(e.target.value); setPage(0); }}
            className="rounded-xl border border-pink-100 bg-pink-50/30 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-pink-500 focus:outline-none"
          >
            {SUBSYSTEMS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3"><span className="text-xs font-medium text-slate-500">{loading ? "Refreshing" : `Live | Updated ${lastUpdated || "just now"}`}</span><button type="button" onClick={() => window.location.reload()} className="rounded-lg border border-pink-200 px-3 py-2 text-xs font-semibold text-pink-700 hover:bg-pink-50">Refresh</button></div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          {loadError}
        </div>
      )}

      {/* Wide Content Grid - Feed + Map */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Feed Column (7 cols) */}
        <div className="lg:col-span-7 overflow-hidden rounded-3xl border border-pink-200/80 bg-white shadow-sm">
          <div className="p-4 border-b border-pink-100 bg-pink-50/40 flex justify-between items-center">
            <h2 className="font-bold text-slate-900 text-sm tracking-wide">
              Active operational issues
            </h2>
            <span className="text-xs font-semibold text-pink-600 bg-white px-2.5 py-1 rounded-full border border-pink-200">
              Showing {filteredAlerts.length}
            </span>
          </div>

          <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {loading && alerts.length === 0 ? <div role="status" className="p-12 text-center text-sm text-slate-500">Loading active alerts - </div> : filteredAlerts.length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-sm">
                No active alerts match your selected filters.
              </div>
            ) : (
              visibleAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`p-5 border-l-4 ${severityBorder[alert.severity]} hover:bg-pink-50/30 transition-all group`}
                >
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full font-bold border ${severityBadge[alert.severity]}`}
                      >
                        {alert.label}
                      </span>
                      <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                        {alert.subsystem}
                      </span>
                      <span className="text-xs text-slate-400">
                         -  {alert.time}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-bold text-slate-400 bg-slate-50 px-2 py-1 rounded border border-slate-100">
                      {alert.vessel}
                    </span>
                  </div>

                  <p className="text-sm font-medium text-slate-800 my-3 leading-relaxed">
                    <span className="block font-bold text-slate-900">
                      {alert.title}
                    </span>
                    <span className="mt-1 block">
                      <span className="font-semibold text-slate-500">
                        Reason:
                      </span>{" "}
                      {alert.reason}
                    </span>
                  </p>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    {alert.driverId && <span>Driver <strong className="text-slate-700">{alert.driverId}</strong></span>}
                    {alert.tripId && <span>Trip <strong className="text-slate-700">{alert.tripId}</strong></span>}
                    {alert.sourceId && <span>Source <strong className="font-mono text-slate-700">{alert.sourceId}</strong></span>}
                    {alert.status && <span>Status <strong className="text-slate-700">{alert.status.replace(/_/g, " ")}</strong></span>}
                    {alert.assignedTo && <span>Assigned <strong className="text-slate-700">{alert.assignedTo}</strong></span>}
                    {alert.location && <span>Location <strong className="text-slate-700">{alert.location}</strong></span>}
                  </div>
                  {alert.recommendation && <p className="mt-2 rounded-lg border border-amber-100 bg-amber-50/70 px-3 py-2 text-xs text-amber-900"><strong>Recommended action:</strong> {alert.recommendation}</p>}

                  <div className="flex items-center gap-2 pt-1">
                    {alert.actions.includes("acknowledge") && (
                      <button
                        type="button"
                        onClick={() => setConfirmAcknowledge(alert)}
                        className="bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold px-3 py-1.5 rounded-xl transition-all shadow-sm shadow-pink-200"
                      >
                        Acknowledge
                      </button>
                    )}
                    {alert.actions.includes("details") && (
                      <button
                        type="button"
                        onClick={() => setDetailsTarget(alert)}
                        className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-xl transition-all"
                      >
                        Details
                      </button>
                    )}
                    <button type="button" onClick={() => void resolveAlert(alert)} className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">Resolve</button>
                    {alert.vehicleId && <Link href={`/fvm/inventory?vehicle=${encodeURIComponent(alert.vehicleId)}`} className="px-2 py-1.5 text-xs font-semibold text-pink-700 hover:underline">Vehicle details</Link>}
                    {alert.tripId && <Link href="/vrds/missions" className="px-2 py-1.5 text-xs font-semibold text-pink-700 hover:underline">Trip details</Link>}
                    {alert.bookingId && <Link href="/vrds/missions?tab=assignment" className="px-2 py-1.5 text-xs font-semibold text-pink-700 hover:underline">Dispatch details</Link>}
                  </div>
                </div>
              ))
            )}
          </div>
          {filteredAlerts.length > pageSize && <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500"><span>Page {page + 1} of {pageCount}</span><div className="flex gap-2"><button disabled={!page} onClick={() => setPage((value) => Math.max(0, value - 1))} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">Previous</button><button disabled={page + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">Next</button></div></div>}
        </div>

        {/* Live alert distribution chart */}
        <div className="lg:col-span-5 min-h-[450px] rounded-3xl border border-pink-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-pink-100 pb-3">
            <div>
              <h2 className="font-bold text-slate-900 text-sm">
                Active alerts by category
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Calculated from the currently fetched active alerts.
              </p>
            </div>
            <span className="text-xs font-semibold text-emerald-600">
              Live data
            </span>
          </div>

          {categoryChart.length === 0 ? (
            <div className="flex h-[360px] items-center justify-center text-center text-sm text-slate-500">
              No active alert data is available for this chart.
            </div>
          ) : (
            <div className="space-y-5 pt-6">
              {categoryChart.map((row) => (
                <div key={row.category}>
                  <div className="mb-2 flex items-center justify-between gap-4 text-xs">
                    <span className="font-semibold text-slate-700">
                      {row.category}
                    </span>
                    <span className="font-bold text-slate-900">
                      {row.count}
                    </span>
                  </div>
                  <div
                    className="h-3 overflow-hidden rounded-full bg-slate-100"
                    aria-label={`${row.category}: ${row.count} active alerts`}
                  >
                    <div
                      className="h-full rounded-full bg-pink-500 transition-all duration-500"
                      style={{ width: row.width }}
                    />
                  </div>
                </div>
              ))}
              <div className="mt-8 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 text-xs">
                <div className="rounded-xl bg-pink-50 p-3">
                  <span className="block text-slate-500">Total active</span>
                  <strong className="text-lg text-slate-900">
                    {alerts.length}
                  </strong>
                </div>
                <div className="rounded-xl bg-amber-50 p-3">
                  <span className="block text-slate-500">Action required</span>
                  <strong className="text-lg text-slate-900">
                    {
                      alerts.filter((alert) =>
                        alert.actions.includes("acknowledge")
                      ).length
                    }
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      {confirmAcknowledge && (
        <Modal
          title="Confirm Acknowledgment"
          onClose={() => setConfirmAcknowledge(null)}
        >
          <p className="text-sm text-slate-600 mb-6">
            Are you sure you want to acknowledge alert{" "}
            <strong className="text-slate-900">{confirmAcknowledge.id}</strong>?
            This will mark it as acknowledged while keeping it in the alert
            history.
          </p>
          <div className="flex justify-end gap-3">
            <button
              onClick={() => setConfirmAcknowledge(null)}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              onClick={() => confirmAcknowledgeNow(confirmAcknowledge)}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-pink-600 hover:bg-pink-700 text-white shadow-md shadow-pink-200"
            >
              Confirm Acknowledge
            </button>
          </div>
        </Modal>
      )}

      {detailsTarget && (
        <Modal
          title={`Alert Details: ${detailsTarget.id}`}
          onClose={() => setDetailsTarget(null)}
        >
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block mb-1">
                Reason for alert
              </span>
              <p className="text-sm font-medium text-slate-800">
                {detailsTarget.reason}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-pink-50/50 border border-pink-100">
                <span className="text-slate-400 block mb-0.5">Subsystem</span>
                <span className="font-semibold text-slate-800">
                  {detailsTarget.subsystem}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-pink-50/50 border border-pink-100">
                <span className="text-slate-400 block mb-0.5">
                  Vessel Target
                </span>
                <span className="font-semibold text-slate-800">
                  {detailsTarget.vessel}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-400 block mb-0.5">Source</span>
                <span className="font-semibold text-slate-800">
                  {detailsTarget.sourceType || "System event"}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <span className="text-slate-400 block mb-0.5">Source ID</span>
                <span className="font-semibold text-slate-800 break-all">
                  {detailsTarget.sourceId || detailsTarget.id}
                </span>
              </div>
            </div>
          </div>
          <div className="flex justify-end mt-6">
            {detailsTarget.actionUrl && (
              <Link
                href={detailsTarget.actionUrl}
                className="mr-3 rounded-xl bg-pink-600 px-4 py-2 text-xs font-semibold text-white hover:bg-pink-700"
              >
                Open source module
              </Link>
            )}
            <button
              onClick={() => setDetailsTarget(null)}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </Modal>
      )}

    </div>
  );
}

// Reuseable Reusable Modal Wrapper Component
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-white rounded-3xl shadow-2xl border border-pink-100 w-full max-w-md p-6 relative">
        <div className="flex justify-between items-center pb-4 mb-4 border-b border-pink-100">
          <h3 className="font-bold text-slate-900 text-base">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 text-xs font-bold"
          >
            x
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
