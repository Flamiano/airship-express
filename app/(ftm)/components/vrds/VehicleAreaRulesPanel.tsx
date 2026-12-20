"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bike,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MapPin,
  Package,
  RefreshCw,
  Route,
  ShieldCheck,
  Sparkles,
  Truck,
} from "lucide-react";
import { fetchJson } from "../../lib/api";
import {
  DEFAULT_VEHICLE_INCENTIVE_POLICY,
  VEHICLE_CATEGORY_ORDER,
  classifyVehicleCategory,
  type VehicleCategoryKey,
  type VehicleIncentivePolicyConfig,
} from "../../lib/driverIncentives";
import { extractBarangayArea, type PlannedBatch } from "../../lib/motorcycleOperations";
import type { DriverDesignatedZone } from "../../lib/autoParcelAssignment";
import {
  DEFAULT_MOTORCYCLE_DAILY_TARGET,
  DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT,
  DEFAULT_MOTORCYCLE_VERY_HIGH_MAX,
  MOTORCYCLE_WORKLOAD_TIER_LIST,
} from "../../lib/transportationWorkflows";
import type { IncomingTransportRequest } from "../../lib/incomingTransportTypes";
import { getCurrentRole } from "../../lib/roleAccess";

type RulesTab = "vehicle_rules" | "barangay_rules";

type BarangayClusterView = {
  areaKey: string;
  barangay: string;
  city: string;
  label: string;
  parcelCount: number;
  totalWeightKg: number;
  densityScore: number;
  estimatedMinutesSingleBatch: number;
};

type RecommendedAssignment = {
  driverId: string;
  driverName: string;
  assignedAreas: Array<{ areaKey: string; label: string; barangay: string; city: string }>;
  plannedBatches: PlannedBatch[];
  totalAssignedParcels: number;
  totalAssignedWeightKg: number;
};

type ApiSnapshot = {
  date: string;
  policy: VehicleIncentivePolicyConfig;
  migrationPending?: { motorcycleAssignments?: boolean; payoutsAndCredits?: boolean };
  barangayClusters: BarangayClusterView[];
  oversizedParcels: Array<{ id: string; tracking_number: string; city: string | null; weightKg: number; reasons: string[] }>;
  motorcycleVehicles: Array<{ id: string; plate_number: string; vehicle_type: string; capacity_kg: number; availability: string; driver: string | null }>;
  recommendedMotorcycleAssignments: RecommendedAssignment[];
  largerVehicleOverflow: { parcelIds: string[]; parcelCount: number; totalWeightKg: number };
  summary: { roadMatrixSource?: string };
};

type DriverRow = {
  id: string;
  full_name?: string | null;
  email?: string | null;
  is_active?: boolean | null;
  designated_vehicle_id?: string | null;
  designated_vehicle?: {
    id: string;
    plate_number: string;
    vehicle_type: string;
    vehicle_category: string;
    capacity_kg: number | null;
  } | null;
};

type VehicleRow = {
  id: string;
  plate_number?: string | null;
  vehicle_type?: string | null;
  capacity_kg?: number | null;
  availability?: string | null;
  status?: string | null;
  designated_driver_id?: string | null;
  designated_driver_name?: string | null;
};

function categoryIcon(cat: VehicleCategoryKey) {
  if (cat === "motorcycle") return <Bike className="h-3.5 w-3.5 text-rose-700" />;
  if (cat === "car") return <Car className="h-3.5 w-3.5 text-sky-700" />;
  return <Truck className="h-3.5 w-3.5 text-indigo-700" />;
}

