"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import Link from "next/link";
import type { DashboardMode, DashboardNavigation, DashboardView } from "../../components/global/GlobalNavbar";
import GlobalNavbar from "../../components/global/GlobalNavbar";
import GlobalFooter from "../../components/global/GlobalFooter";
import { firstNameOf, useFtmProfile } from "../../components/global/useFtmProfile";
import { getAllowedNavPaths } from "../../lib/permissions";
import { fetchJson } from "../../lib/api";
import SpecializedLogistics from "./components/SpecializedLogistics";
import PerformanceMetrics from "./components/PerformanceMetrics";
import MissionLogs from "./components/MissionLogs";
import ResourceData from "./components/ResourceData";
import SensorHub from "./components/SensorHub";
import MapSection from "./components/MapSection";
import {
  getTripDisplayStatus,
  isTripActiveWorkflow,
  isTripCancelledWorkflow,
  isTripCompletedWorkflow,
  isTripReturnedWorkflow,
  isTripReturningWorkflow,
  type TripOutcomeSummary,
  type WorkflowReturnTask,
} from "../../lib/tripWorkflow";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  ComposedChart,
} from "recharts";

export type DashboardVehicle = {
  id?: string;
  vehicle_id?: string | null;
  plate_number?: string | null;
  plateNumber?: string | null;
  vehicleType?: string | null;
  vehicle_type?: string | null;
  status?: string | null;
  display_status?: string | null;
  is_active_trip?: boolean | null;
  has_active_returns?: boolean | null;
  active_return_tasks?: WorkflowReturnTask[] | null;
  outcome_summary?: TripOutcomeSummary | null;
  availability?: string | null;
  driver_id?: string | null;
  driver?: string | null;
  driverName?: string | null;
  capacityKg?: number | null;
  locationLat?: number | null;
  locationLng?: number | null;
  locationRecordedAt?: string | null;
  locationSource?: string | null;
  updated_at?: string | null;
  updatedAt?: string | null;
};

export type DashboardTrip = {
  id?: string;
  name?: string | null;
  route_name?: string | null;
  routeName?: string | null;
  status?: string | null;
  display_status?: string | null;
  is_active_trip?: boolean | null;
  has_active_returns?: boolean | null;
  active_return_tasks?: WorkflowReturnTask[] | null;
  outcome_summary?: TripOutcomeSummary | null;
  transport_purpose?: string | null;
  purpose?: string | null;
  bookings?: { transport_purpose?: string | null; purpose?: string | null; cargo_description?: string | null; parcel_ids?: unknown[] | null } | null;
  driverId?: string | null;
  driver_id?: string | null;
  driver?: string | null;
  driverName?: string | null;
  progress?: number | null;
  vehicleId?: string | null;
  vehicle_id?: string | null;
  fromLocation?: string | null;
  from_location?: string | null;
  toLocation?: string | null;
  pickup_location?: string | null;
  destination_location?: string | null;
  pickup_zone?: string | null;
  destination_zone?: string | null;
  fromCoords?: { lat: number; lng: number } | null;
  toCoords?: { lat: number; lng: number } | null;
  from_latitude?: number | null;
  from_longitude?: number | null;
  to_latitude?: number | null;
  to_longitude?: number | null;
  stops?: Array<{
    id?: string | null;
    name?: string | null;
    label?: string | null;
    lat?: number | null;
    lng?: number | null;
    latitude?: number | null;
    longitude?: number | null;
    status?: string | null;
  display_status?: string | null;
  is_active_trip?: boolean | null;
  has_active_returns?: boolean | null;
  active_return_tasks?: WorkflowReturnTask[] | null;
  outcome_summary?: TripOutcomeSummary | null;
  }> | null;
  routePlanStops?: Array<{
    id?: string | null;
    name?: string | null;
    label?: string | null;
    lat?: number | null;
    lng?: number | null;
    latitude?: number | null;
    longitude?: number | null;
    status?: string | null;
  display_status?: string | null;
  is_active_trip?: boolean | null;
  has_active_returns?: boolean | null;
  active_return_tasks?: WorkflowReturnTask[] | null;
  outcome_summary?: TripOutcomeSummary | null;
  }> | null;
  loadKg?: number | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
  actual_arrival?: string | null;
  actualArrival?: string | null;
  completed_at?: string | null;
  completedAt?: string | null;
  delivered_at?: string | null;
  deliveredAt?: string | null;
  estimated_arrival?: string | null;
  eta_at?: string | null;
  actual_departure?: string | null;
  routePlan?: {
    id?: string | number | null;
    name?: string | null;
    route_name?: string | null;
    routeName?: string | null;
    route_type?: string | null;
    expected_arrival?: string | null;
    transport_purpose?: string | null;
    purpose?: string | null;
    route_details?: { route_name?: string | null; transport_purpose?: string | null; purpose?: string | null; supply_manifest?: string | null; schedule?: { window_end?: string | null; expected_arrival?: string | null } | null } | null;
    routeDetails?: { route_name?: string | null; transport_purpose?: string | null; purpose?: string | null; supply_manifest?: string | null; schedule?: { window_end?: string | null; expected_arrival?: string | null } | null } | null;
  } | null;
  route_plan?: {
    id?: string | number | null;
    name?: string | null;
    route_name?: string | null;
    routeName?: string | null;
    route_type?: string | null;
    expected_arrival?: string | null;
    transport_purpose?: string | null;
    purpose?: string | null;
    route_details?: { route_name?: string | null; transport_purpose?: string | null; purpose?: string | null; supply_manifest?: string | null; schedule?: { window_end?: string | null; expected_arrival?: string | null } | null } | null;
    routeDetails?: { route_name?: string | null; transport_purpose?: string | null; purpose?: string | null; supply_manifest?: string | null; schedule?: { window_end?: string | null; expected_arrival?: string | null } | null } | null;
  } | null;
  actual_distance_km?: number | string | null;
  odometer_start_km?: number | string | null;
  odometer_end_km?: number | string | null;
  actual_fuel_consumed_liters?: number | string | null;
  fuel_consumed_liters?: number | string | null;
  consumed_liters?: number | string | null;
  fuel_used_liters?: number | string | null;
  currentLocation?: { lat: number; lng: number; recorded_at?: string | null; source?: string; is_fresh?: boolean } | null;
  proof_of_delivery?: DeliveryProof | null;
  proofOfDelivery?: DeliveryProof | null;
  events?: Array<{ status?: string | null; remarks?: string | null; created_at?: string | null }>;
  pickup_proof_url?: string | null;
};

