"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, RefreshCw, Route, Search, Truck, UserRound, X } from "lucide-react";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import GlobalFooter from "../../../components/global/GlobalFooter";
import { SkeletonTable } from "../../../components/global/PageSkeleton";
import {
  useParcelStore,
  assignDriver,
  assignVehicle,
  assignDriverAndVehicle,
  confirmDispatch,
} from "../../../lib/parcelStore";
import { Booking, Parcel, PersistedRoutePlan, RoutePlanPoint } from "../../../lib/parcelTypes";
import { assignBookingResources, createTrip, fetchJson, getRoutePlan } from "../../../lib/api";
import { refreshStoreFromBackend } from "../../../lib/parcelStore";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";

type ResourceRecord = Record<string, unknown> & { id: string };
type AssignmentTripRecord = {
  booking_id?: string | null;
  driver_id?: string | null;
  driverId?: string | null;
  vehicle_id?: string | null;
  vehicleId?: string | null;
  status?: string | null;
};
type ResourceCategory = "vehicles" | "drivers";
type ResourceStatus = "Available" | "Assigned" | "In Use" | "Unavailable";
type AssignmentHistoryRow = { id: string; action: string; reason?: string | null; created_at: string; driver_name?: string | null; vehicle_id?: string | null; vehicle_plate?: string | null; previous_driver_name?: string | null; previous_vehicle_id?: string | null; previous_vehicle_plate?: string | null; actor_name?: string | null };

const RESOURCE_STATUSES: ResourceStatus[] = ["Available", "Assigned", "In Use", "Unavailable"];
const ACTIVE_TRIP_STATUSES = new Set([
  "assigned", "accepted", "pickup assigned", "pickup confirmed", "driver assigned", "vehicle assigned",
  "scheduled", "dispatching", "dispatched", "in transit", "delivering", "en route", "active", "moving", "delayed", "late",
]);

function isActiveTripStatus(value: unknown) {
  const normalized = String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return ACTIVE_TRIP_STATUSES.has(normalized);
}

function bookingSchedule(booking: Booking) {
  const routeDetails = booking.routePlan?.routeDetails ?? booking.routePlan?.route_details;
  const startValue = booking.pickupDate
    ? `${booking.pickupDate}T${booking.pickupTime || "00:00"}`
    : booking.routePlan?.scheduled_at || booking.routePlan?.scheduledAt || routeDetails?.schedule?.depart_at || booking.routePlan?.plannedDeliveryDate || booking.routePlan?.planned_delivery_date || "";
  if (!startValue) return null;
  const start = new Date(startValue).getTime();
  if (!Number.isFinite(start)) return null;
  const endValue = booking.deliverySchedule || booking.routePlan?.expected_arrival || booking.routePlan?.expectedArrival || routeDetails?.schedule?.expected_arrival;
  const end = endValue ? new Date(endValue).getTime() : start + 4 * 60 * 60 * 1000;
  return { start, end: Number.isFinite(end) && end > start ? end : start + 4 * 60 * 60 * 1000 };
}

function bookingsOverlap(first: Booking, second: Booking) {
  const a = bookingSchedule(first);
  const b = bookingSchedule(second);
  return !a || !b || (a.start < b.end && b.start < a.end);
}

function resourceValue(resource: ResourceRecord, ...keys: string[]) {
  for (const key of keys) {
    const value = resource[key];
    if (value != null && String(value).trim()) return value;
  }
  return null;
}

function resourceDisplayValue(value: unknown) {
  return value == null || value === "" ? "Not recorded" : String(value);
}

function resourceStatus(resource: ResourceRecord, category: ResourceCategory, bookings: Booking[], trips: AssignmentTripRecord[] = []): ResourceStatus {
  const statusValues = [resource.status, resource.availability, resource.assignment_status, resource.state]
    .filter(Boolean).map((value) => String(value).trim().toLowerCase().replace(/[_-]+/g, " "));
  if ((category === "drivers" && resource.is_active === false) || statusValues.some((value) => /unavailable|inactive|maintenance|out of service|disabled/.test(value))) return "Unavailable";
  const activeTrip = trips.find((trip) => {
    const tripResourceId = category === "drivers" ? trip.driver_id || trip.driverId : trip.vehicle_id || trip.vehicleId;
    return String(tripResourceId || "") === resource.id && isActiveTripStatus(trip.status);
  });
  if (activeTrip) return /in transit|delivering|dispatched|dispatching|en route|active|moving|delayed|late/i.test(String(activeTrip.status || "")) ? "In Use" : "Assigned";
  if (statusValues.some((value) => /in use|busy|in transit|working|on trip/.test(value))) return "In Use";
  const linkedBookings = bookings.filter((booking) => {
    const matchesResource = category === "drivers"
      ? String(booking.driverId || booking.driver_id || "") === resource.id
      : String(booking.vehicleId || booking.vehicle_id || "") === resource.id;
    return matchesResource && String(booking.status || "").toUpperCase() !== "CANCELLED";
  });
  if (linkedBookings.some((booking) => String(booking.status || "").toUpperCase() === "DISPATCHED")) return "In Use";
  if (statusValues.some((value) => /assigned|reserved/.test(value)) || linkedBookings.length > 0) return "Assigned";
  if (statusValues.some((value) => /available|ready|active/.test(value))) return "Available";
  return "Unavailable";
}