export default function VehicleAreaRulesPanel({
  context,
  supplyRequests = [],
  onAssigned,
}: {
  context: "parcel" | "supply";
  supplyRequests?: IncomingTransportRequest[];
  onAssigned?: () => void;
}) {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    setRole(getCurrentRole());
  }, []);
  const isAdmin = role === "admin";
  const canManage = role === "admin" || role === "dispatcher" || role === "fleet_manager";

  const [activeTab, setActiveTab] = useState<RulesTab>("vehicle_rules");
  const [targetsExpanded, setTargetsExpanded] = useState(true);
  const [designatedExpanded, setDesignatedExpanded] = useState(true);
  const [manualAssignExpanded, setManualAssignExpanded] = useState(false);
  const [batchPlansExpanded, setBatchPlansExpanded] = useState(true);
  const [editingZoneDriverId, setEditingZoneDriverId] = useState<string | null>(null);

  const [data, setData] = useState<ApiSnapshot | null>(null);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [togglingAutoAssign, setTogglingAutoAssign] = useState(false);
  const [designatedBusyId, setDesignatedBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [selectedAreaKeys, setSelectedAreaKeys] = useState<string[]>([]);

  // Predefined persistent motorcycle driver designated zones (1–2 nearby barangays)
  const [availableZones, setAvailableZones] = useState<DriverDesignatedZone[]>([]);
  const [zoneDrafts, setZoneDrafts] = useState<Record<string, DriverDesignatedZone[]>>({});
  const [zoneSearchByDriver, setZoneSearchByDriver] = useState<Record<string, string>>({});
  const [savingZoneDriverId, setSavingZoneDriverId] = useState<string | null>(null);
  const [autoAssignEnabled, setAutoAssignEnabled] = useState(false);
  const [dailyTargetInput, setDailyTargetInput] = useState(String(DEFAULT_MOTORCYCLE_DAILY_TARGET));
  const [suggestedLimitInput, setSuggestedLimitInput] = useState(String(DEFAULT_MOTORCYCLE_SUGGESTED_LIMIT));
  const [veryHighCapInput, setVeryHighCapInput] = useState(String(DEFAULT_MOTORCYCLE_VERY_HIGH_MAX));
  const [autoReplenishEnabled, setAutoReplenishEnabled] = useState(true);
  const [savingTargets, setSavingTargets] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [snapRes, driversRes, vehiclesRes, autoSnapRes] = await Promise.all([
        fetchJson("/api/vrds/driver-incentives", { cache: "no-store" }) as Promise<ApiSnapshot>,
        fetchJson("/api/drivers", { cache: "no-store" }).catch(() => []),
        fetchJson("/api/vehicles?include_assignments=true", { cache: "no-store" }).catch(() => []),
        fetchJson("/api/vrds/auto-parcel-assignment", { cache: "no-store" }).catch(() => null) as Promise<{
          enabled?: boolean;
          availableZones?: DriverDesignatedZone[];
          settings?: {
            driverDesignatedZones?: Record<string, DriverDesignatedZone[]>;
            dailyParcelTarget?: number;
            suggestedDailyParcelLimit?: number;
            maxVeryHighDailyParcels?: number;
            allowAutomaticReplenishment?: boolean;
          };
        } | null>,
      ]);
      setData(snapRes);
      setDrivers(Array.isArray(driversRes) ? (driversRes as DriverRow[]) : []);
      setVehicles(Array.isArray(vehiclesRes) ? (vehiclesRes as VehicleRow[]) : []);
      if (autoSnapRes) {
        setAutoAssignEnabled(Boolean(autoSnapRes.enabled));
        setAvailableZones(Array.isArray(autoSnapRes.availableZones) ? autoSnapRes.availableZones : []);
        setZoneDrafts(autoSnapRes.settings?.driverDesignatedZones || {});
        if (autoSnapRes.settings?.dailyParcelTarget != null) {
          setDailyTargetInput(String(autoSnapRes.settings.dailyParcelTarget));
        }
        if (autoSnapRes.settings?.suggestedDailyParcelLimit != null) {
          setSuggestedLimitInput(String(autoSnapRes.settings.suggestedDailyParcelLimit));
        }
        if (autoSnapRes.settings?.maxVeryHighDailyParcels != null) {
          setVeryHighCapInput(String(autoSnapRes.settings.maxVeryHighDailyParcels));
        }
        if (autoSnapRes.settings?.allowAutomaticReplenishment !== undefined) {
          setAutoReplenishEnabled(Boolean(autoSnapRes.settings.allowAutomaticReplenishment));
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load vehicle & barangay rules.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const policy = data?.policy || DEFAULT_VEHICLE_INCENTIVE_POLICY;
  const mcRule = policy.categories.motorcycle;
  const mcMaxAreas = mcRule.maxAreasPerDriverPerDay ?? 2;

  const motorcycleVehicles = useMemo(
    () => vehicles.filter((v) => classifyVehicleCategory(v.vehicle_type) === "motorcycle"),
    [vehicles]
  );

  // Auto-populate driver's designated motorcycle when driver is chosen
  const handleSelectDriver = (nextDriverId: string) => {
    setSelectedDriverId(nextDriverId);
    setError("");
    if (!nextDriverId) {
      setSelectedVehicleId("");
      return;
    }
    const driver = drivers.find((d) => d.id === nextDriverId);
    if (driver?.designated_vehicle_id) {
      setSelectedVehicleId(driver.designated_vehicle_id);
    } else {
      setSelectedVehicleId("");
    }
  };

  const selectedDriver = useMemo(
    () => drivers.find((d) => d.id === selectedDriverId) || null,
    [drivers, selectedDriverId]
  );
  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || null,
    [selectedVehicleId, vehicles]
  );
  const selectedVehicleCategory = selectedVehicle ? classifyVehicleCategory(selectedVehicle.vehicle_type) : null;
  const isNonMotorcycleDesignated = Boolean(selectedVehicle && selectedVehicleCategory !== "motorcycle");

  // Supply Operations barangay clustering from approved/ready department delivery requests
  const supplyAreaGroups = useMemo(() => {
    if (context !== "supply") return { motorcycleGroups: [], largerVehicleRequests: [] as IncomingTransportRequest[] };
    const readyReqs = supplyRequests.filter((r) => !r.trip_id && (r.status === "approved" || r.status === "scheduled"));
    const byArea = new Map<string, { areaKey: string; label: string; requests: IncomingTransportRequest[]; totalWeightKg: number; totalItems: number }>();
    const largerVehicleRequests: IncomingTransportRequest[] = [];

    for (const req of readyReqs) {
      const weight = Number(req.estimated_total_weight_kg ?? 0);
      if (weight > mcRule.maxBatchWeightKg) {
        largerVehicleRequests.push(req);
        continue;
      }
      const parsed = extractBarangayArea(
        `${req.destination_branch || ""} ${req.delivery_complete_address || ""}`.trim()
      );
      const existing = byArea.get(parsed.areaKey) || {
        areaKey: parsed.areaKey,
        label: parsed.label || parsed.barangay,
        requests: [],
        totalWeightKg: 0,
        totalItems: 0,
      };
      existing.requests.push(req);
      existing.totalWeightKg = Number((existing.totalWeightKg + weight).toFixed(2));
      existing.totalItems += req.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
      byArea.set(parsed.areaKey, existing);
    }

    return {
      motorcycleGroups: Array.from(byArea.values()).sort((a, b) => b.requests.length - a.requests.length),
      largerVehicleRequests,
    };
  }, [context, mcRule.maxBatchWeightKg, supplyRequests]);

  const toggleAreaKey = (areaKey: string) => {
    setSelectedAreaKeys((prev) => {
      if (prev.includes(areaKey)) return prev.filter((k) => k !== areaKey);
      if (prev.length >= mcMaxAreas) return prev;
      return [...prev, areaKey];
    });
  };

  const handleToggleAutoAssign = async () => {
    if (!canManage || togglingAutoAssign) return;
    const nextEnabled = !autoAssignEnabled;
    setTogglingAutoAssign(true);
    setError("");
    setNotice("");
    try {
      await fetchJson("/api/vrds/auto-parcel-assignment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      setAutoAssignEnabled(nextEnabled);
      setNotice(
        nextEnabled
          ? "Automatic barangay matching enabled for incoming Freight parcels."
          : "Automatic barangay matching paused."
      );
      onAssigned?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update auto-assign setting.");
    } finally {
      setTogglingAutoAssign(false);
    }
  };

  const handleAutoAssignMotorcycle = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = (await fetchJson("/api/vrds/driver-incentives", {
        method: "POST",
        body: JSON.stringify({ action: "auto_assign_motorcycle_day", date: data?.date }),
      })) as { assignments?: RecommendedAssignment[]; unassignedClusters?: number };
      setNotice(
        `Auto-assigned ${res.assignments?.length ?? 0} motorcycle rider(s) to 1–2 nearby barangays (${res.unassignedClusters ?? 0} cluster(s) remaining for larger vehicles/next wave).`
      );
      await loadAll();
      onAssigned?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Auto-assignment failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleManualAssign = async () => {
    if (!selectedDriverId || !selectedAreaKeys.length) return;
    if (isNonMotorcycleDesignated) {
      setError("Selected driver's designated vehicle is not a Motorcycle. Use multi-district or regional coverage in Route Planning.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fetchJson("/api/vrds/driver-incentives", {
        method: "POST",
        body: JSON.stringify({
          action: "assign_motorcycle_areas",
          date: data?.date,
          driverId: selectedDriverId,
          vehicleId: selectedVehicleId || null,
          areaKeys: selectedAreaKeys,
        }),
      });
      setNotice(`Saved ${selectedAreaKeys.length} concentrated barangay assignment(s) for ${selectedDriver?.full_name || "driver"}.`);
      setSelectedAreaKeys([]);
      await loadAll();
      onAssigned?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save barangay assignment.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateDesignated = async (driverId: string, vehicleId: string | null) => {
    setDesignatedBusyId(driverId);
    setError("");
    setNotice("");
    try {
      await fetchJson("/api/drivers/designated-vehicle", {
        method: "PUT",
        body: JSON.stringify({ driverId, vehicleId: vehicleId || null }),
      });
      setNotice(vehicleId ? "Designated vehicle saved and synced to assignment workflows." : "Designated vehicle released.");
      await loadAll();
      onAssigned?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update designated vehicle.");
    } finally {
      setDesignatedBusyId(null);
    }
  };

  const handleSaveDailyTargets = async () => {
    setSavingTargets(true);
    setError("");
    setNotice("");
    try {
      await fetchJson("/api/vrds/auto-parcel-assignment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dailyParcelTarget: Number(dailyTargetInput),
          suggestedDailyParcelLimit: Number(suggestedLimitInput),
          maxVeryHighDailyParcels: Number(veryHighCapInput),
          allowAutomaticReplenishment: autoReplenishEnabled,
        }),
      });
      setNotice(
        `Saved motorcycle planning targets: ${dailyTargetInput} target / ${suggestedLimitInput} suggested limit / ${veryHighCapInput} very-high cap.`
      );
      onAssigned?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save daily parcel targets.");
    } finally {
      setSavingTargets(false);
    }
  };

  const handleSaveDriverZones = async (driverId: string, driverName: string) => {
    const zones = zoneDrafts[driverId] || [];
    setSavingZoneDriverId(driverId);
    setError("");
    setNotice("");
    try {
      const res = (await fetchJson("/api/vrds/auto-parcel-assignment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ driverId, designatedZones: zones }),
      })) as {
        snapshot?: {
          settings?: { driverDesignatedZones?: Record<string, DriverDesignatedZone[]> };
        };
      };
      if (res.snapshot?.settings?.driverDesignatedZones) {
        setZoneDrafts(res.snapshot.settings.driverDesignatedZones);
      }
      setEditingZoneDriverId(null);
      setNotice(
        zones.length > 0
          ? `Saved ${zones.length} designated barangay zone(s) for ${driverName}.`
          : `Cleared designated barangay zones for ${driverName}.`
      );
      onAssigned?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save designated barangay zones.");
    } finally {
      setSavingZoneDriverId(null);
    }
  };

  const toggleDriverZoneDraft = (driverId: string, zone: DriverDesignatedZone) => {
    setError("");
    setZoneDrafts((prev) => {
      const current = prev[driverId] || [];
      const exists = current.some((z) => z.areaKey === zone.areaKey);
      if (exists) {
        return { ...prev, [driverId]: current.filter((z) => z.areaKey !== zone.areaKey) };
      }
      if (current.length >= mcMaxAreas) {
        setError(`Motorcycle drivers can only be assigned up to ${mcMaxAreas} nearby barangays.`);
        return prev;
      }
      return { ...prev, [driverId]: [...current, zone] };
    });
  };

  const mcDriversList = useMemo(
    () =>
      drivers.filter(
        (d) =>
          d.is_active !== false &&
          d.designated_vehicle &&
          classifyVehicleCategory(d.designated_vehicle.vehicle_type) === "motorcycle"
      ),
    [drivers]
  );

  const activeClusterCount =
    context === "parcel" ? data?.barangayClusters?.length ?? 0 : supplyAreaGroups.motorcycleGroups.length;

  return (
    <div className="space-y-3">
      {/* Compact Header & Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="tablist" aria-label="Vehicle and Barangay Rules sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "vehicle_rules"}
              onClick={() => setActiveTab("vehicle_rules")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition ${
                activeTab === "vehicle_rules"
                  ? "bg-rose-700 text-white shadow-xs"
                  : "text-slate-700 hover:bg-white hover:text-rose-700"
              }`}
            >
              <Truck className="h-3.5 w-3.5" />
              Vehicle Rules
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === "vehicle_rules" ? "bg-rose-800 text-white" : "bg-slate-200/80 text-slate-700"
                }`}
              >
                {vehicles.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "barangay_rules"}
              onClick={() => setActiveTab("barangay_rules")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition ${
                activeTab === "barangay_rules"
                  ? "bg-rose-700 text-white shadow-xs"
                  : "text-slate-700 hover:bg-white hover:text-rose-700"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              Barangay Rules
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  activeTab === "barangay_rules" ? "bg-rose-800 text-white" : "bg-slate-200/80 text-slate-700"
                }`}
              >
                {activeClusterCount}
              </span>
            </button>
          </div>

          <span className="hidden rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200 sm:inline-flex">
            Max {mcMaxAreas} barangays/day
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
              autoAssignEnabled
                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                : "bg-slate-100 text-slate-600 ring-slate-200"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${autoAssignEnabled ? "bg-emerald-500" : "bg-slate-400"}`} />
            Auto-Assign {autoAssignEnabled ? "ON" : "OFF"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href="/driver/performance"
            className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
          >
            Driver Performance
          </Link>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: VEHICLE RULES */}
      {activeTab === "vehicle_rules" && (
        <div className="space-y-3" role="tabpanel" aria-label="Vehicle Rules">
          {/* Compact Vehicle Types, Capacity & Workload Restrictions Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
              <h3 className="text-xs font-bold text-slate-900">
                Vehicle Types, Capacity &amp; Coverage Restrictions
              </h3>
              <span className="text-[10px] font-semibold text-slate-500">
                {context === "parcel" ? "Parcel Operations" : "Supply Operations"}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead className="bg-white text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th className="px-3.5 py-2">Vehicle Type</th>
                    <th className="px-3 py-2 text-right">Units</th>
                    <th className="px-3 py-2">Coverage Rule</th>
                    <th className="px-3 py-2 text-right">Max Batch</th>
                    <th className="px-3 py-2 text-right">Working Hours</th>
                    <th className="px-3 py-2">Replenishment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {VEHICLE_CATEGORY_ORDER.map((cat) => {
                    const rule = policy.categories[cat];
                    const registeredCount = vehicles.filter((v) => classifyVehicleCategory(v.vehicle_type) === cat).length;
                    return (
                      <tr key={cat} className="hover:bg-slate-50/60">
                        <td className="px-3.5 py-2 font-semibold text-slate-900">
                          <span className="inline-flex items-center gap-1.5">
                            {categoryIcon(cat)}
                            {rule.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                            {registeredCount}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-medium text-rose-700">
                          {rule.coverageMode === "concentrated_barangay"
                            ? `Max ${rule.maxAreasPerDriverPerDay ?? 2} nearby barangays/day`
                            : rule.coverageMode === "regional_bulk"
                              ? "Regional / Bulk coverage"
                              : "Multi-district coverage"}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-800">
                          {rule.maxBatchWeightKg} kg
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                          {rule.maxWorkingHoursPerDay} hrs/day
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              rule.allowMultiBatchReplenishment
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {rule.allowMultiBatchReplenishment ? "Multi-batch" : "Single run"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Compact Larger Vehicle Overflow Strip (when applicable) */}
          {context === "parcel" && (data?.largerVehicleOverflow?.parcelCount ?? 0) > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs text-indigo-950">
              <p className="flex items-center gap-1.5 font-semibold">
                <Package className="h-3.5 w-3.5 text-indigo-700" />
                Larger Vehicle Queue: <strong>{data!.largerVehicleOverflow.parcelCount}</strong> parcel(s) ({data!.largerVehicleOverflow.totalWeightKg} kg) exceeding motorcycle limit
              </p>
              <Link
                href={`/vrds/route-planning?purpose=business_parcel&vehicleType=Van&parcels=${encodeURIComponent(data!.largerVehicleOverflow.parcelIds.slice(0, 25).join(","))}`}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-indigo-700 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-800"
              >
                Plan Van / L300 Route →
              </Link>
            </div>
          )}
          {context === "supply" && supplyAreaGroups.largerVehicleRequests.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 text-xs text-indigo-950">
              <p className="font-semibold">
                Heavy / Bulk Supply Requests: <strong>{supplyAreaGroups.largerVehicleRequests.length}</strong> exceeding {mcRule.maxBatchWeightKg} kg motorcycle limit
              </p>
              <Link
                href={`/vrds/route-planning?purpose=company_supplies&vehicleType=Van&requests=${encodeURIComponent(supplyAreaGroups.largerVehicleRequests.map((r) => r.id).join(","))}`}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-indigo-700 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-800"
              >
                Plan Van / Truck Route →
              </Link>
            </div>
          )}

          {/* Collapsible Motorcycle Daily Parcel Targets & Assignment Settings */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <button
              type="button"
              onClick={() => setTargetsExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 bg-slate-50/70 px-3.5 py-2.5 text-left hover:bg-slate-100/70"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Bike className="h-3.5 w-3.5 text-rose-700" />
                  Motorcycle Parcel Limits &amp; Assignment Settings
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                  Target {dailyTargetInput} · Limit {suggestedLimitInput} · Cap {veryHighCapInput} · Replenish {autoReplenishEnabled ? "ON" : "OFF"}
                </span>
              </div>
              {targetsExpanded ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
              )}
            </button>

            {targetsExpanded && (
              <div className="space-y-2.5 border-t border-slate-100 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {MOTORCYCLE_WORKLOAD_TIER_LIST.map((tier) => (
                    <div
                      key={tier.key}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                    >
                      <span className="font-bold text-slate-600">{tier.label}:</span>
                      <span className="font-bold tabular-nums text-slate-950">
                        {tier.minParcels}–{tier.maxParcels}
                      </span>
                    </div>
                  ))}
                  <span className="text-[10px] text-slate-400">Planning targets only (not mandatory quotas).</span>
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Default Target
                    <input
                      type="number"
                      min={20}
                      max={150}
                      disabled={!isAdmin && !canManage}
                      value={dailyTargetInput}
                      onChange={(e) => setDailyTargetInput(e.target.value)}
                      className="mt-1 block h-8 w-24 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
                    />
                  </label>
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Suggested Limit
                    <input
                      type="number"
                      min={20}
                      max={150}
                      disabled={!isAdmin && !canManage}
                      value={suggestedLimitInput}
                      onChange={(e) => setSuggestedLimitInput(e.target.value)}
                      className="mt-1 block h-8 w-24 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
                    />
                  </label>
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Very-High Cap
                    <input
                      type="number"
                      min={20}
                      max={150}
                      disabled={!isAdmin && !canManage}
                      value={veryHighCapInput}
                      onChange={(e) => setVeryHighCapInput(e.target.value)}
                      className="mt-1 block h-8 w-24 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
                    />
                  </label>
                  {canManage && (
                    <>
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={autoReplenishEnabled}
                          onChange={(e) => setAutoReplenishEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-rose-700 focus:ring-rose-500"
                        />
                        Auto-replenish
                      </label>
                      <button
                        type="button"
                        disabled={savingTargets}
                        onClick={() => void handleSaveDailyTargets()}
                        className="inline-flex h-8 items-center rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        {savingTargets ? "Saving…" : "Save Targets"}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Collapsible Persistent Driver <-> Designated Motorcycle / Vehicle Table (Admin) */}
          {isAdmin && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
              <button
                type="button"
                onClick={() => setDesignatedExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 bg-slate-50/70 px-3.5 py-2.5 text-left hover:bg-slate-100/70"
              >
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-rose-700" />
                  Fixed Driver ↔ Designated Motorcycle / Vehicle (Admin)
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    {drivers.filter((d) => Boolean(d.designated_vehicle)).length} / {drivers.length} linked
                  </span>
                </span>
                {designatedExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                )}
              </button>

              {designatedExpanded && (
                <div className="overflow-x-auto border-t border-slate-100">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead className="bg-white text-[10px] font-bold uppercase text-slate-500">
                      <tr className="border-b border-slate-100">
                        <th className="px-3.5 py-2">Driver</th>
                        <th className="px-3 py-2">Current Designated Unit</th>
                        <th className="px-3 py-2">Assign / Change</th>
                        <th className="px-3.5 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {drivers.map((d) => {
                        const dv = d.designated_vehicle;
                        return (
                          <tr key={d.id} className="hover:bg-slate-50/60">
                            <td className="px-3.5 py-2">
                              <p className="font-semibold text-slate-900">{d.full_name || d.email || d.id}</p>
                              <p className="text-[10px] text-slate-500">{d.email || ""}</p>
                            </td>
                            <td className="px-3 py-2">
                              {dv ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                                  {dv.plate_number} · {dv.vehicle_type} ({dv.capacity_kg ?? "—"} kg)
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">None designated</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <select
                                aria-label={`Designated vehicle for ${d.full_name || d.id}`}
                                disabled={designatedBusyId === d.id}
                                value={d.designated_vehicle_id || ""}
                                onChange={(e) => void handleUpdateDesignated(d.id, e.target.value || null)}
                                className="h-7 w-full max-w-xs rounded-md border border-slate-300 bg-white px-2 text-[11px] outline-none focus:border-rose-400"
                              >
                                <option value="">— No designated vehicle —</option>
                                {vehicles.map((v) => {
                                  const ownedByOther = Boolean(v.designated_driver_id && v.designated_driver_id !== d.id);
                                  return (
                                    <option key={v.id} value={v.id} disabled={ownedByOther}>
                                      {v.plate_number || v.id} · {v.vehicle_type || "Vehicle"} · {v.capacity_kg ?? 0} kg
                                      {ownedByOther ? ` (${v.designated_driver_name})` : ""}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td className="px-3.5 py-2 text-right">
                              {dv ? (
                                <button
                                  type="button"
                                  disabled={designatedBusyId === d.id}
                                  onClick={() => void handleUpdateDesignated(d.id, null)}
                                  className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-700 disabled:opacity-50"
                                >
                                  Release
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 2: BARANGAY RULES */}
      {activeTab === "barangay_rules" && (
        <div className="space-y-3" role="tabpanel" aria-label="Barangay Rules">
          {/* Compact Designated Rider Barangays & Assigned Motorcycles Table */}
          <section className="overflow-hidden rounded-xl border border-rose-200 bg-white shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-100 bg-rose-50/50 px-3.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-950">
                  <Bike className="h-3.5 w-3.5 text-rose-700" />
                  Designated Rider Barangays &amp; Fixed Motorcycles (Max {mcMaxAreas}/Day)
                </h3>
                <span className="text-[10px] text-slate-500">
                  {mcDriversList.length} rider(s)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {canManage && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoAssignEnabled}
                    disabled={togglingAutoAssign}
                    onClick={() => void handleToggleAutoAssign()}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-bold transition disabled:opacity-50 ${
                      autoAssignEnabled
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${autoAssignEnabled ? "bg-emerald-500" : "bg-slate-400"}`} />
                    Auto-Match: {autoAssignEnabled ? "ON" : "OFF"}
                  </button>
                )}
                {context === "parcel" && canManage && (
                  <button
                    type="button"
                    disabled={busy || !data?.barangayClusters?.length}
                    onClick={() => void handleAutoAssignMotorcycle()}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-rose-700 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    Auto-Assign (1–2 Barangays)
                  </button>
                )}
              </div>
            </div>

            {mcDriversList.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-slate-600">
                <span>No active drivers have a designated <strong>Motorcycle</strong> linked yet.</span>
                <button
                  type="button"
                  onClick={() => setActiveTab("vehicle_rules")}
                  className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Open Vehicle Rules →
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead className="bg-white text-[10px] font-bold uppercase text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th className="w-[240px] px-3.5 py-2">Rider &amp; Fixed Motorcycle</th>
                      <th className="px-3 py-2">Designated Barangays</th>
                      <th className="w-[100px] px-3.5 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mcDriversList.map((driver) => {
                      const draft = zoneDrafts[driver.id] || [];
                      const isEditing = editingZoneDriverId === driver.id;
                      const q = (zoneSearchByDriver[driver.id] || "").trim().toLowerCase();
                      const filteredOptions = availableZones
                        .filter((z) => !draft.some((d) => d.areaKey === z.areaKey))
                        .filter((z) => !q || z.label.toLowerCase().includes(q) || z.city.toLowerCase().includes(q))
                        .slice(0, 6);
                      const isSaving = savingZoneDriverId === driver.id;

                      return (
                        <tr key={driver.id} className="align-top hover:bg-slate-50/60">
                          <td className="px-3.5 py-2.5">
                            <p className="font-bold text-slate-950">{driver.full_name || driver.email || driver.id}</p>
                            <p className="font-mono text-[10px] text-rose-700">
                              {driver.designated_vehicle?.plate_number} · {driver.designated_vehicle?.vehicle_type}
                              {driver.designated_vehicle?.capacity_kg ? ` (${driver.designated_vehicle.capacity_kg} kg)` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-600">
                                {draft.length}/{mcMaxAreas}
                              </span>
                              {draft.length === 0 ? (
                                <span className="text-[11px] italic text-amber-700">Unconfigured</span>
                              ) : (
                                draft.map((z) => (
                                  <span
                                    key={z.areaKey}
                                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800"
                                  >
                                    <MapPin className="h-2.5 w-2.5" />
                                    {z.label}
                                    {canManage && (
                                      <button
                                        type="button"
                                        aria-label={`Remove ${z.label}`}
                                        onClick={() => toggleDriverZoneDraft(driver.id, z)}
                                        className="ml-0.5 text-rose-500 hover:text-rose-900"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </span>
                                ))
                              )}
                              {canManage && draft.length < mcMaxAreas && (
                                <button
                                  type="button"
                                  onClick={() => setEditingZoneDriverId(isEditing ? null : driver.id)}
                                  className="rounded-full border border-dashed border-rose-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  {isEditing ? "Hide picker" : "+ Add Zone"}
                                </button>
                              )}
                            </div>

                            {canManage && isEditing && draft.length < mcMaxAreas && (
                              <div className="mt-2 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                                <input
                                  value={zoneSearchByDriver[driver.id] || ""}
                                  onChange={(e) =>
                                    setZoneSearchByDriver((prev) => ({ ...prev, [driver.id]: e.target.value }))
                                  }
                                  placeholder="Search barangay or city…"
                                  className="h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-[11px] outline-none focus:border-rose-400"
                                />
                                <div className="flex flex-wrap gap-1">
                                  {filteredOptions.map((opt) => (
                                    <button
                                      key={opt.areaKey}
                                      type="button"
                                      onClick={() => toggleDriverZoneDraft(driver.id, opt)}
                                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                                    >
                                      + {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            {canManage && (
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleSaveDriverZones(driver.id, driver.full_name || "rider")}
                                className="h-7 rounded-md bg-rose-700 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                              >
                                {isSaving ? "Saving…" : "Save"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Compact Coverage Areas Table (Parcel Clusters or Supply Request Groups) */}
          {context === "parcel" ? (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Active Coverage Areas — Freight Barangay Clusters
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    Click up to {mcMaxAreas} nearby clusters to assign manually · Matrix: {data?.summary?.roadMatrixSource || "OSRM / fallback"}
                  </p>
                </div>
                {selectedAreaKeys.length > 0 && (
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                    {selectedAreaKeys.length} / {mcMaxAreas} selected
                  </span>
                )}
              </div>

              {!data?.barangayClusters?.length ? (
                <p className="py-5 text-center text-xs text-slate-400">
                  No unassigned motorcycle-eligible parcel clusters waiting.
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-white text-[10px] font-bold uppercase text-slate-500 shadow-2xs">
                      <tr className="border-b border-slate-100">
                        <th className="px-3.5 py-2">Barangay / City</th>
                        <th className="px-3 py-2 text-right">Parcels</th>
                        <th className="px-3 py-2 text-right">Weight</th>
                        <th className="px-3 py-2 text-right">Density</th>
                        <th className="px-3.5 py-2 text-right">Manual Pick</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.barangayClusters.map((c) => {
                        const sel = selectedAreaKeys.includes(c.areaKey);
                        return (
                          <tr
                            key={c.areaKey}
                            onClick={() => toggleAreaKey(c.areaKey)}
                            className={`cursor-pointer transition ${
                              sel ? "bg-rose-50/80" : "hover:bg-slate-50/70"
                            }`}
                          >
                            <td className="px-3.5 py-2 font-semibold text-slate-900">
                              <span className="inline-flex items-center gap-1.5">
                                <MapPin className={`h-3 w-3 ${sel ? "text-rose-700" : "text-slate-400"}`} />
                                {c.barangay}, {c.city}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-800">{c.parcelCount}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-600">{c.totalWeightKg.toFixed(1)} kg</td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-500">{c.densityScore}</td>
                            <td className="px-3.5 py-2 text-right">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  sel
                                    ? "bg-rose-700 text-white"
                                    : "border border-slate-200 bg-white text-slate-600"
                                }`}
                              >
                                {sel ? "Selected" : "Select"}
                              </span>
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
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="border-b border-slate-100 bg-slate-50/70 px-3.5 py-2">
                <h3 className="text-xs font-bold text-slate-900">
                  Lightweight Supply Requests by Barangay (≤ {mcRule.maxBatchWeightKg} kg)
                </h3>
              </div>
              {!supplyAreaGroups.motorcycleGroups.length ? (
                <p className="py-5 text-center text-xs text-slate-400">
                  No lightweight approved supply requests waiting for barangay grouping.
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-white text-[10px] font-bold uppercase text-slate-500">
                      <tr className="border-b border-slate-100">
                        <th className="px-3.5 py-2">Barangay / Area</th>
                        <th className="px-3 py-2 text-right">Requests</th>
                        <th className="px-3 py-2 text-right">Items</th>
                        <th className="px-3 py-2 text-right">Weight</th>
                        <th className="px-3.5 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {supplyAreaGroups.motorcycleGroups.map((group) => (
                        <tr key={group.areaKey} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2 font-semibold text-slate-900">{group.label}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{group.requests.length}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{group.totalItems}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{group.totalWeightKg} kg</td>
                          <td className="px-3.5 py-2 text-right">
                            <Link
                              href={`/vrds/route-planning?purpose=company_supplies&vehicleType=Motorcycle&requests=${encodeURIComponent(group.requests.map((r) => r.id).join(","))}`}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-rose-700 px-2 text-[10px] font-semibold text-white hover:bg-rose-800"
                            >
                              <Route className="h-3 w-3" /> Plan →
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Collapsible Manual Motorcycle Area Assignment */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <button
              type="button"
              onClick={() => setManualAssignExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 bg-slate-50/70 px-3.5 py-2.5 text-left hover:bg-slate-100/70"
            >
              <span className="text-xs font-bold text-slate-900">
                Manual 1–{mcMaxAreas} Barangay Assignment
                {selectedAreaKeys.length > 0 && (
                  <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                    {selectedAreaKeys.length} selected
                  </span>
                )}
              </span>
              {manualAssignExpanded ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
              )}
            </button>

            {manualAssignExpanded && (
              <div className="space-y-2.5 border-t border-slate-100 px-3.5 py-3 text-xs">
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Driver
                    <select
                      value={selectedDriverId}
                      onChange={(e) => handleSelectDriver(e.target.value)}
                      className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 outline-none focus:border-rose-400"
                    >
                      <option value="">Select driver…</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name || d.email || d.id}
                          {d.designated_vehicle ? ` · ${d.designated_vehicle.plate_number}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Motorcycle Vehicle
                    <select
                      value={selectedVehicleId}
                      onChange={(e) => setSelectedVehicleId(e.target.value)}
                      className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 outline-none focus:border-rose-400"
                    >
                      <option value="">Default limit ({mcRule.maxBatchWeightKg} kg)</option>
                      {motorcycleVehicles.map((v) => {
                        const ownedByOther = Boolean(v.designated_driver_id && selectedDriverId && v.designated_driver_id !== selectedDriverId);
                        return (
                          <option key={v.id} value={v.id} disabled={ownedByOther}>
                            {v.plate_number || v.id} ({v.capacity_kg ?? mcRule.maxBatchWeightKg} kg)
                            {ownedByOther ? ` — ${v.designated_driver_name}` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <div className="flex items-end">
                    {context === "parcel" ? (
                      <button
                        type="button"
                        disabled={!canManage || busy || !selectedDriverId || !selectedAreaKeys.length || isNonMotorcycleDesignated}
                        onClick={() => void handleManualAssign()}
                        className="h-8 w-full rounded-md bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                      >
                        Save Assignment ({selectedAreaKeys.length}/{mcMaxAreas})
                      </button>
                    ) : (
                      <Link
                        href="/vrds/missions?tab=assignment"
                        className="inline-flex h-8 w-full items-center justify-center rounded-md border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Open Dispatch &amp; Assignment →
                      </Link>
                    )}
                  </div>
                </div>

                {selectedDriver?.designated_vehicle && (
                  <p
                    className={`rounded-md border px-2.5 py-1.5 text-[11px] ${
                      isNonMotorcycleDesignated
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-emerald-200 bg-emerald-50 text-emerald-900"
                    }`}
                  >
                    <strong>{selectedDriver.designated_vehicle.plate_number}</strong> ({selectedDriver.designated_vehicle.vehicle_type} ·{" "}
                    {selectedDriver.designated_vehicle.capacity_kg ?? mcRule.maxBatchWeightKg} kg)
                    {isNonMotorcycleDesignated
                      ? " — Non-motorcycle designated unit; use Van/Truck multi-district routing."
                      : ` — Auto-limited to ${mcMaxAreas} nearby barangays/day.`}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Collapsible Multi-Batch Motorcycle Plans */}
          {context === "parcel" && (data?.recommendedMotorcycleAssignments?.length ?? 0) > 0 && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
              <button
                type="button"
                onClick={() => setBatchPlansExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 bg-slate-50/70 px-3.5 py-2 text-left hover:bg-slate-100/70"
              >
                <span className="text-xs font-bold text-slate-900">
                  Multi-Batch Motorcycle Plans ({data!.recommendedMotorcycleAssignments.length})
                </span>
                {batchPlansExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                )}
              </button>
              {batchPlansExpanded && (
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {data!.recommendedMotorcycleAssignments.map((rec) => (
                    <div key={rec.driverId} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">{rec.driverName}</span>
                        <span className="ml-1.5 text-[11px] text-slate-500">
                          {rec.assignedAreas.map((a) => a.label).join(" + ")}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {rec.plannedBatches.map((b) => (
                          <Link
                            key={`${rec.driverId}-b${b.batchNumber}`}
                            href={`/vrds/route-planning?purpose=business_parcel&vehicleType=Motorcycle&parcels=${encodeURIComponent(b.parcelIds.join(","))}`}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-200 bg-white px-2 text-[10px] font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <Route className="h-3 w-3" />
                            B{b.batchNumber}: {b.parcelCount}p ({b.totalWeightKg} kg)
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
