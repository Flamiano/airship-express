"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  MapPin,
  Package,
  RefreshCw,
  Route,
  Search,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { fetchJson } from "../../../lib/api";
import {
  classifyVehicleCategory,
  DEFAULT_VEHICLE_INCENTIVE_POLICY,
  type VehicleIncentivePolicyConfig,
} from "../../../lib/driverIncentives";
import { extractBarangayArea } from "../../../lib/motorcycleOperations";
import { getCurrentRole } from "../../../lib/roleAccess";
import { isTripActiveWorkflow, isTripCancelledWorkflow, isTripCompletedWorkflow, isTripReturnedWorkflow } from "../../../lib/tripWorkflow";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";

type RawRecord = Record<string, unknown>;

type SavedRouteRow = RawRecord & {
  id: string;
  name?: string | null;
  route_name?: string | null;
  route_type?: string | null;
  vehicle_type?: string | null;
  pickup_location?: string | null;
  delivery_destinations?: Array<Record<string, unknown>> | null;
  distance_km?: number | null;
  optimized_distance_km?: number | null;
  estimated_duration_min?: number | null;
  optimized_duration_min?: number | null;
  scheduled_at?: string | null;
  expected_arrival?: string | null;
  status?: string | null;
  route_details?: Record<string, unknown> | null;
  routeDetails?: Record<string, unknown> | null;
  created_at?: string | null;
};

type BookingRow = RawRecord & {
  id: string;
  route_plan_id?: string | null;
  routePlanId?: string | null;
  routePlan?: SavedRouteRow | null;
  booking_type?: string | null;
  pickup_location?: string | null;
  pickupLocation?: string | null;
  dropoff_location?: string | null;
  dropoffLocation?: string | null;
  delivery_destinations?: Array<Record<string, unknown>> | null;
  status?: string | null;
  driver_id?: string | null;
  driverId?: string | null;
  driver_name?: string | null;
  driverName?: string | null;
  vehicle_id?: string | null;
  vehicleId?: string | null;
  vehicle_plate?: string | null;
  vehiclePlate?: string | null;
  cargo_description?: string | null;
  cargo_weight?: number | null;
  quantity?: number | null;
  priority?: string | null;
  pickup_at?: string | null;
  pickup_date?: string | null;
  delivery_schedule?: string | null;
  mission_status?: string | null;
  missionStatus?: string | null;
  created_at?: string | null;
  sc_request_number?: string | null;
  fleet_delivery_id?: string | null;
};

type TripRow = RawRecord & {
  id: string;
  booking_id?: string | null;
  bookingId?: string | null;
  route_plan_id?: string | null;
  routePlanId?: string | null;
  driver_id?: string | null;
  driverId?: string | null;
  vehicle_id?: string | null;
  vehicleId?: string | null;
  pickup_status?: string | null;
  status?: string | null;
};

type DriverRow = RawRecord & {
  id: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  status?: string | null;
  dispatch_status?: string | null;
  is_active?: boolean | null;
  license_number?: string | null;
  designated_vehicle_id?: string | null;
  designated_vehicle?: {
    id: string;
    plate_number: string;
    vehicle_type: string;
    vehicle_category: string;
    capacity_kg: number | null;
    status: string;
    availability: string;
    assigned_at: string | null;
  } | null;
};

type VehicleRow = RawRecord & {
  id: string;
  plate_number?: string | null;
  plateNumber?: string | null;
  vehicle_type?: string | null;
  vehicleType?: string | null;
  capacity_kg?: number | null;
  capacityKg?: number | null;
  status?: string | null;
  availability?: string | null;
  assignment_status?: string | null;
  is_active?: boolean | null;
  active_trip?: RawRecord | null;
  designated_driver_id?: string | null;
  designated_driver_name?: string | null;
};

type QueueItem = {
  key: string;
  source: "saved_route" | "booking";
  routePlanId: string | null;
  bookingId: string | null;
  tripId: string | null;
  title: string;
  purpose: "Company Supply" | "Business Parcel";
  routeType: string;
  vehicleTypeHint: string;
  pickup: string;
  destination: string;
  stopCount: number;
  distanceKm: number | null;
  durationMin: number | null;
  loadKg: number;
  scheduledAt: string | null;
  priority: string;
  driverId: string | null;
  driverName: string | null;
  vehicleId: string | null;
  vehiclePlate: string | null;
  statusLabel: string;
  needsAssignment: boolean;
  canCancel: boolean;
  linkedRequestsSummary: string[];
  cargoSummary: string;
  routeBarangays: string[];
  createdAt: string | null;
};

type QueueFilter = "all" | "needs-assignment" | "assigned";
type PurposeFilter = "all" | "Company Supply" | "Business Parcel";

interface DispatchAssignmentPanelProps {
  initialRoutePlanId?: string | null;
  onAssignmentComplete?: (tripId?: string | null) => Promise<void> | void;
  onViewActiveTrip?: (tripId: string) => void;
  onQueueCountChange?: (unassignedCount: number) => void;
}

