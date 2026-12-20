"use client";

import { useEffect, useMemo, useState } from "react";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";
import dynamic from "next/dynamic";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { optimizeRoute, SAMPLE_OPTIMIZATION_PAYLOAD } from "../../../lib/optimize";
import { getBookings, getDrivers, getTrips, getVehicles } from "../../../lib/api";
import { useParcelStore } from "../../../lib/parcelStore";
import { useNow } from "../../../lib/useNow";
import { listCourierWarehouses } from "../../../lib/courierWarehouses";
import type { Parcel } from "../../../lib/parcelTypes";
import { getTripDisplayStatus, isTripActiveWorkflow, isTripReturnedWorkflow, isTripReturningWorkflow } from "../../../lib/tripWorkflow";
import {
  METRO_MANILA_MAP_CENTER,
  METRO_MANILA_MAP_DEFAULT_ZOOM,
  METRO_MANILA_MAP_MIN_ZOOM,
  OPENSTREETMAP_TILE_MAX_ZOOM,
} from "../../../lib/metroManilaGeo";
import airshipLogo from "../../../../../public/ftm/airship-logo.png";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import GlobalFooter from "../../../components/global/GlobalFooter";

const LeafletMap = dynamic(() => import("../../../components/map/LeafletMap"), { ssr: false });

import RoleRestricted from "../../../components/global/RoleRestricted";

export type DashboardVehicle = {
  id?: string;
  status?: string;
  plate_number?: string;
  plateNumber?: string;
  last_location_lat?: number;
  last_location_lng?: number;
  locationLat?: number;
  locationLng?: number;
  vehicleType?: string;
  capacityKg?: number;
};

export type DashboardTrip = {
  id?: string;
  status?: string;
  updated_at?: string;
  updatedAt?: string;
  vehicle_id?: string;
  vehicleId?: string;
  from_location?: string;
  to_location?: string;
  fromLocation?: string;
  toLocation?: string;
  createdAt?: string;
  loadKg?: number;
  driver_id?: string | null;
  driverId?: string | null;
  route_plan_id?: string | null;
  routePlanId?: string | null;
};

export type DashboardBooking = {
  id?: string;
  pickup_location?: string;
  dropoff_location?: string;
  status?: string;
  created_at?: string;
  driver_id?: string | null;
  driverId?: string | null;
  vehicle_id?: string | null;
  vehicleId?: string | null;
  route_plan_id?: string | null;
  routePlanId?: string | null;
};

type VrdsDashboardSnapshot = {
  counts?: {
    vehicles?: number;
    trips?: number;
    bookings?: number;
    drivers?: number;
    parcels?: number;
  };
  vehicles?: Array<{ id?: string; status?: string; plate_number?: string; plateNumber?: string; last_location_lat?: number; last_location_lng?: number; locationLat?: number; locationLng?: number; fuel_efficiency?: number; fuelEfficiency?: number }>;
  trips?: Array<{ id?: string; trip_id?: string; status?: string; updated_at?: string; vehicle_id?: string; from_location?: string; to_location?: string }>;
  bookings?: DashboardBooking[];
  drivers?: Array<{ id?: string; full_name?: string }>;
  parcels?: Array<{
    id?: string;
    status?: string;
    parcel_status?: string;
    route_plan_id?: string | null;
    routePlanId?: string | null;
    route_id?: string | null;
    routeId?: string | null;
    trip_id?: string | null;
    tripId?: string | null;
    booking_id?: string | null;
    bookingId?: string | null;
    fuel_efficiency?: number;
    fuelEfficiency?: number;
    created_at?: string;
    createdAt?: string;
    updated_at?: string;
    updatedAt?: string;
  }>;
};

type DashboardParcel = Omit<Parcel, "status"> & {
  status: Parcel["status"] | "Unknown";
  createdAt?: string;
  created_at?: string;
  updatedAt?: string;
  updated_at?: string;
  parcel_status?: string;
  tracking_number?: string;
  dest_lat?: number | string | null;
  dest_lng?: number | string | null;
  dropoffLatitude?: number | string | null;
  dropoffLongitude?: number | string | null;
  dropoff_latitude?: number | string | null;
  dropoff_longitude?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  lat?: number | string | null;
  lng?: number | string | null;
};

const TERMINAL_STATUS_PATTERN = /delivered|completed|cancelled|canceled|closed|failed|rejected|finished|returned/i;
const ACTIVE_TRIP_STATUS_PATTERN = /in[_ ]?transit|transit|active|assigned|scheduled|planned|queued|moving|dispatch|en route|driver assigned|vehicle assigned/i;
const DASHBOARD_PARCEL_STATUSES = new Set(["picked_up", "booked", "in_transit", "delivered", "delayed", "returned", "cancelled"]);

function normalizeRecordStatus(status: unknown) {
  return String(status ?? "").trim().toLowerCase().replace(/\s+/g, "_");
}

function isActiveTrip(trip: Record<string, unknown>) {
  return isTripActiveWorkflow(trip);
}

