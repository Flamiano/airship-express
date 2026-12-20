"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Clock,
  ExternalLink,
  Eye,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import { SupplyChainRequestBrowser } from "./SupplyChainRequestBrowser";
import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import { fetchJson } from "../../../lib/api";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";
import {
  DELIVERY_REQUEST_TYPE_LABELS,
  TRANSPORT_PRIORITY_OPTIONS,
  transportStatusBadgeClass,
  transportStatusLabel,
  type IncomingTransportRequest,
  type IncomingTransportStatus,
} from "../../../lib/incomingTransportTypes";
import {
  IncomingRequestDetailModal,
  type AssignableDriver,
  type AssignableRoutePlan,
  type AssignableVehicle,
} from "./IncomingRequestDetailModal";

interface RequestsPayload {
  requests: IncomingTransportRequest[];
  canManage: boolean;
  warnings?: string[];
  resources?: {
    vehicles: AssignableVehicle[];
    drivers: AssignableDriver[];
    routePlans: AssignableRoutePlan[];
  };
}

export default function IncomingRequestsWorkspace({ embedded = false }: { embedded?: boolean }) {
  const [activeTab, setActiveTab] = useState<"submitted" | "supply_chain">("submitted");
  const [requests, setRequests] = useState<IncomingTransportRequest[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [vehicles, setVehicles] = useState<AssignableVehicle[]>([]);
  const [drivers, setDrivers] = useState<AssignableDriver[]>([]);
  const [routePlans, setRoutePlans] = useState<AssignableRoutePlan[]>([]);
  const [canManage, setCanManage] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | IncomingTransportStatus>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "SUPPLY_CHAIN" | "DEPARTMENT_PORTAL">("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [selected, setSelected] = useState<IncomingTransportRequest | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const data = (await fetchJson("/api/transportation-requests?includeResources=true", {
        cache: "no-store",
      })) as RequestsPayload;
      setRequests(Array.isArray(data.requests) ? data.requests : []);
      setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setCanManage(Boolean(data.canManage));
      setVehicles(data.resources?.vehicles || []);
      setDrivers(data.resources?.drivers || []);
      setRoutePlans(data.resources?.routePlans || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load incoming supply delivery requests.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const stats = useMemo(
    () => ({
      total: requests.length,
      pending: requests.filter((r) => ["pending_review", "clarification_requested"].includes(r.status)).length,
      active: requests.filter((r) =>
        ["approved", "scheduled", "assigned", "partially_picked_up", "in_transit", "partially_delivered", "returning"].includes(r.status)
      ).length,
      completed: requests.filter((r) => r.status === "completed").length,
      syncFailed: requests.reduce(
        (sum, r) => sum + r.items.filter((i) => i.sc_sync_status === "sync_failed").length,
        0
      ),
    }),
    [requests]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requests.filter((req) => {
      if (statusFilter !== "all" && req.status !== statusFilter) return false;
      if (sourceFilter === "DEPARTMENT_PORTAL" && req.source_system !== "DEPARTMENT_PORTAL") return false;
      if (sourceFilter === "SUPPLY_CHAIN" && req.source_system === "DEPARTMENT_PORTAL") return false;
      if (priorityFilter !== "all" && req.request_priority !== priorityFilter) return false;
      if (term) {
        const hay = [
          req.request_reference,
          req.fleet_delivery_id || "",
          req.external_reference || "",
          req.sc_request_number || "",
          req.sc_request_id || "",
          req.requesting_department,
          req.receiving_department || "",
          req.branch || "",
          req.delivery_location || "",
          req.requester_name,
          req.pickup_location_name,
          req.destination_branch,
          req.purpose_of_transportation,
          ...req.items.map((i) => `${i.item_name} ${i.sc_item_id} ${i.sc_request_number || ""}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [requests, search, statusFilter, sourceFilter, priorityFilter]);

  const supplyChainRequests = useMemo(
    () => requests.filter((request) => request.source_system.toUpperCase() === "SUPPLY_CHAIN"),
    [requests]
  );

  return (
    <div className={`flex flex-col bg-slate-50 text-slate-900 ${embedded ? "rounded-xl" : "min-h-screen"}`}>
      {!embedded && <GlobalNavbar />}
      <main className="mx-auto w-full max-w-[1580px] flex-1 space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-rose-700">
              <ClipboardList className="h-4 w-4" />
              Supply Chain &amp; Department Portal → FTM Intake
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Incoming Delivery Requests
            </h1>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
              Review delivery requests from Supply Chain and the Department Delivery Portal, approve or request clarification, schedule trips, assign Airship Express vehicles and drivers, and synchronize pickup (<span className="font-semibold">On the Way</span> / <span className="font-semibold">Picked Up</span>) and delivery (<span className="font-semibold">Completed</span>) statuses.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/ftm/request-login"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-sm hover:border-rose-300 hover:text-rose-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Department Request Portal
            </a>
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-rose-800 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              Sync &amp; Refresh
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
            <button onClick={() => void loadData(true)} className="ml-auto shrink-0 font-semibold underline">
              Retry
            </button>
          </div>
        )}

        {notice && (
          <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <Check className="h-4 w-4" />
            {notice}
          </div>
        )}

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            title="Pending Review"
            value={loading ? "—" : stats.pending}
            hint="Awaiting Fleet Manager approval"
            icon={<Clock className="h-4 w-4" />}
            tone="amber"
            onClick={() => {
              setActiveTab("submitted");
              setStatusFilter("pending_review");
            }}
          />
          <MetricCard
            title="Approved & In Transit"
            value={loading ? "—" : stats.active}
            hint="Scheduled, assigned, or picked up"
            icon={<Truck className="h-4 w-4" />}
            tone="sky"
            onClick={() => {
              setActiveTab("submitted");
              setStatusFilter("all");
            }}
          />
          <MetricCard
            title="Completed"
            value={loading ? "—" : stats.completed}
            hint="Delivered & synced to Released"
            icon={<CheckCircle2 className="h-4 w-4" />}
            tone="emerald"
            onClick={() => {
              setActiveTab("submitted");
              setStatusFilter("completed");
            }}
          />
          <MetricCard
            title="SC Sync Attention"
            value={loading ? "—" : stats.syncFailed}
            hint="Failed item status syncs"
            icon={<AlertTriangle className="h-4 w-4" />}
            tone="rose"
            onClick={() => setActiveTab("submitted")}
          />
        </section>

        <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab("submitted")}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "submitted"
                ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:text-rose-700"
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            Submitted Delivery Requests ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("supply_chain")}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "supply_chain"
                ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:text-rose-700"
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            Supply Chain Requests ({supplyChainRequests.length})
          </button>
        </nav>

        {activeTab === "submitted" ? (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
              <label className="relative max-w-md flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search fleet ref, SC PR#, department, branch, item ID..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-rose-400"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
                >
                  <option value="all">All Sources</option>
                  <option value="DEPARTMENT_PORTAL">Department Portal</option>
                  <option value="SUPPLY_CHAIN">Supply Chain API</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending_review">Pending Review</option>
                  <option value="clarification_requested">Clarification Requested</option>
                  <option value="approved">Approved</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="assigned">Assigned</option>
                  <option value="partially_picked_up">Partially Picked Up</option>
                  <option value="in_transit">In Transit</option>
                  <option value="partially_delivered">Partially Delivered</option>
                  <option value="returning">Returning to Origin</option>
                  <option value="completed">Completed</option>
                  <option value="returned">Returned to Origin</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="rejected">Rejected</option>
                </select>

                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
                >
                  <option value="all">All Priorities</option>
                  {TRANSPORT_PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-14 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-5 py-14 text-center">
                <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-800">No incoming delivery requests match</h3>
                <p className="mx-auto mt-1 max-w-lg text-xs text-slate-500">
                  Requests submitted from Supply Chain or the Department Delivery Request Portal appear here automatically for Fleet Manager review, driver and vehicle assignment, route planning, and live tracking.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Fleet / SC Ref</th>
                      <th className="px-4 py-3">Dept, Branch &amp; Requester</th>
                      <th className="px-4 py-3">Pickup → Delivery Location</th>
                      <th className="px-4 py-3">Cargo Items &amp; Original IDs</th>
                      <th className="px-4 py-3">Priority &amp; Target</th>
                      <th className="px-4 py-3">FTM Assignment</th>
                      <th className="px-4 py-3">Status &amp; SC Sync</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((req) => {
                      const syncedCompleted = req.items.filter((i) => i.sc_sync_status === "synced_completed").length;
                      const syncedWay = req.items.filter((i) => i.sc_sync_status === "synced_on_the_way").length;
                      const failed = req.items.filter((i) => i.sc_sync_status === "sync_failed").length;
                      const prLabel = req.sc_request_number || req.items[0]?.sc_request_number || null;
                      const isPortal = req.source_system === "DEPARTMENT_PORTAL";
                      const extraStops = Math.max(0, (req.delivery_destinations?.length || 1) - 1);

                      return (
                        <tr
                          key={req.id}
                          onClick={() => setSelected(req)}
                          className="cursor-pointer align-top hover:bg-slate-50/80"
                        >
                          <td className="whitespace-nowrap px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-rose-700">{req.fleet_delivery_id || req.request_reference}</span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  isPortal ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"
                                }`}
                              >
                                {isPortal ? "Dept Portal" : "SC API"}
                              </span>
                            </div>
                            {prLabel && (
                              <div className="font-mono text-[10px] font-semibold text-slate-700">PR: {prLabel}</div>
                            )}
                            {req.request_type && (
                              <div className="text-[10px] font-medium text-slate-600">
                                {DELIVERY_REQUEST_TYPE_LABELS[req.request_type] || req.request_type}
                              </div>
                            )}
                            <div className="max-w-[190px] truncate text-[10px] text-slate-500">{req.purpose_of_transportation}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{req.requesting_department}</div>
                            {req.branch && (
                              <div className="text-[10px] font-medium text-rose-700">{req.branch}</div>
                            )}
                            <div className="text-[10px] text-slate-500">{req.requester_name}</div>
                          </td>
                          <td className="max-w-[260px] px-4 py-3">
                            <div className="truncate font-semibold text-slate-800">{req.pickup_location_name}</div>
                            <div className="truncate text-[11px] text-slate-500">
                              → {req.delivery_location || req.destination_branch}
                              {extraStops > 0 && (
                                <span className="ml-1 font-semibold text-rose-700">(+{extraStops} stop{extraStops > 1 ? "s" : ""})</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {req.items.length} item(s) · {req.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0)} units
                              {req.estimated_total_weight_kg > 0 ? ` · ${req.estimated_total_weight_kg} kg` : ""}
                            </div>
                            <div className="max-w-[240px] truncate text-[10px] text-slate-500">
                              {req.items.map((i) => i.item_name).join(", ")}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                req.request_priority === "Urgent"
                                  ? "bg-rose-100 text-rose-800"
                                  : req.request_priority === "High"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {req.request_priority}
                            </span>
                            <div className="mt-1 text-[10px] text-slate-500">
                              {req.requested_delivery_date} {req.preferred_delivery_time}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {req.assigned_vehicle_plate ? (
                              <>
                                <div className="font-semibold text-slate-900">{req.assigned_vehicle_plate}</div>
                                <div className="text-[10px] text-slate-500">{req.assigned_driver_name || "Driver assigned"}</div>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">Unassigned</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${transportStatusBadgeClass(req.status)}`}>
                              {transportStatusLabel(req.status)}
                            </span>
                            {isPortal ? (
                              <div className="mt-1 text-[10px] text-slate-500">
                                {req.clarification_response
                                  ? "Clarification answered"
                                  : req.status === "clarification_requested"
                                    ? "Awaiting dept reply"
                                    : "FTM execution"}
                              </div>
                            ) : (
                              <div className="mt-1 text-[10px] text-slate-500">
                                SC: {syncedCompleted}/{req.items.length} Completed · {syncedWay} On Way
                                {failed > 0 && <span className="ml-1 font-bold text-rose-700">({failed} failed)</span>}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(req);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
  <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
    <div>
      <h2 className="text-sm font-bold text-slate-900">Supply Chain delivery requests</h2>
      <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">
        Supply Chain owns the delivery request submission. When it marks approved items as Delivery Requested, FTM imports the original request and item references here for transportation review, scheduling, and assignment.
      </p>
    </div>
    <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">Imported from Supply Chain</span>
  </div>
  {warnings.length > 0 && (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">{warnings[0]}</div>
  )}
  {loading ? (
    <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-slate-100" />)}</div>
  ) : (
    <SupplyChainRequestBrowser requests={supplyChainRequests} onSelect={(request) => setSelected(request)} />
  )}
</section>
        )}
      </main>
      {!embedded && <GlobalFooter />}

      <IncomingRequestDetailModal
        request={selected}
        canManage={canManage}
        vehicles={vehicles}
        drivers={drivers}
        routePlans={routePlans}
        onClose={() => setSelected(null)}
        onUpdated={(updated) => {
          setRequests((prev) => prev.some((row) => row.id === updated.id) ? prev.map((row) => row.id === updated.id ? updated : row) : [updated, ...prev]);
          setSelected(updated);
        }}
      />
    </div>
  );
}

function MetricCard({
  title,
  value,
  hint,
  icon,
  tone,
  onClick,
}: {
  title: string;
  value: string | number;
  hint: string;
  icon: React.ReactNode;
  tone: "amber" | "sky" | "emerald" | "rose";
  onClick?: () => void;
}) {
  const styles = {
    amber: "bg-amber-50 text-amber-700",
    sky: "bg-sky-50 text-sky-700",
    emerald: "bg-emerald-50 text-emerald-700",
    rose: "bg-rose-50 text-rose-700",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-rose-200"
    >
      <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${styles}`}>{icon}</span>
      <span className="mt-3 block text-xs font-semibold text-slate-500">{title}</span>
      <span className="mt-1 block truncate text-2xl font-bold tracking-tight text-slate-950 tabular-nums">{value}</span>
      <span className="mt-1 block truncate text-[11px] text-slate-500">{hint}</span>
    </button>
  );
}