type DeliveryProof = {
  delivery_photo_url?: string | null;
  receiver_signature_url?: string | null;
  receiver_name?: string | null;
  delivered_at?: string | null;
};

type DashboardDriver = {
  id?: string | number | null;
  driver_id?: string | number | null;
  user_id?: string | number | null;
  full_name?: string | null;
  fullName?: string | null;
  name?: string | null;
  displayName?: string | null;
  vehicle_id?: string | number | null;
  safetyScore?: number | string | null;
  safety_score?: number | string | null;
  rating?: number | string | null;
  performanceScore?: number | string | null;
};

type DashboardParcel = {
  id?: string | number | null;
  bookingId?: string | number | null;
  booking_id?: string | number | null;
  tripId?: string | number | null;
  trip_id?: string | number | null;
  routePlanId?: string | number | null;
  route_plan_id?: string | number | null;
  courier?: string | null;
  trackingNumber?: string | null;
  tracking_number?: string | null;
  recipientName?: string | null;
  recipient_name?: string | null;
  parcelType?: string | null;
  type?: string | null;
  destinationAddress?: string | null;
  address?: string | null;
  dropoffAddress?: string | null;
  weight_kg?: number | string | null;
};

type DashboardCostEntry = {
  category?: string | null;
  amount?: number | string | null;
  cost?: number | string | null;
  description?: string | null;
  remarks?: string | null;
  category_details?: string | Record<string, unknown> | null;
};

type DashboardFuelLog = {
  liters?: number | string | null;
  loggedAt?: string | null;
};

export type DashboardBooking = {
  id?: string;
  status?: string | null;
  display_status?: string | null;
  is_active_trip?: boolean | null;
  has_active_returns?: boolean | null;
  active_return_tasks?: WorkflowReturnTask[] | null;
  outcome_summary?: TripOutcomeSummary | null;
  created_at?: string | null;
  pickup_location?: string | null;
  dropoff_location?: string | null;
};

export type DashboardSnapshot = {
  vehicles: DashboardVehicle[];
  trips: DashboardTrip[];
  bookings: DashboardBooking[];
  routePlans?: Array<Record<string, unknown>>;
  sourceErrors?: string[];
  drivers: DashboardDriver[];
};
// Helper functions to calculate real data from API
function getMeasuredTripFuelLiters(trip: DashboardTrip) {
  const liters = Number(trip.actual_fuel_consumed_liters ?? trip.fuel_consumed_liters ?? trip.consumed_liters ?? trip.fuel_used_liters);
  return Number.isFinite(liters) && liters > 0 ? liters : null;
}

function getMeasuredTripDistanceKm(trip: DashboardTrip) {
  const actualDistance = Number(trip.actual_distance_km);
  if (Number.isFinite(actualDistance) && actualDistance > 0) return actualDistance;
  const start = Number(trip.odometer_start_km);
  const end = Number(trip.odometer_end_km);
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start ? end - start : null;
}

const calculateFuelLogData = (logs: DashboardFuelLog[]) => {
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return { key, day: date.toLocaleDateString("en-PH", { weekday: "short" }), consumption: 0 };
  });
  const byDate = new Map(days.map((day) => [day.key, day]));
  let hasMeasurement = false;
  logs.forEach((log) => {
    if (!log.loggedAt) return;
    const date = new Date(log.loggedAt);
    if (!Number.isFinite(date.getTime())) return;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const day = byDate.get(key);
    const liters = Number(log.liters);
    if (!day || log.liters == null || !Number.isFinite(liters) || liters < 0) return;
    day.consumption += liters;
    hasMeasurement = true;
  });
  return hasMeasurement ? days : [];
};

const isFuelCategory = (value?: string | null) => /fuel|energy/i.test(String(value ?? ""));
const isRevenueCategory = (value?: string | null) => /^\s*revenue\s*$/i.test(String(value ?? ""));

function costEntrySearchText(entry: DashboardCostEntry) {
  const details = entry.category_details;
  const detailText = typeof details === "string" ? details : JSON.stringify(details || {});
  return [entry.category, entry.description, entry.remarks, detailText].filter(Boolean).join(" ").toLowerCase();
}

function isDashboardCompletedTrip(trip: DashboardTrip) {
  return /^(complete|completed|delivered|finished|arrived)$/i.test(String(trip.status || "").trim().replace(/[_-]+/g, " "));
}

function tripCompletionTime(trip: DashboardTrip) {
  const value = trip.actual_arrival ?? trip.actualArrival ?? trip.completed_at ?? trip.completedAt
    ?? trip.delivered_at ?? trip.deliveredAt ?? trip.proof_of_delivery?.delivered_at
    ?? trip.proofOfDelivery?.delivered_at;
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date : null;
}

function tripDeliveryDeadline(trip: DashboardTrip) {
  const plan = trip.routePlan ?? trip.route_plan;
  const value = plan?.routeDetails?.schedule?.window_end
    ?? plan?.route_details?.schedule?.window_end
    ?? plan?.routeDetails?.schedule?.expected_arrival
    ?? plan?.route_details?.schedule?.expected_arrival
    ?? plan?.expected_arrival;
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date : null;
}

function onTimeOutcome(trip: DashboardTrip) {
  if (!isDashboardCompletedTrip(trip)) return null;
  const completedAt = tripCompletionTime(trip);
  const deadline = tripDeliveryDeadline(trip);
  return completedAt && deadline ? completedAt.getTime() <= deadline.getTime() : null;
}

const calculateCostBreakdownData = (costEntries: DashboardCostEntry[]) => {
  const breakdown: Record<string, number> = {
    "Fuel & Energy": 0,
    "Maintenance": 0,
    "Driver Payroll": 0,
    "Insurance & Tolls": 0,
    "Other recorded costs": 0,
  };

  costEntries.forEach(entry => {
    const category = entry.category || "Other";
    if (isRevenueCategory(category)) return;
    const amount = Number(entry.amount ?? entry.cost ?? 0);
    if (!Number.isFinite(amount)) return;
    if (isFuelCategory(category)) breakdown["Fuel & Energy"] += amount;
    else if (category.toLowerCase().includes("maintenance") || category.toLowerCase().includes("service")) breakdown.Maintenance += amount;
    else if (category.toLowerCase().includes("payroll") || category.toLowerCase().includes("driver") || category.toLowerCase().includes("salary")) breakdown["Driver Payroll"] += amount;
    else if (category.toLowerCase().includes("toll") || category.toLowerCase().includes("insurance")) breakdown["Insurance & Tolls"] += amount;
    else breakdown["Other recorded costs"] += amount;
  });

  const total = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];

  return Object.entries(breakdown)
    .filter(([, amount]) => amount > 0)
    .map(([name, amount]) => ({
      name,
      amount,
      value: Math.round((amount / total) * 100),
      color: name === "Fuel & Energy" ? "#b80049" : name === "Maintenance" ? "#ec2188" : name === "Driver Payroll" ? "#f472b6" : name === "Insurance & Tolls" ? "#fda4af" : "#94a3b8",
    }));
};

