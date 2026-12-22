"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarPlus, Filter, Plus, RefreshCw, Search, Wrench, X } from "lucide-react";
import { fetchJson, updateVehicle } from "../../../../lib/api";
import { useAutoDismissNotice } from "../../../../lib/useAutoDismissNotice";
import { getCurrentRole, hasAppPermission } from "../../../../lib/roleAccess";
import FvmSubnavBar from "../../components/FvmSubnavBar";
import MaintenanceCalendar from "./MaintenanceCalendar";
import MaintenanceOverview from "./MaintenanceOverview";
import MaintenanceRecordDetails from "./MaintenanceRecordDetails";
import MaintenanceRecordDialog from "./MaintenanceRecordDialog";
import MaintenanceRecordTable, { type MaintenanceSortKey } from "./MaintenanceRecordTable";
import MaintenancePolicyDialog from "./MaintenancePolicyDialog";
import {
  formatMaintenanceDate,
  getMaintenanceStatus,
  MAINTENANCE_CATEGORIES,
  STATUS_LABEL,
  vehicleLabel,
  type CalendarView,
  type MaintenanceRecord,
  type MaintenanceVehicle,
  type RecordStatus,
} from "./maintenanceTypes";

type ConfirmAction = { record: MaintenanceRecord; status: "in_progress" | "cancelled" } | null;

function errorText(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Request failed \d+: /, "") : "The request could not be completed.";
}

function notifyCostDataChanged() {
  window.localStorage.setItem("ftm:costs-updated", String(Date.now()));
  window.dispatchEvent(new Event("ftm:costs-updated"));
}