export default function VrdsDashboardPage() {
  const now = useNow();
  const [scrambleStatus, setScrambleStatus] = useState<string | null>(null);
  const [alertActionMessage, setAlertActionMessage] = useState<string | null>(null);
  const [optimizationMessage, setOptimizationMessage] = useState<string | null>(null);
  useAutoDismissNotice(scrambleStatus, setScrambleStatus, null);
  useAutoDismissNotice(alertActionMessage, setAlertActionMessage, null);
  useAutoDismissNotice(optimizationMessage, setOptimizationMessage, null);
  const [optimizing, setOptimizing] = useState(false);
  const [showMetricValues, setShowMetricValues] = useState(false);
  const [dashboardScope, setDashboardScope] = useState<"active" | "archived" | "all">("active");
  const [snapshot, setSnapshot] = useState<VrdsDashboardSnapshot>({ vehicles: [], trips: [], bookings: [], drivers: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { parcels: storeParcels } = useParcelStore({ history: true });

  useEffect(() => {
    const handleMetricVisibilityShortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey) return;

      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        setShowMetricValues(true);
      }

      if (event.key.toLowerCase() === "h") {
        event.preventDefault();
        setShowMetricValues(false);
      }
    };

    window.addEventListener("keydown", handleMetricVisibilityShortcut);
    return () => window.removeEventListener("keydown", handleMetricVisibilityShortcut);
  }, []);

  const handleScramble = () => {
    setScrambleStatus("Backup rider dispatched. Monitoring response.");
    setAlertActionMessage(null);
    setOptimizationMessage(null);
  };

  const handleAlertAction = (label: string) => {
    setAlertActionMessage(`"${label}" action triggered.`);
    setScrambleStatus(null);
    setOptimizationMessage(null);
  };

  const handleReroute = async () => {
    setOptimizing(true);
    setOptimizationMessage(null);
    try {
      const result = await optimizeRoute(SAMPLE_OPTIMIZATION_PAYLOAD);
      const optimizerName = result.engine === "or-tools" ? "OR-Tools" : "Local heuristic";
      setOptimizationMessage(
        `${optimizerName} optimized route with ${result.orderedStopIds.length} stops. ETA ${result.etaMinutes} min.${result.fallbackReason ? ` ${result.fallbackReason}` : ""}`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown optimization error.";
      setOptimizationMessage(`Route optimization failed: ${message}`);
    } finally {
      setOptimizing(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadSnapshot = () => Promise.all([getVehicles(), getTrips(), getBookings(), getDrivers()])
      .then(([vehiclesData, tripsData, bookingsData, driversData]) => {
        if (!active) return;
        const toArray = (value: unknown): unknown[] => {
          if (Array.isArray(value)) return value;
          if (value && typeof value === "object" && Array.isArray((value as { data?: unknown }).data)) {
            return (value as { data: unknown[] }).data;
          }
          return [];
        };
        const vehicles = toArray(vehiclesData);
        const trips = toArray(tripsData);
        const bookings = toArray(bookingsData);
        const drivers = toArray(driversData);
        setSnapshot({
          vehicles: vehicles as VrdsDashboardSnapshot["vehicles"],
          trips: trips as VrdsDashboardSnapshot["trips"],
          bookings: bookings as VrdsDashboardSnapshot["bookings"],
          drivers: drivers as VrdsDashboardSnapshot["drivers"],
          counts: {
            vehicles: vehicles.length,
            trips: trips.length,
            bookings: bookings.length,
            drivers: drivers.length,
          },
        });
        setLoadError(null);
      })
      .catch((error: unknown) => {
        console.error("Failed to load fleet snapshot:", error);
        if (active) setLoadError(error instanceof Error ? error.message : "Unable to load fleet records.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    void loadSnapshot();
    const intervalId = window.setInterval(() => void loadSnapshot(), 5000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [reloadKey]);

  const vehicles = (snapshot.vehicles ?? []).map((vehicle) => ({
    ...vehicle,
    status: vehicle.status ?? "Unknown",
    locationLat: vehicle.locationLat ?? vehicle.last_location_lat,
    locationLng: vehicle.locationLng ?? vehicle.last_location_lng,
  }));
  const allTrips = snapshot.trips ?? [];
  const trips = allTrips.filter(isActiveTrip);
  const bookings = snapshot.bookings ?? [];
  const dashboardParcels = storeParcels
    .filter((parcel) => {
      const record = parcel as typeof parcel & { parcel_status?: string };
      return DASHBOARD_PARCEL_STATUSES.has(normalizeRecordStatus(record.status ?? record.parcel_status));
    })
    .map((parcel): DashboardParcel => {
      const record = parcel as DashboardParcel;
      return {
        ...record,
        status: record.status ?? "Unknown",
        receivedAt: record.receivedAt || record.createdAt || record.created_at || "",
        createdAt: record.createdAt ?? record.created_at,
        updatedAt: record.updatedAt ?? record.updated_at,
      };
    });
  const activeTripIds = new Set(trips.map((trip) => String(trip.id ?? trip.trip_id ?? "")).filter(Boolean));
  const activeBookingIds = new Set(bookings
    .filter((booking) => !TERMINAL_STATUS_PATTERN.test(String(booking.status ?? "")))
    .map((booking) => String(booking.id ?? ""))
    .filter(Boolean));
  const activeParcels = dashboardParcels.filter((parcel) => {
    const receivedAt = parcel.receivedAt ? new Date(parcel.receivedAt).getTime() : now;
    return (
      now - receivedAt < 1000 * 60 * 60 * 24 * 7 ||
      (parcel.tripId && activeTripIds.has(String(parcel.tripId))) ||
      (parcel.bookingId && activeBookingIds.has(String(parcel.bookingId)))
    );
  });
  const archivedParcels = dashboardParcels.filter((parcel) => !activeParcels.includes(parcel));
  const parcels = dashboardScope === "all"
    ? dashboardParcels
    : dashboardScope === "archived"
      ? archivedParcels
      : activeParcels;
  const canonicalParcelStatus = (status: unknown) => normalizeRecordStatus(status || "received");
  const parcelStatusCounts = parcels.reduce(
    (counts, parcel) => {
      const record = parcel as typeof parcel & { parcel_status?: string };
      const status = canonicalParcelStatus(record.status ?? record.parcel_status);
      if (["in_transit", "transit", "dispatched", "dispatch", "delivering"].includes(status)) counts.inTransit += 1;
      else if (["booked", "assigned", "assigned_to_route", "out_for_pickup"].includes(status)) counts.booked += 1;
      else if (["picked_up", "pickedup"].includes(status)) counts.pickedUp += 1;
      else if (["delivered", "completed"].includes(status)) counts.delivered += 1;
      else if (["returned", "returned_to_origin"].includes(status)) counts.returned += 1;
      else if (["delayed", "late", "exception"].includes(status)) counts.delayed += 1;
      else if (["cancelled", "canceled"].includes(status)) counts.cancelled += 1;
      return counts;
    },
    { booked: 0, pickedUp: 0, inTransit: 0, delivered: 0, returned: 0, delayed: 0, cancelled: 0 }
  );
  const totalVehicles = snapshot.counts?.vehicles ?? vehicles.length;
  const totalParcels = parcels.length;
  const activeTrips = trips.length;
  const inTransitParcels = parcelStatusCounts.inTransit;
  const pickedUpParcels = parcelStatusCounts.pickedUp;
  const bookedParcels = parcelStatusCounts.booked;
  const delayedParcels = parcelStatusCounts.delayed;
  const activeVehicles = vehicles.filter((vehicle) => /active|available|ready|assigned|transit|in transit/i.test(vehicle.status ?? "")).length;
  const parcelShare = (count: number) => totalParcels > 0 ? `${((count / totalParcels) * 100).toFixed(1)}%` : "—";
  const activeVehicleShare = totalVehicles > 0 ? `${((activeVehicles / totalVehicles) * 100).toFixed(1)}%` : "—";
  const fuelEfficiencyValues = vehicles
    .map((vehicle) => Number(vehicle.fuelEfficiency ?? vehicle.fuel_efficiency))
    .filter((value) => Number.isFinite(value) && value > 0);
  const averageFuelEfficiency = fuelEfficiencyValues.length > 0
    ? `${(fuelEfficiencyValues.reduce((sum, value) => sum + value, 0) / fuelEfficiencyValues.length).toFixed(1)} km/L`
    : "0 km/L";
  const liveMapMarkers = [
    {
      id: "airship-origin",
      position: { lat: 14.5995, lng: 120.9842 },
      color: "#b80049",
      label: "Airship Express Origin",
      isHub: true,
      meta: {
        title: "Airship Express",
        subtitle: "Company origin / main hub",
        details: (
          <div className="space-y-2 text-xs text-slate-600">
            <img src={airshipLogo.src} alt="Airship Express" className="h-10 w-auto max-w-[150px] object-contain" />
            <div>Origin and dispatch hub</div>
            <div>Binondo, Manila</div>
          </div>
        ),
      },
    },
    ...listCourierWarehouses().map((warehouse) => {
      const courierImage = "/ftm/images/airship.png";
      return {
        id: `warehouse-${warehouse.id}`,
        position: { lat: warehouse.lat, lng: warehouse.lng },
        color: "#8b5cf6",
        label: warehouse.name,
        isHub: true,
        meta: {
          title: warehouse.name,
          subtitle: `${warehouse.courier} warehouse`,
          details: (
            <div className="space-y-2 text-xs text-slate-600">
              <img src={courierImage} alt={warehouse.courier} className="h-9 w-24 rounded border border-slate-100 bg-white object-contain p-1" />
              <div>Courier: {warehouse.courier}</div>
              <div>Service city: {warehouse.city}</div>
              <div>Warehouse coordinates: {warehouse.lat.toFixed(6)}, {warehouse.lng.toFixed(6)}</div>
            </div>
          ),
        },
      };
    }),
    ...vehicles
      .filter((vehicle) => /active|available|ready|assigned|transit|in transit/i.test(vehicle.status ?? ""))
      .filter((vehicle) => Number.isFinite(Number(vehicle.locationLat)) && Number.isFinite(Number(vehicle.locationLng)))
      .map((vehicle, index) => ({
        id: `vehicle-${vehicle.id || index}`,
        position: { lat: Number(vehicle.locationLat), lng: Number(vehicle.locationLng) },
        color: "#b80049",
        label: `Vehicle ${vehicle.plateNumber || vehicle.plate_number || vehicle.id || index + 1}`,
        meta: {
          title: vehicle.plateNumber || vehicle.plate_number || vehicle.id || "Vehicle",
          subtitle: "Active fleet vehicle",
          details: <div className="text-xs text-slate-600">Status: {vehicle.status || "Unknown"}</div>,
        },
      })),
    ...activeParcels
      .map((parcel, index) => {
        const lat = Number(parcel.dest_lat ?? parcel.destLat ?? parcel.dropoff_latitude ?? parcel.dropoffLatitude ?? parcel.latitude ?? parcel.lat);
        const lng = Number(parcel.dest_lng ?? parcel.destLng ?? parcel.dropoff_longitude ?? parcel.dropoffLongitude ?? parcel.longitude ?? parcel.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
        return {
          id: `parcel-${parcel.id || index}`,
          position: { lat, lng },
          color: "#3b82f6",
          label: `Parcel ${parcel.tracking_number || parcel.trackingNumber || parcel.id || index + 1}`,
          meta: {
            title: parcel.tracking_number || parcel.trackingNumber || parcel.id || "Active parcel",
            subtitle: "Active parcel destination",
            details: <div className="text-xs text-slate-600">Status: {parcel.status || "Unknown"}</div>,
          },
        };
      })
      .filter((marker): marker is NonNullable<typeof marker> => marker !== null),
    ];
  const displayMetricValue = (value: string) => showMetricValues ? value : "****";
  const criticalTrips = trips.filter((trip) => {
    const rec = trip as Record<string, unknown>;
    if (isTripReturningWorkflow(rec) || isTripReturnedWorkflow(rec)) return false;
    return /delayed|late|delay|exception|problem|hold/i.test(getTripDisplayStatus(rec));
  });
  const alerts = (() => {
    if (criticalTrips.length > 0) {
      return criticalTrips.slice(0, 3).map((trip, index) => ({
        id: `trip-${trip.id}-${index}`,
        title: `Delay Alert - ${trip.vehicle_id ?? trip.id ?? "Unassigned"}`,
        detail: `Trip status is ${getTripDisplayStatus(trip as Record<string, unknown>)}. Immediate attention required.`,
        timeAgo: trip.updated_at ? new Date(trip.updated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Now",
        severity: "critical" as const,
        actionLabel: "View Trip",
      }));
    }

    return trips.slice(0, 3).map((trip, index) => ({
      id: `trip-${trip.id}-${index}`,
      title: `Live Update - ${trip.vehicle_id ?? trip.id ?? "Unassigned"}`,
      detail: `Last status: ${getTripDisplayStatus(trip as Record<string, unknown>)}. Updated at ${trip.updated_at ? new Date(trip.updated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "now"}`,
      timeAgo: trip.updated_at ? new Date(trip.updated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Now",
      severity: "warning" as const,
      actionLabel: "Inspect",
    }));
  })();

  const operationalOverview = useMemo(() => {
    const today = new Date(now);
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - index));
      return { date, day: date.toLocaleDateString("en-US", { weekday: "short" }) };
    });

    return days.map(({ date, day }) => {
      const nextDay = new Date(date);
      nextDay.setDate(nextDay.getDate() + 1);
      const parcelsOnDay = parcels.filter((parcel) => {
        const record = parcel as typeof parcel & {
          createdAt?: string;
          created_at?: string;
          updatedAt?: string;
          updated_at?: string;
          receivedAt?: string;
          received_at?: string;
        };
        const rawDate = record.receivedAt
          || record.received_at
          || record.createdAt
          || record.created_at
          || record.updatedAt
          || record.updated_at;
        if (!rawDate) return false;
        const parcelDate = new Date(rawDate);
        return !Number.isNaN(parcelDate.getTime()) && parcelDate >= date && parcelDate < nextDay;
      });

      return {
        day,
        parcels: parcelsOnDay.length,
        delivered: parcelsOnDay.filter((parcel) => /delivered|completed/i.test(parcel.status ?? "")).length,
      };
    });
  }, [now, parcels]);

  const statusMixData = useMemo(() => [
    { name: "Pick Up", value: pickedUpParcels || 0, color: "#8b5cf6" },
    { name: "Booked", value: bookedParcels || 0, color: "#f59e0b" },
    { name: "In Transit", value: inTransitParcels || 0, color: "#ec4899" },
    { name: "Delivered", value: parcelStatusCounts.delivered || 0, color: "#10b981" },
    { name: "Returned", value: parcelStatusCounts.returned || 0, color: "#0ea5e9" },
    { name: "Delayed", value: delayedParcels || 0, color: "#f43f5e" },
    { name: "Cancelled", value: parcelStatusCounts.cancelled || 0, color: "#64748b" },
  ], [inTransitParcels, pickedUpParcels, bookedParcels, delayedParcels, parcelStatusCounts]);

  const fleetHealthData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const vehicle of vehicles) {
      const rawStatus = String(vehicle.status ?? "Unknown").trim();
      const status = /active|available|ready|assigned|transit|in transit/i.test(rawStatus)
        ? "Active"
        : /maintenance|repair|service/i.test(rawStatus)
          ? "Maintenance"
          : /inactive|retired|unavailable|offline/i.test(rawStatus)
            ? "Unavailable"
            : "Unknown";
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }

    return Array.from(counts.entries()).map(([name, value]) => ({
      name,
      value,
      color: name === "Active" ? "#10b981" : name === "Maintenance" ? "#f59e0b" : name === "Unavailable" ? "#f43f5e" : "#94a3b8",
    }));
  }, [vehicles]);

  const tripStatusSeries = useMemo(() => {
    const sourceRecords = trips.length > 0
      ? trips
      : bookings.filter((booking) => {
        const status = String(booking.status ?? "").toLowerCase();
        const isTerminal = /completed|delivered|cancelled|canceled|closed|rejected/.test(status);
        const hasAssignment = Boolean(booking.driver_id ?? booking.driverId ?? booking.vehicle_id ?? booking.vehicleId ?? booking.route_plan_id ?? booking.routePlanId);
        return !isTerminal && hasAssignment;
      });
    const counts = new Map([
      ["In Transit", 0],
      ["Queued", 0],
      ["Returning", 0],
      ["Delayed", 0],
    ]);

    for (const record of sourceRecords) {
      const rec = record as Record<string, unknown>;
      const status = String(record.status ?? "").trim();
      const key = isTripReturningWorkflow(rec)
        ? "Returning"
        : /delayed|late|exception|problem|hold/i.test(status)
          ? "Delayed"
          : /in[_ ]?transit|transit|active|assigned|moving|dispatched/i.test(status)
            ? "In Transit"
            : "Queued";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return Array.from(counts.entries()).map(([label, value]) => ({
      label,
      value,
      color: label === "Delayed" ? "#f43f5e" : label === "Returning" ? "#f59e0b" : label === "In Transit" ? "#ec4899" : "#f59e0b",
    }));
  }, [bookings, trips]);

  const operationalTripCount = trips.length > 0
    ? trips.length
    : tripStatusSeries.reduce((total, item) => total + item.value, 0);

  const parcelStatusSeries = useMemo(() => {
    return [
      { label: "Pick Up", value: parcelStatusCounts.pickedUp, color: "#8b5cf6" },
      { label: "Booked", value: parcelStatusCounts.booked, color: "#f59e0b" },
      { label: "In Transit", value: parcelStatusCounts.inTransit, color: "#ec4899" },
      { label: "Delivered", value: parcelStatusCounts.delivered, color: "#10b981" },
      { label: "Returned", value: parcelStatusCounts.returned, color: "#0ea5e9" },
      { label: "Delayed", value: parcelStatusCounts.delayed, color: "#f43f5e" },
      { label: "Cancelled", value: parcelStatusCounts.cancelled, color: "#64748b" },
    ];
  }, [parcelStatusCounts]);

  return (
    <RoleRestricted allowedRoles={["fleet_manager", "admin", "dispatcher"]} hideWhenRestricted>
      <div className="min-h-screen flex flex-col bg-transparent text-inherit font-sans">
        <GlobalNavbar />

        {/* Main Full-Width Dashboard Container */}
        <main className="flex-1 w-full max-w-[1850px] mx-auto px-4 sm:px-6 lg:px-10 py-6 space-y-6">
          {loadError && <div role="alert" className="flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 sm:flex-row sm:items-center sm:justify-between"><span>Fleet data could not be refreshed: {loadError}</span><button type="button" onClick={() => { setLoading(true); setReloadKey((value) => value + 1); }} className="rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-[10px] font-bold hover:bg-rose-100">Retry</button></div>}

          {/* Top Header Banner */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/80 backdrop-blur-md rounded-2xl p-6 border border-pink-100 shadow-sm shadow-pink-500/5">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                  VRDS Dispatch Operations
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200/80">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  System Live
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Real-time dispatch visibility, vehicle telemetry, and fleet routing engine for Metro Manila.
              </p>
            </div>

          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-pink-100 bg-white/90 p-1.5">
            {(["active", "archived", "all"] as const).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => setDashboardScope(scope)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${dashboardScope === scope ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-pink-50 hover:text-pink-700"
                  }`}
              >
                {scope === "active" ? "Active" : scope === "archived" ? "Archived" : "All History"}
              </button>
            ))}
            <span className="ml-auto px-2 text-xs text-slate-500">
              {dashboardScope === "active" ? "7-day or active-trip parcels" : dashboardScope === "archived" ? "Outside the active window" : "All recognized parcel statuses"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard
              icon="inventory_2"
              label={`${dashboardScope === "active" ? "Active" : dashboardScope === "archived" ? "Archived" : "All History"} Parcel Records`}
              value={displayMetricValue(String(totalParcels))}
              sub={<span className="text-slate-500">{parcelShare(inTransitParcels)} in transit</span>}
              progress={totalParcels > 0 ? 100 : 0}
              trendValue={parcelShare(inTransitParcels)}
            />
            <StatCard
              icon="local_shipping"
              label="Active Fleet"
              value={displayMetricValue(String(activeVehicles))}
              sub={<span className="text-slate-500">{activeVehicleShare} utilization</span>}
              progress={totalVehicles > 0 ? Math.min(100, (activeVehicles / totalVehicles) * 100) : 0}
              trendValue={activeVehicleShare}
            />
            <StatCard
              icon="route"
              label="Active Trips"
              value={displayMetricValue(String(activeTrips))}
              sub={<span className="text-slate-500">currently in progress</span>}
              progress={trips.length > 0 ? Math.min(100, (activeTrips / trips.length) * 100) : 0}
              trendValue={trips.length > 0 ? `${Math.round((activeTrips / trips.length) * 100)}%` : "—"}
            />
            <StatCard
              icon="bolt"
              label="Avg Fuel Efficiency"
              value={displayMetricValue(String(averageFuelEfficiency))}
              sub={<span className="text-slate-500">fleet efficiency</span>}
              progress={fuelEfficiencyValues.length > 0 ? Math.min(100, (Number(averageFuelEfficiency.replace(/[^0-9.]/g, "")) / 20) * 100) : 0}
              trendValue={fuelEfficiencyValues.length > 0 ? "+8.2%" : "—"}
            />
            <StatCard
              icon="pending_actions"
              label="Alerts"
              value={displayMetricValue(String(alerts.length))}
              sub={<span className="text-slate-500">{delayedParcels} delayed parcels</span>}
              progress={alerts.length > 0 ? Math.min(100, (alerts.length / 5) * 100) : 0}
              trendValue={delayedParcels > 0 ? `${delayedParcels} flagged` : "Clear"}
            />
          </div>

          {/* Global Action / Notification Banner */}
          {(scrambleStatus || alertActionMessage || optimizationMessage) && (
            <div className="rounded-xl border border-pink-200 bg-pink-50/90 backdrop-blur-sm px-5 py-3.5 text-pink-900 text-sm font-medium flex items-center justify-between shadow-sm animate-fadeIn">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-pink-600 text-[20px]">
                  info
                </span>
                <span>{scrambleStatus ?? alertActionMessage ?? optimizationMessage}</span>
              </div>
            </div>
          )}

          {/* Operational Charts Instead of KPI Cards */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="rounded-2xl border border-pink-100 bg-white/90 p-4 shadow-sm shadow-pink-500/5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Volume</p>
                  <h3 className="text-base font-bold text-slate-900">Parcel Throughput</h3>
                </div>
                <span className="rounded-full bg-pink-50 px-2 py-1 text-[10px] font-semibold text-pink-700">{totalParcels} total</span>
              </div>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={operationalOverview}>
                    <defs>
                      <linearGradient id="throughputFill" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="5%" stopColor="#ec4899" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#ec4899" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#fff", border: "1px solid #fbcfe8", borderRadius: 12 }}
                      formatter={(value) => [`${value ?? 0} parcels`, "Volume"]}
                    />
                    <Area type="monotone" dataKey="parcels" stroke="#ec4899" strokeWidth={3} fill="url(#throughputFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-pink-100 bg-white/90 p-4 shadow-sm shadow-pink-500/5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</p>
                  <h3 className="text-base font-bold text-slate-900">Parcel Status Mix</h3>
                </div>
                <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-700">{parcels.length} items</span>
              </div>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={statusMixData}>
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#fff", border: "1px solid #fbcfe8", borderRadius: 12 }}
                      formatter={(value) => [`${value ?? 0} parcels`, "Count"]}
                    />
                    <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                      {statusMixData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-pink-100 bg-white/90 p-4 shadow-sm shadow-pink-500/5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Fleet</p>
                  <h3 className="text-base font-bold text-slate-900">Fleet Health</h3>
                </div>
                <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">{activeVehicles}/{totalVehicles} active</span>
              </div>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={fleetHealthData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={46}
                      outerRadius={68}
                      paddingAngle={3}
                    >
                      {fleetHealthData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: "#fff", border: "1px solid #fbcfe8", borderRadius: 12 }}
                      formatter={(value) => [`${value ?? 0} vehicles`, "Fleet"]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Main Grid Section: Operations Map & Action Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

            {/* Map Section (Spans 8 columns on large screens) */}
            <div className="lg:col-span-8 flex flex-col gap-3">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-pink-100/70 text-pink-600">
                    <span className="material-symbols-outlined text-[20px] block">public</span>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Metro Manila Live Operations
                    </h2>
                    <p className="text-xs text-slate-500">Live GPS tracking & delivery zone coverage</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full bg-pink-50 px-3.5 py-1.5 text-xs font-semibold text-pink-700 border border-pink-200/60">
                  <span className="material-symbols-outlined text-[15px] text-pink-600">hub</span>
                  OR-Tools v9.8
                </span>
              </div>

              {/* Interactive Map Wrapper */}
              <div className="grid min-h-[460px] grid-cols-1 overflow-hidden rounded-2xl border border-pink-100 bg-slate-50 shadow-sm shadow-pink-500/5 md:grid-cols-[minmax(0,1fr)_260px]">
                <div className="min-h-[320px] relative">
                  <LeafletMap
                    center={METRO_MANILA_MAP_CENTER}
                    zoom={METRO_MANILA_MAP_DEFAULT_ZOOM}
                    minZoom={METRO_MANILA_MAP_MIN_ZOOM}
                    maxZoom={OPENSTREETMAP_TILE_MAX_ZOOM}
                    markers={liveMapMarkers}
                  />
                </div>

                {/* Service Area Sidebar */}
                <aside className="hidden border-l border-pink-100 bg-white/80 md:flex md:flex-col">
                  <div className="border-b border-pink-100 px-4 py-3.5 bg-pink-50/40">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-pink-600">
                      Active Coverage
                    </p>
                    <h3 className="text-sm font-extrabold text-slate-900 mt-0.5">
                      {liveMapMarkers.length} Live Points
                    </h3>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                    {SERVICE_AREAS.map((area) => (
                      <div
                        key={area.name}
                        className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-700 hover:bg-pink-50/50 transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full shadow-sm"
                            style={{ backgroundColor: area.color }}
                          />
                          <span className="font-medium">{area.name}</span>
                        </div>
                        <span className="text-[10px] font-semibold text-slate-400 uppercase">Active</span>
                      </div>
                    ))}
                  </div>
                  <div className="border-t border-pink-100 px-4 py-2.5 text-[11px] text-slate-500 bg-slate-50/50 text-center font-medium">
                    + expanding coverage weekly
                  </div>
                </aside>
              </div>

              {/* Map Legend Footer */}
              <div className="mt-3.5 flex items-center gap-6 text-xs text-slate-600 pt-2 border-t border-slate-100">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-pink-600 inline-block" /> In Transit
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Delayed
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Delivered
                </span>
              </div>
            </div>

            {/* Right Control Center (Spans 4 columns on large screens) */}
            <div className="lg:col-span-4 space-y-6">
              <div className="rounded-2xl border border-pink-100 bg-white/90 p-5 shadow-sm shadow-pink-500/5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Operations Pulse</h3>
                    <p className="text-[11px] text-slate-500">Live dispatch and parcel mix</p>
                  </div>
                  <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold">
                    Live
                  </span>
                </div>

                <div className="space-y-5">
                  <div>
                    <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-semibold uppercase tracking-wider">Trip Status</span>
                      <span>{operationalTripCount} trips</span>
                    </div>
                    <div className="flex h-28 items-end gap-2">
                      {tripStatusSeries.map((item) => {
                        const max = Math.max(...tripStatusSeries.map((entry) => entry.value), 1);
                        return (
                          <div key={item.label} className="group flex-1 flex flex-col items-center justify-end gap-2">
                            <div className="relative flex h-full w-full items-end justify-center">
                              <div className="absolute -top-8 left-1/2 -translate-x-1/2 rounded-full bg-slate-900 px-2 py-1 text-[9px] font-semibold text-white opacity-0 transition-all group-hover:opacity-100 whitespace-nowrap">
                                {item.value}
                              </div>
                              <div
                                className={`w-full rounded-t-xl transition-all duration-200 group-hover:scale-[1.03] ${item.value === 0 ? "min-h-[3px] opacity-30" : ""}`}
                                style={{
                                  height: `${(item.value / max) * 100}%`,
                                  background: `linear-gradient(180deg, ${item.color} 0%, ${item.color}cc 100%)`,
                                }}
                              />
                            </div>
                            <span className="text-[9px] text-slate-500">{item.label.slice(0, 3)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-semibold uppercase tracking-wider">Parcel Flow</span>
                      <span>{parcels.length} parcels</span>
                    </div>
                    <div className="flex h-28 items-end gap-2">
                      {parcelStatusSeries.map((item) => {
                        const max = Math.max(...parcelStatusSeries.map((entry) => entry.value), 1);
                        const barHeight = Math.max(8, Math.round((item.value / max) * 92));
                        return (
                          <div key={item.label} className="group flex-1 flex flex-col items-center justify-end gap-2">
                            <div className="relative flex h-full w-full items-end justify-center">
                              <div className="absolute -top-8 left-1/2 -translate-x-1/2 rounded-full bg-slate-900 px-2 py-1 text-[9px] font-semibold text-white opacity-0 transition-all group-hover:opacity-100 whitespace-nowrap">
                                {item.value}
                              </div>
                              <div
                                className="w-full rounded-t-xl transition-all duration-200 group-hover:scale-[1.03]"
                                style={{
                                  height: `${barHeight}px`,
                                  minHeight: "8px",
                                  opacity: item.value === 0 ? 0.35 : 1,
                                  background: `linear-gradient(180deg, ${item.color} 0%, ${item.color}cc 100%)`,
                                }}
                              />
                            </div>
                            <span className="text-[9px] text-slate-500">{item.label.slice(0, 3)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>

        <GlobalFooter />
      </div>
    </RoleRestricted>
  );
}

// Data Structures

const SERVICE_AREAS = [
  { name: "Caloocan", position: { lat: 14.65, lng: 120.98 }, color: "#f59e0b" },
  { name: "Quezon City", position: { lat: 14.676, lng: 121.043 }, color: "#3b82f6" },
  { name: "Manila", position: { lat: 14.5995, lng: 120.9842 }, color: "#db177c" },
  { name: "Makati", position: { lat: 14.5547, lng: 121.0244 }, color: "#10b981" },
  { name: "Pasig", position: { lat: 14.5764, lng: 121.0851 }, color: "#8b5cf6" },
  { name: "Mandaluyong", position: { lat: 14.5794, lng: 121.0359 }, color: "#f97316" },
  { name: "San Juan", position: { lat: 14.6019, lng: 121.0355 }, color: "#06b6d4" },
  { name: "Marikina", position: { lat: 14.6507, lng: 121.1029 }, color: "#84cc16" },
  { name: "Pasay", position: { lat: 14.5378, lng: 121.0014 }, color: "#d946ef" },
  { name: "Taguig", position: { lat: 14.5176, lng: 121.0509 }, color: "#14b8a6" },
  { name: "Paranaque", position: { lat: 14.4793, lng: 121.0198 }, color: "#ec4899" },
  { name: "Valenzuela", position: { lat: 14.7006, lng: 120.983 }, color: "#f43f5e" },
];

const SERVICE_AREA_MARKERS = SERVICE_AREAS.map((area) => ({
  id: area.name,
  position: area.position,
  color: area.color,
  label: area.name,
}));

type Alert = {
  id: string;
  title: string;
  detail: string;
  timeAgo: string;
  severity: "critical" | "warning";
  actionLabel: string;
};

// UI Components
function StatCard({
  icon,
  label,
  value,
  sub,
  progress,
  trendValue,
}: {
  icon: string;
  label: string;
  value: string;
  sub?: React.ReactNode;
  progress?: number;
  trendValue?: string;
}) {
  return (
    <div className="bg-white/90 backdrop-blur-md rounded-md p-3 border border-pink-100 shadow-sm shadow-pink-500/5 flex min-h-[104px] flex-col justify-between hover:border-pink-200 transition-all">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{label}</span>
        <div className="w-7 h-7 rounded-full bg-pink-50 flex items-center justify-center text-pink-600 border border-pink-100">
          <span className="material-symbols-outlined text-[16px]">{icon}</span>
        </div>
      </div>
      <div className="mt-3">
        <div className="flex items-center gap-1.5">
          <div className="text-2xl font-black text-slate-900 tracking-tight">{value}</div>
          <span className="text-[11px] font-bold text-slate-400" title="Current snapshot share">
            → {trendValue ?? "—"}
          </span>
        </div>
        {progress !== undefined && (
          <div className="mt-2">
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-pink-500 to-rose-600 rounded-full transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-slate-400 font-medium">
              <span>Capacity</span>
              <span>{progress}% Capacity</span>
            </div>
          </div>
        )}
        {sub && <div className="mt-1 text-[10px]">{sub}</div>}
      </div>
    </div>
  );
}

function AlertItem({ alert, onAction }: { alert: Alert; onAction: (label: string) => void }) {
  const isCritical = alert.severity === "critical";
  return (
    <div
      className={`rounded-xl p-3.5 border transition-all ${isCritical
          ? "border-pink-200 bg-pink-50/60"
          : "border-slate-200/80 bg-slate-50/60"
        }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-bold text-slate-900">{alert.title}</span>
        <span className="text-[10px] font-medium text-slate-400 shrink-0">{alert.timeAgo}</span>
      </div>
      <p className="mt-1 text-xs text-slate-600 leading-normal">{alert.detail}</p>
      <button
        type="button"
        onClick={() => onAction(alert.actionLabel)}
        className="mt-2 text-xs font-bold text-pink-600 hover:text-pink-700 hover:underline inline-flex items-center gap-1"
      >
        <span>{alert.actionLabel}</span>
        <span className="material-symbols-outlined text-[12px]">chevron_right</span>
      </button>
    </div>
  );
}