const calculateFleetUtilizationData = (vehicles: DashboardVehicle[]) => {
  const vehiclesByType = new Map<string, { active?: number; idle?: number; maintenance?: number; unclassified?: number }>();
  vehicles.forEach((vehicle) => {
    const category = String(vehicle.vehicleType || vehicle.vehicle_type || "Unspecified type").trim();
    const status = String(vehicle.status || vehicle.availability || "").trim().toLowerCase().replace(/[_-]+/g, " ");
    if (!category) return;
    const state = /maintenance|service|repair|out of service/.test(status)
      ? "maintenance"
      : /available|idle|ready|standby|free/.test(status)
        ? "idle"
        : /active|moving|in transit|assigned|on trip|in use/.test(status)
          ? "active"
        : "unclassified";
    const counts = vehiclesByType.get(category) || {};
    counts[state] = (counts[state] || 0) + 1;
    vehiclesByType.set(category, counts);
  });
  return [...vehiclesByType].map(([category, counts]) => ({ category, ...counts }));
};

const calculateDeliveryPerformanceData = (trips: DashboardTrip[]) => {
  const now = new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
    const nextMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1);
    const validOutcomes = trips.filter((trip) => {
      const date = tripCompletionTime(trip);
      return date && date >= monthDate && date < nextMonth && onTimeOutcome(trip) != null;
    }).map(onTimeOutcome).filter((value): value is boolean => value !== null);
    if (!validOutcomes.length) return null;
    const onTimeCount = validOutcomes.filter(Boolean).length;
    return {
      month: monthDate.toLocaleDateString("en-US", { month: "short" }),
      onTime: Number((onTimeCount / validOutcomes.length * 100).toFixed(1)),
      delayed: Number(((validOutcomes.length - onTimeCount) / validOutcomes.length * 100).toFixed(1)),
    };
  }).filter((month): month is NonNullable<typeof month> => month !== null);
};

const calculateBookingActivityData = (bookings: DashboardBooking[]) => {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const data = Array.from({ length: 8 }, (_, index) => ({ hour: `${String(index * 3).padStart(2, "0")}:00`, bookings: 0 }));
  let datedBookings = 0;
  bookings.forEach((booking) => {
    if (!booking.created_at) return;
    const created = new Date(booking.created_at);
    if (!Number.isFinite(created.getTime()) || created < todayStart || created > now) return;
    datedBookings += 1;
    data[Math.floor(created.getHours() / 3)].bookings += 1;
  });
  return datedBookings ? data : [];
};

const calculateDriverPerformanceData = (trips: DashboardTrip[], drivers: DashboardDriver[]) => {
  const driverNames = new Map<string, string>();
  drivers.forEach((driver) => {
    const ids = [driver.id, driver.driver_id, driver.user_id].filter(Boolean).map(String);
    const name = driver.full_name || driver.fullName || driver.name || driver.displayName;
    if (name) ids.forEach((id) => driverNames.set(id, String(name)));
  });
  const performance = new Map<string, { driver: string; completed: number; delayed: number; active: number }>();
  trips.forEach((trip) => {
    const driverId = trip.driverId || trip.driver_id;
    const tripLabel = trip.driverName || trip.driver;
    const isIdentifier = (value: unknown) => /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(value || ""));
    const driver = (driverId ? driverNames.get(String(driverId)) : null)
      || (!isIdentifier(tripLabel) ? tripLabel : null);
    if (!driver) return;
    const displayName = String(driver);
    const key = driverId ? String(driverId) : displayName.toLowerCase();
    const entry = performance.get(key) || { driver: displayName, completed: 0, delayed: 0, active: 0 };
    const status = String(trip.status ?? "").toLowerCase();
    if (isTripCompletedWorkflow(trip)) entry.completed += 1;
    else if (
      !isTripCancelledWorkflow(trip)
      && !isTripReturnedWorkflow(trip)
      && !isTripReturningWorkflow(trip)
      && /delayed|late|exception|issue|critical|failed/.test(status)
    ) {
      entry.delayed += 1;
    } else if (isTripActiveWorkflow(trip)) entry.active += 1;
    else return;
    performance.set(key, entry);
  });

  return Array.from(performance.entries())
    .sort(([, first], [, second]) => (second.completed + second.active + second.delayed) - (first.completed + first.active + first.delayed))
    .slice(0, 5)
    .map(([, data]) => ({ ...data, driver: data.driver.length > 16 ? `${data.driver.slice(0, 13)}...` : data.driver }));
};


// ---- Fleet status donut helper ----
type DonutPart = { label: string; count: number; percent: number; color: string };

function Donut({ parts, size, thickness }: { parts: DonutPart[]; size: number; thickness: number }) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = parts.reduce((sum, part) => sum + part.count, 0) || 1;
  const segments = parts.map((part, index) => ({
    part,
    length: (circumference * part.count) / total,
    offset: (circumference * parts.slice(0, index).reduce((sum, previous) => sum + previous.count, 0)) / total,
  }));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#f6e9ef" strokeWidth={thickness} />
      {segments.map(({ part, length, offset }) => (
        <circle
          key={part.label}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={part.color}
          strokeWidth={thickness}
          strokeDasharray={`${length} ${circumference - length}`}
          strokeDashoffset={-offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      ))}
    </svg>
  );
}

/** Same status buckets as calculateFleetUtilizationData, across the whole fleet. */
function calculateFleetStatus(vehicles: DashboardVehicle[]) {
  const counts = { inUse: 0, available: 0, maintenance: 0, other: 0 };
  vehicles.forEach((vehicle) => {
    const status = String(vehicle.status || vehicle.availability || "").trim().toLowerCase().replace(/[_-]+/g, " ");
    if (/maintenance|service|repair|out of service/.test(status)) counts.maintenance += 1;
    else if (/available|idle|ready|standby|free/.test(status)) counts.available += 1;
    else if (/active|moving|in transit|assigned|on trip|in use/.test(status)) counts.inUse += 1;
    else counts.other += 1;
  });
  const total = counts.inUse + counts.available + counts.maintenance;
  const pct = (count: number) => (vehicles.length ? Math.round((count / vehicles.length) * 100) : 0);
  const parts: DonutPart[] = [
    { label: "In use", count: counts.inUse, percent: pct(counts.inUse), color: "#b80049" },
    { label: "Available", count: counts.available, percent: pct(counts.available), color: "#10b981" },
    { label: "Maintenance", count: counts.maintenance, percent: pct(counts.maintenance), color: "#f59e0b" },
  ];
  if (counts.other) parts.push({ label: "Other", count: counts.other, percent: pct(counts.other), color: "#cbd5e1" });
  const utilized = total ? Math.round((counts.inUse / total) * 100) : 0;
  return { total: vehicles.length, classifiedTotal: total, utilized, parts };
}

