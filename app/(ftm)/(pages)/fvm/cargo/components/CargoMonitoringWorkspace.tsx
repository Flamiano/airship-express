"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Bike,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Search,
  ShieldCheck,
  Truck,
  UserCheck,
  X,
} from "lucide-react";
import GlobalFooter from "../../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../../components/global/GlobalNavbar";
import RoleRestricted from "../../../../components/global/RoleRestricted";
import { fetchJson } from "../../../../lib/api";
import { getCurrentRole, hasAppPermission } from "../../../../lib/roleAccess";
import type {
  FvmCargoItemState,
  FvmCargoManifestItem,
  FvmFleetOverviewSummary,
  FvmFleetOverviewVehicle,
} from "../../../../lib/fvmCargoMonitoring";
import FvmSubnavBar from "../../components/FvmSubnavBar";
import VehicleCargoVisualizer from "./VehicleCargoVisualizer";

type ApiResponse = {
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

const STATE_BADGE: Record<FvmCargoItemState, string> = {
  loaded: "border-pink-200 bg-pink-50 text-[#c2185b]",
  pending: "border-slate-200 bg-slate-100 text-slate-600",
  delivered: "border-emerald-200 bg-emerald-50 text-emerald-700",
  returned: "border-rose-200 bg-rose-50 text-rose-700",
  failed: "border-red-200 bg-red-50 text-red-700",
};

const STATE_LABEL: Record<FvmCargoItemState, string> = {
  loaded: "In Vehicle",
  pending: "Pending Load",
  delivered: "Delivered",
  returned: "Returned",
  failed: "Issue / Failed",
};

function formatDateTime(value: string | null) {
  if (!value) return "Not recorded";
  const d = new Date(value);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("en-PH", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "Not recorded";
}

export default function CargoMonitoringWorkspace() {
  const searchParams = useSearchParams();
  const initialVehicleId = searchParams?.get("vehicleId") || "";

  const [role, setRole] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<FvmFleetOverviewVehicle[]>([]);
  const [summary, setSummary] = useState<FvmFleetOverviewSummary>(EMPTY_SUMMARY);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(initialVehicleId);
  const [vehicleQuery, setVehicleQuery] = useState("");
  const [vehicleFilter, setVehicleFilter] = useState<"all" | "with_cargo" | "motorcycle" | "bulk">("all");

  const [rightTab, setRightTab] = useState<"manifest" | "stops" | "timeline">("manifest");
  const [manifestQuery, setManifestQuery] = useState("");
  const [manifestStateFilter, setManifestStateFilter] = useState<"all" | FvmCargoItemState | "fragile">("all");
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [drawerItem, setDrawerItem] = useState<FvmCargoManifestItem | null>(null);
  const [updatingItemId, setUpdatingItemId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setRole(getCurrentRole()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const canUpdate = hasAppPermission(role, "fvm", "update") || hasAppPermission(role, "vrds", "update");

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const data = (await fetchJson("/api/fvm/cargo-monitoring", { cache: "no-store" })) as ApiResponse;
      const list = Array.isArray(data.vehicles) ? data.vehicles : [];
      setVehicles(list);
      setSummary(data.summary || EMPTY_SUMMARY);
      setWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setSyncedAt(data.synced_at || new Date().toISOString());
      setSelectedVehicleId((current) => {
        if (current && list.some((v) => v.id === current)) return current;
        if (initialVehicleId && list.some((v) => v.id === initialVehicleId)) return initialVehicleId;
        const firstWithCargo = list.find((v) => v.cargo.hasActiveCargo);
        return firstWithCargo?.id || list[0]?.id || "";
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load recorded vehicle cargo data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [initialVehicleId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadData(false), 0);
    const interval = window.setInterval(() => void loadData(true), 20_000);
    const source = new EventSource("/api/events/assignments");
    let refreshTimer = 0;
    const refreshSoon = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadData(true), 500);
    };
    source.addEventListener("assignment", refreshSoon);
    source.addEventListener("tracking", refreshSoon);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      source.close();
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [loadData]);

  const filteredVehicles = useMemo(() => {
    const needle = vehicleQuery.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (vehicleFilter === "with_cargo" && !v.cargo.hasActiveCargo) return false;
      if (vehicleFilter === "motorcycle" && v.workflowMode !== "motorcycle_last_mile") return false;
      if (vehicleFilter === "bulk" && v.workflowMode !== "truck_bulk_transport") return false;
      if (!needle) return true;
      const hay = [
        v.plateNumber,
        v.vehicleType,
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
  }, [vehicles, vehicleQuery, vehicleFilter]);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || filteredVehicles[0] || null,
    [vehicles, selectedVehicleId, filteredVehicles]
  );

  const cargo = selectedVehicle?.cargo || null;

  const filteredManifest = useMemo(() => {
    if (!cargo) return [];
    const needle = manifestQuery.trim().toLowerCase();
    return cargo.items.filter((item) => {
      if (manifestStateFilter === "fragile" && !item.isFragileOrSpecial) return false;
      if (manifestStateFilter !== "all" && manifestStateFilter !== "fragile" && item.state !== manifestStateFilter) {
        return false;
      }
      if (!needle) return true;
      const hay = [
        item.displayRef,
        item.title,
        item.description,
        item.category,
        item.recipientOrDepartment,
        item.deliveryLocation,
        item.handlingNotes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [cargo, manifestQuery, manifestStateFilter]);

  async function updateSupplyItemStatus(itemId: string, nextStatus: string) {
    if (!cargo?.tripId) return;
    setUpdatingItemId(itemId);
    setError("");
    try {
      await fetchJson(`/api/trips/${encodeURIComponent(cargo.tripId)}/cargo`, {
        method: "PATCH",
        body: JSON.stringify({ item_id: itemId, status: nextStatus }),
      });
      await loadData(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update supply item status.");
    } finally {
      setUpdatingItemId(null);
    }
  }

  return (
    <RoleRestricted permission={{ module: "fvm", action: "view" }} hideWhenRestricted>
      <div className="fvm-page-shell flex min-h-screen flex-col bg-[#fffafd] text-slate-800">
        <GlobalNavbar />
        <main className="mx-auto flex w-full max-w-[1720px] flex-1 flex-col gap-3 px-3 py-3.5 sm:px-5 lg:px-6">
          {/* Compact Top Header + Subnav */}
          <div className="flex flex-col gap-2.5">
            <header className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-pink-100 bg-white px-4 py-3 shadow-[0_6px_20px_rgba(236,72,153,0.05)]">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-pink-50 text-[#c2185b]">
                  <Boxes className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-black tracking-tight text-slate-900">Vehicle Cargo Monitoring</h1>
                    <span className="rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#c2185b]">
                      Recorded Cargo Load
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Inspect vehicle cargo manifests, loading/unloading updates, and delivery progress from Supabase records.
                    {syncedAt ? ` · Synced ${formatDateTime(syncedAt)}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  disabled={refreshing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 transition hover:bg-pink-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <Link
                  href="/vrds/missions"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#c2185b] px-3 text-[11px] font-bold text-white transition hover:bg-[#a9134d]"
                >
                  Active Trips
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </header>

            <FvmSubnavBar />
          </div>

          {/* Compact 6-KPI Strip */}
          <section aria-label="Fleet cargo summary" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {[
              { label: "Active Cargo Vehicles", value: summary.withActiveCargo, note: `of ${summary.total} fleet units`, tone: "text-[#c2185b]" },
              { label: "Assigned", value: summary.totalAssignedItems, note: "Parcels & supply lines", tone: "text-slate-900" },
              { label: "In Vehicle", value: summary.totalInVehicleItems, note: "Loaded / remaining onboard", tone: "text-[#c2185b]" },
              { label: "Delivered", value: summary.totalDeliveredItems, note: "Verified completions", tone: "text-emerald-700" },
              { label: "Failed", value: summary.totalFailedItems, note: "Delivery issues / missing", tone: "text-red-700" },
              { label: "Returned", value: summary.totalReturnedItems, note: "Returning or returned", tone: "text-rose-700" },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-pink-100 bg-white px-3 py-2 shadow-[0_4px_12px_rgba(15,23,42,0.03)]"
              >
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{kpi.label}</p>
                <p className={`mt-0.5 text-xl font-black tabular-nums ${kpi.tone}`}>{loading ? "—" : kpi.value}</p>
                <p className="truncate text-[9px] text-slate-400">{kpi.note}</p>
              </div>
            ))}
          </section>

          {(error || warnings.length > 0) && (
            <div
              role={error ? "alert" : "status"}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error || warnings.join(" · ")}</span>
            </div>
          )}

          {loading ? (
            <div className="grid gap-3 lg:grid-cols-[270px_minmax(0,1.15fr)_minmax(0,1fr)]">
              <div className="h-[460px] animate-pulse rounded-2xl border border-pink-100 bg-white" />
              <div className="h-[460px] animate-pulse rounded-2xl border border-pink-100 bg-white" />
              <div className="h-[460px] animate-pulse rounded-2xl border border-pink-100 bg-white" />
            </div>
          ) : (
            <section className="grid grid-cols-1 gap-3 lg:grid-cols-[270px_minmax(0,1.15fr)_minmax(0,1fr)]">
              {/* LEFT PANE: Compact Vehicle Selector */}
              <aside className="flex flex-col overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.03)] lg:max-h-[calc(100vh-220px)]">
                <div className="space-y-2 border-b border-pink-100 p-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                      Vehicles ({filteredVehicles.length})
                    </h2>
                    <span className="text-[9px] font-bold text-slate-400">Select to inspect</span>
                  </div>
                  <label className="relative block">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={vehicleQuery}
                      onChange={(e) => setVehicleQuery(e.target.value)}
                      placeholder="Plate, driver, barangay…"
                      className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b] focus:ring-2 focus:ring-pink-100"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { id: "all", label: "All" },
                      { id: "with_cargo", label: "With Cargo" },
                      { id: "motorcycle", label: "Moto" },
                      { id: "bulk", label: "Bulk" },
                    ].map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setVehicleFilter(pill.id as typeof vehicleFilter)}
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                          vehicleFilter === pill.id
                            ? "border-[#c2185b] bg-[#c2185b] text-white"
                            : "border-pink-100 bg-pink-50/40 text-slate-600 hover:bg-pink-50"
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 divide-y divide-pink-50 overflow-y-auto p-1.5">
                  {filteredVehicles.length === 0 ? (
                    <p className="px-3 py-8 text-center text-[11px] text-slate-500">No vehicles match your filter.</p>
                  ) : (
                    filteredVehicles.map((v) => {
                      const active = selectedVehicle?.id === v.id;
                      const isMoto = v.workflowMode === "motorcycle_last_mile";
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            setSelectedVehicleId(v.id);
                            setSelectedItemId(null);
                            setDrawerItem(null);
                          }}
                          className={`mb-1 flex w-full flex-col gap-1 rounded-xl border p-2.5 text-left transition ${
                            active
                              ? "border-[#c2185b] bg-pink-50/70 shadow-xs"
                              : "border-transparent hover:border-pink-100 hover:bg-pink-50/30"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-black text-slate-900">
                              {isMoto ? (
                                <Bike className="h-3.5 w-3.5 text-[#c2185b]" />
                              ) : (
                                <Truck className="h-3.5 w-3.5 text-slate-600" />
                              )}
                              {v.plateNumber}
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                                v.cargo.hasActiveCargo
                                  ? "bg-[#c2185b] text-white"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {v.cargo.hasActiveCargo ? `${v.cargo.remainingInVehicleCount} in bay` : "Empty"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                            <span className="truncate">{v.driverName || "Unassigned driver"}</span>
                            <span className="shrink-0 font-semibold">{v.vehicleType}</span>
                          </div>
                          {v.designatedBarangays.length > 0 && (
                            <p className="truncate text-[9px] font-semibold text-[#c2185b]">
                              Area: {v.designatedBarangays.join(", ")}
                            </p>
                          )}
                          {v.cargo.totalAssignedCount > 0 && (
                            <div className="flex items-center gap-2 text-[9px] font-bold text-slate-500">
                              <span className="text-emerald-700">{v.cargo.deliveredCount} deliv.</span>
                              <span>·</span>
                              <span>{v.cargo.totalAssignedCount} total</span>
                              {v.cargo.utilizationPct != null && (
                                <span className="ml-auto text-[#c2185b]">{v.cargo.utilizationPct}%</span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* CENTER PANE: Interactive Recorded Cargo Visualization + Details */}
              <div className="flex flex-col gap-3">
                {selectedVehicle && cargo ? (
                  <>
                    <VehicleCargoVisualizer
                      plateNumber={selectedVehicle.plateNumber}
                      vehicleType={selectedVehicle.vehicleType}
                      visualKind={selectedVehicle.visualKind}
                      cargo={cargo}
                      selectedItemId={selectedItemId}
                      onSelectItem={(item) => {
                        setSelectedItemId(item.id);
                        setDrawerItem(item);
                      }}
                    />

                    {/* Compact Vehicle / Driver / Trip Card */}
                    <section className="rounded-2xl border border-pink-100 bg-white p-3.5 shadow-[0_6px_20px_rgba(15,23,42,0.03)]">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#c2185b]">
                            {selectedVehicle.workflowLabel}
                          </span>
                          {selectedVehicle.isPermanentDesignated && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700">
                              <UserCheck className="h-2.5 w-2.5" />
                              Fixed Vehicle Link
                            </span>
                          )}
                        </div>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {selectedVehicle.operationalStatus}
                        </span>
                      </div>

                      <dl className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-lg bg-[#fffafd] p-2">
                          <dt className="text-[9px] font-bold uppercase text-slate-400">Assigned Driver</dt>
                          <dd className="mt-0.5 truncate font-bold text-slate-900">
                            {selectedVehicle.driverName || "Unassigned"}
                          </dd>
                          {selectedVehicle.driverPhone && (
                            <dd className="text-[9px] text-slate-500">{selectedVehicle.driverPhone}</dd>
                          )}
                        </div>
                        <div className="rounded-lg bg-[#fffafd] p-2">
                          <dt className="text-[9px] font-bold uppercase text-slate-400">Active Trip Reference</dt>
                          <dd className="mt-0.5 truncate font-mono font-bold text-[#c2185b]">
                            {cargo.tripId || "No active trip"}
                          </dd>
                          <dd className="truncate text-[9px] text-slate-500">
                            {cargo.tripDisplayStatus || "Idle / ready"}
                          </dd>
                        </div>
                        <div className="col-span-2 rounded-lg bg-[#fffafd] p-2">
                          <dt className="flex items-center gap-1 text-[9px] font-bold uppercase text-slate-400">
                            <MapPin className="h-2.5 w-2.5" />
                            Pickup → Delivery Destination
                          </dt>
                          <dd className="mt-0.5 text-[11px] font-semibold text-slate-800">
                            {cargo.pickupLocation || "Not recorded"} → {cargo.deliveryDestination || "Not recorded"}
                          </dd>
                        </div>
                        {selectedVehicle.designatedBarangays.length > 0 && (
                          <div className="col-span-2 rounded-lg border border-pink-100 bg-pink-50/40 px-2.5 py-1.5">
                            <dt className="text-[9px] font-bold uppercase text-[#c2185b]">
                              Designated Barangay Coverage (Max 2/day)
                            </dt>
                            <dd className="mt-0.5 text-[11px] font-bold text-slate-800">
                              {selectedVehicle.designatedBarangays.join(" · ")}
                            </dd>
                          </div>
                        )}
                      </dl>

                      {/* Driver App Verification Pills */}
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-pink-50 pt-2.5 text-[9px] font-bold">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                            cargo.pickupConfirmed
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-50 text-slate-500"
                          }`}
                        >
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Pickup {cargo.pickupConfirmed ? "Confirmed" : "Pending"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700">
                          <ScanBarcode className="h-2.5 w-2.5 text-[#c2185b]" />
                          {cargo.scannedBarcodesCount} Scanned
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                            cargo.vehicleInspection
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-50 text-slate-500"
                          }`}
                        >
                          <ClipboardCheck className="h-2.5 w-2.5" />
                          Inspection {cargo.vehicleInspection ? "Recorded" : "Pending"}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                            cargo.podRecorded || cargo.cargoAcknowledgment
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-slate-50 text-slate-500"
                          }`}
                        >
                          <ShieldCheck className="h-2.5 w-2.5" />
                          {cargo.cargoAcknowledgment ? "Cargo Ack. Recorded" : cargo.podRecorded ? "POD Recorded" : "POD Pending"}
                        </span>
                      </div>

                      {/* Quick cross-links */}
                      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] font-bold">
                        <Link href="/fvm/inventory" className="rounded-lg border border-pink-100 bg-white px-2 py-1 text-slate-600 hover:border-pink-300 hover:text-[#c2185b]">
                          Vehicle Record
                        </Link>
                        <Link href="/vrds/branches" className="rounded-lg border border-pink-100 bg-white px-2 py-1 text-slate-600 hover:border-pink-300 hover:text-[#c2185b]">
                          Branches &amp; Locations
                        </Link>
                        <Link href="/driver/performance" className="rounded-lg border border-pink-100 bg-white px-2 py-1 text-slate-600 hover:border-pink-300 hover:text-[#c2185b]">
                          Driver Performance
                        </Link>
                      </div>
                    </section>
                  </>
                ) : (
                  <div className="grid h-80 place-items-center rounded-2xl border border-dashed border-pink-200 bg-white p-6 text-center text-xs text-slate-500">
                    Select a vehicle from the left panel to inspect its recorded cargo load.
                  </div>
                )}
              </div>

              {/* RIGHT PANE: Tabbed Manifest / Stops / Timeline */}
              <section className="flex flex-col overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.03)] lg:max-h-[calc(100vh-220px)]">
                <div className="flex items-center gap-1 border-b border-pink-100 bg-[#fffafd] p-2">
                  {[
                    { id: "manifest", label: `Manifest (${cargo?.totalAssignedCount ?? 0})` },
                    { id: "stops", label: `Stops (${cargo?.completedStops ?? 0}/${cargo?.totalStops ?? 0})` },
                    { id: "timeline", label: `Timeline (${cargo?.timeline.length ?? 0})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRightTab(tab.id as typeof rightTab)}
                      className={`flex-1 rounded-lg px-2 py-1.5 text-[10px] font-bold transition whitespace-nowrap ${
                        rightTab === tab.id
                          ? "bg-[#c2185b] text-white shadow-xs"
                          : "text-slate-600 hover:bg-pink-50 hover:text-[#c2185b]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {rightTab === "manifest" && (
                  <div className="flex min-h-0 flex-1 flex-col">
                    <div className="space-y-2 border-b border-pink-50 p-2.5">
                      <label className="relative block">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          value={manifestQuery}
                          onChange={(e) => setManifestQuery(e.target.value)}
                          placeholder="Search tracking #, item, recipient…"
                          className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b]"
                        />
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {[
                          { id: "all", label: "All" },
                          { id: "loaded", label: "In Vehicle" },
                          { id: "pending", label: "Pending" },
                          { id: "delivered", label: "Delivered" },
                          { id: "failed", label: "Failed" },
                          { id: "returned", label: "Returned" },
                          { id: "fragile", label: "Fragile" },
                        ].map((chip) => (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setManifestStateFilter(chip.id as typeof manifestStateFilter)}
                            className={`rounded-full border px-2 py-0.5 text-[9px] font-bold transition ${
                              manifestStateFilter === chip.id
                                ? "border-[#c2185b] bg-pink-50 text-[#c2185b]"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-pink-50/40"
                            }`}
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex-1 divide-y divide-pink-50 overflow-y-auto p-2">
                      {!cargo || filteredManifest.length === 0 ? (
                        <div className="px-4 py-10 text-center text-[11px] text-slate-500">
                          <Package className="mx-auto mb-2 h-6 w-6 text-pink-200" />
                          {cargo?.items.length
                            ? "No cargo items match these filters."
                            : "No parcel or supply manifest items linked to this vehicle's active trip."}
                        </div>
                      ) : (
                        filteredManifest.map((item) => {
                          const selected = selectedItemId === item.id;
                          return (
                            <article
                              key={item.id}
                              onClick={() => {
                                setSelectedItemId(item.id);
                                setDrawerItem(item);
                              }}
                              className={`cursor-pointer rounded-xl border p-2.5 transition ${
                                selected
                                  ? "border-[#c2185b] bg-pink-50/60"
                                  : "border-transparent hover:border-pink-100 hover:bg-pink-50/30"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="font-mono text-[10px] font-black text-[#c2185b]">
                                      {item.displayRef}
                                    </span>
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8px] font-bold uppercase text-slate-500">
                                      {item.kind === "supply" ? "Supply" : "Parcel"}
                                    </span>
                                    {item.isFragileOrSpecial && (
                                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[8px] font-bold uppercase text-amber-800">
                                        Fragile
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 truncate text-[11px] font-bold text-slate-800">{item.title}</p>
                                  <p className="truncate text-[10px] text-slate-500">
                                    {item.recipientOrDepartment || "Recipient not recorded"}
                                    {item.weightKg != null ? ` · ${item.weightKg} kg` : ""}
                                    {item.dimensions ? ` · ${item.dimensions}` : ""}
                                  </p>
                                </div>
                                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold ${STATE_BADGE[item.state]}`}>
                                  {STATE_LABEL[item.state]}
                                </span>
                              </div>
                              {item.deliveryLocation && (
                                <p className="mt-1 truncate text-[9px] text-slate-500">
                                  To: {item.deliveryLocation}
                                </p>
                              )}
                              {item.kind === "supply" && canUpdate && cargo.tripId && (
                                <div className="mt-1.5 flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                  <select
                                    aria-label={`Update status for ${item.title}`}
                                    disabled={updatingItemId === item.id}
                                    value={["pending", "loaded", "in_transit", "delivered", "issue"].includes(item.status.replace(/\s+/g, "_")) ? item.status.replace(/\s+/g, "_") : "pending"}
                                    onChange={(e) => void updateSupplyItemStatus(item.id, e.target.value)}
                                    className="rounded-md border border-pink-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-slate-700"
                                  >
                                    <option value="pending">Pending</option>
                                    <option value="loaded">Loaded</option>
                                    <option value="in_transit">In transit</option>
                                    <option value="delivered">Delivered</option>
                                    <option value="issue">Issue</option>
                                  </select>
                                </div>
                              )}
                            </article>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {rightTab === "stops" && (
                  <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                    {cargo && cargo.totalStops > 0 && (
                      <div className="rounded-xl border border-pink-100 bg-[#fffafd] p-2.5">
                        <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-700">
                          <span>Delivery Progress</span>
                          <span>
                            {cargo.completedStops} / {cargo.totalStops} stops
                            {cargo.deliveryProgressPct != null ? ` (${cargo.deliveryProgressPct}%)` : ""}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-pink-100">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all"
                            style={{ width: `${cargo.deliveryProgressPct ?? 0}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {!cargo || cargo.stops.length === 0 ? (
                      <p className="py-10 text-center text-[11px] text-slate-500">
                        No route stops recorded for this vehicle.
                      </p>
                    ) : (
                      cargo.stops.map((stop) => (
                        <div
                          key={`${stop.sequence}-${stop.name}`}
                          className={`rounded-xl border p-2.5 ${
                            stop.isCurrent
                              ? "border-[#c2185b] bg-pink-50/60"
                              : stop.isReturned
                                ? "border-rose-200 bg-rose-50/40"
                                : "border-pink-100 bg-white"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-black text-slate-900">
                                #{stop.sequence} · {stop.name}
                              </p>
                              {stop.address && <p className="mt-0.5 truncate text-[9px] text-slate-500">{stop.address}</p>}
                            </div>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold capitalize text-slate-700">
                              {stop.displayStatus}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-[9px] text-slate-500">
                            <span className="uppercase">{stop.stopType.replace(/_/g, " ")}</span>
                            <span>·</span>
                            <span>{stop.parcelCount} linked item{stop.parcelCount === 1 ? "" : "s"}</span>
                            {stop.completedAt && (
                              <>
                                <span>·</span>
                                <span>{formatDateTime(stop.completedAt)}</span>
                              </>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {rightTab === "timeline" && (
                  <div className="flex-1 space-y-2 overflow-y-auto p-3">
                    {!cargo || cargo.timeline.length === 0 ? (
                      <p className="py-10 text-center text-[11px] text-slate-500">
                        No transportation or cargo events recorded yet.
                      </p>
                    ) : (
                      cargo.timeline.map((ev) => (
                        <div key={ev.id} className="flex gap-2.5 rounded-lg border border-pink-50 bg-[#fffafd] p-2">
                          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pink-50 text-[#c2185b]">
                            {ev.source === "pod" ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            ) : ev.source === "supply" ? (
                              <Package className="h-3.5 w-3.5" />
                            ) : (
                              <Clock3 className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <p className="text-[10px] font-black text-slate-800">{ev.status}</p>
                              <span className="text-[9px] text-slate-400">{formatDateTime(ev.createdAt)}</span>
                            </div>
                            <p className="mt-0.5 text-[10px] text-slate-600">{ev.message}</p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            </section>
          )}
        </main>
        <GlobalFooter />

        {/* Selected Cargo Item Slide-over Drawer */}
        {drawerItem && (
          <div
            className="fixed inset-0 z-[1350] flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setDrawerItem(null);
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="cargo-item-drawer-title"
              className="flex h-full w-full max-w-md flex-col overflow-hidden border-l border-pink-100 bg-[#fffafd] shadow-2xl"
            >
              <header className="flex items-start justify-between gap-3 border-b border-pink-100 bg-white px-4 py-3.5">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-black uppercase tracking-wider text-[#c2185b]">
                    {drawerItem.displayRef} · {drawerItem.kind === "supply" ? "Company Supply" : "Business Parcel"}
                  </p>
                  <h2 id="cargo-item-drawer-title" className="mt-0.5 truncate text-base font-black text-slate-900">
                    {drawerItem.title}
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close cargo item details"
                  onClick={() => setDrawerItem(null)}
                  className="rounded-lg border border-pink-100 p-1.5 text-slate-500 hover:bg-pink-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${STATE_BADGE[drawerItem.state]}`}>
                    {STATE_LABEL[drawerItem.state]}
                  </span>
                  {drawerItem.scanned && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <ScanBarcode className="h-3 w-3" /> Verified Scan
                    </span>
                  )}
                  {drawerItem.isFragileOrSpecial && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      <AlertTriangle className="h-3 w-3" /> Special Handling
                    </span>
                  )}
                </div>

                <dl className="grid grid-cols-2 gap-2 rounded-xl border border-pink-100 bg-white p-3 text-[11px]">
                  <div>
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Quantity</dt>
                    <dd className="mt-0.5 font-bold text-slate-800">{drawerItem.quantity} {drawerItem.unit}</dd>
                  </div>
                  <div>
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Weight</dt>
                    <dd className="mt-0.5 font-bold text-slate-800">
                      {drawerItem.weightKg != null ? `${drawerItem.weightKg} kg` : "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Dimensions</dt>
                    <dd className="mt-0.5 font-bold text-slate-800">{drawerItem.dimensions || "Not recorded"}</dd>
                  </div>
                  <div>
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Category</dt>
                    <dd className="mt-0.5 font-bold text-slate-800">{drawerItem.category || "Not recorded"}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Recipient / Department</dt>
                    <dd className="mt-0.5 font-semibold text-slate-800">{drawerItem.recipientOrDepartment || "Not recorded"}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Pickup Location</dt>
                    <dd className="mt-0.5 text-slate-700">{drawerItem.pickupLocation || "Not recorded"}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Delivery Destination</dt>
                    <dd className="mt-0.5 text-slate-700">{drawerItem.deliveryLocation || "Not recorded"}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[9px] font-bold uppercase text-slate-400">Last Updated</dt>
                    <dd className="mt-0.5 text-slate-700">{formatDateTime(drawerItem.updatedAt)}</dd>
                  </div>
                </dl>

                {(drawerItem.handlingNotes || drawerItem.description) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-[11px] text-amber-900">
                    <p className="text-[9px] font-black uppercase tracking-wider text-amber-800">Handling &amp; Notes</p>
                    <p className="mt-1">{drawerItem.handlingNotes || drawerItem.description}</p>
                  </div>
                )}

                {drawerItem.events.length > 0 && (
                  <div className="rounded-xl border border-pink-100 bg-white p-3">
                    <p className="mb-2 flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-slate-500">
                      <RotateCcw className="h-3 w-3 text-[#c2185b]" />
                      Item Status History
                    </p>
                    <div className="space-y-1.5 text-[10px]">
                      {drawerItem.events.map((ev, idx) => (
                        <div key={`${ev.createdAt}-${idx}`} className="flex items-start justify-between gap-2 border-b border-pink-50 pb-1 last:border-0">
                          <div>
                            <p className="font-bold capitalize text-slate-800">{ev.status}</p>
                            {ev.remarks && <p className="text-slate-500">{ev.remarks}</p>}
                          </div>
                          <span className="shrink-0 text-[9px] text-slate-400">{formatDateTime(ev.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </RoleRestricted>
  );
}