/* Custom Lightweight SVG Icons */
function IconCheckCircle({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function IconPackage({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
    </svg>
  );
}

function IconCheck({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
    </svg>
  );
}

function IconUser({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  );
}

function IconTruck({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0zM13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1m-6 0h2" />
    </svg>
  );
}

function IconSearch({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
    </svg>
  );
}

function IconAlert({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  );
}

function IconSend({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
    </svg>
  );
}

function TruckLoadingAnimation({ size = "w-8 h-8" }: { size?: string }) {
  return (
    <svg className={`${size} animate-pulse`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      {/* Truck body */}
      <rect x="2" y="7" width="12" height="8" rx="1" />
      {/* Cab */}
      <rect x="14" y="9" width="4" height="6" rx="0.5" />
      {/* Back wheels */}
      <circle cx="5" cy="15" r="1.5" />
      <circle cx="11" cy="15" r="1.5" />
      {/* Front wheel */}
      <circle cx="17" cy="15" r="1.5" />
    </svg>
  );
}

function HeaderMetricCard({
  title,
  value,
  subtitle,
  icon,
  color,
}: {
  title: string;
  value: number | string;
  subtitle: string;
  icon: React.ReactNode;
  color: "rose" | "emerald" | "indigo" | "amber";
}) {
  const colorMap = {
    rose: "bg-rose-50 text-rose-600 border-rose-100",
    emerald: "bg-emerald-50 text-emerald-600 border-emerald-100",
    indigo: "bg-indigo-50 text-indigo-600 border-indigo-100",
    amber: "bg-amber-50 text-amber-600 border-amber-100",
  };

  return (
    <div className="min-w-0 bg-white border border-slate-200/80 rounded-xl p-3 flex items-center justify-between gap-2 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${colorMap[color]}`}>{icon}</div>
      </div>
      <div className="min-w-0 flex-1">
        <span className="block truncate text-[10px] font-semibold text-slate-500">{title}</span>
        <span className="text-xl font-black text-slate-900 tracking-tight">{value}</span>
        <span className="ml-1.5 text-[9px] font-bold text-slate-400 uppercase tracking-wider">{subtitle}</span>
      </div>
    </div>
  );
}

type BookingStatusFilter = "All" | string;

function SummaryCard({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-[14px] border border-pink-100 bg-[#fffafd] px-2.5 py-2 shadow-[inset_0_2px_3px_rgba(255,255,255,.98),inset_0_-2px_4px_rgba(184,0,73,.045),0_4px_9px_rgba(184,0,73,.12)]"><span className="block text-[9px] font-bold uppercase tracking-wide text-[#925a75]">{label}</span><span className="mt-1 block break-words rounded-lg bg-[#faeaf1] px-2 py-1 text-[10px] font-semibold leading-4 text-[#30202a] shadow-[inset_0_2px_5px_rgba(130,43,83,.12)]">{value}</span></div>;
}

function RouteStopTimeline({ points }: { points: RoutePlanPoint[] }) {
  if (!points.length) return <p className="rounded-lg border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">No stop sequence is recorded for this route.</p>;

  return (
    <div className="rounded-[18px] border border-pink-100 bg-[#fffafd] p-2.5 shadow-[inset_0_3px_5px_rgba(255,255,255,.98),inset_0_-3px_7px_rgba(184,0,73,.055),0_5px_10px_rgba(184,0,73,.12)]">
      <h5 className="mb-2 text-[11px] font-bold text-[#30202a]">Planned stop sequence</h5>
      <ol className="space-y-0">
        {points.map((point, index) => {
          const lat = point.lat ?? point.latitude;
          const lng = point.lng ?? point.longitude;
          const hasCoordinates = lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
          return (
            <li key={`${point.id || point.name || point.address}-${index}`} className="relative flex gap-3 pb-3 last:pb-0">
              {index < points.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[11px] top-6 w-px bg-pink-200" />}
              <span className="relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-pink-200 bg-pink-50 text-[10px] font-bold tabular-nums text-[#a4265d] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_6px_rgba(184,0,73,.14)]">{index + 1}</span>
              <div className="min-w-0 flex-1 rounded-[14px] border border-pink-100 bg-[#fff5f9] px-2.5 py-2 shadow-[inset_0_3px_7px_rgba(130,43,83,.1),0_3px_6px_rgba(184,0,73,.08)]">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 text-[13px] font-semibold leading-5 text-slate-900">{point.name || point.address || `Stop ${index + 1}`}{point.purpose ? <span className="font-normal text-slate-500"> | {point.purpose}</span> : null}</p>
                  {point.durationMinutes != null && <span className="shrink-0 text-[11px] text-slate-500">{point.durationMinutes} min stop</span>}
                </div>
                {point.address && <p className="mt-0.5 break-words text-xs leading-5 text-slate-600">{point.address}</p>}
                {(hasCoordinates || point.arrival || point.departure) && <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] leading-4 text-slate-500">
                  {hasCoordinates && <span>{Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}</span>}
                  {point.arrival && <span>Arrive {formatRouteDate(point.arrival)}</span>}
                  {point.departure && <span>Depart {formatRouteDate(point.departure)}</span>}
                </div>}
                {point.instructions && <p className="mt-1 text-xs leading-5 text-slate-600">{point.instructions}</p>}
                {point.parcelReference && <p className="mt-1 text-[11px] font-medium text-rose-700">Parcels: {point.parcelReference}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function routePlanDetails(booking?: Booking | null) {
  return booking?.routePlan?.routeDetails ?? booking?.routePlan?.route_details ?? {};
}

function routePlanName(booking?: Booking | null) {
  return routePlanDetails(booking).route_name || booking?.routePlan?.name || booking?.routePlan?.route_name || "Route plan";
}

function routeTypeLabel(booking: Booking) {
  const details = routePlanDetails(booking);
  const value = booking.routePlan?.route_type || details.route_type;
  if (!value) return "Not recorded";
  return String(value).trim().replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function bookingPurposeLabel(booking: Booking) {
  const details = routePlanDetails(booking);
  const value = String(details.transport_purpose || details.purpose || booking.bookingType || "").trim().toLowerCase();
  if (value.includes("supply")) return "Company Supply";
  if (value.includes("parcel")) return "Business Parcel";
  return value ? value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Purpose not recorded";
}

function routePlanSequence(booking: Booking): RoutePlanPoint[] {
  const plan = booking.routePlan;
  const details = routePlanDetails(booking);
  const destinations = plan?.deliveryDestinations ?? plan?.delivery_destinations ?? booking.deliveryDestinations ?? [];
  const origin = details.origin || {
    name: plan?.pickupLocation || plan?.pickup_location || "Pickup location",
    address: plan?.pickupLocation || plan?.pickup_location || "",
    lat: plan?.pickupLatitude ?? plan?.pickup_latitude,
    lng: plan?.pickupLongitude ?? plan?.pickup_longitude,
  };
  const fallbackDestination = destinations[destinations.length - 1];
  const intermediateStops = details.stops?.length ? details.stops : destinations.slice(0, -1);
  const destination = details.destination || fallbackDestination;
  return [origin, ...intermediateStops, ...(destination ? [destination] : [])].filter((point) => Boolean(point?.name || point?.address));
}

function bookingParcelWeight(booking: Booking, bookingParcels: Parcel[]) {
  const parcelWeight = bookingParcels.reduce((total, parcel) => total + (Number(parcel.weightKg) || 0), 0);
  if (parcelWeight > 0) return parcelWeight;
  const estimatedRouteWeight = Number(routePlanDetails(booking).estimated_load_kg || 0);
  return estimatedRouteWeight > 0 ? estimatedRouteWeight : Number(booking.totalWeightKg) || 0;
}

function formatRouteDate(value?: string | null) {
  if (!value) return "Not scheduled";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function RoutePlanMetricCards({ plan, details }: { plan: PersistedRoutePlan; details: ReturnType<typeof routePlanDetails> }) {
  const distance = plan.optimizedDistanceKm ?? plan.optimized_distance_km ?? plan.distanceKm ?? plan.distance_km;
  const duration = plan.optimizedDurationMinutes ?? plan.optimized_duration_min ?? plan.durationMinutes ?? plan.estimated_duration_min ?? details.schedule?.duration_minutes;
  const departure = details.schedule?.depart_at || plan.scheduled_at || plan.scheduledAt || plan.plannedDeliveryDate || plan.planned_delivery_date;
  const arrival = details.schedule?.expected_arrival || plan.expected_arrival || plan.expectedArrival;
  const loadKg = details.estimated_load_kg ?? details.cargo_weight_kg;
  const distanceValue = distance != null && Number.isFinite(Number(distance)) ? `${Number(distance).toFixed(1)} km` : "Not recorded";
  const durationValue = duration != null && Number.isFinite(Number(duration)) ? `${Math.round(Number(duration))} min` : "Not recorded";

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <SummaryCard label="Distance" value={distanceValue} />
      <SummaryCard label="Travel time" value={durationValue} />
      <SummaryCard label="Departure" value={formatRouteDate(departure)} />
      <SummaryCard label="Expected arrival" value={formatRouteDate(arrival)} />
      <SummaryCard label="Vehicle class" value={details.vehicle_type || plan.vehicle_type || "Not recorded"} />
      <SummaryCard label="Planned load" value={loadKg == null || !Number.isFinite(Number(loadKg)) ? "Not recorded" : `${Number(loadKg).toFixed(1)} kg`} />
    </div>
  );
}

export default function VrdsBookingsPage() {
  const { bookings, parcels, drivers, vehicles, ready } = useParcelStore({ history: true });
  const routeBookingSelectionHandled = useRef(false);
  const [savedRoutePlans, setSavedRoutePlans] = useState<PersistedRoutePlan[]>([]);
  const [savedRoutesLoading, setSavedRoutesLoading] = useState(true);
  const [savedRoutesError, setSavedRoutesError] = useState("");
  const [creatingBookingForRoute, setCreatingBookingForRoute] = useState<string | null>(null);
  const [resourceDirectoryOpen, setResourceDirectoryOpen] = useState(false);
  const [mobileResourceOpen, setMobileResourceOpen] = useState(false);
  const [resourceCategory, setResourceCategory] = useState<ResourceCategory | null>("vehicles");
  const [resourceStatusFilter, setResourceStatusFilter] = useState<ResourceStatus | "All">("Available");
  const [resourceSearch, setResourceSearch] = useState("");
  const [selectedResource, setSelectedResource] = useState<{ category: ResourceCategory; resource: ResourceRecord } | null>(null);
  const [resourceDrivers, setResourceDrivers] = useState<ResourceRecord[]>([]);
  const [resourceVehicles, setResourceVehicles] = useState<ResourceRecord[]>([]);
  const [resourceTrips, setResourceTrips] = useState<AssignmentTripRecord[]>([]);
  const [resourceLoading, setResourceLoading] = useState(true);
  const [resourceError, setResourceError] = useState("");
  const [resourceUpdatedAt, setResourceUpdatedAt] = useState<Date | null>(null);

  const refreshSavedRoutes = useCallback(async (silent = false) => {
    if (!silent) setSavedRoutesLoading(true);
    try {
      const result = await fetchJson("/api/bookings/saved-routes", { cache: "no-store" });
      setSavedRoutePlans(Array.isArray(result) ? result as PersistedRoutePlan[] : []);
      setSavedRoutesError("");
    } catch (error) {
      setSavedRoutesError(error instanceof Error ? error.message : "Unable to load saved route plans.");
    } finally {
      setSavedRoutesLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshSavedRoutes(true), 0);
    return () => window.clearTimeout(timer);
  }, [refreshSavedRoutes]);

  const createBookingFromSavedRoute = async (plan: PersistedRoutePlan) => {
    if (!plan.id || creatingBookingForRoute) return;
    setCreatingBookingForRoute(plan.id);
    setSavedRoutesError("");
    try {
      const result = await fetchJson("/api/bookings/saved-routes", {
        method: "POST",
        body: JSON.stringify({ route_plan_id: plan.id }),
      });
      const parcelWarning = typeof result?.parcel_link_warning === "string" ? result.parcel_link_warning : "";
      await Promise.all([refreshStoreFromBackend({ history: true }), refreshSavedRoutes(true)]);
      setRoutePlanSelectorOpen(false);
      showToast(parcelWarning ? `Booking generated. Parcel links need attention: ${parcelWarning}` : `Booking generated from ${plan.name || plan.route_name || "saved route"}.`);
    } catch (error) {
      setSavedRoutesError(error instanceof Error ? error.message : "Unable to create a booking from this route.");
      void refreshSavedRoutes(true);
    } finally {
      setCreatingBookingForRoute(null);
    }
  };

  const refreshResourceDirectory = useCallback(async (silent = false) => {
    if (!silent) setResourceLoading(true);
    const [driverResult, vehicleResult, tripResult] = await Promise.allSettled([
      fetchJson("/api/drivers", { cache: "no-store" }),
      fetchJson("/api/vehicles", { cache: "no-store" }),
      fetchJson("/api/trips?light=true", { cache: "no-store" }),
    ]);
    const errors: string[] = [];
    if (driverResult.status === "fulfilled" && Array.isArray(driverResult.value)) setResourceDrivers(driverResult.value as ResourceRecord[]);
    else if (driverResult.status === "rejected") errors.push(driverResult.reason instanceof Error ? driverResult.reason.message : "Unable to load drivers.");
    if (vehicleResult.status === "fulfilled" && Array.isArray(vehicleResult.value)) setResourceVehicles(vehicleResult.value as ResourceRecord[]);
    else if (vehicleResult.status === "rejected") errors.push(vehicleResult.reason instanceof Error ? vehicleResult.reason.message : "Unable to load vehicles.");
    if (tripResult.status === "fulfilled" && Array.isArray(tripResult.value)) setResourceTrips(tripResult.value as AssignmentTripRecord[]);
    else if (tripResult.status === "rejected") errors.push(tripResult.reason instanceof Error ? tripResult.reason.message : "Unable to verify active trips.");
    setResourceError(errors.join(" "));
    setResourceUpdatedAt(new Date());
    setResourceLoading(false);
  }, []);

  useEffect(() => {
    const initialRefresh = window.setTimeout(() => void refreshResourceDirectory(true), 0);
    const intervalId = window.setInterval(() => void refreshResourceDirectory(true), 30_000);
    const onFocus = () => void refreshResourceDirectory(true);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(initialRefresh);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshResourceDirectory]);

  const availableDrivers = useMemo(
    () => drivers.filter((driver) => driver.status === "Available"),
    [drivers]
  );
  const availableVehicles = useMemo(
    () => vehicles.filter((vehicle) => vehicle.status === "Available"),
    [vehicles]
  );
  const directoryRecords = resourceCategory === "drivers" ? resourceDrivers : resourceVehicles;
  const directoryStatusCounts = useMemo(() => {
    const records = resourceCategory === "drivers" ? resourceDrivers : resourceVehicles;
    return Object.fromEntries(RESOURCE_STATUSES.map((status) => [
      status,
      records.filter((resource) => resourceStatus(resource, resourceCategory || "vehicles", bookings, resourceTrips) === status).length,
    ])) as Record<ResourceStatus, number>;
  }, [bookings, resourceCategory, resourceDrivers, resourceTrips, resourceVehicles]);
  const filteredDirectoryRecords = useMemo(() => {
    const term = resourceSearch.trim().toLowerCase();
    return directoryRecords.filter((resource) => {
      if (resourceStatusFilter !== "All" && resourceStatus(resource, resourceCategory || "vehicles", bookings, resourceTrips) !== resourceStatusFilter) return false;
      if (!term) return true;
      const haystack = [
        resource.id, resource.name, resource.full_name, resource.plate, resource.plate_number,
        resource.model, resource.vehicle_type, resource.type, resource.email, resource.phone,
        resource.courier, resource.courier_name,
      ].filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(term);
    });
  }, [bookings, directoryRecords, resourceCategory, resourceSearch, resourceStatusFilter, resourceTrips]);

  const courierMatches = (assignedCourier: string | undefined, shipmentCourier: string) => {
    if (!shipmentCourier) return true;
    if (!assignedCourier) return false;

    const normalize = (value: string) => value.toLowerCase().replace(/express|delivery|xpress|courier/g, "").replace(/[^a-z0-9]/g, "");
    const left = normalize(assignedCourier);
    const right = normalize(shipmentCourier);
    return Boolean(left && right && (left === right || left.includes(right) || right.includes(left)));
  };

  const sameCourierToken = (value?: string) =>
    String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

  const matchesBookingCourier = (
    resource: { courier?: string; courierId?: string | null } | undefined,
    bookingCourier?: string,
    bookingCourierId?: string
  ) => {
    if (!resource) return false;
    if (bookingCourierId && resource.courierId) {
      return String(resource.courierId) === String(bookingCourierId);
    }
    if (!bookingCourier) return true;
    const resourceCourier = resource.courier || "";
    return courierMatches(resourceCourier, bookingCourier);
  };

  const sameCourierPair = (
    driver: { courier?: string; courierId?: string | null } | undefined,
    vehicle: { courier?: string; courierId?: string | null } | undefined,
    bookingCourier?: string,
    bookingCourierId?: string
  ) => {
    if (!driver || !vehicle) return false;
    if (!bookingCourier && !bookingCourierId) return true;

    const driverMatches = matchesBookingCourier(driver, bookingCourier, bookingCourierId);
    const vehicleMatches = matchesBookingCourier(vehicle, bookingCourier, bookingCourierId);
    if (driverMatches && vehicleMatches) return true;

    const driverHasMetadata = Boolean(driver.courier || driver.courierId);
    const vehicleHasMetadata = Boolean(vehicle.courier || vehicle.courierId);
    const hasAnyCourierMetadata = driverHasMetadata || vehicleHasMetadata;

    if (!hasAnyCourierMetadata) return true;
    if (!driverHasMetadata || !vehicleHasMetadata) return true;

    const sharedCourierId = Boolean(
      driver.courierId && vehicle.courierId && String(driver.courierId) === String(vehicle.courierId)
    );
    const sharedCourierName = Boolean(
      driver.courier && vehicle.courier && sameCourierToken(driver.courier) === sameCourierToken(vehicle.courier)
    );

    if (sharedCourierId || sharedCourierName) return true;

    const bookingCourierToken = bookingCourier ? sameCourierToken(bookingCourier) : "";
    const driverMatchesBookingName = Boolean(
      driver.courier && bookingCourierToken && sameCourierToken(driver.courier) === bookingCourierToken
    );
    const vehicleMatchesBookingName = Boolean(
      vehicle.courier && bookingCourierToken && sameCourierToken(vehicle.courier) === bookingCourierToken
    );

    return Boolean(driverMatchesBookingName && vehicleMatchesBookingName);
  };

  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isAssignmentModalOpen, setIsAssignmentModalOpen] = useState(false);
  const [loadingBookingId, setLoadingBookingId] = useState<string | null>(null);
  const [dispatchingBookingId, setDispatchingBookingId] = useState<string | null>(null);
  const [assignmentStep, setAssignmentStep] = useState<"driver" | "vehicle" | "review">("driver");
  const [assignmentDriverIds, setAssignmentDriverIds] = useState<string[]>([]);
  const [assignmentVehicleIds, setAssignmentVehicleIds] = useState<string[]>([]);
  const [pendingDriverId, setPendingDriverId] = useState("");
  const [pendingVehicleId, setPendingVehicleId] = useState("");
  const [assignmentDriverSearch, setAssignmentDriverSearch] = useState("");
  const [assignmentVehicleSearch, setAssignmentVehicleSearch] = useState("");
  const [assignmentSaved, setAssignmentSaved] = useState(false);
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [assignmentHistory, setAssignmentHistory] = useState<AssignmentHistoryRow[]>([]);
  const [assignmentHistoryError, setAssignmentHistoryError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  useAutoDismissNotice(toast, setToast, null);
  const [errorFor, setErrorFor] = useState<{ id: string; message: string } | null>(null);
  const [assignmentErrorModal, setAssignmentErrorModal] = useState<{ isOpen: boolean; message: string }>({
    isOpen: false,
    message: "",
  });
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [driverFilter, setDriverFilter] = useState("All");
  const [vehicleFilter, setVehicleFilter] = useState("All");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest" | "schedule">("newest");
  const [bookingPage, setBookingPage] = useState(0);
  const [bookingPageSize, setBookingPageSize] = useState(10);
  const [routePlanSelectorOpen, setRoutePlanSelectorOpen] = useState(false);
  const [draggedAssignment, setDraggedAssignment] = useState<{
    type: "driver" | "vehicle";
    id: string;
  } | null>(null);

  useEffect(() => {
    if (!isDetailsModalOpen || !selectedBookingId) return;
    let active = true;
    void fetchJson(`/api/bookings/${encodeURIComponent(selectedBookingId)}/assignment`, { cache: "no-store" })
      .then((rows) => { if (active) { setAssignmentHistory(Array.isArray(rows) ? rows as AssignmentHistoryRow[] : []); setAssignmentHistoryError(""); } })
      .catch((error) => { if (active) setAssignmentHistoryError(error instanceof Error ? error.message : "Unable to load assignment history."); });
    return () => { active = false; };
  }, [isDetailsModalOpen, selectedBookingId]);
  const [isDriverOver, setIsDriverOver] = useState(false);
  const [isVehicleOver, setIsVehicleOver] = useState(false);

  useEffect(() => {
    if (!ready || routeBookingSelectionHandled.current) return;
    const bookingId = new URLSearchParams(window.location.search).get("bookingId");
    if (!bookingId) {
      routeBookingSelectionHandled.current = true;
      return;
    }
    const booking = bookings.find((item) => String(item.id) === bookingId);
    if (!booking) return;
    routeBookingSelectionHandled.current = true;
    startTransition(() => {
      setSelectedBookingId(booking.id);
      setAssignmentStep("driver");
      setIsDetailsModalOpen(true);
    });
  }, [bookings, ready]);

  const openBookings = useMemo(
    () => bookings.filter((b) => b.status === "PENDING" || b.status === "DRIVER_VEHICLE_ASSIGNED"),
    [bookings]
  );

  const getBookingRouteLabel = useCallback((booking: Booking, parcelList: typeof parcels = parcels) => {
    const genericLabelPattern = /selected delivery destinations|route preview|airship express hub.*binondo/i;
    const normalized = booking.routeLabel || "";
    const details = routePlanDetails(booking);
    const routeName = details.route_name || booking.routePlan?.route_name;
    const sequence = routePlanSequence(booking);
    const routeSummary = sequence.length > 1
      ? `${sequence[0].name || sequence[0].address} â†’ ${sequence[sequence.length - 1].name || sequence[sequence.length - 1].address}`
      : normalized;
    if (!genericLabelPattern.test(normalized)) return routeName ? `${routeName} Â· ${routeSummary || normalized}` : normalized || "Airship Express Hub - Binondo, Manila";

    const routeParcels = parcelList.filter((parcel) => parcel.bookingId === booking.id);
    const addresses = routeParcels
      .map((parcel) => parcel.destinationAddress)
      .filter((value): value is string => Boolean(value && value.trim()));

    const routeLabel = routeSummary || (addresses.length > 0
      ? `Airship Express Hub - Binondo, Manila â†’ ${addresses.slice(0, 3).join(" â€¢ ")}`
      : "Airship Express Hub - Binondo, Manila â†’ Route destinations");

    return routeName ? `${routeName} Â· ${routeLabel}` : routeLabel;
  }, [parcels]);

  const visibleBookings = bookings;

  const bookingStatuses = useMemo(() => [...new Set(bookings.map((booking) => String(booking.sourceStatus || booking.status || "PENDING").toUpperCase()))].sort(), [bookings]);
  const bookingTypes = useMemo(() => [...new Set(bookings.map(routeTypeLabel).filter((type) => type !== "Not recorded"))].sort(), [bookings]);

  const filteredBookings = useMemo(() => {
    const rows = visibleBookings.filter((booking) => {
      const rawStatus = String(booking.sourceStatus || booking.status || "PENDING").toUpperCase();
      const type = routeTypeLabel(booking);
      const scheduledDate = String(booking.pickupDate || booking.createdAt || "").slice(0, 10);
      const matchesStatus = statusFilter === "All" || rawStatus === statusFilter;
      const matchesType = typeFilter === "All" || type === typeFilter;
      const matchesDriver = driverFilter === "All" || String(booking.driverId || "") === driverFilter;
      const matchesVehicle = vehicleFilter === "All" || String(booking.vehicleId || "") === vehicleFilter;
      const matchesDates = (!fromDate || scheduledDate >= fromDate) && (!toDate || scheduledDate <= toDate);
      const routeLabel = getBookingRouteLabel(booking, parcels);
      const matchesSearch =
        searchText.trim().length === 0 ||
        [booking.id, routeLabel, booking.driverName ?? "", booking.vehiclePlate ?? "", booking.customerName ?? "", booking.senderName ?? "", booking.pickupLocation ?? "", booking.dropoffLocation ?? ""].some(
          (value) => value.toLowerCase().includes(searchText.toLowerCase())
        );
      return matchesStatus && matchesType && matchesDriver && matchesVehicle && matchesDates && matchesSearch;
    });
    return rows.sort((a, b) => {
      if (sortOrder === "schedule") return String(a.pickupDate || a.createdAt).localeCompare(String(b.pickupDate || b.createdAt));
      const direction = sortOrder === "newest" ? -1 : 1;
      return direction * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    });
  }, [driverFilter, fromDate, getBookingRouteLabel, visibleBookings, parcels, searchText, sortOrder, statusFilter, toDate, typeFilter, vehicleFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredBookings.length / bookingPageSize));
  const currentBookingPage = Math.min(bookingPage, pageCount - 1);
  const pageBookings = filteredBookings.slice(currentBookingPage * bookingPageSize, (currentBookingPage + 1) * bookingPageSize);

  const bookingsById = useMemo(
    () => Object.fromEntries(visibleBookings.map((booking) => [booking.id, booking])) as Record<string, Booking>,
    [visibleBookings]
  );

  const selectedBooking = selectedBookingId && bookingsById[selectedBookingId]
    ? bookingsById[selectedBookingId]
    : filteredBookings[0] ?? null;
  const selectedBookingParcels = selectedBooking ? parcels.filter((parcel) => parcel.bookingId === selectedBooking.id) : [];
  const selectedBookingWeightKg = selectedBooking ? bookingParcelWeight(selectedBooking, selectedBookingParcels) : 0;
  const selectedRoutePlan = selectedBooking?.routePlan;
  const selectedRouteDetails = routePlanDetails(selectedBooking);
  const selectedRouteSequence = selectedBooking ? routePlanSequence(selectedBooking) : [];
  const selectedParcelReferenceCount = selectedBooking?.parcelIds?.length || selectedBooking?.parcelCount || selectedBookingParcels.length;
  const selectedIsSupply = Boolean(selectedBooking && bookingPurposeLabel(selectedBooking) === "Company Supply");
  const selectedPickupSchedule = selectedBooking
    ? selectedBooking.pickupDate
      ? `${formatRouteDate(selectedBooking.pickupDate)}${selectedBooking.pickupTime ? ` · ${selectedBooking.pickupTime.slice(0, 5)}` : ""}`
      : formatRouteDate(selectedRoutePlan?.scheduled_at || selectedRoutePlan?.scheduledAt || selectedRouteDetails.schedule?.depart_at)
    : "Not scheduled";
  const selectedDeliveryDue = selectedBooking
    ? formatRouteDate(selectedBooking.deliverySchedule || selectedRoutePlan?.expected_arrival || selectedRoutePlan?.expectedArrival || selectedRouteDetails.schedule?.expected_arrival)
    : "Not scheduled";
  const selectedBookingStatus = selectedBooking?.sourceStatus || selectedBooking?.status || "Not recorded";
  const selectedAssignmentStatus = selectedBooking?.assignmentStatus || (selectedBooking?.driverId && selectedBooking?.vehicleId ? "Assigned" : "Unassigned");
  const selectedMissionStatus = selectedBooking?.missionStatus || "Not created";
  const selectedPlanStatus = selectedRoutePlan?.status || "Not recorded";

  const assignedBookings = openBookings.filter((booking) => booking.driverId && booking.vehicleId).length;

  const showToast = (msg: string) => {
    setToast(msg);
  };

  const cancelBooking = async (booking: Booking) => {
    if (!window.confirm(`Cancel booking ${booking.id}? This will cancel its assignment and linked active trip.`)) return;
    try {
      await fetchJson(`/api/bookings/${encodeURIComponent(booking.id)}`, { method: "PATCH", body: JSON.stringify({ action: "cancel", reason: "Cancelled from Booking Management" }) });
      await Promise.all([refreshStoreFromBackend({ history: true }), refreshResourceDirectory(true)]);
      showToast(`Booking ${booking.id} cancelled.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Unable to cancel booking.");
    }
  };

  const handleAssignDriver = (bookingId: string, driverId: string) => {
    assignDriver(bookingId, driverId);
    showToast(`Driver updated for booking #${bookingId}`);
  };

  const handleAssignVehicle = (bookingId: string, vehicleId: string) => {
    assignVehicle(bookingId, vehicleId);
    showToast(`Vehicle updated for booking #${bookingId}`);
  };

  const handleGenerateAssignment = async (booking: Booking) => {
    setLoadingBookingId(booking.id);
    setErrorFor(null);
    try {
      const response = await fetchJson("/api/trips?light=true", { cache: "no-store" });
      if (!Array.isArray(response)) throw new Error("Trip availability could not be verified.");
      const tripRows = response as AssignmentTripRecord[];
      setResourceTrips(tripRows);
      const activeTrips = tripRows.filter((trip) => {
        if (!isActiveTripStatus(trip.status) || String(trip.booking_id || "") === booking.id) return false;
        const otherBooking = bookings.find((item) => item.id === String(trip.booking_id || ""));
        return !otherBooking || bookingsOverlap(booking, otherBooking);
      });
      const activeDriverIds = new Set(activeTrips.map((trip) => String(trip.driver_id || trip.driverId || "")).filter(Boolean));
      const activeVehicleIds = new Set(activeTrips.map((trip) => String(trip.vehicle_id || trip.vehicleId || "")).filter(Boolean));
      const assignedBookings = bookings.filter((other) => other.id !== booking.id && !["CANCELLED", "COMPLETED"].includes(other.status) && Boolean(other.driverId || other.vehicleId));
      const hasBookingConflict = (resourceId: string, kind: "driver" | "vehicle") => assignedBookings.some((other) =>
        String(kind === "driver" ? other.driverId || "" : other.vehicleId || "") === resourceId && bookingsOverlap(booking, other)
      );
      const bookingCourier = booking.courier || parcels.find((parcel) => parcel.bookingId === booking.id && parcel.courier)?.courier || "";
      const driverPool = drivers.filter((driver) => {
        const status = String(driver.status || "").toLowerCase();
        if (/inactive|unavailable|disabled|suspended|on leave|busy|in use|on trip/.test(status)) return false;
        if (driver.id === booking.driverId) return true;
        return !/assigned|reserved/.test(status) && !activeDriverIds.has(String(driver.id)) && !hasBookingConflict(String(driver.id), "driver");
      });
      const vehiclePool = vehicles.filter((vehicle) => {
        const record = resourceVehicles.find((item) => item.id === vehicle.id);
        const statuses = [vehicle.status, record && resourceValue(record, "status", "availability", "assignment_status", "condition", "vehicle_condition", "maintenance_status")].filter(Boolean).map((value) => String(value).toLowerCase());
        if (record?.is_active === false || statuses.some((status) => /maintenance|under repair|unavailable|out of service|inactive|breakdown|unsafe|in use|on trip|busy/.test(status))) return false;
        if (vehicle.id === booking.vehicleId) return true;
        return !statuses.some((status) => /assigned|reserved/.test(status)) && !activeVehicleIds.has(String(vehicle.id)) && !hasBookingConflict(String(vehicle.id), "vehicle");
      });
      const matchingDrivers = bookingCourier ? driverPool.filter((driver) => courierMatches(driver.courier, bookingCourier)) : driverPool;
      const matchingVehicles = bookingCourier ? vehiclePool.filter((vehicle) => courierMatches(vehicle.courier, bookingCourier)) : vehiclePool;
      const candidateDrivers = bookingCourier && driverPool.some((driver) => driver.courier)
        ? (matchingDrivers.length ? matchingDrivers : driverPool)
        : driverPool;
      const weightKg = bookingParcelWeight(booking, parcels.filter((parcel) => parcel.bookingId === booking.id));
      const capacityReadyVehicles = vehiclePool.filter((vehicle) => !weightKg || vehicle.capacityKg >= weightKg);
      const candidateVehicles = bookingCourier && vehiclePool.some((vehicle) => vehicle.courier)
        ? (matchingVehicles.filter((vehicle) => !weightKg || vehicle.capacityKg >= weightKg).length
          ? matchingVehicles.filter((vehicle) => !weightKg || vehicle.capacityKg >= weightKg)
          : capacityReadyVehicles)
        : capacityReadyVehicles;

      if (!candidateDrivers.length || !candidateVehicles.length) {
        const message = !candidateDrivers.length
          ? `No available driver can be assigned to ${bookingCourier || "this booking"}.`
          : `No available vehicle has enough capacity for this ${weightKg ? `${weightKg} kg ` : ""}load.`;
        setErrorFor({ id: booking.id, message });
        setAssignmentErrorModal({ isOpen: true, message });
        return;
      }

      const compatibleDriver = candidateDrivers.find((driver) =>
        candidateVehicles.some((vehicle) => sameCourierPair(driver, vehicle, bookingCourier, booking.courierId))
      );
      if (!compatibleDriver) {
        const message = `No available driver and vehicle pair matches ${bookingCourier || "this booking"}.`;
        setErrorFor({ id: booking.id, message });
        setAssignmentErrorModal({ isOpen: true, message });
        return;
      }
      const compatibleVehicles = candidateVehicles.filter((vehicle) =>
        sameCourierPair(compatibleDriver, vehicle, bookingCourier, booking.courierId)
      );
      setAssignmentDriverIds(candidateDrivers.map((driver) => driver.id));
      setAssignmentVehicleIds(candidateVehicles.map((vehicle) => vehicle.id));
      const initialDriver = candidateDrivers.find((driver) => driver.id === booking.driverId && candidateVehicles.some((vehicle) => sameCourierPair(driver, vehicle, bookingCourier, booking.courierId))) || compatibleDriver;
      const initialCompatibleVehicles = candidateVehicles.filter((vehicle) =>
        sameCourierPair(initialDriver, vehicle, bookingCourier, booking.courierId)
      );
      setPendingDriverId(initialDriver.id);
      setPendingVehicleId(initialCompatibleVehicles.find((vehicle) => vehicle.id === booking.vehicleId)?.id || initialCompatibleVehicles[0]?.id || compatibleVehicles[0].id);
      setAssignmentDriverSearch("");
      setAssignmentVehicleSearch("");
      setAssignmentSaved(false);
      setSelectedBookingId(booking.id);
      setAssignmentStep("driver");
      setIsAssignmentModalOpen(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to verify current trip assignments.";
      setErrorFor({ id: booking.id, message });
      setAssignmentErrorModal({ isOpen: true, message });
    } finally {
      setLoadingBookingId(null);
    }
  };

  const handleSaveAssignment = async (booking: Booking) => {
    const driver = drivers.find((item) => item.id === pendingDriverId);
    const vehicle = vehicles.find((item) => item.id === pendingVehicleId);
    if (!driver || !vehicle) return;
    const bookingCourier = booking.courier || parcels.find((parcel) => parcel.bookingId === booking.id && parcel.courier)?.courier || "";
    if (!sameCourierPair(driver, vehicle, bookingCourier, booking.courierId)) {
      setErrorFor({ id: booking.id, message: "Choose a driver and vehicle that belong to a compatible courier." });
      return;
    }
    const weightKg = bookingParcelWeight(booking, parcels.filter((parcel) => parcel.bookingId === booking.id));
    if (weightKg > 0 && vehicle.capacityKg < weightKg) {
      setErrorFor({ id: booking.id, message: `${vehicle.plate} cannot carry this ${weightKg} kg load.` });
      return;
    }
    setAssignmentSaving(true);
    setErrorFor(null);
    try {
      await assignBookingResources(booking.id, {
        driver_id: driver.id,
        driver_name: driver.name,
        vehicle_id: vehicle.id,
        vehicle_plate: vehicle.plateNumber ?? vehicle.plate,
      });
      assignDriverAndVehicle(booking.id, driver.id, vehicle.id);
      setAssignmentSaved(true);
      showToast(`Assignment saved for booking #${booking.id}.`);
    } catch (error) {
      setErrorFor({ id: booking.id, message: error instanceof Error ? error.message : "Unable to save the assignment." });
    } finally {
      setAssignmentSaving(false);
    }
  };

  type RoutePlanDestination = {
    name?: string;
    label?: string;
    lat?: number | string | null;
    lng?: number | string | null;
    latitude?: number | string | null;
    longitude?: number | string | null;
  };

  type RoutePlanResponse = {
    deliveryDestinations?: RoutePlanDestination[];
    pickupLocation?: string;
    pickupLatitude?: number | string | null;
    pickupLongitude?: number | string | null;
    distanceKm?: number | null;
    distance_km?: number | null;
    durationMinutes?: number | null;
    estimated_duration_min?: number | null;
  };

  const handleConfirm = async (booking: Booking) => {
    const selectedBookingParcels = parcels.filter((parcel) => parcel.bookingId === booking.id);
    const destinationParcel = selectedBookingParcels[0];
    const driver = drivers.find((item) => item.id === booking.driverId);

    if (!booking.driverId || !booking.vehicleId) {
      setErrorFor({ id: booking.id, message: "Assign both a driver and a vehicle before dispatching." });
      return;
    }

    setDispatchingBookingId(booking.id);
    setErrorFor(null);

    try {
      const routePlanId = booking.routePlanId || selectedBookingParcels.find((p) => p.routePlanId)?.routePlanId;
      let planStops: { name: string; lat: number; lng: number }[] = [];
      let planPickup: { label?: string; lat?: number; lng?: number } | null = null;
      let activeRoutePlan: RoutePlanResponse | null = null;

      if (routePlanId) {
        try {
          activeRoutePlan = await getRoutePlan(routePlanId);
          const dests = Array.isArray(activeRoutePlan?.deliveryDestinations) ? activeRoutePlan.deliveryDestinations : [];
          planStops = dests
            .map((d) => ({
              name: d.name || d.label || "Stop",
              lat: Number(d.lat ?? d.latitude),
              lng: Number(d.lng ?? d.longitude),
            }))
            .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
          if (activeRoutePlan?.pickupLocation) {
            planPickup = { label: activeRoutePlan.pickupLocation, lat: Number(activeRoutePlan.pickupLatitude), lng: Number(activeRoutePlan.pickupLongitude) };
          }
        } catch (err) {
          console.warn(`Unable to load route plan ${routePlanId}; falling back to single destination.`, err);
        }
      }

      const finalStop = planStops[planStops.length - 1];
      const fromLocation = planPickup?.label || "Airship Express Hub - Binondo, Manila";
      const fromLat = planPickup?.lat || 14.5995;
      const fromLng = planPickup?.lng || 120.9745;

      await createTrip({
        id: `TRIP-${booking.id}`,
        booking_id: booking.id,
        route_plan_id: routePlanId,
        driver_id: booking.driverId,
        driver_name: driver?.name || booking.driverName,
        vehicle_id: booking.vehicleId,
        from_location: fromLocation,
        to_location: finalStop?.name || getBookingRouteLabel(booking, parcels),
        from_latitude: fromLat,
        from_longitude: fromLng,
        to_latitude: finalStop?.lat || destinationParcel?.destLat || 0,
        to_longitude: finalStop?.lng || destinationParcel?.destLng || 0,
        status: "Pickup Assigned",
        progress: 0,
        load_kg: booking.totalWeightKg,
        stops: planStops,
        distance_km: activeRoutePlan?.distanceKm ?? activeRoutePlan?.distance_km ?? null,
        duration_minutes: activeRoutePlan?.durationMinutes ?? activeRoutePlan?.estimated_duration_min ?? null,
      });

      const result = confirmDispatch(booking.id);
      if (!result.ok) {
        setErrorFor({ id: booking.id, message: result.reason || "Unable to dispatch booking." });
        return;
      }

      setErrorFor(null);
      showToast(`Booking ${booking.id} assigned for hub pickup. Driver proof is required before the delivery trip starts.`);

      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("ftm:loading", { detail: { destination: `/vrds/missions?dispatch=${booking.id}` } }));
      }, 500);
    } catch (error) {
      setErrorFor({
        id: booking.id,
        message: error instanceof Error ? error.message : "Unable to create delivery trip.",
      });
    } finally {
      setDispatchingBookingId((current) => (current === booking.id ? null : current));
    }
  };

  const selectedParcels = selectedBooking
    ? parcels.filter((parcel) => parcel.bookingId === selectedBooking.id)
    : [];

  const fallbackParcels =
    selectedBooking && selectedParcels.length === 0 && selectedBooking.parcelIds.length > 0
      ? selectedBooking.parcelIds
          .map((parcelId) => parcels.find((p) => String(p.id) === String(parcelId)))
          .filter((p): p is (typeof parcels)[0] => p !== undefined)
      : [];

  // Only render parcel rows that were actually loaded from the parcel source.
  // Parcel IDs without a matching record remain references, not fabricated manifest rows.
  const displayParcels = selectedParcels.length > 0 ? selectedParcels : fallbackParcels;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50/50 text-slate-800 antialiased selection:bg-rose-500 selection:text-white">
      <GlobalNavbar />

      {dispatchingBookingId && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 backdrop-blur-sm">
          <div className="w-[min(92vw,420px)] rounded-3xl border border-rose-200 bg-white p-6 shadow-2xl">
            <div className="flex flex-col items-center justify-center text-center">
              <div className="relative mb-4 flex h-20 w-28 items-center justify-center overflow-hidden rounded-2xl bg-rose-50">
                <div className="absolute left-2 right-2 top-1/2 flex -translate-y-1/2 items-center justify-between">
                  <div className="h-3 w-3 rounded-full bg-rose-500 animate-pulse" />
                  <div className="ml-4 h-2 w-16 rounded-full bg-rose-200">
                    <div className="h-full w-1/2 rounded-full bg-rose-500 animate-pulse" />
                  </div>
                </div>
                <div className="absolute bottom-4 left-4 flex items-center gap-2">
                  <span className="material-symbols-outlined text-4xl text-rose-600 animate-bounce">local_shipping</span>
                </div>
                <div className="absolute -left-8 bottom-3 h-3 w-16 rounded-full bg-slate-300/80" />
                <div className="absolute bottom-3 right-2 flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-rose-500 animate-ping" />
                  <span className="h-3 w-3 rounded-full bg-emerald-500 animate-pulse" />
                </div>
              </div>

              <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-rose-500">Pickup assignment in progress</p>
              <h3 className="mt-2 text-xl font-extrabold text-slate-900">Assigning hub pickup</h3>
              <p className="mt-2 text-sm text-slate-600">
                Assigning driver and vehicle to collect parcels from the hub for <span className="font-semibold text-slate-800">{dispatchingBookingId}</span>
              </p>

              <div className="mt-5 flex w-full items-center gap-3">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-rose-100">
                  <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-rose-400 via-rose-500 to-fuchsia-500" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Toast Notification */}
      {toast && (
        <div className="fixed top-20 right-6 z-50 flex items-center gap-2 bg-slate-900 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-xl border border-slate-700 animate-in fade-in slide-in-from-top-4 duration-200">
          <IconCheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 w-full min-w-0 px-3 sm:px-4 lg:px-5 py-3 space-y-3">
        
        {/* Header Section */}
        <section className="overflow-hidden bg-white border border-rose-100 rounded-2xl p-3.5 sm:p-4 shadow-xs">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Booking Management
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 max-w-2xl leading-relaxed">
                Review route-plan bookings, then assign eligible drivers and vehicles for dispatch.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button type="button" onClick={() => { setResourceDirectoryOpen((open) => !open); setMobileResourceOpen(false); }} aria-expanded={resourceDirectoryOpen} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"><Truck className="h-4 w-4" /> Fleet resources <span className="text-[10px] font-semibold text-slate-400">{availableVehicles.length} vehicles · {availableDrivers.length} drivers</span></button>
              <button type="button" onClick={() => { setRoutePlanSelectorOpen(true); void refreshSavedRoutes(); }} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2">
                <Plus className="h-4 w-4" /> Create Booking
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <HeaderMetricCard
                title="Active Queue"
                value={openBookings.length}
                subtitle="Bookings"
                icon={<IconPackage className="w-5 h-5 text-rose-600" />}
                color="rose"
              />
              <HeaderMetricCard
                title="Ready"
                value={assignedBookings}
                subtitle="Assigned"
                icon={<IconCheck className="w-5 h-5 text-emerald-600" />}
                color="emerald"
              />
              <HeaderMetricCard
                title="Drivers"
                value={availableDrivers.length}
                subtitle="Available"
                icon={<IconUser className="w-5 h-5 text-indigo-600" />}
                color="indigo"
              />
              <HeaderMetricCard
                title="Fleet"
                value={availableVehicles.length}
                subtitle="Ready"
                icon={<IconTruck className="w-5 h-5 text-amber-600" />}
                color="amber"
              />
          </div>
        </section>

        <div className="flex items-center justify-between lg:hidden">
          <button type="button" onClick={() => { setResourceDirectoryOpen(true); setMobileResourceOpen(true); }} className="inline-flex items-center gap-2 rounded-xl border border-rose-100 bg-white px-3.5 py-2.5 text-xs font-bold text-rose-700 shadow-sm transition hover:border-rose-200 hover:bg-rose-50">
            <Truck className="h-4 w-4" /> Fleet resources
          </button>
          <span className="text-[10px] font-medium text-slate-400">{availableVehicles.length} vehicles Â· {availableDrivers.length} drivers ready</span>
        </div>
        {mobileResourceOpen && <button type="button" aria-label="Close fleet resources menu" onClick={() => setMobileResourceOpen(false)} className="fixed inset-0 z-[1249] bg-slate-950/35 backdrop-blur-[2px] lg:hidden" />}

        <div className={`grid min-w-0 items-start gap-3 transition-[grid-template-columns] duration-300 ease-out lg:gap-4 ${resourceDirectoryOpen ? "lg:grid-cols-[minmax(250px,280px)_minmax(0,1fr)]" : "lg:grid-cols-1"}`}>
        {resourceDirectoryOpen ? <aside className={`hide-scrollbar min-w-0 overflow-hidden border border-rose-100/90 bg-white shadow-[0_8px_28px_rgba(190,24,93,0.07)] transition-all duration-300 ${mobileResourceOpen ? "fixed inset-y-0 left-0 z-[1250] w-[min(88vw,360px)] rounded-none" : "hidden rounded-2xl lg:sticky lg:top-4 lg:block"} lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto`}>
          <div className="border-b border-rose-100 bg-gradient-to-br from-white via-white to-rose-50/70 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 shadow-[0_0_0_3px_rgba(244,63,94,0.1)]" />
                  <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-rose-500">Fleet directory</p>
                </div>
                <h2 className="mt-1.5 text-sm font-bold text-slate-900">Resources</h2>
                <p className="mt-0.5 text-[10px] leading-4 text-slate-500">Vehicles and drivers by status</p>
              </div>
              <button type="button" onClick={() => void refreshResourceDirectory()} disabled={resourceLoading} aria-label="Refresh fleet resources" title="Refresh resources" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-100 bg-white text-rose-600 transition duration-200 hover:border-rose-200 hover:bg-rose-50 hover:shadow-sm disabled:opacity-50">
                <RefreshCw className={`h-3.5 w-3.5 ${resourceLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <p className="text-[9px] text-slate-400">{resourceUpdatedAt ? `Updated ${resourceUpdatedAt.toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit" })}` : "Syncing fleet data"}</p>
              <button type="button" aria-expanded={resourceDirectoryOpen} onClick={() => { setResourceDirectoryOpen(false); setMobileResourceOpen(false); }} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[9px] font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300" title="Collapse resource sidebar">
                Hide <ChevronDown className="h-3 w-3 rotate-90" />
              </button>
              <button type="button" onClick={() => setMobileResourceOpen(false)} aria-label="Close fleet resources" className="rounded-md p-1 text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 lg:hidden"><X className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          <div className="border-b border-rose-100 p-3">
              <p className="mb-1.5 px-1 text-[9px] font-bold uppercase tracking-[0.13em] text-slate-400">Browse category</p>
              {(["vehicles", "drivers"] as const).map((category) => <button key={category} type="button" aria-pressed={resourceCategory === category} onClick={() => { setResourceCategory(category); setResourceStatusFilter("Available"); }} className={`mb-1 flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition duration-200 ${resourceCategory === category ? "border-rose-200 bg-rose-50/70 text-rose-700 shadow-[0_2px_8px_rgba(190,24,93,0.07)]" : "border-transparent text-slate-600 hover:border-rose-100 hover:bg-rose-50/40"}`}><span className="flex min-w-0 items-center gap-2"><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${resourceCategory === category ? "bg-white text-rose-600" : category === "vehicles" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500"}`}>{category === "vehicles" ? <Truck className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}</span><span className="text-[11px] font-bold">{category === "vehicles" ? "Vehicles" : "Drivers"}</span></span><span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-[9px] font-bold ${resourceCategory === category ? "bg-white text-rose-600" : "bg-slate-100 text-slate-500"}`}>{category === "vehicles" ? resourceVehicles.length : resourceDrivers.length}</span></button>)}
            </div>
            <div className="min-w-0 p-3">
              {!resourceCategory ? <div className="flex min-h-36 items-center justify-center rounded-xl border border-dashed border-rose-200 bg-white px-4 text-center text-xs text-slate-500">Choose Vehicles or Drivers to browse fleet records.</div> : <>
                <div className="mb-2.5 space-y-2">
                  <div className="flex items-center justify-between px-1"><p className="text-[9px] font-bold uppercase tracking-[0.13em] text-slate-400">Availability</p><span className="text-[9px] font-medium text-slate-400">{resourceCategory === "vehicles" ? "Fleet" : "Team"}</span></div>
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-rose-100/80 bg-rose-50/30 p-1" role="tablist" aria-label={`${resourceCategory} status filters`}>
                    {RESOURCE_STATUSES.map((status) => <button key={status} type="button" role="tab" aria-selected={resourceStatusFilter === status} onClick={() => setResourceStatusFilter(status)} className={`flex min-w-0 items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[9px] font-semibold transition-colors ${resourceStatusFilter === status ? "bg-rose-600 text-white shadow-sm" : "bg-white/70 text-slate-600 hover:bg-white hover:text-rose-700"}`}><span className="truncate">{status}</span><span className={`shrink-0 text-[9px] tabular-nums ${resourceStatusFilter === status ? "text-rose-100" : "text-slate-400"}`}>{directoryStatusCounts[status]}</span></button>)}
                  </div>
                  <label className="relative block min-w-0 w-full"><IconSearch className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><input aria-label={`Search ${resourceCategory}`} value={resourceSearch} onChange={(event) => setResourceSearch(event.target.value)} placeholder={resourceCategory === "vehicles" ? "Search plate or model" : "Search name or contact"} className="w-full rounded-lg border border-slate-200/90 bg-white py-2 pl-8 pr-2.5 text-[11px] outline-none transition placeholder:text-slate-400 focus:border-rose-300 focus:ring-2 focus:ring-rose-100" /></label>
                </div>
                {resourceError && <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"><span>{resourceError}</span><button type="button" onClick={() => void refreshResourceDirectory()} className="font-bold underline">Retry</button></div>}
                {resourceLoading && resourceVehicles.length === 0 && resourceDrivers.length === 0 ? <div role="status" className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white text-[11px] text-slate-500">Loading fleet resourcesâ€¦</div> : filteredDirectoryRecords.length === 0 ? <div className="flex min-h-24 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-3 text-center"><p className="text-[11px] font-semibold text-slate-700">No {resourceStatusFilter.toLowerCase()} {resourceCategory} found</p><p className="mt-1 text-[9px] text-slate-500">Try another status or search.</p></div> : <div className="space-y-1.5 pr-0.5">{filteredDirectoryRecords.map((resource) => {
                  const status = resourceStatus(resource, resourceCategory, bookings, resourceTrips);
                  const name = resourceCategory === "drivers" ? resourceDisplayValue(resourceValue(resource, "full_name", "name")) : resourceDisplayValue(resourceValue(resource, "plate_number", "plate", "plateNumber"));
                  const secondary = resourceCategory === "drivers" ? resourceDisplayValue(resourceValue(resource, "email", "phone")) : [resourceValue(resource, "make"), resourceValue(resource, "model", "vehicle_type", "type")].filter(Boolean).join(" ") || "Vehicle details unavailable";
                  const statusStyle = status === "Available" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : status === "In Use" ? "bg-amber-50 text-amber-700 border-amber-200" : status === "Assigned" ? "bg-sky-50 text-sky-700 border-sky-200" : "bg-slate-100 text-slate-600 border-slate-200";
                  return <button key={resource.id} type="button" onClick={() => setSelectedResource({ category: resourceCategory, resource })} className="group flex min-w-0 items-center gap-2.5 rounded-xl border border-rose-100/80 bg-white px-2.5 py-2 text-left shadow-[0_1px_3px_rgba(15,23,42,0.03)] transition duration-150 hover:border-rose-200 hover:bg-rose-50/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${resourceCategory === "vehicles" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-600"}`}>{resourceCategory === "vehicles" ? <Truck className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}</span><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-slate-900 group-hover:text-rose-700">{name}</span><span className="mt-0.5 block truncate text-[9px] leading-3 text-slate-500">{secondary}</span><span className="mt-1 block truncate font-mono text-[8px] text-slate-400">ID {resource.id}</span></span><span className={`shrink-0 rounded-full border px-1.5 py-1 text-[8px] font-bold leading-none ${statusStyle}`}>{status}</span></button>;
                })}</div>}
              </>}
            </div>
        </aside> : null}

        {/* Master / Detail Split Grid */}
        <div className="min-w-0">
        <div className="grid min-w-0 gap-3 items-start">
          
          {/* LEFT: Booking Queue List */}
          <section className="min-w-0 space-y-3">
            {routePlanSelectorOpen && (
              <section aria-labelledby="saved-routes-booking-heading" className="overflow-hidden rounded-2xl border border-rose-100 bg-white shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-100 bg-rose-50 text-rose-600"><Route className="h-4 w-4" /></span>
                    <div className="min-w-0"><h2 id="saved-routes-booking-heading" className="text-sm font-bold text-slate-900">Select a saved Route Plan</h2><p className="mt-0.5 text-[11px] text-slate-500">Generate a booking from its saved route, stops, cargo and schedule. Then assign a driver and vehicle.</p></div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!savedRoutesLoading && <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-bold tabular-nums text-slate-600">{savedRoutePlans.length} available</span>}
                    <button type="button" onClick={() => void refreshSavedRoutes()} disabled={savedRoutesLoading} aria-label="Refresh saved routes" className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${savedRoutesLoading ? "animate-spin" : ""}`} /></button>
                    <button type="button" onClick={() => setRoutePlanSelectorOpen(false)} aria-label="Close Route Plan selector" className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"><X className="h-4 w-4" /></button>
                  </div>
                </div>
                {savedRoutesError && <div role="alert" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 sm:mx-5"><span className="min-w-0">{savedRoutesError}</span><button type="button" onClick={() => void refreshSavedRoutes()} className="shrink-0 font-bold underline">Retry</button></div>}
                {savedRoutesLoading && savedRoutePlans.length === 0 ? <div role="status" className="px-5 py-4 text-xs text-slate-500">Loading saved route plansâ€¦</div> : savedRoutePlans.length > 0 ? (
                  <div className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-3 sm:p-4">
                    {savedRoutePlans.map((plan) => {
                      const details = plan.routeDetails || plan.route_details || {};
                      const stops = plan.deliveryDestinations || plan.delivery_destinations || [];
                      const first = stops[0];
                      const last = stops[stops.length - 1];
                      const planName = String(plan.name || plan.route_name || details.route_name || "Saved route");
                      const routeLabel = [plan.pickupLocation || plan.pickup_location, last?.name || last?.address || last?.delivery_address || first?.name || first?.address].filter(Boolean).join(" â†’ ");
                      const distance = plan.optimizedDistanceKm ?? plan.optimized_distance_km ?? plan.distanceKm ?? plan.distance_km;
                      const duration = plan.optimizedDurationMinutes ?? plan.optimized_duration_min ?? plan.durationMinutes ?? plan.estimated_duration_min;
                      const scheduledAt = plan.scheduledAt || plan.scheduled_at || plan.plannedDeliveryDate || plan.planned_delivery_date;
                      const routeRef = String(plan.id || "");
                      const busy = creatingBookingForRoute === plan.id;
                      return <article key={plan.id} className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 transition hover:border-rose-200 hover:bg-white">
                        <div className="min-w-0">
                          <div className="flex items-start justify-between gap-2"><h3 className="truncate text-xs font-bold text-slate-900" title={planName}>{planName}</h3><span className="shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">{String(plan.status || "saved")}</span></div>
                          <p className="mt-1 truncate font-mono text-[9px] text-slate-400" title={routeRef}>Route Plan Ref: {routeRef}</p>
                          <p className="mt-1 truncate text-[10px] text-slate-500" title={routeLabel}>{routeLabel || "Route stops unavailable"}</p>
                          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-medium text-slate-600"><span>{stops.length} {stops.length === 1 ? "stop" : "stops"}</span>{distance != null && <span>{distance} km</span>}{duration != null && <span>{duration} min</span>}{scheduledAt && <span>Scheduled {formatRouteDate(scheduledAt)}</span>}{(details.supply_manifest || details.supplyManifest) && <span>Supply manifest included</span>}</div>
                        </div>
                        <button type="button" onClick={() => void createBookingFromSavedRoute(plan)} disabled={!plan.id || Boolean(creatingBookingForRoute)} className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-[11px] font-bold text-white transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"><Plus className="h-3.5 w-3.5" />{busy ? "Generating bookingâ€¦" : "Generate booking"}</button>
                      </article>;
                    })}
                  </div>
                ) : !savedRoutesError ? <p className="px-5 py-3 text-[11px] text-slate-500">All saved routes already have bookings, or there are no saved routes yet.</p> : null}
              </section>
            )}
            
            {/* Booking filters */}
            <div className="grid min-w-0 grid-cols-2 gap-2 rounded-xl border border-rose-100 bg-white p-2.5 shadow-xs sm:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-[minmax(220px,1.8fr)_repeat(4,minmax(125px,1fr))_minmax(210px,1.5fr)_minmax(140px,1fr)]">
              <label className="relative col-span-2 min-w-0 sm:col-span-2 2xl:col-span-1"><span className="sr-only">Search bookings</span><IconSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={searchText} onChange={(event) => { setSearchText(event.target.value); setBookingPage(0); }} placeholder="Search booking, route, sender, driver or plate" className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-[11px] outline-none transition focus:border-rose-300 focus:bg-white focus:ring-2 focus:ring-rose-500/10" /></label>
              <select aria-label="Booking status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setBookingPage(0); }} className="h-9 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 outline-none focus:border-rose-300">{["All", ...bookingStatuses].map((status) => <option key={status} value={status}>{status === "All" ? "All statuses" : status.replaceAll("_", " ")}</option>)}</select>
              <select aria-label="Route type" value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setBookingPage(0); }} className="h-9 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 outline-none focus:border-rose-300"><option value="All">All route types</option>{bookingTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select>
              <select aria-label="Driver" value={driverFilter} onChange={(event) => { setDriverFilter(event.target.value); setBookingPage(0); }} className="h-9 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 outline-none focus:border-rose-300"><option value="All">All drivers</option>{drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}</select>
              <select aria-label="Vehicle" value={vehicleFilter} onChange={(event) => { setVehicleFilter(event.target.value); setBookingPage(0); }} className="h-9 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 outline-none focus:border-rose-300"><option value="All">All vehicles</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plateNumber || vehicle.id}</option>)}</select>
              <div className="col-span-2 flex min-w-0 items-center gap-1.5 sm:col-span-1 2xl:col-span-1"><input aria-label="From date" type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setBookingPage(0); }} className="h-9 min-w-0 w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] text-slate-700" /><input aria-label="To date" type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setBookingPage(0); }} className="h-9 min-w-0 w-1/2 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] text-slate-700" /></div>
              <select aria-label="Sort bookings" value={sortOrder} onChange={(event) => { setSortOrder(event.target.value as typeof sortOrder); setBookingPage(0); }} className="h-9 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 outline-none focus:border-rose-300"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="schedule">Pickup schedule</option></select>
            </div>

            {/* Complete booking register */}
            {!ready ? <SkeletonTable rows={5} /> : filteredBookings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-rose-200 bg-white p-8 text-center">
                <IconPackage className="mx-auto h-8 w-8 text-rose-300" />
                <p className="mt-2 text-sm font-bold text-slate-800">No matching bookings</p>
                <p className="mt-1 text-xs text-slate-500">Select an eligible saved Route Plan to generate a booking.</p>
                <button type="button" onClick={() => { setRoutePlanSelectorOpen(true); void refreshSavedRoutes(); }} className="mt-3 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700">Create Booking</button>
              </div>
            ) : <div className="overflow-hidden rounded-xl border border-rose-100 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1180px] border-collapse text-left text-[11px]">
                  <thead className="bg-rose-50/70 text-[9px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-bold">Booking Reference</th><th className="px-3 py-2.5 font-bold">Route type</th><th className="px-3 py-2.5 font-bold">Customer / Sender</th><th className="px-3 py-2.5 font-bold">Pickup</th><th className="px-3 py-2.5 font-bold">Destination</th><th className="px-3 py-2.5 font-bold">Schedule</th><th className="px-3 py-2.5 font-bold">Driver</th><th className="px-3 py-2.5 font-bold">Vehicle</th><th className="px-3 py-2.5 font-bold">Status</th><th className="px-3 py-2.5 text-right font-bold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rose-50">
                    {pageBookings.map((booking) => {
                      const rawStatus = String(booking.sourceStatus || booking.status || "PENDING").replaceAll("_", " ");
                      const canAssign = !["CANCELLED", "COMPLETED", "DELIVERED"].includes(String(booking.sourceStatus || "").toUpperCase());
                      const routePoints = routePlanSequence(booking);
                      const planDistance = booking.routePlan?.optimizedDistanceKm ?? booking.routePlan?.optimized_distance_km ?? booking.routePlan?.distanceKm ?? booking.routePlan?.distance_km;
                      const planDuration = booking.routePlan?.optimizedDurationMinutes ?? booking.routePlan?.optimized_duration_min ?? booking.routePlan?.durationMinutes ?? booking.routePlan?.estimated_duration_min;
                      const schedule = booking.pickupDate ? `${booking.pickupDate}${booking.pickupTime ? ` ${booking.pickupTime.slice(0, 5)}` : ""}` : formatRouteDate(booking.routePlan?.scheduled_at || booking.routePlan?.plannedDeliveryDate || booking.routePlan?.planned_delivery_date);
                      return <tr key={booking.id} className="transition hover:bg-rose-50/30">
                        <td className="px-3 py-2"><button type="button" onClick={() => { setSelectedBookingId(booking.id); setIsDetailsModalOpen(true); }} className="max-w-[145px] truncate font-mono font-bold text-rose-700 hover:underline" title={booking.id}>{booking.id}</button><div className="mt-0.5 max-w-[160px] truncate text-[9px] font-semibold text-slate-600" title={routePlanName(booking)}>{routePlanName(booking)}</div><div className="max-w-[160px] truncate font-mono text-[8px] text-slate-400" title={booking.routePlanId || "Route reference unavailable"}>Plan {booking.routePlanId || "Unavailable"}</div></td>
                        <td className="whitespace-nowrap px-3 py-2"><div className="font-semibold text-slate-800">{routeTypeLabel(booking)}</div><div className="mt-0.5 text-[9px] text-slate-500">{bookingPurposeLabel(booking)}</div></td>
                        <td className="px-3 py-2"><div className="max-w-[140px] truncate font-medium text-slate-800" title={booking.customerName || booking.senderName || "Not recorded"}>{booking.customerName || booking.senderName || "Not recorded"}</div><div className="max-w-[140px] truncate text-[9px] text-slate-500">{booking.senderPhone || ""}</div></td>
                        <td className="px-3 py-2"><div className="max-w-[160px] truncate font-medium text-slate-700" title={booking.pickupLocation || "Pickup not recorded"}>{booking.pickupLocation || "Not recorded"}</div></td>
                        <td className="px-3 py-2"><div className="max-w-[170px] truncate font-medium text-slate-700" title={booking.dropoffLocation || "Destination not recorded"}>{booking.dropoffLocation || "Not recorded"}</div><div className="text-[9px] text-slate-500">{Math.max(0, routePoints.length - 2)} stops{planDistance != null ? ` · ${planDistance} km` : ""}{planDuration != null ? ` · ${planDuration} min` : ""}</div></td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-600">{schedule}</td>
                        <td className="px-3 py-2"><div className="max-w-[110px] truncate font-medium text-slate-800">{booking.driverName || "Unassigned"}</div></td>
                        <td className="px-3 py-2"><div className="max-w-[95px] truncate font-medium text-slate-800">{booking.vehiclePlate || "Unassigned"}</div></td>
                        <td className="px-3 py-2"><span className="inline-flex whitespace-nowrap rounded-full border border-rose-100 bg-rose-50 px-2 py-1 text-[9px] font-bold text-rose-700">{rawStatus}</span><div className="mt-0.5 whitespace-nowrap text-[8px] text-slate-500">Plan {String(booking.routePlan?.status || "Saved")} · {booking.assignmentStatus || (booking.driverId && booking.vehicleId ? "Assigned" : "Unassigned")}</div><div className="text-[8px] text-slate-500">Mission {booking.missionStatus || "Not created"}</div></td>
                        <td className="px-3 py-2"><div className="flex justify-end gap-1"><button type="button" aria-label={`View details for ${booking.id}`} onClick={() => { setSelectedBookingId(booking.id); setAssignmentStep("driver"); setIsDetailsModalOpen(true); }} className="rounded-md border border-slate-200 px-2 py-1.5 text-[9px] font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700">Details</button>{canAssign && <button type="button" disabled={loadingBookingId === booking.id} onClick={() => void handleGenerateAssignment(booking)} className="rounded-md bg-rose-600 px-2 py-1.5 text-[9px] font-bold text-white transition hover:bg-rose-700 disabled:opacity-50">{booking.driverId && booking.vehicleId ? "Reassign" : "Assign"}</button>}{canAssign && <button type="button" aria-label={`Cancel booking ${booking.id}`} onClick={() => void cancelBooking(booking)} className="rounded-md border border-rose-100 px-2 py-1.5 text-[9px] font-semibold text-rose-700 hover:bg-rose-50">Cancel</button>}</div></td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-100 px-3 py-2 text-[10px] text-slate-500"><span>{filteredBookings.length ? `${currentBookingPage * bookingPageSize + 1}–${Math.min((currentBookingPage + 1) * bookingPageSize, filteredBookings.length)} of ${filteredBookings.length} bookings` : "0 bookings"}</span><div className="flex items-center gap-2"><select aria-label="Rows per page" value={bookingPageSize} onChange={(event) => { setBookingPageSize(Number(event.target.value)); setBookingPage(0); }} className="rounded-md border border-slate-200 bg-white px-2 py-1.5"><option value={10}>10 per page</option><option value={25}>25 per page</option><option value={50}>50 per page</option></select><button type="button" aria-label="Previous page" disabled={currentBookingPage === 0} onClick={() => setBookingPage((page) => Math.max(0, page - 1))} className="rounded-md border border-slate-200 p-1.5 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /></button><span>{currentBookingPage + 1} / {pageCount}</span><button type="button" aria-label="Next page" disabled={currentBookingPage + 1 >= pageCount} onClick={() => setBookingPage((page) => Math.min(pageCount - 1, page + 1))} className="rounded-md border border-slate-200 p-1.5 disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" /></button></div></div>
            </div>}          </section>

          {/* Booking Details Modal */}
          {isDetailsModalOpen && selectedBooking && (
            <div
              className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[3px] sm:p-5"
              onMouseDown={(event) => { if (event.target === event.currentTarget) setIsDetailsModalOpen(false); }}
            >
              <aside
                role="dialog"
                aria-modal="true"
                aria-labelledby="dispatch-inspector-title"
                className="flex max-h-[88vh] w-[min(96vw,980px)] max-w-none flex-col overflow-hidden"
                style={{
                  scrollbarWidth: "none",
                  msOverflowStyle: "none",
                  WebkitOverflowScrolling: "touch",
                  overflow: "-moz-scrollbars-none",
                }}
                onMouseDown={(event) => event.stopPropagation()}
              >
                <div className="ftm-modal-solid flex max-h-[88vh] flex-col overflow-hidden rounded-[26px] border border-white !bg-[#fffafd] shadow-[inset_0_3px_5px_rgba(255,255,255,.99),inset_0_-5px_10px_rgba(184,0,73,.07),0_28px_70px_-24px_rgba(15,23,42,.6)]">
                  <div className="flex shrink-0 items-center justify-between gap-3 border-b border-pink-100 bg-[#fffafd] px-4 py-2.5 shadow-[inset_0_2px_4px_rgba(255,255,255,.99),0_5px_12px_rgba(184,0,73,.09)] sm:px-5">
                    <div className="min-w-0">
                      <span className="inline-flex rounded-full border border-pink-200 bg-[#fdebf2] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#a4265d] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_7px_rgba(184,0,73,.13)]">Booking details · Route Plan linked</span>
                      <h2 id="dispatch-inspector-title" className="mt-1 truncate text-base font-bold tracking-[-0.02em] text-[#30202a] sm:text-lg">
                        {routePlanName(selectedBooking)}
                      </h2>
                      <p className="mt-1 truncate font-mono text-[9px] text-[#644353]">Booking #{selectedBooking.id} · Plan {selectedBooking.routePlanId || "reference unavailable"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="hidden rounded-full border border-pink-200 bg-pink-50 px-2.5 py-1 text-[9px] font-semibold text-[#a4265d] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_7px_rgba(184,0,73,.13)] sm:inline-flex">{bookingPurposeLabel(selectedBooking)}</span>
                      <button
                        type="button"
                        onClick={() => setIsDetailsModalOpen(false)}
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-pink-200 bg-white text-lg leading-none text-[#925a75] shadow-[inset_0_2px_4px_rgba(255,255,255,.99),inset_0_-2px_4px_rgba(184,0,73,.08),0_3px_7px_rgba(184,0,73,.15)] transition hover:bg-pink-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                        aria-label="Close details modal"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#fff5f9] p-3 sm:p-4">
              {selectedBooking ? (
                <>
                  <div className="grid min-w-0 grid-cols-1 gap-2.5 xl:grid-cols-[minmax(0,1.55fr)_minmax(270px,0.8fr)]">
                  {/* BOOKING DETAILS OVERVIEW */}
                  <div className="ftm-modal-solid min-w-0 space-y-2.5 rounded-[20px] border border-white !bg-[#fffafd] p-3 shadow-[inset_0_3px_5px_rgba(255,255,255,.99),inset_0_-4px_8px_rgba(184,0,73,.075),0_8px_15px_rgba(184,0,73,.14)]">
                    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-bold tracking-tight text-slate-900">Booking information</h3><span className="rounded-full border border-slate-100 bg-slate-50/80 px-2 py-1 text-[9px] font-medium text-slate-600">Created {selectedBooking.createdAt ? formatRouteDate(selectedBooking.createdAt) : "Not recorded"}</span></div>
                    <div className="flex flex-wrap gap-1.5" aria-label="Booking, assignment, mission and plan statuses">
                      <span className="rounded-full border border-pink-200 bg-[#fde5ee] px-2.5 py-1 text-[9px] font-bold text-[#9d174d] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_6px_rgba(184,0,73,.14)]">Booking · {String(selectedBookingStatus).replace(/_/g, " ")}</span>
                      <span className="rounded-full border border-pink-200 bg-[#fdebf2] px-2.5 py-1 text-[9px] font-semibold text-[#883353] shadow-[inset_0_2px_3px_rgba(255,255,255,.95),0_3px_6px_rgba(184,0,73,.12)]">Assignment · {String(selectedAssignmentStatus).replace(/_/g, " ")}</span>
                      <span className="rounded-full border border-pink-100 bg-[#fff4f8] px-2.5 py-1 text-[9px] font-semibold text-[#925a75] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_6px_rgba(184,0,73,.1)]">Mission · {String(selectedMissionStatus).replace(/_/g, " ")}</span>
                      <span className="rounded-full border border-pink-200 bg-white px-2.5 py-1 text-[9px] font-semibold text-[#925a75] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_6px_rgba(184,0,73,.1)]">Plan · {String(selectedPlanStatus).replace(/_/g, " ")}</span>
                    </div>
                    
                    <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Customer / department</span><span className="block rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{selectedBooking.customerName || selectedBooking.senderName || "Not recorded"}</span></div>
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Sender contact</span><span className="block rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{selectedBooking.senderPhone || "Not recorded"}</span></div>
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Route type / purpose</span><span className="block rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{routeTypeLabel(selectedBooking)} · {bookingPurposeLabel(selectedBooking)}</span></div>
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Pickup schedule</span><span className="block rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{selectedPickupSchedule}</span></div>
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Expected arrival</span><span className="block rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{selectedDeliveryDue}</span></div>
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Cargo / supply manifest</span><span className="block break-words rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{selectedIsSupply ? selectedRouteDetails.supply_manifest || selectedBooking.cargoDescription || "Not recorded" : selectedBooking.cargoDescription || selectedBooking.cargoType || "Not recorded"}</span></div>
                      <div><span className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">{selectedIsSupply ? "Planned units / weight" : "Linked parcels / weight"}</span><span className="block rounded-xl bg-[#fff1f6] px-2 py-1.5 text-[11px] font-semibold text-[#30202a] shadow-[inset_0_3px_7px_rgba(130,43,83,.12),inset_0_1px_2px_rgba(130,43,83,.06)]">{selectedIsSupply ? `${selectedBooking.quantity ?? selectedRouteDetails.supply_units ?? "Not recorded"} units` : `${selectedParcelReferenceCount} parcels`} · {selectedBookingWeightKg.toFixed(1)} kg</span></div>
                    </div>

                    {/* Route Information */}
                    <div className="border-t border-slate-100 pt-2.5">
                      <span className="mb-1.5 block text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Route endpoints</span>
                      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 rounded-[16px] border border-pink-200 bg-[#fff4f8] px-2.5 py-2 shadow-[inset_0_3px_7px_rgba(130,43,83,.11),0_3px_7px_rgba(184,0,73,.09)]">
                        <div className="min-w-0"><span className="block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Origin</span><span className="mt-0.5 block break-words text-[11px] font-semibold text-[#30202a]">{selectedBooking.pickupLocation || selectedRouteSequence[0]?.address || selectedRouteSequence[0]?.name || "Not recorded"}</span></div>
                        <span className="pt-3 text-rose-500" aria-hidden="true">→</span>
                        <div className="min-w-0"><span className="block text-[9px] font-bold uppercase tracking-wider text-[#925a75]">Destination</span><span className="mt-0.5 block break-words text-[11px] font-semibold text-[#30202a]">{selectedBooking.dropoffLocation || selectedRouteSequence[selectedRouteSequence.length - 1]?.address || selectedRouteSequence[selectedRouteSequence.length - 1]?.name || "Not recorded"}</span></div>
                      </div>
                    </div>
                    {selectedRoutePlan && <div className="mt-2.5 space-y-2.5 border-t border-slate-100 pt-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-xs font-bold text-slate-900">{routePlanName(selectedBooking)}</h4><p className="mt-0.5 text-[9px] text-slate-500">{routeTypeLabel(selectedBooking)} · Priority {selectedRouteDetails.priority || "Not recorded"}</p></div><span className="rounded-full border border-slate-100 bg-slate-50/80 px-2 py-1 text-[9px] font-bold text-slate-700">Plan: {String(selectedPlanStatus).replace(/_/g, " ")}</span></div>
                      <RoutePlanMetricCards plan={selectedRoutePlan} details={selectedRouteDetails} />
                      {(selectedRouteDetails.schedule?.window_start || selectedRouteDetails.schedule?.window_end) && <p className="text-[9px] text-slate-600"><b>Delivery window:</b> {formatRouteDate(selectedRouteDetails.schedule?.window_start)} – {formatRouteDate(selectedRouteDetails.schedule?.window_end)}</p>}
                      <RouteStopTimeline points={selectedRouteSequence} />
                      {selectedRouteDetails.notes && <div className="rounded-lg border border-amber-100 bg-amber-50/60 p-3"><h5 className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Route instructions</h5><p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">{selectedRouteDetails.notes}</p></div>}
                    </div>}
                  </div>

                  {/* ASSIGNMENT DETAILS */}
                    <div className="ftm-modal-solid min-w-0 space-y-3 rounded-[20px] border border-white !bg-[#fffafd] p-3 shadow-[inset_0_3px_5px_rgba(255,255,255,.99),inset_0_-4px_8px_rgba(184,0,73,.075),0_8px_15px_rgba(184,0,73,.14)]">
                    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-bold tracking-tight text-[#30202a]">Assignment details</h3><span className="rounded-full border border-pink-200 bg-[#fff1f6] px-2.5 py-1 text-[9px] font-semibold text-[#a4265d] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_3px_6px_rgba(184,0,73,.12)]">{String(selectedAssignmentStatus).replace(/_/g, " ")}</span></div>
                    
                    <div className="grid grid-cols-2 gap-2">
                      {/* Driver */}
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-[#925a75] block mb-1">Driver</span>
                        <div className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border ${
                          selectedBooking.driverId
                            ? "bg-[#fdebf2] border-pink-200 shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_4px_8px_rgba(184,0,73,.12)]"
                            : "bg-[#fff1f6] border-pink-100 shadow-[inset_0_3px_7px_rgba(130,43,83,.12)]"
                        }`}>
                          <div className="w-6 h-6 rounded-lg border border-pink-200 bg-white flex items-center justify-center font-bold text-[#a4265d] text-[9px] shrink-0 shadow-[inset_0_2px_3px_white,0_2px_4px_rgba(184,0,73,.12)]">
                            {selectedBooking.driverName?.slice(0, 2).toUpperCase() || "UN"}
                          </div>
                          <span className="text-[11px] font-semibold text-[#30202a] truncate">
                            {selectedBooking.driverName || "Unassigned"}
                          </span>
                        </div>
                      </div>

                      {/* Vehicle */}
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-[#925a75] block mb-1">Vehicle</span>
                        <div className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border ${
                          selectedBooking.vehicleId
                            ? "bg-[#fff1f6] border-pink-200 shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_4px_8px_rgba(184,0,73,.12)]"
                            : "bg-[#fff1f6] border-pink-100 shadow-[inset_0_3px_7px_rgba(130,43,83,.12)]"
                        }`}>
                          <IconTruck className="w-4 h-4 text-[#925a75] shrink-0" />
                          <span className="text-[11px] font-semibold text-[#30202a] truncate">
                            {selectedBooking.vehiclePlate || "Unassigned"}
                          </span>
                        </div>
                        {selectedBooking.vehicleId && <p className="mt-1 truncate pl-1 text-[10px] text-slate-500">{String(vehicles.find((vehicle) => vehicle.id === selectedBooking.vehicleId)?.type || "Vehicle type not recorded")}</p>}
                      </div>

                      {/* Total Weight */}
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-[#925a75] block mb-1">Total Weight</span>
                        <span className="text-[11px] font-bold text-[#30202a] px-3 py-2 bg-[#fff1f6] border border-pink-100 rounded-xl shadow-[inset_0_3px_7px_rgba(130,43,83,.12)] block">
                          {selectedBookingWeightKg.toFixed(1)} kg
                        </span>
                      </div>

                      {/* Parcel Count */}
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-[#925a75] block mb-1">{selectedIsSupply ? "Planned units" : "Linked parcels"}</span>
                        <div className="flex items-center gap-2.5 px-3 py-2 bg-[#fffafd] border border-pink-100 rounded-xl shadow-[inset_0_2px_3px_rgba(255,255,255,.98),0_4px_8px_rgba(184,0,73,.12)]">
                          <IconPackage className="w-4 h-4 text-[#925a75] shrink-0" />
                          <span className="text-[11px] font-bold text-[#30202a]">
                            {selectedIsSupply ? `${selectedBooking.quantity ?? selectedRouteDetails.supply_units ?? "Not recorded"} units` : `${selectedParcelReferenceCount} parcels`}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Vehicle Capacity Meter */}
                    {selectedBooking.vehicleId && (
                      <div className="pt-2 border-t border-slate-200">
                        {(() => {
                          const veh = vehicles.find((v) => v.id === selectedBooking.vehicleId);
                          const cap = Number(veh?.capacityKg);
                          if (!veh || !Number.isFinite(cap) || cap <= 0) return <p className="border-t border-slate-200 pt-3 text-xs text-slate-500">Vehicle capacity is unavailable, so payload utilization cannot be calculated.</p>;
                          const ratio = Math.min(Math.round((selectedBookingWeightKg / cap) * 100), 100);
                          const isOver = selectedBookingWeightKg > cap;

                          return (
                            <div>
                              <div className="flex justify-between text-xs font-bold mb-2">
                                <span className="text-slate-600">Payload vs Vehicle Capacity</span>
                                <span className={isOver ? "text-rose-600 font-black" : "text-slate-800"}>
                                  {selectedBookingWeightKg} / {cap} kg ({ratio}%)
                                </span>
                              </div>
                              <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full transition-all duration-300 ${
                                    isOver ? "bg-rose-600" : ratio > 85 ? "bg-amber-500" : "bg-emerald-500"
                                  }`}
                                  style={{ width: `${ratio}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  </div>

                  {/* Error Alert */}
                  {errorFor && errorFor.id === selectedBooking.id && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold flex items-start gap-2">
                      <IconAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{errorFor.message}</span>
                    </div>
                  )}

                  {/* Vehicle Capacity Meter */}
                  {selectedBooking.vehicleId && (
                    <div className="hidden bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2">
                      {(() => {
                        const veh = vehicles.find((v) => v.id === selectedBooking.vehicleId);
                        const cap = veh?.capacityKg || 1;
                        const ratio = Math.min(Math.round((selectedBookingWeightKg / cap) * 100), 100);
                        const isOver = selectedBookingWeightKg > cap;

                        return (
                          <div>
                            <div className="flex justify-between text-xs font-bold mb-1.5">
                              <span className="text-slate-600">Payload vs Vehicle Capacity</span>
                              <span className={isOver ? "text-rose-600 font-black" : "text-slate-800"}>
                                  {selectedBookingWeightKg} / {cap} kg ({ratio}%)
                              </span>
                            </div>
                            <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${
                                  isOver ? "bg-rose-600" : ratio > 85 ? "bg-amber-500" : "bg-emerald-500"
                                }`}
                                style={{ width: `${ratio}%` }}
                              />
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* SECTION 1: DROP ASSIGNMENT TARGETS SECTION */}
                  <div className="hidden bg-slate-50/70 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <IconSend className="w-3.5 h-3.5 text-rose-500" />
                        Assignment Drop Zone
                      </h3>
                      <span className="text-[10px] text-slate-400 font-medium">Drop Cards Here</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Driver Drop Target */}
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDriverOver(true);
                        }}
                        onDragLeave={() => setIsDriverOver(false)}
                        onDrop={() => {
                          setIsDriverOver(false);
                          if (draggedAssignment?.type === "driver") {
                            handleAssignDriver(selectedBooking.id, draggedAssignment.id);
                            setDraggedAssignment(null);
                          }
                        }}
                        className={`p-3 rounded-xl border-2 border-dashed transition-all duration-200 min-h-[90px] flex flex-col justify-center ${
                          isDriverOver
                            ? "border-rose-500 bg-rose-50/80 scale-[1.02]"
                            : selectedBooking.driverId
                            ? "border-emerald-300 bg-emerald-50/40"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {selectedBooking.driverId ? (
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center font-bold text-emerald-800 text-xs shrink-0">
                                {selectedBooking.driverName?.slice(0, 2).toUpperCase() || "DR"}
                              </div>
                              <div className="truncate">
                                <h4 className="text-xs font-bold text-slate-900 truncate">{selectedBooking.driverName}</h4>
                                <span className="text-[10px] text-emerald-600 font-semibold block">Driver Assigned</span>
                              </div>
                            </div>
                            <button
                              onClick={() => handleAssignDriver(selectedBooking.id, "")}
                              className="text-[10px] text-rose-600 hover:text-rose-700 font-bold px-2 py-1 rounded hover:bg-rose-50 transition"
                            >
                              Clear
                            </button>
                          </div>
                        ) : (
                          <div className="text-center text-xs text-slate-400 font-medium space-y-1">
                            <IconUser className="w-4 h-4 mx-auto text-slate-300" />
                            <span>Drop Driver Card</span>
                          </div>
                        )}
                      </div>

                      {/* Vehicle Drop Target */}
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsVehicleOver(true);
                        }}
                        onDragLeave={() => setIsVehicleOver(false)}
                        onDrop={() => {
                          setIsVehicleOver(false);
                          if (draggedAssignment?.type === "vehicle") {
                            handleAssignVehicle(selectedBooking.id, draggedAssignment.id);
                            setDraggedAssignment(null);
                          }
                        }}
                        className={`p-3 rounded-xl border-2 border-dashed transition-all duration-200 min-h-[90px] flex flex-col justify-center ${
                          isVehicleOver
                            ? "border-rose-500 bg-rose-50/80 scale-[1.02]"
                            : selectedBooking.vehicleId
                            ? "border-emerald-300 bg-emerald-50/40"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {selectedBooking.vehicleId ? (
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center font-bold text-emerald-800 text-xs shrink-0">
                                <IconTruck className="w-4 h-4 text-emerald-700" />
                              </div>
                              <div className="truncate">
                                <h4 className="text-xs font-bold text-slate-900 truncate">{selectedBooking.vehiclePlate}</h4>
                                <span className="text-[10px] text-emerald-600 font-semibold block">Fleet Unit Assigned</span>
                              </div>
                            </div>
                            <button
                              onClick={() => handleAssignVehicle(selectedBooking.id, "")}
                              className="text-[10px] text-rose-600 hover:text-rose-700 font-bold px-2 py-1 rounded hover:bg-rose-50 transition"
                            >
                              Clear
                            </button>
                          </div>
                        ) : (
                          <div className="text-center text-xs text-slate-400 font-medium space-y-1">
                            <IconTruck className="w-4 h-4 mx-auto text-slate-300" />
                            <span>Drop Vehicle Card</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>


                  {/* SECTION 4: PARCELS MANIFEST INSPECTOR */}
                  {displayParcels.length > 0 && <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <IconPackage className="w-3.5 h-3.5 text-rose-500" />
                      Payload Manifest ({displayParcels.length})
                    </h3>

                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                      {displayParcels.map((parcel) => (
                        <div key={parcel.id} className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1 text-xs">
                          <div className="flex items-center justify-between font-mono font-bold text-slate-700">
                            <span>{parcel.trackingNumber}</span>
                            <span className="text-slate-500">{parcel.weightKg} kg</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500"><span className="font-semibold">{parcel.parcelType}</span><span className="rounded-full bg-rose-50 px-2 py-0.5 font-bold text-rose-700">{String(parcel.status).replace(/_/g, " ")}</span>{parcel.courier && <span>{parcel.courier}</span>}</div>
                          <div className="text-slate-600 font-medium">
                            <span className="text-slate-400">To: </span>
                            {parcel.recipientName} ({parcel.destinationAddress})
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>}

                  <section className="space-y-2 border-t border-[#d9c2bc] pt-3">
                    <div className="flex items-center justify-between"><h3 className="text-[10px] font-black uppercase tracking-wider text-[#925a75]">Assignment history</h3><span className="rounded-full bg-[#faeaf1] px-2 py-1 text-[9px] font-semibold text-[#925a75] shadow-[inset_0_2px_4px_rgba(130,43,83,.12)]">{assignmentHistory.length} records</span></div>
                    {assignmentHistoryError ? <p className="rounded-xl border border-pink-200 bg-[#fde5ee] px-2.5 py-2 text-[10px] text-[#9d174d] shadow-[0_3px_6px_rgba(184,0,73,.12)]">{assignmentHistoryError}</p> : assignmentHistory.length ? <ol className="space-y-2">{assignmentHistory.map((entry) => {
                      const prior = [entry.previous_driver_name, entry.previous_vehicle_plate].filter(Boolean).join(" · ") || "No prior assignment";
                      const current = [entry.driver_name, entry.vehicle_plate].filter(Boolean).join(" · ") || "Resources cleared";
                      return <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-pink-100 bg-[#fffafd] px-2.5 py-2 text-[10px] shadow-[inset_0_2px_3px_rgba(255,255,255,.98),inset_0_-2px_4px_rgba(184,0,73,.045),0_4px_8px_rgba(184,0,73,.11)]"><div className="min-w-0"><span className="font-bold capitalize text-[#30202a]">{String(entry.action).replace(/_/g, " ")}</span><p className="mt-0.5 text-[#644353]">{prior} <span className="px-1 text-rose-500">→</span> {current}</p>{entry.actor_name && <p className="mt-0.5 text-[9px] text-[#925a75]">Updated by {entry.actor_name}</p>}{entry.reason && <p className="mt-0.5 text-[#644353]">{entry.reason}</p>}</div><time className="shrink-0 text-[9px] text-[#925a75]">{formatRouteDate(entry.created_at)}</time></li>;
                    })}</ol> : <p className="rounded-xl bg-[#fff1f6] px-2.5 py-2 text-[10px] text-[#925a75] shadow-[inset_0_3px_7px_rgba(130,43,83,.12)]">No assignment changes recorded yet.</p>}
                  </section>

                </>
                ) : (
                  <div className="py-12 text-center text-slate-400 text-xs italic">
                    Select a booking from the list to manage assignments and review payload.
                  </div>
                )}
                  </div>
                </div>
              </aside>
            </div>
          )}
        </div>
        </div>
        </div>

        {isAssignmentModalOpen && selectedBooking && (() => {
          const selectedDriver = drivers.find((driver) => driver.id === pendingDriverId);
          const selectedVehicle = vehicles.find((vehicle) => vehicle.id === pendingVehicleId);
          const bookingParcels = parcels.filter((parcel) => parcel.bookingId === selectedBooking.id);
          const weightKg = bookingParcelWeight(selectedBooking, bookingParcels);
          const bookingCourier = selectedBooking.courier || bookingParcels.find((parcel) => parcel.courier)?.courier || "";
          const driverOptions = assignmentDriverIds.map((id) => drivers.find((driver) => driver.id === id)).filter((driver): driver is (typeof drivers)[number] => Boolean(driver));
          const vehicleOptions = assignmentVehicleIds.map((id) => vehicles.find((vehicle) => vehicle.id === id)).filter((vehicle): vehicle is (typeof vehicles)[number] => Boolean(vehicle));
          const driverTerm = assignmentDriverSearch.trim().toLowerCase();
          const searchableDrivers = driverOptions.filter((driver) => {
            if (!driverTerm) return true;
            const record = resourceDrivers.find((item) => item.id === driver.id);
            return [driver.id, driver.name, resourceValue(record || { id: driver.id }, "phone", "phone_number", "email", "license_number", "license_expiration")].filter(Boolean).join(" ").toLowerCase().includes(driverTerm);
          });
          const vehicleTerm = assignmentVehicleSearch.trim().toLowerCase();
          const searchableVehicles = vehicleOptions.filter((vehicle) => {
            const record = resourceVehicles.find((item) => item.id === vehicle.id);
            return !vehicleTerm || [vehicle.id, vehicle.plate, vehicle.plateNumber, vehicle.type, vehicle.model, vehicle.courier, record && resourceValue(record, "make", "brand", "manufacturer", "vehicle_type", "vehicle_model", "status")].filter(Boolean).join(" ").toLowerCase().includes(vehicleTerm);
          });
          const planDetails = routePlanDetails(selectedBooking);
          const routePlan = selectedBooking.routePlan;
          const routeDistance = routePlan?.optimizedDistanceKm ?? routePlan?.optimized_distance_km ?? routePlan?.distanceKm ?? routePlan?.distance_km;
          const routeDuration = routePlan?.optimizedDurationMinutes ?? routePlan?.optimized_duration_min ?? routePlan?.durationMinutes ?? routePlan?.estimated_duration_min ?? planDetails.schedule?.duration_minutes;
          const parcelReferenceCount = Math.max(selectedBooking.parcelIds?.length || 0, bookingParcels.length);
          const isSupplyBooking = bookingPurposeLabel(selectedBooking) === "Company Supply";
          const compatibleVehicleOptions = selectedDriver
            ? vehicleOptions.filter((vehicle) => sameCourierPair(selectedDriver, vehicle, bookingCourier, selectedBooking.courierId))
            : vehicleOptions;
          const pairIsCompatible = sameCourierPair(selectedDriver, selectedVehicle, bookingCourier, selectedBooking.courierId);
          const vehicleCanCarryLoad = Boolean(selectedVehicle && (!weightKg || selectedVehicle.capacityKg >= weightKg));
          const steps = ["driver", "vehicle", "review"] as const;
          const stepLabels = ["Driver Selection", "Vehicle Selection", "Review & Confirmation"] as const;
          const stepIndex = steps.indexOf(assignmentStep);
          const assignedBooking = selectedDriver && selectedVehicle ? {
            ...selectedBooking,
            driverId: selectedDriver.id,
            driverName: selectedDriver.name,
            vehicleId: selectedVehicle.id,
            vehiclePlate: selectedVehicle.plateNumber || selectedVehicle.plate,
          } : selectedBooking;

          return (
            <div
              className="fixed inset-0 z-[1450] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-[2px] sm:p-6"
              onMouseDown={(event) => { if (event.target === event.currentTarget) setIsAssignmentModalOpen(false); }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="assignment-wizard-title"
                className="ftm-modal-solid flex max-h-[min(84vh,680px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 !bg-white shadow-[0_24px_80px_-24px_rgba(15,23,42,0.5)]"
              >
                <header className="flex items-start justify-between gap-4 border-b border-rose-100 bg-white px-5 py-4 sm:px-7 sm:py-5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-rose-600">
                      <span className="flex h-7 w-7 items-center justify-center rounded-xl border border-rose-100 bg-white text-rose-600 shadow-[inset_1px_1px_2px_rgba(255,255,255,0.9),2px_3px_8px_rgba(190,24,93,0.08)]"><Route className="h-4 w-4" /></span>
                      Resource assignment
                    </div>
                    <h2 id="assignment-wizard-title" className="mt-2 truncate text-lg font-bold tracking-tight text-slate-950 sm:text-xl">
                      Assign Driver &amp; Vehicle
                    </h2>
                    <p className="mt-1 max-w-2xl truncate text-[11px] text-slate-600"><span className="font-mono font-semibold text-rose-700">{selectedBooking.id}</span><span className="px-1.5 text-slate-300">·</span>{routePlanName(selectedBooking)}<span className="px-1.5 text-slate-300">·</span>{selectedBooking.pickupLocation || "Pickup not recorded"} <span className="text-rose-500">→</span> {selectedBooking.dropoffLocation || "Destination not recorded"}</p>
                  </div>
                  <button type="button" onClick={() => setIsAssignmentModalOpen(false)} aria-label="Close assignment wizard" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-100 bg-white text-slate-500 shadow-[2px_3px_8px_rgba(15,23,42,0.07)] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"><X className="h-4 w-4" /></button>
                </header>

                <div className="border-b border-rose-100 bg-rose-50/35 px-5 py-3 sm:px-7">
                  <ol className="grid grid-cols-3 gap-3" aria-label="Assignment steps">
                    {steps.map((step, index) => (
                      <li key={step} className={`min-w-0 ${index <= stepIndex ? "text-rose-700" : "text-slate-400"}`}>
                        <button type="button" disabled={index > stepIndex} onClick={() => setAssignmentStep(step)} aria-current={index === stepIndex ? "step" : undefined} className="mb-2 flex w-full items-center gap-2 text-left text-[10px] font-semibold disabled:cursor-default sm:text-[11px]">
                          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[9px] shadow-[1px_2px_5px_rgba(15,23,42,0.06)] ${index < stepIndex ? "border-rose-500 bg-rose-500 text-white" : index === stepIndex ? "border-rose-200 bg-white text-rose-700 ring-2 ring-rose-100" : "border-slate-200 bg-slate-50"}`}>
                            {index < stepIndex ? <IconCheck className="h-3 w-3" /> : index + 1}
                          </span>
                          <span className="truncate">{stepLabels[index]}</span>
                        </button>
                        <span className="block h-1 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full transition-all ${index <= stepIndex ? "bg-rose-500" : "bg-transparent"}`} style={{ width: index < stepIndex ? "100%" : index === stepIndex ? "55%" : "0%" }} /></span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto bg-[#fffefe] px-5 py-4 sm:px-7 sm:py-5">
                  <section aria-label="Booking summary" className="mb-4 rounded-2xl border border-rose-100 bg-white p-3 shadow-[inset_1px_1px_2px_rgba(255,255,255,0.95),0_4px_14px_rgba(190,24,93,0.06)] sm:p-4">
                    <div className="mb-2 flex items-center justify-between gap-2"><div className="min-w-0"><p className="truncate text-xs font-bold text-slate-900">{routePlanName(selectedBooking)}</p><p className="truncate font-mono text-[9px] text-slate-500">Route Plan {selectedBooking.routePlanId || "reference unavailable"}</p></div><span className="shrink-0 rounded-full border border-rose-100 bg-rose-50 px-2 py-1 text-[9px] font-bold text-rose-700">{bookingPurposeLabel(selectedBooking)}</span></div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      {[
                        [isSupplyBooking ? "Planned units" : "Parcel references", isSupplyBooking ? `${selectedBooking.quantity ?? planDetails.supply_units ?? "Not recorded"} units` : `${parcelReferenceCount} parcels`],
                        ["Cargo weight", `${weightKg.toFixed(1)} kg`],
                        ["Courier", bookingCourier || "Not recorded"],
                        ["Route distance", routeDistance == null ? "Not recorded" : `${Number(routeDistance).toFixed(1)} km`],
                        ["Est. travel", routeDuration == null ? "Not recorded" : `${Math.round(Number(routeDuration))} min`],
                        ["Schedule · priority", `${selectedPickupSchedule} · ${selectedBooking.priority || planDetails.priority || "Not recorded"}`],
                      ].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-100 bg-[#fffafd] px-2.5 py-2 shadow-[1px_2px_5px_rgba(15,23,42,0.04)]"><p className="truncate text-[8px] font-bold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-0.5 break-words text-[10px] font-semibold leading-4 text-slate-800">{value}</p></div>)}
                    </div>
                    <p className="mt-2 truncate text-[10px] text-slate-600" title={getBookingRouteLabel(selectedBooking, parcels)}>{selectedBooking.pickupLocation || "Pickup not recorded"} <span className="px-1 text-rose-500">→</span> {selectedBooking.dropoffLocation || "Destination not recorded"}</p>
                  </section>

                  {assignmentStep === "driver" && (
                    <section aria-labelledby="choose-driver-title" className="animate-in fade-in slide-in-from-right-2 duration-200">
                      <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h3 id="choose-driver-title" className="text-sm font-bold text-slate-900">Select an eligible driver</h3><p className="mt-1 text-[11px] text-slate-500">Unavailable drivers and schedule conflicts are excluded.</p></div><span className="shrink-0 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">{driverOptions.length} eligible</span></div>
                      <label className="mb-2 flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-[inset_1px_1px_3px_rgba(15,23,42,0.04)] focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100"><Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><input value={assignmentDriverSearch} onChange={(event) => setAssignmentDriverSearch(event.target.value)} placeholder="Search driver, ID, phone, or license" className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400" aria-label="Search eligible drivers" /></label>
                      <div className="max-h-[34vh] overflow-auto rounded-xl border border-rose-100 bg-white p-1.5 shadow-[inset_1px_2px_5px_rgba(15,23,42,0.035)]">
                        {searchableDrivers.length ? searchableDrivers.map((driver) => {
                          const isSelected = pendingDriverId === driver.id;
                          const record = resourceDrivers.find((item) => item.id === driver.id) || { id: driver.id };
                          const phone = resourceValue(record, "phone", "phone_number");
                          const licenseNumber = resourceValue(record, "license_number", "licenseNumber", "driver_license_number");
                          const licenseExpiry = resourceValue(record, "license_expiration", "license_expiry", "licenseExpiry");
                          const expiryDate = licenseExpiry ? new Date(String(licenseExpiry)) : null;
                          const licenseExpired = Boolean(expiryDate && Number.isFinite(expiryDate.getTime()) && expiryDate.getTime() < Date.now());
                          const performance = resourceValue(record, "performance_score", "performance_rating");
                          const safety = resourceValue(record, "safety_score", "safety_rating");
                          const workloadIds = new Set([
                            ...resourceTrips.filter((trip) => String(trip.driver_id || trip.driverId || "") === driver.id && isActiveTripStatus(trip.status) && String(trip.booking_id || "") !== selectedBooking.id).map((trip) => String(trip.booking_id || trip.driver_id || trip.driverId)),
                            ...bookings.filter((booking) => booking.id !== selectedBooking.id && booking.driverId === driver.id && !["CANCELLED", "COMPLETED"].includes(String(booking.status).toUpperCase())).map((booking) => booking.id),
                          ]);
                          return <button key={driver.id} type="button" onClick={() => { const nextVehicles = vehicleOptions.filter((vehicle) => sameCourierPair(driver, vehicle, bookingCourier, selectedBooking.courierId)); setPendingDriverId(driver.id); if (!nextVehicles.some((vehicle) => vehicle.id === pendingVehicleId)) setPendingVehicleId(nextVehicles[0]?.id || ""); setAssignmentSaved(false); setErrorFor(null); }} aria-pressed={isSelected} className={`grid w-full grid-cols-1 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 sm:grid-cols-[minmax(0,1.25fr)_minmax(95px,.8fr)_minmax(100px,.85fr)_auto] sm:gap-3 sm:px-3 ${isSelected ? "border-rose-300 bg-rose-50/65 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.12),0_2px_8px_rgba(190,24,93,0.09)]" : "border-transparent bg-white hover:border-rose-100 hover:bg-rose-50/30 hover:shadow-[0_2px_7px_rgba(15,23,42,0.05)]"}`}>
                            <span className="flex min-w-0 items-center gap-2"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${isSelected ? "border-rose-100 bg-white text-rose-700 shadow-sm" : "border-slate-100 bg-slate-50 text-slate-500"}`}><UserRound className="h-4 w-4" /></span><span className="min-w-0"><span className="block truncate text-xs font-bold text-slate-900">{driver.name}</span><span className="block truncate font-mono text-[9px] text-slate-500">ID {driver.id}</span><span className="block truncate text-[9px] text-slate-500">{phone ? String(phone) : "Phone not recorded"}</span></span></span>
                            <span className="min-w-0"><span className="block text-[8px] font-bold uppercase tracking-wide text-slate-400">License</span><span className={`mt-0.5 block truncate text-[9px] font-semibold ${licenseExpired ? "text-rose-700" : "text-slate-700"}`}>{licenseNumber ? String(licenseNumber) : "Not recorded"}</span><span className={`block truncate text-[9px] ${licenseExpired ? "font-semibold text-rose-700" : "text-slate-500"}`}>{licenseExpiry ? `${licenseExpired ? "Expired" : "Expires"} ${formatRouteDate(String(licenseExpiry))}` : "Expiry not recorded"}</span></span>
                            <span className="min-w-0"><span className="block text-[8px] font-bold uppercase tracking-wide text-slate-400">Workload · score</span><span className="mt-0.5 block truncate text-[9px] font-medium text-slate-700">{workloadIds.size} active assignment(s)</span><span className="block truncate text-[9px] text-slate-500">{performance != null ? `Performance ${performance}` : "Performance n/a"}{safety != null ? ` · Safety ${safety}` : " · Safety n/a"}</span></span>
                            <span className="flex flex-col items-end gap-1"><span className="whitespace-nowrap rounded-full border border-emerald-100 bg-emerald-50 px-2 py-0.5 text-[8px] font-bold text-emerald-700">{driver.id === selectedBooking.driverId ? "Current" : "Eligible"}</span>{isSelected && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white shadow-sm"><IconCheck className="h-3 w-3" /></span>}</span>
                          </button>;
                        }) : <p className="px-3 py-8 text-center text-xs text-slate-500">{driverOptions.length ? "No driver matches that search." : "No eligible driver was found. Refresh the fleet directory and try again."}</p>}
                      </div>
                    </section>
                  )}

                  {assignmentStep === "vehicle" && (
                    <section aria-labelledby="choose-vehicle-title" className="animate-in fade-in slide-in-from-right-2 duration-200">
                      <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h3 id="choose-vehicle-title" className="text-sm font-bold text-slate-900">Select a compatible vehicle</h3><p className="mt-1 text-[11px] text-slate-500">Eligible options match the selected driver and booking courier.</p></div><span className="shrink-0 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">{compatibleVehicleOptions.length} eligible</span></div>
                      <label className="mb-2 flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-[inset_1px_1px_3px_rgba(15,23,42,0.04)] focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100"><Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><input value={assignmentVehicleSearch} onChange={(event) => setAssignmentVehicleSearch(event.target.value)} placeholder="Search plate, vehicle type, model, or ID" className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400" aria-label="Search eligible vehicles" /></label>
                      <div className="max-h-[34vh] space-y-1.5 overflow-auto rounded-xl border border-rose-100 bg-white p-1.5 shadow-[inset_1px_2px_5px_rgba(15,23,42,0.035)]">
                        {searchableVehicles.length ? searchableVehicles.map((vehicle) => {
                          const isSelected = pendingVehicleId === vehicle.id;
                          const capacity = Number(vehicle.capacityKg);
                          const capacityKnown = Number.isFinite(capacity) && capacity > 0;
                          const canCarry = weightKg <= 0 || (capacityKnown && capacity >= weightKg);
                          const capacityPercent = capacityKnown && weightKg > 0 ? Math.min(Math.round(weightKg / capacity * 100), 100) : 0;
                          const record = resourceVehicles.find((item) => item.id === vehicle.id) || { id: vehicle.id };
                          const make = resourceValue(record, "make", "brand", "manufacturer");
                          const model = resourceValue(record, "model", "vehicle_model");
                          const type = resourceValue(record, "vehicle_type", "type", "vehicleType") || vehicle.type;
                          const condition = resourceValue(record, "condition", "vehicle_condition", "maintenance_status", "maintenanceStatus");
                          const availability = resourceValue(record, "status", "availability", "assignment_status") || vehicle.status;
                          return <button key={vehicle.id} type="button" disabled={!canCarry} onClick={() => { setPendingVehicleId(vehicle.id); setAssignmentSaved(false); setErrorFor(null); }} aria-pressed={isSelected} className={`grid w-full grid-cols-1 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-55 sm:grid-cols-[minmax(0,1.2fr)_minmax(90px,.8fr)_minmax(115px,1fr)_minmax(120px,1fr)_auto] sm:gap-3 sm:px-3 ${isSelected ? "border-rose-300 bg-rose-50/65 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.12),0_2px_8px_rgba(190,24,93,0.09)]" : "border-transparent bg-white hover:border-rose-100 hover:bg-rose-50/30 hover:shadow-[0_2px_7px_rgba(15,23,42,0.05)]"}`}>
                            <span className="flex min-w-0 items-center gap-2"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${isSelected ? "border-rose-100 bg-white text-rose-700 shadow-sm" : "border-slate-100 bg-slate-50 text-slate-500"}`}><Truck className="h-4 w-4" /></span><span className="min-w-0"><span className="block truncate text-xs font-bold text-slate-900">{vehicle.plateNumber || vehicle.plate || "Plate not recorded"}</span><span className="block truncate font-mono text-[9px] text-slate-500">ID {vehicle.id}</span><span className="block truncate text-[9px] text-slate-500">{[make, model].filter(Boolean).join(" ") || "Make / model not recorded"}</span></span></span>
                            <span className="min-w-0"><span className="block text-[8px] font-bold uppercase tracking-wide text-slate-400">Vehicle type</span><span className="mt-0.5 block truncate text-[9px] font-semibold text-slate-700">{type ? String(type) : "Not recorded"}</span></span>
                            <span className="min-w-0"><span className="block text-[8px] font-bold uppercase tracking-wide text-slate-400">Condition · status</span><span className="mt-0.5 block truncate text-[9px] font-medium text-slate-700">{condition ? String(condition) : "Condition not recorded"}</span><span className="block truncate text-[9px] text-slate-500">{String(availability)}</span></span>
                            <span className="min-w-0"><span className="flex items-center justify-between gap-1 text-[8px] font-bold uppercase tracking-wide text-slate-400"><span>Load · capacity</span>{capacityKnown && <span>{capacityPercent}%</span>}</span><span className="mt-0.5 block truncate text-[9px] font-semibold text-slate-700">{weightKg.toFixed(1)} kg · {capacityKnown ? `${capacity.toLocaleString()} kg` : "Capacity not recorded"}</span>{capacityKnown && <span className="mt-1 block h-1 overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${canCarry ? "bg-emerald-500" : "bg-rose-500"}`} style={{ width: `${capacityPercent}%` }} /></span>}{!canCarry && <span className="mt-0.5 block text-[9px] font-semibold text-rose-700">Insufficient capacity</span>}</span>
                            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white text-transparent shadow-sm">{isSelected && <IconCheck className="h-3 w-3 text-rose-600" />}</span>
                          </button>;
                        }) : <p className="px-3 py-8 text-center text-xs text-slate-500">{vehicleOptions.length ? "No vehicle matches that search." : "No available vehicle matches this driver and has enough payload capacity."}</p>}
                      </div>
                    </section>
                  )}

                  {assignmentStep === "review" && (
                    <section aria-labelledby="review-assignment-title" className="animate-in fade-in slide-in-from-right-2 duration-200">
                      <div className="mb-3"><h3 id="review-assignment-title" className="text-sm font-bold text-slate-900">Review &amp; confirm</h3><p className="mt-1 text-[11px] text-slate-500">Confirm the saved Route Plan and resource pairing. Availability is checked again when you confirm.</p></div>
                      <div className="mb-3 grid gap-2 rounded-2xl border border-rose-100 bg-white p-3 shadow-[inset_1px_1px_2px_rgba(255,255,255,0.95),0_4px_14px_rgba(190,24,93,0.05)] sm:grid-cols-2 lg:grid-cols-3">
                        {[
                          ["Booking reference", selectedBooking.id],
                          ["Route Plan", `${routePlanName(selectedBooking)} · ${selectedBooking.routePlanId || "Reference unavailable"}`],
                          ["Pickup → destination", `${selectedBooking.pickupLocation || "Pickup not recorded"} → ${selectedBooking.dropoffLocation || "Destination not recorded"}`],
                          ["Schedule", `${selectedPickupSchedule} · arrival ${selectedDeliveryDue}`],
                          ["Cargo", `${isSupplyBooking ? `${selectedBooking.quantity ?? planDetails.supply_units ?? "Not recorded"} units` : `${parcelReferenceCount} linked parcels`} · ${weightKg.toFixed(1)} kg`],
                          ["Route / priority", `${routeTypeLabel(selectedBooking)} · ${selectedBooking.priority || planDetails.priority || "Not recorded"}`],
                        ].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-100 bg-[#fffafd] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-0.5 break-words text-[10px] font-semibold leading-4 text-slate-800">{value}</p></div>)}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="rounded-xl border border-rose-100 bg-white p-3 shadow-[0_3px_10px_rgba(190,24,93,0.05)]"><p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">Selected driver</p><div className="mt-1.5 flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-700"><UserRound className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-xs font-bold text-slate-900">{selectedDriver?.name || "Select a driver"}</p><p className="truncate text-[9px] text-slate-500">ID {selectedDriver?.id || "Not selected"} · {selectedDriver?.courier || bookingCourier || "Courier not recorded"}</p></div></div></div>
                        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-[0_3px_10px_rgba(15,23,42,0.05)]"><p className="text-[8px] font-bold uppercase tracking-wider text-slate-400">Selected vehicle</p><div className="mt-1.5 flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-50 text-slate-700"><Truck className="h-4 w-4" /></span><div className="min-w-0"><p className="truncate text-xs font-bold text-slate-900">{selectedVehicle?.plateNumber || selectedVehicle?.plate || "Select a vehicle"}</p><p className="truncate text-[9px] text-slate-500">{selectedVehicle ? `${selectedVehicle.type || selectedVehicle.model || "Vehicle type not recorded"} · ${Number(selectedVehicle.capacityKg) > 0 ? `${Number(selectedVehicle.capacityKg).toLocaleString()} kg capacity` : "Capacity not recorded"}` : "Vehicle details unavailable"}</p></div></div></div>
                      </div>
                      <div className={`mt-2 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[11px] shadow-[inset_1px_1px_2px_rgba(255,255,255,0.7)] ${pairIsCompatible && vehicleCanCarryLoad ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                        {pairIsCompatible && vehicleCanCarryLoad ? <IconCheckCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <IconAlert className="mt-0.5 h-4 w-4 shrink-0" />}
                        <span>{!pairIsCompatible ? "The selected driver and vehicle do not match the booking courier." : !vehicleCanCarryLoad ? `The selected vehicle cannot carry the ${weightKg.toFixed(1)} kg load.` : assignmentSaved ? "Assignment confirmed and saved. You can now assign this booking for pickup." : `Resource pairing is eligible. The ${weightKg.toFixed(1)} kg load is within the vehicle's recorded capacity.`}</span>
                      </div>
                    </section>
                  )}

                  {errorFor?.id === selectedBooking.id && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800">{errorFor.message}</p>}
                </div>

                <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-rose-100 bg-white px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                  <button type="button" onClick={() => setIsAssignmentModalOpen(false)} className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 shadow-[1px_2px_6px_rgba(15,23,42,0.05)] transition hover:border-rose-200 hover:bg-rose-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Cancel</button>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    {assignmentStep === "vehicle" && <button type="button" onClick={() => setAssignmentStep("driver")} className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-[1px_2px_6px_rgba(15,23,42,0.05)] transition hover:border-rose-200 hover:bg-rose-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Back</button>}
                    {assignmentStep === "review" && <button type="button" onClick={() => setAssignmentStep("vehicle")} className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-[1px_2px_6px_rgba(15,23,42,0.05)] transition hover:border-rose-200 hover:bg-rose-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Back</button>}
                    {assignmentStep === "driver" && <button type="button" disabled={!pendingDriverId} onClick={() => setAssignmentStep("vehicle")} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-rose-700 bg-rose-600 px-5 text-xs font-bold text-white shadow-[0_4px_10px_rgba(190,24,93,0.2)] transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none">Continue to vehicle <ChevronDown className="h-4 w-4 -rotate-90" /></button>}
                    {assignmentStep === "vehicle" && <button type="button" disabled={!pendingVehicleId || !vehicleCanCarryLoad} onClick={() => setAssignmentStep("review")} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-rose-700 bg-rose-600 px-5 text-xs font-bold text-white shadow-[0_4px_10px_rgba(190,24,93,0.2)] transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none">Review assignment <ChevronDown className="h-4 w-4 -rotate-90" /></button>}
                    {assignmentStep === "review" && !assignmentSaved && <button type="button" disabled={!selectedDriver || !selectedVehicle || !pairIsCompatible || !vehicleCanCarryLoad || assignmentSaving} onClick={() => void handleSaveAssignment(selectedBooking)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-rose-700 bg-rose-600 px-5 text-xs font-bold text-white shadow-[0_4px_10px_rgba(190,24,93,0.2)] transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none">{assignmentSaving ? <><RefreshCw className="h-4 w-4 animate-spin" /> Confirming assignment</> : "Confirm assignment"}</button>}
                    {assignmentStep === "review" && assignmentSaved && <button type="button" disabled={dispatchingBookingId === selectedBooking.id} onClick={() => void handleConfirm(assignedBooking)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-rose-700 bg-rose-600 px-5 text-xs font-bold text-white shadow-[0_4px_10px_rgba(190,24,93,0.2)] transition hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-wait disabled:border-slate-300 disabled:bg-slate-300">{dispatchingBookingId === selectedBooking.id ? <><RefreshCw className="h-4 w-4 animate-spin" /> Assigning pickup</> : <><IconSend className="h-4 w-4" /> Assign for pickup</>}</button>}
                  </div>
                </footer>
              </section>
            </div>
          );
        })()}

        {selectedResource && (() => {
          const { category, resource } = selectedResource;
          const status = resourceStatus(resource, category, bookings, resourceTrips);
          const assignedVehicleId = String(resourceValue(resource, "vehicle_id", "vehicleId") || "");
          const assignedVehicle = resourceVehicles.find((vehicle) => vehicle.id === assignedVehicleId);
          const title = category === "vehicles"
            ? String(resourceValue(resource, "plate_number", "plate", "plateNumber") || resource.id)
            : String(resourceValue(resource, "full_name", "name") || resource.id);
          const details: Array<[string, string]> = category === "vehicles" ? [
            ["Vehicle ID", resource.id],
            ["Plate number", resourceDisplayValue(resourceValue(resource, "plate_number", "plate", "plateNumber"))],
            ["Model", resourceDisplayValue(resourceValue(resource, "model", "vehicle_model"))],
            ["Make", resourceDisplayValue(resourceValue(resource, "make", "manufacturer"))],
            ["Type", resourceDisplayValue(resourceValue(resource, "vehicle_type", "type", "vehicleType"))],
            ["Capacity", resourceValue(resource, "capacity_kg", "capacityKg", "capacity") == null ? "Not recorded" : `${resourceValue(resource, "capacity_kg", "capacityKg", "capacity")} kg`],
            ["Status", status],
            ["Availability", resourceDisplayValue(resourceValue(resource, "availability", "assignment_status"))],
            ["Courier", resourceDisplayValue(resourceValue(resource, "courier", "courier_name"))],
            ["Fuel efficiency", resourceValue(resource, "fuel_efficiency", "fuelEfficiencyKmPerL") == null ? "Not recorded" : `${resourceValue(resource, "fuel_efficiency", "fuelEfficiencyKmPerL")} km/L`],
            ["Mileage", resourceDisplayValue(resourceValue(resource, "mileage", "odometer"))],
            ["Last service", resourceDisplayValue(resourceValue(resource, "last_service", "lastService"))],
            ["Next service", resourceDisplayValue(resourceValue(resource, "next_service", "nextService"))],
          ] : [
            ["Driver ID", resource.id],
            ["Name", resourceDisplayValue(resourceValue(resource, "full_name", "name"))],
            ["Email", resourceDisplayValue(resourceValue(resource, "email"))],
            ["Phone", resourceDisplayValue(resourceValue(resource, "phone", "phone_number"))],
            ["License number", resourceDisplayValue(resourceValue(resource, "license_number", "licenseNumber", "driver_license_number"))],
            ["License expiry", resourceDisplayValue(resourceValue(resource, "license_expiration", "license_expiry", "licenseExpiry"))],
            ["Availability", status],
            ["Courier", resourceDisplayValue(resourceValue(resource, "courier", "courier_name"))],
            ["Assigned vehicle", assignedVehicle ? String(resourceValue(assignedVehicle, "plate_number", "plate", "plateNumber") || assignedVehicle.id) : assignedVehicleId || "Not assigned"],
            ["Joined", formatRouteDate(String(resourceValue(resource, "created_at", "createdAt") || ""))],
          ];
          return <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedResource(null); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="resource-detail-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-rose-100 bg-white p-5 shadow-2xl sm:p-6">
              <header className="mb-4 flex items-start justify-between gap-3 border-b border-slate-100 pb-4"><div className="flex min-w-0 items-center gap-3"><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${category === "vehicles" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>{category === "vehicles" ? <IconTruck className="h-5 w-5" /> : <IconUser className="h-5 w-5" />}</div><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-rose-600">{category === "vehicles" ? "Vehicle details" : "Driver details"}</p><h2 id="resource-detail-title" className="truncate text-lg font-bold text-slate-900">{title}</h2></div></div><button type="button" onClick={() => setSelectedResource(null)} aria-label="Close resource details" className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-500 hover:bg-slate-50">Ã—</button></header>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{details.map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-100 bg-rose-50/30 px-3 py-2.5"><p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-1 break-words text-xs font-semibold text-slate-800">{value}</p></div>)}</div>
            </section>
          </div>;
        })()}

        {/* Assignment Error Modal */}
        {loadingBookingId && (
          <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-slate-950/55 px-4 backdrop-blur-sm" role="status" aria-live="polite" aria-label="Generating assignment">
            <div className="w-full max-w-sm rounded-3xl border border-rose-100 bg-white p-8 text-center shadow-2xl">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                <TruckLoadingAnimation size="h-10 w-10" />
              </div>
              <h2 className="mt-5 text-lg font-black text-slate-900">Generating Assignment</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-500">
                Saving the driver and vehicle assignment for booking #{loadingBookingId}.
              </p>
              <div className="mx-auto mt-5 h-1.5 w-40 overflow-hidden rounded-full bg-rose-100">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-rose-600" />
              </div>
            </div>
          </div>
        )}

        {assignmentErrorModal.isOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
            onMouseDown={() => setAssignmentErrorModal({ isOpen: false, message: "" })}
          >
            <div
              className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6 space-y-4"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <div className="p-3 bg-rose-100 rounded-full">
                  <IconAlert className="w-6 h-6 text-rose-600" />
                </div>
                <h2 className="text-lg font-bold text-slate-900">Assignment Failed</h2>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed">{assignmentErrorModal.message}</p>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setAssignmentErrorModal({ isOpen: false, message: "" })}
                  className="flex-1 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      <GlobalFooter />
    </div>
  );
}