const KPI_IDS = [
  "active-vehicles", "in-transit", "pending-bookings", "on-time-rate", "total-vehicles",
  "available-vehicles", "vehicles-in-use", "vehicles-maintenance", "completed-trips", "delayed-trips",
  "total-bookings", "total-drivers", "total-parcels", "fleet-utilization", "fleet-efficiency",
  "total-fuel", "operating-cost", "driver-allowance", "mobile-data", "system-health",
] as const;

export default function Home() {
  const [dashboardFullscreen, setDashboardFullscreen] = useState(false);
  const [dashboardView, setDashboardView] = useState<DashboardView>("overview");
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>("focus");
  const [showBackToTop, setShowBackToTop] = useState(false);
  const profile = useFtmProfile();
  const [hiddenKPIs, setHiddenKPIs] = useState<Set<string>>(new Set());

  const [snapshot, setSnapshot] = useState<DashboardSnapshot>({
    vehicles: [],
    trips: [],
    bookings: [],
    routePlans: [],
    drivers: [],
  });
  const [snapshotLoaded, setSnapshotLoaded] = useState(false);
  const [fuelLogs, setFuelLogs] = useState<DashboardFuelLog[]>([]);
  const [costEntries, setCostEntries] = useState<DashboardCostEntry[]>([]);
  const [parcels, setParcels] = useState<DashboardParcel[]>([]);
  const [sourceErrors, setSourceErrors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const updateVisibility = () => setShowBackToTop((dashboardMode === "scroll" || dashboardView !== "live-map") && window.scrollY > 240);
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, [dashboardMode, dashboardView]);

  useEffect(() => {
    const handleViewChange = (event: Event) => {
      const navigation = (event as CustomEvent<DashboardNavigation>).detail;
      if (!navigation || !["overview", "live-map", "activity", "analytics"].includes(navigation.view) || !["focus", "scroll"].includes(navigation.mode)) return;
      setDashboardView(navigation.view);
      setDashboardMode(navigation.mode);
      setShowBackToTop(false);
      if (navigation.mode === "scroll") {
        const targets: Record<DashboardView, string> = { overview: "ftm-dashboard-top", "live-map": "ftm-live-map", activity: "ftm-mission-logs", analytics: "ftm-analytics" };
        window.requestAnimationFrame(() => document.getElementById(targets[navigation.view])?.scrollIntoView({ behavior: "smooth", block: "start" }));
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    };
    window.addEventListener("ftm-dashboard-view-change", handleViewChange);
    return () => window.removeEventListener("ftm-dashboard-view-change", handleViewChange);
  }, []);

  useEffect(() => {
    const handleActiveSection = (event: Event) => {
      if (dashboardMode !== "scroll") return;
      setDashboardView((event as CustomEvent<DashboardView>).detail);
    };
    window.addEventListener("ftm-dashboard-active-section", handleActiveSection);
    return () => window.removeEventListener("ftm-dashboard-active-section", handleActiveSection);
  }, [dashboardMode]);

  useEffect(() => {
    const handleKpiVisibilityShortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        setHiddenKPIs(new Set());
      } else if (event.key.toLowerCase() === "h") {
        event.preventDefault();
        setHiddenKPIs(new Set(KPI_IDS));
      }
    };
    window.addEventListener("keydown", handleKpiVisibilityShortcut);
    return () => window.removeEventListener("keydown", handleKpiVisibilityShortcut);
  }, []);

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    const loadSnapshot = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const data = await fetchJson("/api/dashboard", { cache: "no-store" });
        if (!active) return;
        setSnapshot({
          vehicles: Array.isArray(data.vehicles) ? data.vehicles : [],
          trips: Array.isArray(data.trips) ? data.trips : [],
          bookings: Array.isArray(data.bookings) ? data.bookings : [],
          routePlans: Array.isArray(data.routePlans) ? data.routePlans : [],
          drivers: Array.isArray(data.drivers) ? data.drivers : [],
        });
        setSnapshotLoaded(true);
        setParcels(Array.isArray(data.parcels) ? data.parcels : []);
        setFuelLogs(Array.isArray(data.fuelLogs) ? data.fuelLogs : []);
        setCostEntries(Array.isArray(data.costEntries) ? data.costEntries : []);
        setSourceErrors(Array.isArray(data.sourceErrors) ? data.sourceErrors : []);
        setError(null);
      } catch (requestError) {
        console.error("Failed to load dashboard data:", requestError);
        if (active) setError(requestError instanceof Error ? requestError.message : "Failed to load dashboard data.");
      } finally {
        requestInFlight = false;
      }
    };

    void loadSnapshot();
    const intervalId = window.setInterval(() => void loadSnapshot(), 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void loadSnapshot();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-pink-50/70 via-white to-rose-50/50 p-6 text-slate-800 font-sans">
        <div className="w-full max-w-md rounded-3xl border border-pink-100 bg-white/90 backdrop-blur-md p-8 text-center shadow-xl shadow-pink-500/10">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center mb-4">
            <span className="material-symbols-outlined text-[28px]">signal_cellular_connected_no_internet_4_bar</span>
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">Dashboard Stream Disrupted</h1>
          <p className="mt-2 text-xs text-slate-500 leading-relaxed">
            {error || "Live telemetry stream is currently unavailable. Check system connectivity."}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 px-5 py-3 text-xs font-bold text-white shadow-md shadow-pink-600/25 hover:from-pink-700 hover:to-rose-700 transition-all active:scale-[0.98]"
          >
            <span className="material-symbols-outlined text-[18px]">refresh</span>
            Reconnect Stream
          </button>
        </div>
      </div>
    );
  }

  const uniqueVehicles = Array.from(new Map(snapshot.vehicles.filter((vehicle) => vehicle.id)
    .map((vehicle) => [String(vehicle.id), vehicle])).values());
  const uniqueTrips = Array.from(new Map(snapshot.trips
    .filter((trip) => trip.id)
    .map((trip) => [String(trip.id), trip])).values());
  const activeTrips = uniqueTrips.filter((trip) => isTripActiveWorkflow(trip));
  const activeTripsCount = activeTrips.length;
  const fleetStatus = calculateFleetStatus(uniqueVehicles);
  const activeVehiclesCount = fleetStatus.parts.find((part) => part.label === "In use")?.count ?? 0;
  const pendingBookingsCount = snapshot.bookings.filter((booking) => /^pending$/i.test(String(booking.status ?? "").trim())).length;
  const totalVehiclesCount = uniqueVehicles.length;
  const totalBookingsCount = snapshot.bookings.length;
  const assignedDriverIds = new Set([
    ...uniqueVehicles.map((vehicle) => vehicle.driver_id).filter((id): id is string => Boolean(id)),
    ...uniqueTrips.filter((trip) => isTripActiveWorkflow(trip)).map((trip) => trip.driverId || trip.driver_id).filter((id): id is string => Boolean(id)),
  ].map(String));
  const driversAssignedCount = assignedDriverIds.size;

  // Calculate real metrics
  const fuelConsumptionData = calculateFuelLogData(fuelLogs);
  const costBreakdownData = calculateCostBreakdownData(costEntries);
  const fleetUtilizationData = calculateFleetUtilizationData(uniqueVehicles);
  const deliveryPerformanceData = calculateDeliveryPerformanceData(uniqueTrips);
  const bookingActivityData = calculateBookingActivityData(snapshot.bookings);
  const driverPerformanceData = calculateDriverPerformanceData(uniqueTrips, snapshot.drivers);

  // Calculate KPI values from real data
  const pairedFuelMeasurements = uniqueTrips.map((trip) => ({
    distanceKm: getMeasuredTripDistanceKm(trip),
    liters: getMeasuredTripFuelLiters(trip),
  })).filter((measurement) => measurement.distanceKm != null && measurement.distanceKm > 0 && measurement.liters != null && measurement.liters > 0);
  const efficiencyDistanceKm = pairedFuelMeasurements.reduce((sum, measurement) => sum + (measurement.distanceKm || 0), 0);
  const efficiencyFuelLiters = pairedFuelMeasurements.reduce((sum, measurement) => sum + (measurement.liters || 0), 0);
  const fleetEfficiency = efficiencyFuelLiters > 0 ? (efficiencyDistanceKm / efficiencyFuelLiters).toFixed(1) : "No data available";
  
  const completedTripRows = uniqueTrips.filter((trip) => isTripCompletedWorkflow(trip));
  const completedTrips = completedTripRows.length;
  const validOnTimeOutcomes = completedTripRows.map(onTimeOutcome).filter((value): value is boolean => value !== null);
  const onTimeRate = validOnTimeOutcomes.length
    ? (validOnTimeOutcomes.filter(Boolean).length / validOnTimeOutcomes.length * 100).toFixed(1)
    : null;
  
  const dashboardDataHealth = sourceErrors.length > 0 ? "Partial" : "Connected";

  // Calculate parcel-related KPI values
  const totalParcelsCount = parcels.length;
  // Calculate fuel management KPI values
  const validFuelLogs = fuelLogs.filter((log) => log.liters != null && Number.isFinite(Number(log.liters)) && Number(log.liters) >= 0);
  const totalFuelReported = validFuelLogs.reduce((sum, log) => sum + Number(log.liters), 0);
  // Calculate cost analysis KPI values
  const expenseEntries = costEntries.filter((entry) => !isRevenueCategory(entry.category));
  const hasMissingExpenseAmounts = expenseEntries.some((entry) => entry.amount == null && entry.cost == null || !Number.isFinite(Number(entry.amount ?? entry.cost)));
  const totalOperatingCost = expenseEntries.reduce((sum, entry) => {
    const amount = Number(entry.amount ?? entry.cost);
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);
  const driverAllowanceCost = expenseEntries.filter((entry) => /allowance/i.test(costEntrySearchText(entry))).reduce((sum, entry) => {
    const amount = Number(entry.amount ?? entry.cost);
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);
  const mobileDataCost = expenseEntries.filter((entry) => /mobile\s*data|data\s*(?:&|and)?\s*internet|internet|cellular\s*data/i.test(costEntrySearchText(entry))).reduce((sum, entry) => {
    const amount = Number(entry.amount ?? entry.cost);
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);
  const allowanceEntries = expenseEntries.filter((entry) => /allowance/i.test(costEntrySearchText(entry)));
  const dataExpenseEntries = expenseEntries.filter((entry) => /mobile\s*data|data\s*(?:&|and)?\s*internet|internet|cellular\s*data/i.test(costEntrySearchText(entry)));
  const hasMissingAllowanceAmount = allowanceEntries.some((entry) => entry.amount == null && entry.cost == null || !Number.isFinite(Number(entry.amount ?? entry.cost)));
  const hasMissingDataExpenseAmount = dataExpenseEntries.some((entry) => entry.amount == null && entry.cost == null || !Number.isFinite(Number(entry.amount ?? entry.cost)));
  const allowedNavPaths = profile.role ? getAllowedNavPaths(profile.role) : [];

  if (dashboardFullscreen) {
    return (
      <div className="fixed inset-0 z-[9998] bg-background text-on-background">
        <MapSection
          trips={snapshot.trips}
          vehicles={snapshot.vehicles}
          bookings={snapshot.bookings}
          parcels={parcels}
          drivers={snapshot.drivers}
          routePlans={snapshot.routePlans ?? []}
          isFullscreen={true}
          onToggleFullscreen={() => setDashboardFullscreen(false)}
        />
      </div>
    );
  }

  const fleetCount = (label: string) => fleetStatus.parts.find((part) => part.label === label)?.count ?? 0;
  const sourceUnavailable = (source: string) => sourceErrors.some((entry) => entry.toLowerCase().startsWith(`${source.toLowerCase()} unavailable:`));
  const metricValue = (value: string | number, source?: string) => !snapshotLoaded ? "Loading" : source && sourceUnavailable(source) ? "Unavailable" : value;
  const availableVehiclesCount = fleetCount("Available");
  const vehiclesInUseCount = fleetCount("In use");
  const maintenanceVehiclesCount = fleetCount("Maintenance");
  const delayedTripsCount = uniqueTrips.filter((trip) => (
    !isTripCancelledWorkflow(trip)
    && !isTripReturnedWorkflow(trip)
    && !isTripReturningWorkflow(trip)
    && !isTripCompletedWorkflow(trip)
    && /delay|late|exception|failed|issue/i.test(getTripDisplayStatus(trip))
  )).length;
  const dashboardKpis: Array<{ id: string; label: string; icon: string; value: string | number; note: string; href: string }> = [
    { id: "active-vehicles", label: "Active Vehicles", icon: "directions_car", value: metricValue(activeVehiclesCount), note: "In service", href: "/fvm/inventory" },
    { id: "in-transit", label: "Active Trips", icon: "alt_route", value: metricValue(activeTripsCount), note: "Currently in progress", href: "/vrds/missions" },
    { id: "pending-bookings", label: "Pending Assignment", icon: "assignment", value: metricValue(pendingBookingsCount, "Dispatches"), note: "Awaiting driver & vehicle assignment", href: "/vrds/missions?tab=assignment" },
    { id: "on-time-rate", label: "On-Time Delivery Rate", icon: "trending_up", value: !snapshotLoaded ? "Loading" : onTimeRate == null ? "No data" : `${onTimeRate}%`, note: "Completed trips with recorded outcome", href: "/vrds/missions" },
    { id: "total-vehicles", label: "Total Vehicles", icon: "local_shipping", value: metricValue(totalVehiclesCount), note: "Registered fleet", href: "/fvm/inventory" },
    { id: "available-vehicles", label: "Available Vehicles", icon: "check_circle", value: metricValue(availableVehiclesCount), note: "Ready for dispatch", href: "/fvm/inventory" },
    { id: "vehicles-in-use", label: "Vehicles In Use", icon: "local_shipping", value: metricValue(vehiclesInUseCount), note: "Assigned or on trip", href: "/fvm/inventory" },
    { id: "vehicles-maintenance", label: "Vehicles Under Maintenance", icon: "build", value: metricValue(maintenanceVehiclesCount), note: "Service or repair status", href: "/fvm/maintenance" },
    { id: "completed-trips", label: "Completed Trips", icon: "task_alt", value: metricValue(completedTrips), note: "Completed or delivered", href: "/vrds/history" },
    { id: "delayed-trips", label: "Delayed Trips", icon: "schedule", value: metricValue(delayedTripsCount), note: "Marked delayed or exception", href: "/vrds/missions" },
    { id: "total-bookings", label: "Dispatch Records", icon: "receipt_long", value: metricValue(totalBookingsCount, "Dispatches"), note: "All planned dispatch records", href: "/vrds/missions?tab=assignment" },
    { id: "total-drivers", label: "Drivers Assigned", icon: "badge", value: metricValue(driversAssignedCount), note: "Distinct assigned drivers", href: "/driver/performance" },
    { id: "total-parcels", label: "Total Parcels", icon: "inventory_2", value: metricValue(totalParcelsCount, "Parcels"), note: "Parcel records", href: "/vrds/parcels" },
    { id: "fleet-utilization", label: "Fleet Utilization", icon: "donut_large", value: !snapshotLoaded ? "Loading" : !fleetStatus.classifiedTotal ? "No data" : `${fleetStatus.utilized}%`, note: "In-use share of vehicles with a known status", href: "/fvm/analytics" },
    { id: "fleet-efficiency", label: "Fleet Efficiency", icon: "bolt", value: !snapshotLoaded ? "Loading" : efficiencyFuelLiters > 0 ? `${fleetEfficiency} km/L` : "No data", note: "Measured distance per fuel used", href: "/fvm/analytics" },
    { id: "total-fuel", label: "Reported Fuel Volume", icon: "local_gas_station", value: metricValue(fuelLogs.length && !validFuelLogs.length ? "No data" : fuelLogs.length !== validFuelLogs.length ? "Incomplete" : `${totalFuelReported.toLocaleString("en-PH", { maximumFractionDigits: 1 })} L`, "Fuel records"), note: fuelLogs.length !== validFuelLogs.length ? "One or more fuel logs lack valid liters" : "All recorded fuel log liters", href: "/fuel" },
    { id: "operating-cost", label: "Operating Cost", icon: "account_balance", value: metricValue(hasMissingExpenseAmounts ? "Incomplete" : `\u20B1${totalOperatingCost.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, "Cost entries"), note: hasMissingExpenseAmounts ? "Some expense amounts are missing" : "Recorded expenses · revenue excluded", href: "/cost" },
    { id: "driver-allowance", label: "Driver Allowance", icon: "payments", value: metricValue(hasMissingAllowanceAmount ? "Incomplete" : `\u20B1${driverAllowanceCost.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, "Cost entries"), note: "Allowance identified in category or details", href: "/cost" },
    { id: "mobile-data", label: "Data and Internet Expenses", icon: "wifi", value: metricValue(hasMissingDataExpenseAmount ? "Incomplete" : `\u20B1${mobileDataCost.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, "Cost entries"), note: "Identified from category and cost details", href: "/cost" },
    { id: "system-health", label: "Dashboard Data Health", icon: "health_and_safety", value: snapshotLoaded ? dashboardDataHealth : "Loading", note: sourceErrors.length ? "One or more data sources reported errors" : "Dashboard API sources responded", href: "/alerts" },
  ];
  const heroActions = [
    { label: "Plan Route", href: "/vrds/route-planning", icon: "route", primary: true },
    { label: "Assign Dispatch", href: "/vrds/missions?tab=assignment", icon: "assignment", primary: false },
    { label: "View Alerts", href: "/alerts", icon: "notifications", primary: false },
  ].filter((action) => allowedNavPaths.includes(action.href.split("?")[0]));
  return (
    <div className={`${dashboardMode === "focus" && dashboardView === "live-map" ? "h-dvh overflow-hidden" : "min-h-screen"} flex flex-col text-on-background font-sans w-full`}>
      <GlobalNavbar />

      <main data-dashboard-view={dashboardView} data-dashboard-mode={dashboardMode} className={`ftm-dash-v1 w-full ${dashboardMode === "focus" && dashboardView === "live-map" ? "h-[calc(100dvh-120px)] min-h-0 p-2 md:h-[calc(100dvh-76px)] md:p-3" : "flex-1 space-y-5 px-4 pb-8 pt-1 sm:px-6 lg:px-8"}`}>
        {(dashboardMode === "scroll" || dashboardView === "overview") && (
          <div key="overview" className="dashboard-view-in space-y-3">
        {sourceErrors.length > 0 && <div role="status" className="ftm-data-warning"><span className="material-symbols-outlined" aria-hidden="true">warning</span><div className="min-w-0 flex-1"><p className="font-bold">Some dashboard data is unavailable</p><p className="mt-0.5 text-amber-800">{sourceErrors.join(" \u00B7 ")} {"\u00B7"} affected metrics may be incomplete.</p></div><button type="button" onClick={() => window.location.reload()} className="ftm-retry">Retry</button></div>}

        <section id="ftm-dashboard-top" className="ftm-hero relative flex scroll-mt-32 flex-col gap-3 overflow-hidden rounded-2xl p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="ftm-hero-route" aria-hidden="true"><span /><span /><span /></div>
          <div className="relative min-w-0">
            <span className="ftm-hero-eyebrow"><span className="ftm-live-dot" /> Fleet operations</span>
            <h1 className="mt-1 text-xl font-bold tracking-tight">Welcome back, {firstNameOf(profile.name)}</h1>
            <p className="mt-0.5 max-w-xl text-xs text-slate-600">Your dispatch, fleet activity, and service performance at a glance.</p>
          </div>
          {heroActions.length > 0 && <div className="relative flex shrink-0 flex-wrap gap-2">{heroActions.map((action) => <Link key={action.href} href={action.href} className={action.primary ? "ftm-action ftm-action-primary" : "ftm-action ftm-action-secondary"}><span className="material-symbols-outlined text-[18px]" aria-hidden="true">{action.icon}</span>{action.label}</Link>)}</div>}
        </section>

        <section aria-label="Fleet and transportation metrics" className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {dashboardKpis.map((kpi) => {
            const hidden = hiddenKPIs.has(kpi.id);
            return (
              <button key={kpi.id} type="button" className="ftm-kpi-unified text-left" aria-pressed={hidden} aria-label={`${hidden ? "Show" : "Hide"} ${kpi.label}; ${hidden ? "value hidden" : `current value ${kpi.value}`}`} onClick={() => setHiddenKPIs((current) => {
                const next = new Set(current);
                if (next.has(kpi.id)) next.delete(kpi.id);
                else next.add(kpi.id);
                return next;
              })}>
                <span className="ftm-kpi-unified-icon" aria-hidden="true"><span className="material-symbols-outlined">{kpi.icon}</span></span>
                <span className="ftm-kpi-unified-label" title={kpi.label}>{kpi.label}</span>
                <span className={`ftm-kpi-unified-value ${hidden ? "is-hidden" : ""}`} title={hidden ? "Metric hidden · click to show" : "Click to hide value"}>{hidden ? "****" : kpi.value}</span>
              </button>
            );
          })}
        </section>
          </div>
        )}

        {/* Live Fleet Map + Fleet Utilization + Fuel Consumption */}
        {(dashboardMode === "scroll" || dashboardView === "live-map") && (
          <section id="ftm-live-map" key="live-map" className={`dashboard-view-in ${dashboardMode === "focus" ? "relative h-full min-h-0" : "scroll-mt-32 space-y-5 md:scroll-mt-24"}`}>
            {dashboardMode === "scroll" && <div className="mb-3"><p className="text-[11px] font-bold uppercase tracking-[.16em] text-[#b80049]">Fleet operations</p><h2 className="mt-1 text-xl font-bold text-slate-950">Live Fleet Map</h2></div>}
            <div className={dashboardMode === "focus" ? "h-full min-h-0" : "ftm-card p-4 sm:p-5"}>
              <MapSection
                trips={snapshot.trips}
                vehicles={snapshot.vehicles}
                bookings={snapshot.bookings}
                parcels={parcels}
                drivers={snapshot.drivers}
                routePlans={snapshot.routePlans ?? []}
                fillContainer={dashboardMode === "focus"}
                onToggleFullscreen={() => setDashboardFullscreen(true)}
              />
            </div>
          </section>
        )}

        {(dashboardMode === "scroll" || dashboardView === "analytics") && (
          <div id="ftm-analytics" key="analytics" className={`dashboard-view-in space-y-5 ${dashboardMode === "scroll" ? "scroll-mt-32 md:scroll-mt-24" : ""}`}>
          <header className="flex flex-col gap-1 border-b border-pink-100 pb-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[.16em] text-[#b80049]">Fleet insights</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Analytics</h1>
              <p className="mt-1 text-sm text-slate-600">Utilization, fuel, delivery performance, costs, and fleet resources.</p>
            </div>
          </header>
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div className="ftm-card p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Fleet Status</h3>
                  <p className="text-xs text-slate-500">In-use share among vehicles with a recognized status</p>
                </div>
                <span className="rounded-xl bg-pink-50 p-2 text-[#b80049]">
                  <span className="material-symbols-outlined text-[18px]">bar_chart</span>
                </span>
              </div>
              {fleetStatus.total > 0 ? (
                <div className="mt-3 flex items-center gap-6">
                  <div className="relative shrink-0">
                    <Donut parts={fleetStatus.parts} size={132} thickness={18} />
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <div className="text-2xl font-extrabold text-slate-900">{fleetStatus.classifiedTotal ? `${fleetStatus.utilized}%` : "—"}</div>
                      <div className="text-[10px] font-semibold text-slate-500">in use</div>
                    </div>
                  </div>
                  <div className="flex-1 space-y-2 text-sm">
                    {fleetStatus.parts.map((part) => (
                      <div key={part.label} className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ background: part.color }} />
                        <span className="font-semibold text-slate-700">{part.label}</span>
                        <span className="ml-auto font-extrabold text-slate-900">{part.count} {"\u00B7"} {part.percent}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">No vehicle status data available yet.</div>
              )}
              {fleetUtilizationData.length > 0 && (
                <div className="mt-4 h-[150px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fleetUtilizationData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="category" tick={{ fontSize: 9, fill: "#64748b" }} interval={0} angle={-15} textAnchor="end" height={30} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748b" }} allowDecimals={false} />
                      <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderRadius: 12, border: "1px solid #fbcfe8" }} />
                      <Bar dataKey="active" name="In use" fill="#b80049" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="idle" name="Available" fill="#f472b6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="maintenance" name="Maintenance" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="unclassified" name="Unclassified" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="ftm-card p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Fuel Recorded</h3>
                  <p className="text-xs text-slate-500">Fuel log entries · last 7 days (L)</p>
                </div>
                <span className="p-2 rounded-xl bg-pink-50 text-[#b80049]">
                  <span className="material-symbols-outlined text-[18px]">local_gas_station</span>
                </span>
              </div>
              <div className="h-[210px] w-full">
                {fuelConsumptionData.length === 0 ? <div className="grid h-full place-items-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-[11px] text-slate-500">{sourceUnavailable("Fuel records") ? "Fuel log data is unavailable." : "No dated fuel log records are available for the last 7 days."}</div> :
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={fuelConsumptionData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorFuel" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#b80049" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#b80049" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderRadius: 12, border: "1px solid #fbcfe8" }} />
                    <Area type="monotone" dataKey="consumption" stroke="#b80049" strokeWidth={2} fillOpacity={1} fill="url(#colorFuel)" />
                  </AreaChart>
                </ResponsiveContainer>
                }
              </div>
            </div>
        </section>

        {/* Charts row */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
          <div className="ftm-card p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                  <h3 className="text-sm font-bold text-slate-900">Booking Activity</h3>
                <p className="text-xs text-slate-500">Bookings created today · local time</p>
              </div>
              <span className="p-2 rounded-xl bg-pink-50 text-[#b80049]">
                <span className="material-symbols-outlined text-[18px]">event_available</span>
              </span>
            </div>
            <div className="h-[180px] w-full">
              {bookingActivityData.length ? <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={bookingActivityData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 10, fill: "#64748b" }} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderRadius: 12, border: "1px solid #fbcfe8" }} />
                  <Bar dataKey="bookings" name="Bookings created" fill="#b80049" radius={[4, 4, 0, 0]} />
                </ComposedChart>
              </ResponsiveContainer> : <div className="grid h-[180px] place-items-center text-center text-xs text-slate-500">{sourceUnavailable("Bookings") ? "Booking data is unavailable." : "No dated bookings were created today."}</div>}
            </div>
          </div>

          <div className="ftm-card p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Driver Trip Activity</h3>
                <p className="text-xs text-slate-500">Recorded trips by assigned driver</p>
              </div>
              <span className="p-2 rounded-xl bg-pink-50 text-[#b80049]">
                <span className="material-symbols-outlined text-[18px]">badge</span>
              </span>
            </div>
            <div className="h-[180px] w-full">
              {driverPerformanceData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={driverPerformanceData} layout="vertical" margin={{ top: 10, right: 10, left: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: "#64748b" }} />
                    <YAxis dataKey="driver" type="category" tick={{ fontSize: 9, fill: "#64748b" }} width={80} />
                    <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderRadius: 12, border: "1px solid #fbcfe8" }} />
                    <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="active" name="Active" fill="#ec2188" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="delayed" name="Delayed" fill="#f43f5e" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-xs text-slate-500">
                  No driver trip data available yet.
                </div>
              )}
            </div>
          </div>

          <div className="ftm-card p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delivery Performance</h3>
                <p className="text-xs text-slate-500">On-time vs delayed %</p>
              </div>
              <span className="p-2 rounded-xl bg-pink-50 text-[#b80049]">
                <span className="material-symbols-outlined text-[18px]">trending_up</span>
              </span>
            </div>
            <div className="h-[210px] w-full">
              {deliveryPerformanceData.length ? <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deliveryPerformanceData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderRadius: 12, border: "1px solid #fbcfe8" }} />
                  <Legend wrapperStyle={{ fontSize: "10px" }} />
                  <Bar dataKey="onTime" name="On-Time %" fill="#ec2188" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="delayed" name="Delayed %" fill="#fda4af" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer> : <div className="grid h-[210px] place-items-center px-3 text-center text-xs text-slate-500">No completed trips have both a completion time and recorded delivery deadline.</div>}
            </div>
          </div>

          <div className="ftm-card p-5">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Fleet Cost Breakdown</h3>
                <p className="text-xs text-slate-500">Recorded expenses by category · revenue excluded</p>
              </div>
              <span className="p-2 rounded-xl bg-pink-50 text-[#b80049]">
                <span className="material-symbols-outlined text-[18px]">pie_chart</span>
              </span>
            </div>
            <div className="h-[180px] w-full flex items-center justify-center">
              {costBreakdownData.length > 0 ? <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={costBreakdownData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={65}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {costBreakdownData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ backgroundColor: "#ffffff", borderRadius: 12, border: "1px solid #fbcfe8" }}
                    formatter={(value, _name, item) => [
                      `${value ?? 0}% (${Number(item?.payload?.amount || 0).toLocaleString("en-PH", { style: "currency", currency: "PHP" })})`,
                      "Share",
                    ]}
                  />
                  <Legend iconSize={7} wrapperStyle={{ fontSize: "10px" }} />
                </PieChart>
              </ResponsiveContainer> : <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">{sourceUnavailable("Cost entries") ? "Cost records are unavailable." : "No cost data available."}</div>}
            </div>
          </div>
        </section>

        {/* Logistics widgets row */}
        <section className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
          <div className="ftm-card p-5">
            <SpecializedLogistics 
              trips={snapshot.trips} 
              vehicles={snapshot.vehicles} 
              bookings={snapshot.bookings} 
            />
          </div>
          <div className="ftm-card p-5">
            <PerformanceMetrics 
              trips={snapshot.trips} 
              vehicles={snapshot.vehicles} 
            />
          </div>
          <div className="ftm-card p-5">
            <ResourceData 
              bookings={snapshot.bookings} 
              trips={snapshot.trips}
            />
          </div>
          <div className="ftm-card p-5">
            <SensorHub 
              vehicles={snapshot.vehicles}
              trips={snapshot.trips}
            />
          </div>
        </section>
          </div>
        )}

        {(dashboardMode === "scroll" || dashboardView === "activity") && (
          <div id="ftm-mission-logs" key="activity" className={`dashboard-view-in space-y-5 ${dashboardMode === "scroll" ? "scroll-mt-32 md:scroll-mt-24" : ""}`}>
            <MissionLogs trips={snapshot.trips} routePlans={snapshot.routePlans ?? []} />
          </div>
        )}
      </main>

      {!(dashboardMode === "focus" && dashboardView === "live-map") && <GlobalFooter />}
      {showBackToTop && dashboardView !== "live-map" && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
          aria-label="Back to top"
          title="Back to top"
          data-cursor-ignore
          className="back-to-top fixed bottom-6 left-1/2 z-[75] grid h-11 w-11 -translate-x-1/2 cursor-pointer place-items-center rounded-full border border-pink-200 bg-white p-0 text-[#b80049] leading-none shadow-[0_8px_24px_rgba(81,16,48,0.16)] transition duration-200 hover:-translate-y-0.5 hover:border-pink-300 hover:bg-pink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b80049] focus-visible:ring-offset-2 active:translate-y-0"
        >
          <ArrowUp className="pointer-events-none block" size={19} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