function detailsOf(plan?: SavedRouteRow | null): Record<string, unknown> {
  if (!plan) return {};
  const raw = plan.route_details ?? plan.routeDetails;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function fmtDate(value: string | null | undefined) {
  if (!value) return "Not scheduled";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeToken(value: unknown) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isResourceUnavailableStatus(value: unknown) {
  const token = normalizeToken(value);
  return new Set([
    "inactive",
    "unavailable",
    "disabled",
    "suspended",
    "onleave",
    "maintenance",
    "undermaintenance",
    "underrepair",
    "outofservice",
    "breakdown",
    "unsafe",
  ]).has(token);
}

function isResourceBusyStatus(value: unknown) {
  const token = normalizeToken(value);
  return new Set(["assigned", "reserved", "intransit", "inuse", "ontrip", "busy"]).has(token);
}

export default function DispatchAssignmentPanel({
  initialRoutePlanId,
  onAssignmentComplete,
  onViewActiveTrip,
  onQueueCountChange,
}: DispatchAssignmentPanelProps) {
  const [savedRoutes, setSavedRoutes] = useState<SavedRouteRow[]>([]);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [policy, setPolicy] = useState<VehicleIncentivePolicyConfig>(DEFAULT_VEHICLE_INCENTIVE_POLICY);
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    setRole(getCurrentRole());
  }, []);
  const isAdmin = role === "admin";
  const [showDesignatedModal, setShowDesignatedModal] = useState(false);
  const [designatedBusyId, setDesignatedBusyId] = useState<string | null>(null);
  const [designatedError, setDesignatedError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");

  const [search, setSearch] = useState("");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [purposeFilter, setPurposeFilter] = useState<PurposeFilter>("all");

  const [assignTarget, setAssignTarget] = useState<QueueItem | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [assignError, setAssignError] = useState("");
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [cancellingId, setCancellingId] = useState("");
  const autoOpenedRouteIdRef = useRef<string | null>(null);

  const loadQueue = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [routesRes, bookingsRes, tripsRes, driversRes, vehiclesRes, policyRes] = await Promise.all([
        fetchJson("/api/bookings/saved-routes", { cache: "no-store" }),
        fetchJson("/api/bookings?history=false", { cache: "no-store" }),
        fetchJson("/api/trips?all=true", { cache: "no-store" }),
        fetchJson("/api/drivers", { cache: "no-store" }),
        fetchJson("/api/vehicles?include_assignments=true", { cache: "no-store" }),
        fetchJson("/api/vrds/driver-incentives", { cache: "no-store" }).catch(() => null),
      ]);
      setSavedRoutes(Array.isArray(routesRes) ? (routesRes as SavedRouteRow[]) : []);
      setBookings(Array.isArray(bookingsRes) ? (bookingsRes as BookingRow[]) : []);
      setTrips(Array.isArray(tripsRes) ? (tripsRes as TripRow[]) : []);
      setDrivers(Array.isArray(driversRes) ? (driversRes as DriverRow[]) : []);
      setVehicles(Array.isArray(vehiclesRes) ? (vehiclesRes as VehicleRow[]) : []);
      if (policyRes && typeof policyRes === "object" && "policy" in policyRes && (policyRes as { policy?: VehicleIncentivePolicyConfig }).policy) {
        setPolicy((policyRes as { policy: VehicleIncentivePolicyConfig }).policy);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load dispatch assignment queue.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadQueue(), 0);
    return () => window.clearTimeout(timer);
  }, [loadQueue]);

  const tripsByBookingId = useMemo(() => {
    const map = new Map<string, TripRow>();
    for (const trip of trips) {
      const bId = String(trip.booking_id ?? trip.bookingId ?? "").trim();
      if (bId && !map.has(bId)) map.set(bId, trip);
    }
    return map;
  }, [trips]);

  const tripsByRoutePlanId = useMemo(() => {
    const map = new Map<string, TripRow>();
    for (const trip of trips) {
      const rpId = String(trip.route_plan_id ?? trip.routePlanId ?? "").trim();
      if (rpId && !map.has(rpId)) map.set(rpId, trip);
    }
    return map;
  }, [trips]);

  const queueItems = useMemo<QueueItem[]>(() => {
    const seenRoutePlanIds = new Set<string>();
    const items: QueueItem[] = [];

    for (const booking of bookings) {
      const rpId = String(booking.route_plan_id ?? booking.routePlanId ?? "").trim() || null;
      const trip = tripsByBookingId.get(booking.id) || (rpId ? tripsByRoutePlanId.get(rpId) : undefined);
      if (
        trip &&
        (isTripCompletedWorkflow(trip) || isTripCancelledWorkflow(trip) || isTripReturnedWorkflow(trip))
      ) {
        if (rpId) seenRoutePlanIds.add(rpId);
        continue;
      }
      if (/cancelled|canceled|completed|rejected|returned/i.test(String(booking.status || ""))) {
        if (rpId) seenRoutePlanIds.add(rpId);
        continue;
      }
      if (rpId) seenRoutePlanIds.add(rpId);

      const plan = booking.routePlan || null;
      const details = detailsOf(plan);
      const transportPurpose = String(
        details.transport_purpose || details.purpose || booking.booking_type || ""
      ).toLowerCase();
      const purpose: QueueItem["purpose"] =
        transportPurpose.includes("supply") ||
        Boolean(details.supply_manifest) ||
        booking.booking_type === "Department Delivery Request" ||
        booking.booking_type === "Supply Chain Transport"
          ? "Company Supply"
          : "Business Parcel";

      const linkedSummaryList = Array.isArray(details.linked_transport_requests)
        ? (details.linked_transport_requests as Array<Record<string, unknown>>).map(
            (r) => `${String(r.request_reference || r.id || "")} (${String(r.department || "Dept")})`
          )
        : booking.sc_request_number || booking.fleet_delivery_id
          ? [String(booking.sc_request_number || booking.fleet_delivery_id)]
          : [];

      const driverId = String(booking.driver_id ?? booking.driverId ?? trip?.driver_id ?? trip?.driverId ?? "").trim() || null;
      const driverName = String(booking.driver_name ?? booking.driverName ?? "").trim() || null;
      const vehicleId = String(booking.vehicle_id ?? booking.vehicleId ?? trip?.vehicle_id ?? trip?.vehicleId ?? "").trim() || null;
      const vehiclePlate = String(booking.vehicle_plate ?? booking.vehiclePlate ?? "").trim() || null;
      const hasResources = Boolean(driverId && vehicleId);
      const tripStarted = Boolean(
        trip &&
          (normalizeToken(trip.pickup_status) === "started" ||
            /intransit|transit|pickedup|returning/.test(normalizeToken(trip.status)))
      );

      const destList = Array.isArray(booking.delivery_destinations)
        ? booking.delivery_destinations
        : Array.isArray(plan?.delivery_destinations)
          ? plan!.delivery_destinations!
          : [];
      const bkAreaKeys = new Set<string>();
      const bkBarangays: string[] = [];
      for (const pt of destList) {
        const addr = String(pt.address ?? pt.name ?? "").trim();
        if (!addr) continue;
        const parsed = extractBarangayArea(
          addr,
          null,
          Number(pt.lat ?? pt.latitude) || null,
          Number(pt.lng ?? pt.longitude) || null
        );
        if (parsed.areaKey && !bkAreaKeys.has(parsed.areaKey)) {
          bkAreaKeys.add(parsed.areaKey);
          bkBarangays.push(parsed.label || parsed.barangay);
        }
      }
      if (!bkBarangays.length && booking.dropoff_location) {
        const parsed = extractBarangayArea(String(booking.dropoff_location));
        if (parsed.label || parsed.barangay) bkBarangays.push(parsed.label || parsed.barangay);
      }

      items.push({
        key: `bk:${booking.id}`,
        source: "booking",
        routePlanId: rpId,
        bookingId: booking.id,
        tripId: trip?.id || null,
        title: String(details.name || plan?.name || plan?.route_name || booking.id),
        purpose,
        routeType: String(details.route_type || plan?.route_type || "Standard Route"),
        vehicleTypeHint: String(details.vehicle_type || plan?.vehicle_type || ""),
        pickup: String(booking.pickup_location ?? booking.pickupLocation ?? plan?.pickup_location ?? "Origin not recorded"),
        destination: String(booking.dropoff_location ?? booking.dropoffLocation ?? "Destination not recorded"),
        stopCount: destList.length,
        distanceKm: Number(plan?.optimized_distance_km ?? plan?.distance_km ?? 0) || null,
        durationMin: Number(plan?.optimized_duration_min ?? plan?.estimated_duration_min ?? 0) || null,
        loadKg: Number(booking.cargo_weight ?? details.cargo_weight_kg ?? 0) || 0,
        scheduledAt: String(booking.pickup_at || plan?.scheduled_at || booking.pickup_date || "") || null,
        priority: String(booking.priority || details.priority || "Normal"),
        driverId,
        driverName,
        vehicleId,
        vehiclePlate,
        statusLabel: hasResources ? String(booking.mission_status || booking.status || "Assigned") : "Awaiting Assignment",
        needsAssignment: !hasResources,
        canCancel: !tripStarted,
        linkedRequestsSummary: linkedSummaryList,
        cargoSummary: String(booking.cargo_description || details.supply_manifest || "Planned delivery cargo"),
        routeBarangays: bkBarangays,
        createdAt: String(booking.created_at || "") || null,
      });
    }

    for (const plan of savedRoutes) {
      const rpId = String(plan.id);
      if (seenRoutePlanIds.has(rpId)) continue;
      const details = detailsOf(plan);
      const origin = (details.origin && typeof details.origin === "object" ? details.origin : {}) as Record<string, unknown>;
      const destinations = Array.isArray(plan.delivery_destinations) ? plan.delivery_destinations : [];
      const finalDest =
        (details.destination && typeof details.destination === "object"
          ? details.destination
          : destinations[destinations.length - 1] || {}) as Record<string, unknown>;
      const transportPurpose = String(details.transport_purpose || details.purpose || "").toLowerCase();
      const purpose: QueueItem["purpose"] =
        transportPurpose.includes("supply") || Boolean(details.supply_manifest)
          ? "Company Supply"
          : "Business Parcel";
      const linkedSummaryList = Array.isArray(details.linked_transport_requests)
        ? (details.linked_transport_requests as Array<Record<string, unknown>>).map(
            (r) => `${String(r.request_reference || r.id || "")} (${String(r.department || "Dept")})`
          )
        : [];
      const parcelIds = Array.isArray(details.included_parcel_ids) ? details.included_parcel_ids : [];
      const rpAreaKeys = new Set<string>();
      const rpBarangays: string[] = [];
      for (const pt of destinations) {
        const addr = String(pt.address ?? pt.name ?? "").trim();
        if (!addr) continue;
        const parsed = extractBarangayArea(
          addr,
          null,
          Number(pt.lat ?? pt.latitude) || null,
          Number(pt.lng ?? pt.longitude) || null
        );
        if (parsed.areaKey && !rpAreaKeys.has(parsed.areaKey)) {
          rpAreaKeys.add(parsed.areaKey);
          rpBarangays.push(parsed.label || parsed.barangay);
        }
      }

      items.push({
        key: `rp:${rpId}`,
        source: "saved_route",
        routePlanId: rpId,
        bookingId: null,
        tripId: null,
        title: String(details.name || plan.name || plan.route_name || `Route ${rpId}`),
        purpose,
        routeType: String(details.route_type || plan.route_type || "Standard Route"),
        vehicleTypeHint: String(details.vehicle_type || plan.vehicle_type || ""),
        pickup: String(plan.pickup_location || origin.name || origin.address || "Origin not recorded"),
        destination: String(finalDest.name || finalDest.address || "Destination not recorded"),
        stopCount: destinations.length,
        distanceKm: Number(plan.optimized_distance_km ?? plan.distance_km ?? 0) || null,
        durationMin: Number(plan.optimized_duration_min ?? plan.estimated_duration_min ?? 0) || null,
        loadKg: Number(details.cargo_weight_kg ?? details.estimated_load_kg ?? 0) || 0,
        scheduledAt: String(plan.scheduled_at || "") || null,
        priority: String(details.priority || "Normal"),
        driverId: null,
        driverName: null,
        vehicleId: null,
        vehiclePlate: null,
        statusLabel: "Planned — Needs Assignment",
        needsAssignment: true,
        canCancel: false,
        linkedRequestsSummary: linkedSummaryList,
        cargoSummary: String(
          details.supply_manifest ||
            (parcelIds.length ? `${parcelIds.length} parcel(s) included` : `Planned ${purpose} route`)
        ),
        routeBarangays: rpBarangays,
        createdAt: String(plan.created_at || "") || null,
      });
    }

    return items.sort((a, b) => {
      if (a.needsAssignment !== b.needsAssignment) return a.needsAssignment ? -1 : 1;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [bookings, savedRoutes, tripsByBookingId, tripsByRoutePlanId]);

  const unassignedCount = useMemo(() => queueItems.filter((item) => item.needsAssignment).length, [queueItems]);

  useEffect(() => {
    onQueueCountChange?.(unassignedCount);
  }, [onQueueCountChange, unassignedCount]);

  // Conflict-free driver & vehicle availability sets from active trips
  const busyTripDriverIds = useMemo(() => {
    const ids = new Set<string>();
    for (const trip of trips) {
      if (!isTripActiveWorkflow(trip)) continue;
      if (assignTarget?.tripId && trip.id === assignTarget.tripId) continue;
      if (assignTarget?.bookingId && (trip.booking_id === assignTarget.bookingId || trip.bookingId === assignTarget.bookingId)) continue;
      const dId = String(trip.driver_id ?? trip.driverId ?? "").trim();
      if (dId) ids.add(dId);
    }
    return ids;
  }, [assignTarget, trips]);

  const busyTripVehicleIds = useMemo(() => {
    const ids = new Set<string>();
    for (const trip of trips) {
      if (!isTripActiveWorkflow(trip)) continue;
      if (assignTarget?.tripId && trip.id === assignTarget.tripId) continue;
      if (assignTarget?.bookingId && (trip.booking_id === assignTarget.bookingId || trip.bookingId === assignTarget.bookingId)) continue;
      const vId = String(trip.vehicle_id ?? trip.vehicleId ?? "").trim();
      if (vId) ids.add(vId);
    }
    return ids;
  }, [assignTarget, trips]);

  const driverAvailability = useMemo(() => {
    return drivers.map((driver) => {
      const isCurrent = assignTarget?.driverId === driver.id;
      const isInactive = driver.is_active === false || isResourceUnavailableStatus(driver.status) || isResourceUnavailableStatus(driver.dispatch_status);
      const isBusy =
        !isCurrent &&
        (busyTripDriverIds.has(driver.id) || isResourceBusyStatus(driver.status) || isResourceBusyStatus(driver.dispatch_status));
      return {
        driver,
        eligible: !isInactive && !isBusy,
        reason: isInactive
          ? String(driver.status || "Inactive")
          : isBusy
            ? "Assigned to active trip"
            : isCurrent
              ? "Currently assigned"
              : "Available",
      };
    });
  }, [assignTarget, busyTripDriverIds, drivers]);

  const vehicleAvailability = useMemo(() => {
    return vehicles.map((vehicle) => {
      const isCurrent = assignTarget?.vehicleId === vehicle.id;
      const capacity = Number(vehicle.capacity_kg ?? vehicle.capacityKg ?? 0);
      const tooSmall = Boolean(assignTarget && assignTarget.loadKg > 0 && capacity > 0 && capacity < assignTarget.loadKg);
      const isDown =
        vehicle.is_active === false ||
        isResourceUnavailableStatus(vehicle.status) ||
        isResourceUnavailableStatus(vehicle.availability) ||
        isResourceUnavailableStatus(vehicle.assignment_status);
      const isBusy =
        !isCurrent &&
        (busyTripVehicleIds.has(vehicle.id) ||
          Boolean(vehicle.active_trip) ||
          isResourceBusyStatus(vehicle.status) ||
          isResourceBusyStatus(vehicle.availability) ||
          isResourceBusyStatus(vehicle.assignment_status));
      const designatedToOther = Boolean(
        vehicle.designated_driver_id &&
          selectedDriverId &&
          String(vehicle.designated_driver_id) !== String(selectedDriverId)
      );
      return {
        vehicle,
        eligible: !isDown && !isBusy && !tooSmall && !designatedToOther,
        reason: designatedToOther
          ? `Designated to ${vehicle.designated_driver_name || "another driver"}`
          : isDown
            ? String(vehicle.status || vehicle.availability || "Unavailable")
            : tooSmall
              ? `Capacity ${capacity} kg < ${assignTarget?.loadKg} kg`
              : isBusy
                ? "On active trip"
                : isCurrent
                  ? "Currently assigned"
                  : vehicle.designated_driver_id === selectedDriverId && selectedDriverId
                    ? "Driver's designated unit"
                    : "Available",
      };
    });
  }, [assignTarget, busyTripVehicleIds, selectedDriverId, vehicles]);

  const handleSelectDriver = useCallback(
    (nextDriverId: string) => {
      setSelectedDriverId(nextDriverId);
      setAssignError("");
      if (!nextDriverId) return;
      const driverObj = drivers.find((d) => d.id === nextDriverId);
      const designatedId = driverObj?.designated_vehicle_id || null;
      if (designatedId && vehicles.some((v) => v.id === designatedId)) {
        setSelectedVehicleId(designatedId);
      }
    },
    [drivers, vehicles]
  );

  const selectedDriverObj = useMemo(
    () => drivers.find((d) => d.id === selectedDriverId) || null,
    [drivers, selectedDriverId]
  );
  const selectedVehicleObj = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || null,
    [selectedVehicleId, vehicles]
  );
  const selectedVehicleCategory = useMemo(
    () => (selectedVehicleObj ? classifyVehicleCategory(selectedVehicleObj.vehicle_type ?? selectedVehicleObj.vehicleType) : null),
    [selectedVehicleObj]
  );
  const selectedCoverageRule = selectedVehicleCategory ? policy.categories[selectedVehicleCategory] : null;
  const isSelectedVehicleDesignated = Boolean(
    selectedDriverObj?.designated_vehicle_id &&
      selectedVehicleObj &&
      selectedDriverObj.designated_vehicle_id === selectedVehicleObj.id
  );

  const saveDesignatedVehicle = async (driverId: string, vehicleId: string | null) => {
    setDesignatedBusyId(driverId);
    setDesignatedError("");
    try {
      await fetchJson("/api/drivers/designated-vehicle", {
        method: "PUT",
        body: JSON.stringify({ driverId, vehicleId: vehicleId || null }),
      });
      await loadQueue(true);
      setNotice(vehicleId ? "Designated vehicle updated." : "Designated vehicle released.");
    } catch (reason) {
      setDesignatedError(reason instanceof Error ? reason.message : "Unable to update designated vehicle.");
    } finally {
      setDesignatedBusyId(null);
    }
  };

  const openAssignmentModal = useCallback(
    (item: QueueItem) => {
      setAssignTarget(item);
      setAssignError("");
      setSelectedDriverId(item.driverId || "");
      setSelectedVehicleId(item.vehicleId || "");
    },
    []
  );

  // Auto-open assignment modal if navigated with ?routePlanId=...
  useEffect(() => {
    if (loading || !initialRoutePlanId || autoOpenedRouteIdRef.current === initialRoutePlanId) return;
    const match = queueItems.find((item) => item.routePlanId === initialRoutePlanId);
    if (match) {
      autoOpenedRouteIdRef.current = initialRoutePlanId;
      openAssignmentModal(match);
    }
  }, [initialRoutePlanId, loading, openAssignmentModal, queueItems]);

  const submitAssignment = async () => {
    if (!assignTarget || savingAssignment) return;
    if (!selectedDriverId || !selectedVehicleId) {
      setAssignError("Select both an available driver and an eligible vehicle.");
      return;
    }

    setSavingAssignment(true);
    setAssignError("");
    try {
      let dispatchBookingId = assignTarget.bookingId;
      if (!dispatchBookingId) {
        if (!assignTarget.routePlanId) {
          throw new Error("Missing route plan reference for dispatch creation.");
        }
        const createdBooking = (await fetchJson("/api/bookings/saved-routes", {
          method: "POST",
          body: JSON.stringify({ route_plan_id: assignTarget.routePlanId }),
        })) as { id?: string; booking?: { id?: string } };
        dispatchBookingId = String(createdBooking?.booking?.id || createdBooking?.id || "");
        if (!dispatchBookingId) {
          throw new Error("Dispatch record ID was not returned for this planned route.");
        }
      }

      const driverObj = drivers.find((d) => d.id === selectedDriverId);
      const vehicleObj = vehicles.find((v) => v.id === selectedVehicleId);
      const assignmentRes = (await fetchJson(`/api/bookings/${encodeURIComponent(dispatchBookingId)}/assignment`, {
        method: "PATCH",
        body: JSON.stringify({
          driver_id: selectedDriverId,
          vehicle_id: selectedVehicleId,
          driver_name: driverObj?.full_name || null,
          vehicle_plate: vehicleObj?.plate_number || vehicleObj?.plateNumber || null,
        }),
      })) as { trip_id?: string | null };

      const assignedDriverLabel = driverObj?.full_name || selectedDriverId;
      const assignedVehicleLabel = vehicleObj?.plate_number || vehicleObj?.plateNumber || selectedVehicleId;
      setNotice(`Assigned ${assignedDriverLabel} (${assignedVehicleLabel}) to "${assignTarget.title}".`);
      setAssignTarget(null);
      await loadQueue(true);
      await onAssignmentComplete?.(assignmentRes?.trip_id || null);
    } catch (reason) {
      setAssignError(reason instanceof Error ? reason.message : "Unable to complete driver and vehicle assignment.");
    } finally {
      setSavingAssignment(false);
    }
  };

  const cancelPlannedDispatch = async (item: QueueItem) => {
    if (!item.bookingId || cancellingId) return;
    if (!window.confirm(`Cancel dispatch "${item.title}"? This releases any assigned driver/vehicle and records a Cancelled audit entry.`)) {
      return;
    }
    setCancellingId(item.key);
    setError("");
    try {
      await fetchJson(`/api/bookings/${encodeURIComponent(item.bookingId)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "cancel", reason: "Cancelled from VRDS Dispatch & Assignment" }),
      });
      setNotice(`Dispatch "${item.title}" cancelled.`);
      await loadQueue(true);
      await onAssignmentComplete?.(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to cancel dispatch.");
    } finally {
      setCancellingId("");
    }
  };

  const filteredQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queueItems.filter((item) => {
      if (queueFilter === "needs-assignment" && !item.needsAssignment) return false;
      if (queueFilter === "assigned" && item.needsAssignment) return false;
      if (purposeFilter !== "all" && item.purpose !== purposeFilter) return false;
      if (!q) return true;
      return [
        item.title,
        item.routePlanId,
        item.bookingId,
        item.tripId,
        item.pickup,
        item.destination,
        item.driverName,
        item.vehiclePlate,
        item.cargoSummary,
        ...item.linkedRequestsSummary,
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [purposeFilter, queueFilter, queueItems, search]);

  const availableDriverCount = driverAvailability.filter((d) => d.eligible).length;
  const availableVehicleCount = vehicleAvailability.filter((v) => v.eligible).length;

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Assignment summary">
        <article className="flex items-center gap-3 rounded-2xl border border-rose-100 bg-white p-4 shadow-[0_4px_16px_rgba(190,24,93,0.04)]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Route className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Awaiting Assignment</p>
            <p className="mt-0.5 text-xl font-extrabold text-slate-900 tabular-nums">{loading ? "—" : unassignedCount}</p>
          </div>
        </article>
        <article className="flex items-center gap-3 rounded-2xl border border-rose-100 bg-white p-4 shadow-[0_4px_16px_rgba(190,24,93,0.04)]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Assigned Dispatches</p>
            <p className="mt-0.5 text-xl font-extrabold text-slate-900 tabular-nums">
              {loading ? "—" : queueItems.length - unassignedCount}
            </p>
          </div>
        </article>
        <article className="flex items-center gap-3 rounded-2xl border border-rose-100 bg-white p-4 shadow-[0_4px_16px_rgba(190,24,93,0.04)]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
            <UserRound className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Available Drivers</p>
            <p className="mt-0.5 text-xl font-extrabold text-slate-900 tabular-nums">{loading ? "—" : availableDriverCount}</p>
          </div>
        </article>
        <article className="flex items-center gap-3 rounded-2xl border border-rose-100 bg-white p-4 shadow-[0_4px_16px_rgba(190,24,93,0.04)]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
            <Truck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ready Vehicles</p>
            <p className="mt-0.5 text-xl font-extrabold text-slate-900 tabular-nums">{loading ? "—" : availableVehicleCount}</p>
          </div>
        </article>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-100 bg-rose-50/60 px-4 py-2.5 text-xs text-rose-900">
        <span>
          <strong>Automatic Vehicle &amp; Coverage Rules:</strong> Selecting a driver auto-populates their designated motorcycle/vehicle. Motorcycles cover 1–2 nearby barangays/day with multi-batch replenishment; Cars, Vans/L300s &amp; Trucks cover wider multi-district routes.
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setDesignatedError("");
                setShowDesignatedModal(true);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-700 px-3 py-1 font-bold text-white hover:bg-rose-800"
            >
              Designated Vehicles
            </button>
          )}
          <a
            href="/driver/performance"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1 font-bold text-rose-700 hover:bg-rose-50"
          >
            Driver Performance &amp; Incentives <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </span>
          <button type="button" onClick={() => void loadQueue(true)} className="font-bold underline">
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <Check className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-[0_5px_20px_rgba(190,24,93,0.045)]">
        <div className="flex flex-col gap-3 border-b border-rose-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Planned Routes &amp; Resource Assignment Queue</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Routes created in Route Planning appear here automatically so dispatchers can assign eligible Airship Express drivers and vehicles.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-52 flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search route, driver, vehicle, ref…"
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs outline-none focus:border-rose-300 focus:bg-white focus:ring-2 focus:ring-rose-100"
              />
            </label>
            <select
              aria-label="Filter assignment state"
              value={queueFilter}
              onChange={(e) => setQueueFilter(e.target.value as QueueFilter)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-rose-300"
            >
              <option value="all">All planned dispatches</option>
              <option value="needs-assignment">Needs assignment</option>
              <option value="assigned">Assigned / Reassign</option>
            </select>
            <select
              aria-label="Filter transport purpose"
              value={purposeFilter}
              onChange={(e) => setPurposeFilter(e.target.value as PurposeFilter)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-rose-300"
            >
              <option value="all">All transport types</option>
              <option value="Company Supply">Company Supply</option>
              <option value="Business Parcel">Business Parcel</option>
            </select>
            <button
              type="button"
              onClick={() => void loadQueue(true)}
              disabled={refreshing}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-100 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-rose-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-16 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : filteredQueue.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Route className="mx-auto h-9 w-9 text-rose-300" />
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              {queueItems.length ? "No dispatches match these filters" : "No planned routes waiting for assignment"}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              {queueItems.length
                ? "Adjust your search or status filter."
                : "Select approved requests in Supply Operations and save an optimized route in Route Planning to dispatch it here."}
            </p>
            <a
              href="/vrds/route-planning"
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
            >
              Open Route Planning <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Planned Route &amp; Type</th>
                  <th className="px-4 py-3">Origin → Destination</th>
                  <th className="px-4 py-3">Requests / Cargo</th>
                  <th className="px-4 py-3">Schedule</th>
                  <th className="px-4 py-3">Assigned Driver &amp; Vehicle</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueue.map((item) => {
                  const highlighted = Boolean(initialRoutePlanId && item.routePlanId === initialRoutePlanId);
                  return (
                    <tr
                      key={item.key}
                      className={`align-top transition ${highlighted ? "bg-rose-50/60" : "hover:bg-rose-50/25"}`}
                    >
                      <td className="max-w-[250px] px-4 py-3.5">
                        <p className="truncate font-bold text-slate-900">{item.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              item.purpose === "Company Supply"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-sky-50 text-sky-700"
                            }`}
                          >
                            {item.purpose}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                            {item.routeType}
                          </span>
                          {item.vehicleTypeHint && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                              Pref: {item.vehicleTypeHint}
                            </span>
                          )}
                        </div>
                        {item.routePlanId && (
                          <p className="mt-1 font-mono text-[10px] text-slate-400">Plan {item.routePlanId}</p>
                        )}
                      </td>
                      <td className="max-w-[260px] px-4 py-3.5">
                        <p className="flex items-start gap-1.5 font-semibold text-slate-800">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                          <span className="line-clamp-1">{item.pickup}</span>
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 pl-5 text-[11px] text-slate-600">
                          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="line-clamp-1">{item.destination}</span>
                        </p>
                        <p className="mt-1 pl-5 text-[10px] text-slate-400">
                          {item.stopCount > 0 ? `${item.stopCount} stop(s)` : "Direct"}
                          {item.distanceKm ? ` · ${item.distanceKm.toFixed(1)} km` : ""}
                          {item.durationMin ? ` · ${Math.round(item.durationMin)} min` : ""}
                        </p>
                      </td>
                      <td className="max-w-[230px] px-4 py-3.5">
                        {item.linkedRequestsSummary.length > 0 && (
                          <div className="mb-1 flex flex-wrap gap-1">
                            {item.linkedRequestsSummary.map((label, idx) => (
                              <span
                                key={`${item.key}-req-${idx}`}
                                className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800"
                              >
                                <Building2 className="h-2.5 w-2.5" />
                                {label}
                              </span>
                            ))}
                          </div>
                        )}
                        <p className="line-clamp-2 text-[11px] text-slate-600">{item.cargoSummary}</p>
                        {item.loadKg > 0 && (
                          <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                            <Package className="mr-1 inline h-3 w-3 text-rose-400" />
                            {item.loadKg} kg
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <p className="flex items-center gap-1 font-medium text-slate-800">
                          <CalendarClock className="h-3.5 w-3.5 text-rose-400" />
                          {fmtDate(item.scheduledAt)}
                        </p>
                        <p className="mt-1 text-[10px] font-semibold uppercase text-slate-500">
                          {item.priority} priority
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        {item.driverId && item.vehicleId ? (
                          <div>
                            <p className="font-semibold text-slate-900">{item.driverName || item.driverId}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-rose-700">
                              {item.vehiclePlate || item.vehicleId}
                            </p>
                          </div>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            item.needsAssignment
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {item.statusLabel}
                        </span>
                        {item.tripId && (
                          <p className="mt-1 font-mono text-[10px] text-slate-400">{item.tripId}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAssignmentModal(item)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-3 font-semibold text-white hover:bg-rose-800"
                          >
                            <Truck className="h-3.5 w-3.5" />
                            {item.needsAssignment ? "Assign" : "Reassign"}
                          </button>
                          {item.tripId && onViewActiveTrip && (
                            <button
                              type="button"
                              onClick={() => onViewActiveTrip(item.tripId!)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              Live Map
                            </button>
                          )}
                          {item.bookingId && item.canCancel && (
                            <button
                              type="button"
                              disabled={cancellingId === item.key}
                              onClick={() => void cancelPlannedDispatch(item)}
                              className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-700 disabled:opacity-50"
                            >
                              {cancellingId === item.key ? "Cancelling…" : "Cancel"}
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
        )}
      </section>

      {assignTarget && (
        <div
          className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingAssignment) setAssignTarget(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="dispatch-assign-modal-title"
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-rose-100 px-5 py-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">
                  VRDS Driver &amp; Vehicle Assignment
                </span>
                <h3 id="dispatch-assign-modal-title" className="mt-1 text-base font-extrabold text-slate-900">
                  {assignTarget.title}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {assignTarget.pickup} → {assignTarget.destination}
                  {assignTarget.loadKg > 0 ? ` · ${assignTarget.loadKg} kg` : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={savingAssignment}
                onClick={() => setAssignTarget(null)}
                aria-label="Close assignment modal"
                className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {assignTarget.linkedRequestsSummary.length > 0 && (
                <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-rose-700">
                    Connected Portal Requests
                  </p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {assignTarget.linkedRequestsSummary.join(" · ")}
                  </p>
                </div>
              )}

              {assignError && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{assignError}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="font-bold text-slate-800">Select Airship Express Driver *</span>
                  <select
                    value={selectedDriverId}
                    onChange={(e) => handleSelectDriver(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                  >
                    <option value="">Choose available driver…</option>
                    {driverAvailability.map(({ driver, eligible, reason }) => (
                      <option key={driver.id} value={driver.id} disabled={!eligible}>
                        {driver.full_name || driver.email || driver.id}
                        {driver.designated_vehicle ? ` · ${driver.designated_vehicle.plate_number} (${driver.designated_vehicle.vehicle_type})` : ""} [{reason}]
                      </option>
                    ))}
                  </select>
                  <span className="block text-[11px] text-slate-500">
                    {availableDriverCount} of {driverAvailability.length} Airship Express driver(s) available
                  </span>
                </label>

                <label className="block space-y-1.5">
                  <span className="font-bold text-slate-800">
                    Select Airship Express Vehicle *{assignTarget.vehicleTypeHint ? ` (Rec: ${assignTarget.vehicleTypeHint})` : ""}
                  </span>
                  <select
                    value={selectedVehicleId}
                    onChange={(e) => setSelectedVehicleId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                  >
                    <option value="">Choose eligible vehicle…</option>
                    {vehicleAvailability.map(({ vehicle, eligible, reason }) => (
                      <option key={vehicle.id} value={vehicle.id} disabled={!eligible}>
                        {vehicle.plate_number || vehicle.plateNumber || vehicle.id} ·{" "}
                        {vehicle.vehicle_type || vehicle.vehicleType || "Vehicle"} ·{" "}
                        {vehicle.capacity_kg ?? vehicle.capacityKg ?? 0} kg [{reason}]
                      </option>
                    ))}
                  </select>
                  <span className="block text-[11px] text-slate-500">
                    {availableVehicleCount} of {vehicleAvailability.length} Airship Express vehicle(s) eligible
                  </span>
                </label>
              </div>

              {selectedVehicleObj && selectedCoverageRule && (
                <div
                  className={`rounded-xl border p-3.5 ${
                    selectedVehicleCategory === "motorcycle"
                      ? "border-pink-200 bg-pink-50/60 text-pink-950"
                      : "border-indigo-200 bg-indigo-50/60 text-indigo-950"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide">
                      {isSelectedVehicleDesignated ? "Designated Vehicle Auto-Populated · " : ""}
                      {selectedCoverageRule.label} Coverage Rules
                    </p>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold ring-1 ring-current/20">
                      {selectedVehicleObj.plate_number || selectedVehicleObj.plateNumber || selectedVehicleObj.id} ·{" "}
                      {Number(selectedVehicleObj.capacity_kg ?? selectedVehicleObj.capacityKg ?? selectedCoverageRule.maxBatchWeightKg)} kg
                    </span>
                  </div>
                  {selectedVehicleCategory === "motorcycle" ? (
                    <div className="mt-1.5 space-y-1 text-[11px]">
                      <p>
                        Concentrated coverage: <strong>max {selectedCoverageRule.maxAreasPerDriverPerDay ?? 2} nearby barangays/day</strong> ·
                        Multi-batch replenishment allowed within{" "}
                        <strong>{selectedCoverageRule.maxBatchWeightKg} kg/batch</strong> &amp; {selectedCoverageRule.maxWorkingHoursPerDay} hrs.
                      </p>
                      {assignTarget.routeBarangays.length > 0 && (
                        <p className={assignTarget.routeBarangays.length > (selectedCoverageRule.maxAreasPerDriverPerDay ?? 2) ? "font-bold text-rose-700" : ""}>
                          Route areas ({assignTarget.routeBarangays.length}): {assignTarget.routeBarangays.join(", ")}
                          {assignTarget.routeBarangays.length > (selectedCoverageRule.maxAreasPerDriverPerDay ?? 2)
                            ? " — exceeds motorcycle daily area limit; select a Van/L300/Truck or split into concentrated batches."
                            : ""}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px]">
                      {selectedCoverageRule.coverageMode === "regional_bulk" ? "Regional / Bulk coverage" : "Multi-district route coverage"} ·
                      Max batch weight {selectedCoverageRule.maxBatchWeightKg} kg · Target {selectedCoverageRule.dailyParcelTarget} parcels/day ·
                      Route load {assignTarget.loadKg} kg.
                    </p>
                  )}
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                disabled={savingAssignment}
                onClick={() => setAssignTarget(null)}
                className="h-9 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingAssignment || !selectedDriverId || !selectedVehicleId}
                onClick={() => void submitAssignment()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-700 px-4 text-xs font-semibold text-white shadow-sm hover:bg-rose-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {savingAssignment ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Assigning…
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" /> Confirm Driver &amp; Vehicle Assignment
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      )}
      {showDesignatedModal && isAdmin && (
        <div
          className="fixed inset-0 z-[1550] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-sm sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !designatedBusyId) setShowDesignatedModal(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-rose-100 px-5 py-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">Admin Vehicle Ownership</span>
                <h3 className="mt-0.5 text-base font-extrabold text-slate-900">Designated Driver ↔ Vehicle Assignments</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Link drivers to their persistent designated motorcycle or vehicle. Conflicts are automatically prevented.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDesignatedModal(false)}
                className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              {designatedError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-800">
                  {designatedError}
                </div>
              )}
              <table className="w-full border-collapse text-left">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Driver</th>
                    <th className="px-3 py-2.5">Designated Vehicle</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drivers.map((driver) => {
                    const currentId = driver.designated_vehicle_id || "";
                    return (
                      <tr key={driver.id}>
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-slate-900">{driver.full_name || driver.email || driver.id}</p>
                          <p className="text-[10px] text-slate-500">{driver.email || ""}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            aria-label={`Designated vehicle for ${driver.full_name || driver.id}`}
                            disabled={designatedBusyId === driver.id}
                            value={currentId}
                            onChange={(e) => void saveDesignatedVehicle(driver.id, e.target.value || null)}
                            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-rose-400"
                          >
                            <option value="">No designated vehicle</option>
                            {vehicles.map((v) => {
                              const ownedByOther = Boolean(v.designated_driver_id && v.designated_driver_id !== driver.id);
                              return (
                                <option key={v.id} value={v.id} disabled={ownedByOther}>
                                  {v.plate_number || v.plateNumber || v.id} · {v.vehicle_type || v.vehicleType || "Vehicle"} · {v.capacity_kg ?? v.capacityKg ?? 0} kg
                                  {ownedByOther ? ` (Designated to ${v.designated_driver_name})` : ""}
                                </option>
                              );
                            })}
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {currentId ? (
                            <button
                              type="button"
                              disabled={designatedBusyId === driver.id}
                              onClick={() => void saveDesignatedVehicle(driver.id, null)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-700 disabled:opacity-50"
                            >
                              Release
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">Unlinked</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
