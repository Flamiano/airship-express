"use client";

import { portalFetch as fetch } from "../../../lib/departmentPortalApi";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  Check,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Clock,
  Eye,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  X,
  Plus,
  RefreshCw,
  Search,
  Truck,
  XCircle,
} from "lucide-react";
import {
  DELIVERY_REQUEST_TYPE_LABELS,
  TRANSPORT_PRIORITY_OPTIONS,
  transportStatusBadgeClass,
  transportStatusLabel,
  type DeliveryRequestType,
  type DepartmentPortalUser,
  type IncomingTransportRequest,
  type IncomingTransportStatus,
  type RegisteredLocationOption,
} from "../../../lib/incomingTransportTypes";
import ThemeToggle from "../../../components/global/ThemeToggle";
import styles from "./portal.module.css";
import { DeliveryRequestForm } from "./components/DeliveryRequestForm";
import { PortalRequestDetailModal } from "./components/PortalRequestDetailModal";
import IncomingRequestsWorkspace from "../../vrds/incoming-requests/IncomingRequestsWorkspace";
import { evaluatePasswordStrength } from "../../../lib/departmentAccounts";

interface PortalSummary {
  total: number;
  pending_review: number;
  approved: number;
  scheduled: number;
  active: number;
  completed: number;
  rejected_or_cancelled: number;
}

const EMPTY_SUMMARY: PortalSummary = {
  total: 0,
  pending_review: 0,
  approved: 0,
  scheduled: 0,
  active: 0,
  completed: 0,
  rejected_or_cancelled: 0,
};