export default function MaintenanceWorkspace() {
  const [role, setRole] = useState<string | null>(null);
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [vehicles, setVehicles] = useState<MaintenanceVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  useAutoDismissNotice(success, setSuccess, "");
  const [search, setSearch] = useState("");
  const [vehicleFilter, setVehicleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [calendarView, setCalendarView] = useState<CalendarView>("month");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [activeTab, setActiveTab] = useState<"register" | "condition" | "calendar" | "attention">("register");
  const [sortKey, setSortKey] = useState<MaintenanceSortKey>("scheduled_at");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<MaintenanceRecord | null>(null);
  const [dialogDate, setDialogDate] = useState<Date>(new Date());
  const [dialogVehicleId, setDialogVehicleId] = useState("");
  const [dialogStatus, setDialogStatus] = useState<string | undefined>();
  const [policyDialogOpen, setPolicyDialogOpen] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyError, setPolicyError] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmAction>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setRole(getCurrentRole()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const canCreate = hasAppPermission(role, "fvm", "create");
  const canUpdate = hasAppPermission(role, "fvm", "update");

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setLoadError("");
    const [maintenanceResult, vehicleResult] = await Promise.allSettled([
      fetchJson("/api/maintenance", { cache: "no-store" }),
      fetchJson("/api/vehicles?include_assignments=true", { cache: "no-store" }),
    ]);
    if (maintenanceResult.status === "fulfilled" && Array.isArray(maintenanceResult.value)) {
      setRecords(maintenanceResult.value as MaintenanceRecord[]);
    } else if (maintenanceResult.status === "rejected") {
      setLoadError(errorText(maintenanceResult.reason));
    }
    if (vehicleResult.status === "fulfilled" && Array.isArray(vehicleResult.value)) {
      setVehicles(vehicleResult.value as MaintenanceVehicle[]);
    } else if (vehicleResult.status === "rejected") {
      setLoadError((current) => current ? `${current} · Vehicle references are unavailable: ${errorText(vehicleResult.reason)}` : `Vehicle references are unavailable: ${errorText(vehicleResult.reason)}`);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const firstLoad = window.setTimeout(() => void loadData(), 0);
    const interval = window.setInterval(() => void loadData(true), 60_000);
    const source = new EventSource("/api/events/assignments");
    let refreshTimer = 0;
    const refreshSoon = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadData(true), 500);
    };
    source.addEventListener("assignment", refreshSoon);
    source.addEventListener("tracking", refreshSoon);
    const onCostChange = (event: StorageEvent) => { if (event.key === "ftm:costs-updated") void loadData(true); };
    const onCostChangeLocal = () => void loadData(true);
    window.addEventListener("storage", onCostChange);
    window.addEventListener("ftm:costs-updated", onCostChangeLocal);
    return () => {
      window.clearTimeout(firstLoad);
      window.clearInterval(interval);
      source.close();
      if (refreshTimer) window.clearTimeout(refreshTimer);
      window.removeEventListener("storage", onCostChange);
      window.removeEventListener("ftm:costs-updated", onCostChangeLocal);
    };
  }, [loadData]);

  const vehiclesById = useMemo(() => new Map(vehicles.map((vehicle) => [String(vehicle.id), vehicle])), [vehicles]);
  const categories = useMemo(() => [...new Set([...MAINTENANCE_CATEGORIES, ...records.map((record) => record.maintenance_category).filter((value): value is string => Boolean(value))])], [records]);
  const statuses = useMemo(() => ["scheduled", "in_progress", "overdue", "completed", "cancelled"] as RecordStatus[], []);

  const filtered = useMemo(() => records.filter((record) => {
    const vehicle = vehiclesById.get(String(record.vehicle_id));
    const status = getMaintenanceStatus(record, vehicle);
    if (vehicleFilter !== "all" && String(record.vehicle_id) !== vehicleFilter) return false;
    if (statusFilter !== "all" && status !== statusFilter) return false;
    if (categoryFilter !== "all" && String(record.maintenance_category || "") !== categoryFilter) return false;
    if (priorityFilter !== "all" && String(record.priority || "normal") !== priorityFilter) return false;
    if (search) {
      const haystack = [
        record.id,
        vehicle?.plate_number,
        vehicle?.id,
        record.maintenance_category,
        record.maintenance_type,
        record.reported_issue,
        record.diagnosis,
        record.work_performed,
        record.mechanic,
        record.performed_by,
        record.notes,
      ].filter(Boolean).join(" ").toLowerCase();
      if (!haystack.includes(search.trim().toLowerCase())) return false;
    }
    return true;
  }), [records, vehiclesById, vehicleFilter, statusFilter, categoryFilter, priorityFilter, search]);

  const selectedRecord = selectedId ? records.find((record) => String(record.id) === selectedId) || null : null;
  const existingCategories = useMemo(() => [...new Set(records.map((record) => record.maintenance_category).filter((category): category is string => Boolean(category)))], [records]);

  function clearFilters() {
    setSearch("");
    setVehicleFilter("all");
    setStatusFilter("all");
    setCategoryFilter("all");
    setPriorityFilter("all");
    setPage(1);
  }

  function openSchedule(date = new Date(), vehicleId = "") {
    setEditing(null);
    setDialogDate(date);
    setDialogVehicleId(vehicleId);
    setDialogStatus(undefined);
    setFormError("");
    setDialogOpen(true);
  }

  function openEdit(record: MaintenanceRecord, status?: string) {
    setEditing(record);
    setDialogDate(record.scheduled_at ? new Date(record.scheduled_at) : new Date());
    setDialogVehicleId(record.vehicle_id);
    setDialogStatus(status);
    setFormError("");
    setDialogOpen(true);
  }

  async function saveRecord(payload: Record<string, unknown>) {
    setSaving(true);
    setFormError("");
    const saved: MaintenanceRecord[] = [];
    try {
      const isEditing = Boolean(editing?.id);
      const recurrenceRule = String(payload.recurrence_rule || "none");
      const occurrenceCount = isEditing || recurrenceRule === "none" ? 1 : Number(payload.recurrence_count || 1);
      const seriesId = !isEditing && recurrenceRule !== "none" ? window.crypto.randomUUID() : payload.recurrence_series_id;
      for (let index = 0; index < occurrenceCount; index += 1) {
        const occurrence = { ...payload };
        delete occurrence.recurrence_count;
        if (recurrenceRule !== "none" && occurrenceCount > 1) {
          occurrence.recurrence_series_id = seriesId;
          const occurrenceDate = new Date(String(payload.scheduled_at));
          if (recurrenceRule === "weekly") occurrenceDate.setDate(occurrenceDate.getDate() + index * 7);
          if (recurrenceRule === "monthly" && index > 0) {
            const dayOfMonth = occurrenceDate.getDate();
            occurrenceDate.setDate(1);
            occurrenceDate.setMonth(occurrenceDate.getMonth() + index);
            occurrenceDate.setDate(Math.min(dayOfMonth, new Date(occurrenceDate.getFullYear(), occurrenceDate.getMonth() + 1, 0).getDate()));
          }
          occurrence.scheduled_at = occurrenceDate.toISOString();
        }
        const result = await fetchJson("/api/maintenance", {
          method: isEditing ? "PATCH" : "POST",
          body: JSON.stringify(occurrence),
        }) as MaintenanceRecord;
        saved.push(result);
      }
      const result = saved[0];
      setRecords((current) => {
        const next = [...current];
        saved.forEach((item) => {
          const recordIndex = next.findIndex((existing) => String(existing.id) === String(item.id));
          if (recordIndex < 0) next.unshift(item);
          else next[recordIndex] = item;
        });
        return next;
      });
      setSelectedId(String(result.id));
      setDialogOpen(false);
      setEditing(null);
      setSuccess(
        result.vehicle_status_warning
          ? result.vehicle_status_warning
          : result.vehicle_availability_restored
            ? `${result.maintenance_type} completed. Vehicle availability automatically restored to Available.`
            : saved.length > 1
              ? `${saved.length} recurring services scheduled.`
              : `${result.maintenance_type} ${isEditing ? "updated" : "scheduled"}.`
      );
      notifyCostDataChanged();
      await loadData(true);
    } catch (error) {
      setFormError(errorText(error));
      if (saved.length) {
        setSuccess(`${saved.length} recurring service${saved.length === 1 ? "" : "s"} saved before a later occurrence failed.`);
        await loadData(true);
      }
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(record: MaintenanceRecord, status: "in_progress" | "cancelled") {
    setConfirming(true);
    setLoadError("");
    try {
      const updated = await fetchJson("/api/maintenance", {
        method: "PATCH",
        body: JSON.stringify({ ...record, status }),
      }) as MaintenanceRecord;
      setRecords((current) => current.map((item) => String(item.id) === String(updated.id) ? updated : item));
      setSelectedId(String(updated.id));
      setConfirm(null);
      setSuccess(
        updated.vehicle_status_warning
          ? updated.vehicle_status_warning
          : updated.vehicle_availability_restored
            ? `${updated.maintenance_type} cancelled. Vehicle availability automatically restored to Available.`
            : `${updated.maintenance_type} marked ${status === "in_progress" ? "in progress · vehicle blocked from assignments" : "cancelled"}.`
      );
      notifyCostDataChanged();
      await loadData(true);
    } catch (error) {
      setLoadError(errorText(error));
      setConfirm(null);
    } finally {
      setConfirming(false);
    }
  }

  async function savePolicy(vehicleId: string, policy: Record<string, unknown>) {
    setPolicySaving(true);
    setPolicyError("");
    try {
      await updateVehicle(vehicleId, policy);
      setPolicyDialogOpen(false);
      setSuccess("Maintenance intervals saved. The backend recalculated this vehicle's next service thresholds.");
      await loadData(true);
    } catch (error) {
      setPolicyError(errorText(error));
    } finally {
      setPolicySaving(false);
    }
  }

  function toggleSort(key: MaintenanceSortKey) {
    if (sortKey === key) setSortDirection((current) => current === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDirection("asc"); }
  }

  const vehicleConditionRows = useMemo(() => {
    return vehicles.map((vehicle) => {
      const vehRecords = records
        .filter((r) => String(r.vehicle_id) === String(vehicle.id))
        .sort((a, b) => Date.parse(b.performed_at || b.scheduled_at || "") - Date.parse(a.performed_at || a.scheduled_at || ""));
      const latestWithInspection = vehRecords.find((r) => Array.isArray(r.inspection_results) && r.inspection_results.length > 0) || null;
      const latestInsp = latestWithInspection?.inspection_results || [];
      const passCount = latestInsp.filter((i) => i.result === "pass").length;
      const attentionCount = latestInsp.filter((i) => i.result === "attention").length;
      const hasInProgress = vehRecords.some((r) => getMaintenanceStatus(r, vehicle) === "in_progress");
      const hasOverdue = vehRecords.some((r) => getMaintenanceStatus(r, vehicle) === "overdue");
      const condition: "in_service" | "attention" | "good" | "not_inspected" =
        hasInProgress ? "in_service" : attentionCount > 0 || hasOverdue ? "attention" : latestInsp.length > 0 ? "good" : "not_inspected";
      return {
        vehicle,
        condition,
        latestRecord: vehRecords[0] || null,
        latestWithInspection,
        passCount,
        attentionCount,
        hasInProgress,
        hasOverdue,
      };
    });
  }, [vehicles, records]);

  const kpiCounts = useMemo(() => ({
    scheduled: records.filter((r) => getMaintenanceStatus(r, vehiclesById.get(String(r.vehicle_id))) === "scheduled").length,
    inProgress: records.filter((r) => getMaintenanceStatus(r, vehiclesById.get(String(r.vehicle_id))) === "in_progress").length,
    overdue: records.filter((r) => getMaintenanceStatus(r, vehiclesById.get(String(r.vehicle_id))) === "overdue").length,
    completed: records.filter((r) => getMaintenanceStatus(r, vehiclesById.get(String(r.vehicle_id))) === "completed").length,
    attention: vehicleConditionRows.filter((row) => row.condition === "attention" || row.condition === "in_service").length,
  }), [records, vehiclesById, vehicleConditionRows]);

  return <main className="fvm-page-shell min-h-[calc(100vh-80px)] bg-[#fffafd] px-3 py-3.5 text-slate-800 sm:px-5 lg:px-6"><div className="mx-auto max-w-[1720px] space-y-3">
    <div className="flex flex-col gap-2.5">
      <header className="flex flex-col justify-between gap-2.5 rounded-xl border border-pink-100 bg-white px-4 py-3 shadow-[0_6px_20px_rgba(236,72,153,0.05)] sm:flex-row sm:items-center"><div className="flex items-center gap-2.5"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-pink-50 text-[#c2185b]"><Wrench className="h-4.5 w-4.5" /></span><div><p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#c2185b]">Fleet &amp; Vehicle Management</p><h1 className="text-lg font-black text-slate-900">Maintenance Operations</h1><p className="text-[11px] text-slate-500">Synchronizes service status with vehicle availability, assignment locks, and inspection condition.</p></div></div><div className="flex flex-wrap gap-1.5 self-start sm:self-auto"><button type="button" onClick={() => void loadData(true)} disabled={refreshing} aria-label="Refresh maintenance records" className="grid h-8 w-8 place-items-center rounded-lg border border-pink-200 bg-white text-slate-600 hover:bg-pink-50 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} /></button>{canUpdate && <button type="button" onClick={() => { setPolicyError(""); setPolicyDialogOpen(true); }} className="h-8 rounded-lg border border-pink-200 bg-white px-2.5 text-[11px] font-bold text-[#c2185b] hover:bg-pink-50">Service Intervals</button>}{canCreate && <button type="button" onClick={() => openSchedule()} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#c2185b] px-3 text-[11px] font-bold text-white shadow-sm hover:bg-[#a9134d]"><Plus className="h-3.5 w-3.5" />Schedule Service</button>}</div></header>
      <FvmSubnavBar />
    </div>

    {(loadError || success) && <div role={loadError ? "alert" : "status"} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${loadError ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{loadError || success}</span>{loadError && <button type="button" onClick={() => void loadData()} className="ml-auto font-bold underline">Retry</button>}</div>}

    <section aria-label="Maintenance status summary" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
      {[
        { label: "Scheduled", value: kpiCounts.scheduled, tone: "text-[#c2185b]", onClick: () => { setStatusFilter("scheduled"); setActiveTab("register"); setPage(1); } },
        { label: "In Progress · Blocked", value: kpiCounts.inProgress, tone: "text-amber-700", onClick: () => { setStatusFilter("in_progress"); setActiveTab("register"); setPage(1); } },
        { label: "Overdue", value: kpiCounts.overdue, tone: "text-rose-700", onClick: () => { setStatusFilter("overdue"); setActiveTab("register"); setPage(1); } },
        { label: "Completed", value: kpiCounts.completed, tone: "text-emerald-700", onClick: () => { setStatusFilter("completed"); setActiveTab("register"); setPage(1); } },
        { label: "Condition Attention", value: kpiCounts.attention, tone: "text-orange-700", onClick: () => setActiveTab("condition") },
      ].map((kpi) => (
        <button key={kpi.label} type="button" onClick={kpi.onClick} className="rounded-xl border border-pink-100 bg-white px-3 py-2 text-left shadow-[0_4px_12px_rgba(15,23,42,0.03)] transition hover:border-pink-300">
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{kpi.label}</p>
          <p className={`mt-0.5 text-xl font-black tabular-nums ${kpi.tone}`}>{loading ? "—" : kpi.value}</p>
        </button>
      ))}
    </section>

    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2 text-[10px]">
      <span className="font-semibold text-slate-600">Vehicles Under Maintenance are automatically blocked from new transportation assignments until cleared.</span>
      <div role="tablist" aria-label="Maintenance views" className="flex flex-wrap items-center gap-1 rounded-lg bg-pink-50/70 p-0.5">
        {[
          { id: "register", label: `Service Register (${filtered.length})` },
          { id: "condition", label: `Vehicle Condition (${vehicleConditionRows.length})` },
          { id: "calendar", label: "Calendar" },
          { id: "attention", label: "Attention & Policies" },
        ].map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition whitespace-nowrap ${
              activeTab === tab.id ? "bg-[#c2185b] text-white shadow-xs" : "text-slate-600 hover:text-[#c2185b]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>

    {activeTab === "condition" && (
      <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.03)]">
        <div className="max-h-[calc(100vh-300px)] overflow-auto">
          <table className="w-full min-w-[920px] text-left text-[11px]">
            <thead className="sticky top-0 border-b border-pink-100 bg-[#fff7fb] text-[9px] font-black uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Vehicle</th>
                <th className="px-3 py-2.5">Assigned Driver</th>
                <th className="px-3 py-2.5">Availability &amp; Lock</th>
                <th className="px-3 py-2.5">Condition</th>
                <th className="px-3 py-2.5">Latest Inspection</th>
                <th className="px-3 py-2.5">Last Service</th>
                <th className="px-3 py-2.5">Odometer</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pink-50">
              {vehicleConditionRows.map(({ vehicle, condition, latestRecord, latestWithInspection, passCount, attentionCount }) => {
                const blocked = vehicle.assignment_eligible === false;
                const condStyle =
                  condition === "in_service"
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : condition === "attention"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : condition === "good"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-slate-50 text-slate-500";
                const condLabel =
                  condition === "in_service"
                    ? "In Service"
                    : condition === "attention"
                      ? "Attention Req."
                      : condition === "good"
                        ? "Good"
                        : "Not Inspected";
                return (
                  <tr key={vehicle.id} className="hover:bg-pink-50/40">
                    <td className="px-3 py-2">
                      <p className="font-mono font-black text-[#c2185b]">{vehicleLabel(vehicle, vehicle.id)}</p>
                      <p className="text-[9px] text-slate-500">{vehicle.vehicle_type || "Unspecified"}</p>
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-700">{vehicle.driver || vehicle.designated_driver_name || "Unassigned"}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-bold ${blocked ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                        {blocked ? vehicle.assignment_block_reason || "Blocked" : "Available for Dispatch"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-bold ${condStyle}`}>{condLabel}</span>
                    </td>
                    <td className="px-3 py-2 text-[10px]">
                      {latestWithInspection ? (
                        <span>
                          <strong className="text-emerald-700">{passCount} pass</strong>
                          {attentionCount > 0 && <span className="ml-1 font-bold text-rose-700">· {attentionCount} attention</span>}
                        </span>
                      ) : (
                        <span className="text-slate-400">No inspection</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[10px] text-slate-600">{vehicle.last_service ? formatMaintenanceDate(vehicle.last_service) : latestRecord?.performed_at ? formatMaintenanceDate(latestRecord.performed_at) : "Not recorded"}</td>
                    <td className="px-3 py-2 text-[10px] tabular-nums text-slate-700">{vehicle.mileage != null ? `${Number(vehicle.mileage).toLocaleString()} km` : "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex gap-1">
                        {latestRecord && (
                          <button type="button" onClick={() => setSelectedId(String(latestRecord.id))} className="rounded-md border border-pink-100 bg-white px-2 py-1 text-[9px] font-bold text-slate-600 hover:bg-pink-50 hover:text-[#c2185b]">
                            Latest ({STATUS_LABEL[getMaintenanceStatus(latestRecord, vehicle)]})
                          </button>
                        )}
                        {canCreate && (
                          <button type="button" onClick={() => openSchedule(new Date(), vehicle.id)} className="rounded-md bg-[#c2185b] px-2 py-1 text-[9px] font-bold text-white hover:bg-[#a9134d]">
                            Schedule
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    )}

    {activeTab === "attention" && (!loading && <MaintenanceOverview records={records} vehicles={vehicles} vehiclesById={vehiclesById} onSelect={(record) => setSelectedId(String(record.id))} />)}

    {activeTab === "calendar" && <MaintenanceCalendar records={filtered} vehiclesById={vehiclesById} date={calendarDate} view={calendarView} onDateChange={setCalendarDate} onViewChange={setCalendarView} onSchedule={openSchedule} onSelect={(record) => setSelectedId(String(record.id))} />}

    {activeTab === "register" && <>
    <section className="rounded-xl border border-pink-100 bg-white p-2.5 shadow-[0_6px_18px_rgba(15,23,42,0.03)]"><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_repeat(4,minmax(125px,1fr))_auto] xl:items-center"><label className="relative"><span className="sr-only">Search maintenance records</span><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search vehicle, service, issue, provider…" className="h-8 w-full rounded-lg border border-pink-200 pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b] focus:ring-2 focus:ring-pink-100" /></label><label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 px-2"><Wrench className="h-3.5 w-3.5 text-[#c2185b]" /><span className="sr-only">Filter vehicle</span><select value={vehicleFilter} onChange={(event) => { setVehicleFilter(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[10px] text-slate-700 outline-none"><option value="all">All vehicles</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plate_number || vehicle.id}</option>)}</select></label><label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 px-2"><Filter className="h-3.5 w-3.5 text-[#c2185b]" /><span className="sr-only">Filter status</span><select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[10px] text-slate-700 outline-none"><option value="all">All statuses</option>{statuses.map((status) => <option key={status} value={status}>{status === "in_progress" ? "In Progress" : status.charAt(0).toUpperCase() + status.slice(1)}</option>)}</select></label><label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 px-2"><span className="sr-only">Filter category</span><select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[10px] text-slate-700 outline-none"><option value="all">All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label><label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 px-2"><span className="sr-only">Filter priority</span><select value={priorityFilter} onChange={(event) => { setPriorityFilter(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[10px] text-slate-700 outline-none"><option value="all">All priorities</option>{["urgent", "high", "normal", "low"].map((priority) => <option key={priority} value={priority}>{priority.charAt(0).toUpperCase() + priority.slice(1)}</option>)}</select></label>{(search || vehicleFilter !== "all" || statusFilter !== "all" || categoryFilter !== "all" || priorityFilter !== "all") ? <button type="button" onClick={clearFilters} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50"><X className="h-3 w-3" />Clear</button> : <span className="text-[10px] font-semibold text-slate-400">{filtered.length}/{records.length}</span>}</div></section>

    {loading ? <section className="space-y-2 rounded-xl border border-pink-100 bg-white p-4">{Array.from({ length: 6 }, (_, index) => <div key={index} className="h-10 animate-pulse rounded-lg bg-pink-50" />)}</section> : <MaintenanceRecordTable records={filtered} vehiclesById={vehiclesById} page={page} pageSize={pageSize} sortKey={sortKey} sortDirection={sortDirection} onSort={toggleSort} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} onSelect={(record) => setSelectedId(String(record.id))} />}

    {!loading && records.length === 0 && !loadError && <section className="rounded-xl border border-dashed border-pink-200 bg-white px-5 py-10 text-center"><CalendarPlus className="mx-auto h-7 w-7 text-pink-300" /><h2 className="mt-2 text-sm font-black text-slate-800">No maintenance records</h2><p className="mt-1 text-[10px] text-slate-500">Schedule the first service from a real vehicle record.</p>{canCreate && <button type="button" onClick={() => openSchedule()} className="mt-3 rounded-lg bg-[#c2185b] px-3 py-2 text-[10px] font-bold text-white">Schedule first service</button>}</section>}
    </>}
  </div>

  {dialogOpen && <MaintenanceRecordDialog key={`${editing?.id || "new"}-${dialogStatus || "default"}`} record={editing} vehicles={vehicles} existingCategories={existingCategories} defaultDate={dialogDate} defaultVehicleId={dialogVehicleId} defaultStatus={dialogStatus} saving={saving} error={formError} onClose={() => { if (!saving) { setDialogOpen(false); setEditing(null); } }} onSubmit={saveRecord} />}
  {policyDialogOpen && <MaintenancePolicyDialog vehicles={vehicles} records={records} saving={policySaving} error={policyError} onClose={() => { if (!policySaving) setPolicyDialogOpen(false); }} onSave={savePolicy} />}
  {selectedRecord && <MaintenanceRecordDetails record={selectedRecord} history={records} vehiclesById={vehiclesById} canUpdate={canUpdate} onClose={() => { setSelectedId(null); setConfirm(null); }} onEdit={(record) => openEdit(record)} onRecordWork={(record) => openEdit(record, "completed")} onStart={(record) => setConfirm({ record, status: "in_progress" })} onCancel={(record) => setConfirm({ record, status: "cancelled" })} onFollowUp={(record) => { const due = record.next_due_date ? new Date(record.next_due_date) : new Date(Date.now() + 30 * 86_400_000); openSchedule(due, record.vehicle_id); }} />}
  {confirm && <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !confirming) setConfirm(null); }}><section role="dialog" aria-modal="true" aria-labelledby="maintenance-confirm-title" className="w-full max-w-md rounded-2xl border border-pink-100 bg-white p-5 shadow-2xl"><h2 id="maintenance-confirm-title" className="text-sm font-black text-slate-900">{confirm.status === "in_progress" ? "Start this service?" : "Cancel this service?"}</h2><p className="mt-2 text-xs leading-relaxed text-slate-600">{confirm.status === "in_progress" ? `Starting ${confirm.record.maintenance_type} will mark ${vehiclesById.get(String(confirm.record.vehicle_id))?.plate_number || confirm.record.vehicle_id} Under Maintenance. The system blocks this while a trip is active.` : `Cancel ${confirm.record.maintenance_type}? The maintenance history will be retained.`}</p><div className="mt-5 flex justify-end gap-2"><button type="button" disabled={confirming} onClick={() => setConfirm(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">Keep record</button><button type="button" disabled={confirming} onClick={() => void updateStatus(confirm.record, confirm.status)} className={`rounded-lg px-3 py-2 text-xs font-bold text-white ${confirm.status === "cancelled" ? "bg-rose-600" : "bg-amber-600"}`}>{confirming ? "Updating…" : confirm.status === "in_progress" ? "Start service" : "Confirm cancellation"}</button></div></section></div>}
  </main>;
}