export default function FtmDepartmentRequestPortalPage() {
  const router = useRouter();
  const [user, setUser] = useState<DepartmentPortalUser | null>(null);
  const [requests, setRequests] = useState<IncomingTransportRequest[]>([]);
  const [summary, setSummary] = useState<PortalSummary>(EMPTY_SUMMARY);
  const [registeredLocations, setRegisteredLocations] = useState<RegisteredLocationOption[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);

  const [tab, setTab] = useState<"dashboard" | "new_request" | "fleet_operations">("dashboard");
  const canManageFleet = ["admin", "fleet_manager", "dispatcher"].includes(user?.role || "");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | IncomingTransportStatus | "scheduled_group" | "active_group" | "closed_negative">("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"all" | DeliveryRequestType>("all");
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 8;
  const [selected, setSelected] = useState<IncomingTransportRequest | null>(null);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState("");

  const loadPortal = useCallback(
    async (quiet = false) => {
      if (quiet) setRefreshing(true);
      else setLoading(true);
      setError("");

      try {
        const res = await fetch("/api/delivery-portal/requests", { cache: "no-store" });
        if (res.status === 401 || res.status === 403) {
          const errBody = (await res.json().catch(() => ({}))) as { code?: string; must_change_password?: boolean };
          if (errBody.code === "PASSWORD_CHANGE_REQUIRED" || errBody.must_change_password) {
            router.replace("/ftm/request-login?mode=change-password");
            return;
          }
          router.replace("/ftm/request-login");
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          user?: DepartmentPortalUser;
          requests?: IncomingTransportRequest[];
          summary?: PortalSummary;
          registeredLocations?: RegisteredLocationOption[];
          departments?: Array<{ id: string; name: string }>;
          synced_at?: string;
          error?: string;
        };
        if (data.user?.must_change_password) {
          router.replace("/ftm/request-login?mode=change-password");
          return;
        }
        if (!res.ok) {
          setError(data.error || "Unable to load department delivery portal.");
          return;
        }

        setUser(data.user || null);
        setRequests(Array.isArray(data.requests) ? data.requests : []);
        setSummary(data.summary || EMPTY_SUMMARY);
        setRegisteredLocations(Array.isArray(data.registeredLocations) ? data.registeredLocations : []);
        setDepartments(Array.isArray(data.departments) ? data.departments : []);
        if (data.synced_at) setLastSyncedAt(data.synced_at);

        setSelected((prev) =>
          prev ? (data.requests || []).find((row) => row.id === prev.id) || prev : null
        );
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Network error loading requests.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPortal(false), 0);
    return () => window.clearTimeout(timer);
  }, [loadPortal]);

  // Automatic polling so requesters see live FTM updates without manual refreshes
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadPortal(true);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadPortal]);

  const handleSignOut = async () => {
    await fetch("/api/delivery-portal/auth", { method: "DELETE" }).catch(() => null);
    router.replace("/ftm/request-login");
  };

  const filteredRequests = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requests.filter((req) => {
      if (statusFilter === "scheduled_group") {
        if (!["scheduled", "assigned"].includes(req.status)) return false;
      } else if (statusFilter === "active_group") {
        if (!["partially_picked_up", "in_transit", "partially_delivered", "returning"].includes(req.status)) {
          return false;
        }
      } else if (statusFilter === "closed_negative") {
        if (!["rejected", "cancelled", "returned"].includes(req.status)) return false;
      } else if (statusFilter !== "all" && req.status !== statusFilter) {
        return false;
      }

      if (priorityFilter !== "all" && req.request_priority !== priorityFilter) return false;
      if (typeFilter !== "all" && (req.request_type || "company_supplies") !== typeFilter) return false;

      if (term) {
        const hay = [
          req.request_reference,
          req.external_reference || "",
          req.sc_request_number || "",
          req.purpose_of_transportation,
          req.pickup_location_name,
          req.destination_branch,
          req.recipient_name,
          ...req.items.map((i) => i.item_name),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [requests, search, statusFilter, priorityFilter, typeFilter]);
  const historyPageCount = Math.max(1, Math.ceil(filteredRequests.length / HISTORY_PAGE_SIZE));
  const visibleRequests = filteredRequests.slice((historyPage - 1) * HISTORY_PAGE_SIZE, historyPage * HISTORY_PAGE_SIZE);

  const portalTabs = <>
    <button type="button" aria-pressed={tab === "new_request"} onClick={() => { setTab("new_request"); setMobileMenuOpen(false); }} className={`${styles.tab} ${tab === "new_request" ? styles.activeTab : ""}`}>
      <Plus /> New Delivery Request
    </button>
    <button type="button" aria-pressed={tab === "dashboard"} onClick={() => { setTab("dashboard"); setMobileMenuOpen(false); }} className={`${styles.tab} ${tab === "dashboard" ? styles.activeTab : ""}`}>
      <LayoutDashboard /> My Dept Requests ({summary.total})
    </button>
    {canManageFleet && <button type="button" aria-pressed={tab === "fleet_operations"} onClick={() => { setTab("fleet_operations"); setMobileMenuOpen(false); }} className={`${styles.tab} ${tab === "fleet_operations" ? styles.activeTab : ""}`}>
      <Truck /> Fleet Operations
    </button>}
  </>;
  const accountControls = <>
    <div className={styles.profile}>
      <span className={styles.avatar}>{(user?.full_name || "Department").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
      <span className={styles.profileText}><strong>{user?.full_name || "Department"}</strong><small>{user?.department_name}</small></span>
    </div>
    <ThemeToggle />
    <button
      type="button"
      onClick={() => {
        setPwError("");
        setCurPw("");
        setNewPw("");
        setConfirmPw("");
        setPwModalOpen(true);
      }}
      className={styles.secondary}
      aria-label="Change password"
    >
      <KeyRound /> Password
    </button>
    <button type="button" onClick={() => void handleSignOut()} aria-label="Sign out of delivery portal" className={`${styles.secondary} ${styles.primary}`}><LogOut /> Sign Out</button>
  </>;

  if (loading && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6 text-slate-700">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <RefreshCw className="h-4 w-4 animate-spin text-[#b80049]" />
          <span>Loading FTM Delivery Request Portal…</span>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <div className={styles.navbar}>
          <button type="button" className={styles.brand} onClick={() => { setTab("dashboard"); setMobileMenuOpen(false); }} aria-label="FTM request portal home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ftm/airship-logo.png" alt="" />
            <span><strong>Airship <span>Express</span></strong><small>FTM REQUEST PORTAL</small></span>
          </button>
          <nav className={styles.tabs} aria-label="Request portal">{portalTabs}</nav>
          <div className={styles.actions}>{accountControls}</div>
          <button type="button" className={`${styles.secondary} ${styles.menuButton}`} aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileMenuOpen} aria-controls="portal-mobile-menu" onClick={() => setMobileMenuOpen((open) => !open)}>
            {mobileMenuOpen ? <X /> : <Menu />}
          </button>
        </div>
        {mobileMenuOpen && <div id="portal-mobile-menu" className={styles.mobileMenu}>
          <nav className={styles.tabs} aria-label="Mobile request portal">{portalTabs}</nav>
          <div className={styles.actions}>{accountControls}</div>
        </div>}
      </header>

      <main className={`${styles.main} ${tab === "dashboard" ? styles.dashboardMain : ""}`}>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
            <span className="inline-flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-600" />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice("")} className="font-bold">
              ×
            </button>
          </div>
        )}

        {tab === "fleet_operations" && canManageFleet ? (
          <IncomingRequestsWorkspace embedded />
        ) : tab === "dashboard" ? (
          <>
            <section className={styles.intro}>
              <div>
                <div className={styles.eyebrow}>{user?.department_name} &middot; Delivery workspace</div>
                <h1>Welcome back, {user?.full_name}</h1>
                <p>
                  {user?.is_supply_chain_department
                    ? "Select approved department supply requests from Supply Chain, specify transport quantities, and monitor live FTM delivery progress."
                    : "Request transportation and follow your department's deliveries from FTM review to arrival."}
                </p>
                {lastSyncedAt && <span className="mt-2 inline-flex items-center gap-1.5 text-[10px] font-semibold text-emerald-600"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Live FTM Sync</span>}
              </div>
              <button type="button" onClick={() => setTab("new_request")} className={styles.primary}><Plus className="h-4 w-4" /> Submit Delivery Request</button>
            </section>

            <section className={styles.stats} aria-label="Filter requests by status">
              <SummaryCard
                label="Total Requests"
                value={summary.total}
                icon={<ClipboardList className="h-4 w-4" />}
                tone="slate"
                active={statusFilter === "all"}
                onClick={() => { setStatusFilter("all"); setHistoryPage(1); }}
              />
              <SummaryCard
                label="Pending Review"
                value={summary.pending_review}
                icon={<Clock className="h-4 w-4" />}
                tone="amber"
                active={statusFilter === "pending_review"}
                onClick={() => { setStatusFilter("pending_review"); setHistoryPage(1); }}
              />
              <SummaryCard
                label="Approved"
                value={summary.approved}
                icon={<CheckCircle2 className="h-4 w-4" />}
                tone="sky"
                active={statusFilter === "approved"}
                onClick={() => { setStatusFilter("approved"); setHistoryPage(1); }}
              />
              <SummaryCard
                label="Scheduled"
                value={summary.scheduled}
                icon={<CalendarClock className="h-4 w-4" />}
                tone="indigo"
                active={statusFilter === "scheduled_group"}
                onClick={() => { setStatusFilter("scheduled_group"); setHistoryPage(1); }}
              />
              <SummaryCard
                label="Active Deliveries"
                value={summary.active}
                icon={<Truck className="h-4 w-4" />}
                tone="pink"
                active={statusFilter === "active_group"}
                onClick={() => { setStatusFilter("active_group"); setHistoryPage(1); }}
              />
              <SummaryCard
                label="Completed"
                value={summary.completed}
                icon={<Check className="h-4 w-4" />}
                tone="emerald"
                active={statusFilter === "completed"}
                onClick={() => { setStatusFilter("completed"); setHistoryPage(1); }}
              />
              <SummaryCard
                label="Rejected / Cancelled"
                value={summary.rejected_or_cancelled}
                icon={<XCircle className="h-4 w-4" />}
                tone="rose"
                active={statusFilter === "closed_negative"}
                onClick={() => { setStatusFilter("closed_negative"); setHistoryPage(1); }}
              />
            </section>

            {/* Department Requests Table */}
            <section className={styles.tableCard}>
              <div className={styles.tableHeading}>
                <div><h2>My Department Requests</h2><p>Track requests, assignments, and delivery updates in one place.</p></div>
                <button type="button" className={styles.secondary} onClick={() => void loadPortal(true)} disabled={refreshing} aria-label="Refresh delivery statuses"><RefreshCw className={refreshing ? "animate-spin" : ""} /><span>Refresh</span></button>
              </div>
              <div className={styles.filters}>
                <label className="relative max-w-md flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setHistoryPage(1); }}
                    placeholder="Search reference #, destination, recipient, item..."
                    className="h-9 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-[#b80049]"
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  <select
                    value={typeFilter}
                    onChange={(e) => { setTypeFilter(e.target.value as typeof typeFilter); setHistoryPage(1); }}
                    className="h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
                  >
                    <option value="all">All Request Types</option>
                    {Object.entries(DELIVERY_REQUEST_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={priorityFilter}
                    onChange={(e) => { setPriorityFilter(e.target.value); setHistoryPage(1); }}
                    className="h-9 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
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

              {filteredRequests.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <ClipboardList className="mx-auto h-9 w-9 text-slate-300" />
                  <h2 className="mt-3 text-sm font-bold text-slate-900">
                    No delivery requests for {user?.department_name}
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                    Submit a new delivery request to notify FTM Fleet Managers. You will be able to monitor every status change here automatically.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("new_request")}
                    className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#b80049] px-4 text-xs font-semibold text-white hover:bg-[#9b003c]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Delivery Request
                  </button>
                </div>
              ) : (
                <>
                <div className={`${styles.historyMobile} divide-y divide-slate-100 md:hidden`}>
                  {visibleRequests.map((req) => <button key={req.id} type="button" onClick={() => setSelected(req)} className="block w-full space-y-3 p-3 text-left hover:bg-rose-50/30">
                    <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-xs font-bold text-[#b80049]">{req.request_reference}</span><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${transportStatusBadgeClass(req.status)}`}>{transportStatusLabel(req.status)}</span></div>
                    <p className="text-sm font-semibold text-slate-900">{req.pickup_location_name} &rarr; {req.destination_branch}</p>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>{req.request_priority} priority &middot; {req.requested_delivery_date}</span><span className="font-semibold text-[#b80049]">Track request &rarr;</span></div>
                  </button>)}
                </div>
                <div className={`${styles.historyTable} hidden overflow-x-auto md:block`}>
                  <table className="w-full min-w-[980px] border-collapse text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Reference #</th>
                        <th className="px-4 py-3">Request Type &amp; Purpose</th>
                        <th className="px-4 py-3">Pickup → Destination</th>
                        <th className="px-4 py-3">Cargo</th>
                        <th className="px-4 py-3">Priority &amp; Target Date</th>
                        <th className="px-4 py-3">FTM Assignment</th>
                        <th className="px-4 py-3">Current Status</th>
                        <th className="px-4 py-3 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleRequests.map((req) => (
                        <tr
                          key={req.id}
                          onClick={() => setSelected(req)}
                          className="cursor-pointer align-top hover:bg-rose-50/30"
                        >
                          <td className="whitespace-nowrap px-4 py-3">
                            <div className="font-mono font-bold text-[#b80049]">
                              {req.request_reference}
                            </div>
                            {(req.external_reference || req.sc_request_number) && (
                              <div className="font-mono text-[10px] text-slate-500">
                                Ref: {req.external_reference || req.sc_request_number}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {req.request_type
                                ? DELIVERY_REQUEST_TYPE_LABELS[req.request_type]
                                : "Supply Transport"}
                            </div>
                            <div className="max-w-[210px] truncate text-[11px] text-slate-500">
                              {req.purpose_of_transportation}
                            </div>
                          </td>
                          <td className="max-w-[250px] px-4 py-3">
                            <div className="truncate font-semibold text-slate-800">
                              {req.pickup_location_name}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              → {req.destination_branch}
                              {req.delivery_destinations && req.delivery_destinations.length > 1
                                ? ` (+${req.delivery_destinations.length - 1} stop)`
                                : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">
                              {req.items.length} item(s) · {req.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0)} qty
                            </div>
                            <div className="max-w-[180px] truncate text-[10px] text-slate-500">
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
                              {req.requested_delivery_date}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {req.assigned_vehicle_plate ? (
                              <>
                                <div className="font-semibold text-slate-900">{req.assigned_vehicle_plate}</div>
                                <div className="text-[10px] text-slate-500">{req.assigned_driver_name || "Assigned"}</div>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">Pending FTM Dispatch</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${transportStatusBadgeClass(req.status)}`}>
                              {transportStatusLabel(req.status)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(req);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:border-[#b80049] hover:text-[#b80049]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Track
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <footer className={styles.pagination}>
                  <span>Showing {filteredRequests.length ? (historyPage - 1) * HISTORY_PAGE_SIZE + 1 : 0}–{Math.min(historyPage * HISTORY_PAGE_SIZE, filteredRequests.length)} of {filteredRequests.length}</span>
                  <div><button type="button" disabled={historyPage <= 1} onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}>Previous</button><strong>{historyPage} / {historyPageCount}</strong><button type="button" disabled={historyPage >= historyPageCount} onClick={() => setHistoryPage((page) => Math.min(historyPageCount, page + 1))}>Next</button></div>
                </footer>
                </>
              )}
            </section>
          </>
        ) : (
          user && (
            <DeliveryRequestForm
              user={user}
              registeredLocations={registeredLocations}
              departments={departments}
              existingRequests={requests}
              onCancel={() => setTab("dashboard")}
              onOpenExisting={(existing) => {
                setTab("dashboard");
                setSelected(existing);
              }}
              onSubmitted={(created) => {
                setRequests((prev) => [created, ...prev]);
                setNotice(
                  `Delivery request ${created.request_reference} submitted to FTM Fleet Managers for review.`
                );
                setTab("dashboard");
                void loadPortal(true);
              }}
            />
          )
        )}
      </main>

      {selected && <PortalRequestDetailModal key={selected.id}
        request={selected}
        onClose={() => setSelected(null)}
        onUpdated={(updated) => {
          setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          setSelected((prev) => (prev?.id === updated.id ? updated : prev));
        }}
      />}

      {pwModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setPwModalOpen(false); }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPwError("");
              if (!evaluatePasswordStrength(newPw).valid) {
                setPwError("Use 10+ characters with uppercase, lowercase, number, and symbol.");
                return;
              }
              if (newPw !== confirmPw) {
                setPwError("New password and confirmation do not match.");
                return;
              }
              setPwBusy(true);
              try {
                const res = await fetch("/api/delivery-portal/change-password", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ current_password: curPw, new_password: newPw }),
                });
                const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; message?: string };
                if (!res.ok || !body.success) {
                  setPwError(body.error || "Unable to update password.");
                  return;
                }
                setPwModalOpen(false);
                setNotice(body.message || "Your password has been updated.");
              } catch (err) {
                setPwError(err instanceof Error ? err.message : "Network error updating password.");
              } finally {
                setPwBusy(false);
              }
            }}
            className="w-full max-w-md space-y-3 rounded-2xl border border-pink-100 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-pink-100 pb-2.5">
              <div>
                <h3 className="text-sm font-black text-slate-900">Change Portal Password</h3>
                <p className="text-[11px] text-slate-500">{user?.email}</p>
              </div>
              <button type="button" onClick={() => setPwModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <label className="block font-bold text-slate-700">
                Current Password
                <input type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="block font-bold text-slate-700">
                New Password (10+ chars, upper/lower/number/symbol)
                <input type="password" required value={newPw} onChange={(e) => setNewPw(e.target.value)} className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3" />
              </label>
              <label className="block font-bold text-slate-700">
                Confirm New Password
                <input type="password" required value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3" />
              </label>
              {pwError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">{pwError}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-pink-100 pt-3">
              <button type="button" onClick={() => setPwModalOpen(false)} className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={pwBusy} className="rounded-xl bg-[#b80049] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#9b003c] disabled:opacity-60">
                {pwBusy ? "Updating…" : "Update Password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: "slate" | "amber" | "sky" | "indigo" | "pink" | "emerald" | "rose";
  active?: boolean;
  onClick: () => void;
}) {
  const iconTone = {
    slate: "bg-slate-100 text-slate-700",
    amber: "bg-amber-50 text-amber-700",
    sky: "bg-sky-50 text-sky-700",
    indigo: "bg-indigo-50 text-indigo-700",
    pink: "bg-rose-50 text-[#b80049]",
    emerald: "bg-emerald-50 text-emerald-700",
    rose: "bg-rose-100 text-rose-700",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={Boolean(active)}
      className={`${styles.stat} ${active ? styles.statActive : ""}`}
    >
      <span className={`${styles.statIcon} ${iconTone}`}>
        {icon}
      </span>
      <p className={styles.statLabel}>{label}</p>
      <p className={styles.statValue}>{value}</p>
    </button>
  );
}
