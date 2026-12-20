import { useMemo, useState } from "react";
import {
  getTripDisplayStatus,
  isTripActiveWorkflow,
  isTripCancelledWorkflow,
  isTripCompletedWorkflow,
  isTripReturnedWorkflow,
  isTripReturningWorkflow,
} from "../../../lib/tripWorkflow";
import type { DashboardTrip, DashboardVehicle } from "../page";

type Period = "All" | "Today" | "Week";

export default function PerformanceMetrics({ trips, vehicles }: { trips: DashboardTrip[]; vehicles: DashboardVehicle[] }) {
  const [period, setPeriod] = useState<Period>("All");
  const filteredTrips = useMemo(() => filterByPeriod(trips, period), [trips, period]);
  const vehicleStates = vehicles.map((vehicle) => normalizeState(vehicle.status || vehicle.availability));
  const knownVehicles = vehicleStates.filter((state) => state !== "unknown");
  const availableCount = vehicleStates.filter((state) => state === "available").length;
  const tripStates = filteredTrips.map((trip) => normalizeTripState(trip));
  const knownTrips = tripStates.filter((state) => state !== "unknown");
  const activeCount = tripStates.filter((state) => state === "active").length;
  const completedCount = tripStates.filter((state) => state === "completed").length;
  const ratios = [
    { label: "Available fleet", numerator: availableCount, denominator: knownVehicles.length, color: "#b80049" },
    { label: "Active trips", numerator: activeCount, denominator: knownTrips.length, color: "#e2165f" },
    { label: "Completed trips", numerator: completedCount, denominator: knownTrips.length, color: "#8c0036" },
  ];
  const origins = Array.from(filteredTrips.reduce((counts, trip) => {
    const name = String(trip.fromLocation || trip.from_location || "").trim();
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
    return counts;
  }, new Map<string, number>())).sort((a, b) => b[1] - a[1]).slice(0, 3);

  return <section className="panel flex flex-1 flex-col rounded-2xl bg-panel-gradient p-4">
    <h2 className="panel-title mb-4 text-sm font-semibold uppercase tracking-wider text-text">Performance Metrics</h2>
    <div className="mb-4 flex gap-2 text-xs">{(["All", "Today", "Week"] as const).map((option) => <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)} className={period === option ? "rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1.5 font-semibold text-[#a30040]" : "rounded-lg px-2.5 py-1.5 text-text-muted transition-colors hover:bg-white hover:text-text"}>{option}</button>)}</div>
    <div className="mb-5 flex items-start justify-between gap-2 px-1">{ratios.map((item) => {
      const value = item.denominator ? Math.round(item.numerator / item.denominator * 100) : null;
      return <div key={item.label} className="flex min-w-0 flex-col items-center text-center">
        <div className="mb-2 grid h-16 w-16 place-items-center rounded-full" style={{ background: `conic-gradient(${item.color} 0% ${value ?? 0}%, #e2e8f0 ${value ?? 0}% 100%)` }}>
          <div className="grid h-[52px] w-[52px] place-items-center rounded-full bg-white text-xs font-bold text-slate-800">{value == null ? "—" : `${value}%`}</div>
        </div>
        <span className="text-[10px] leading-3 text-text-muted">{item.label}</span>
        <span className="mt-0.5 text-[9px] text-slate-400">{item.denominator ? `${item.numerator}/${item.denominator}` : "No data"}</span>
      </div>;
    })}</div>
    <h3 className="mb-2 border-b border-border pb-1 text-xs uppercase text-text-muted">Most used trip origins</h3>
    <ul className="flex-1 space-y-2 overflow-y-auto text-xs">{origins.length ? origins.map(([name, count], index) => <li key={name} className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-white p-2 shadow-sm"><span className="min-w-0 truncate font-medium text-text">{index + 1}. {name}</span><span className="shrink-0 font-semibold text-brand">{count} {count === 1 ? "trip" : "trips"}</span></li>) : <li className="flex items-center justify-center p-4 text-text-muted">No trip origins recorded for this period.</li>}</ul>
  </section>;
}

function normalizeState(value: unknown): "available" | "active" | "maintenance" | "unknown" {
  const status = String(value || "").trim().toLowerCase().replace(/[_-]+/g, " ");
  if (/maintenance|service|repair|out of service/.test(status)) return "maintenance";
  if (/available|idle|ready|standby|free/.test(status)) return "available";
  if (/active|moving|in transit|assigned|on trip|in use/.test(status)) return "active";
  return "unknown";
}

function normalizeTripState(trip: DashboardTrip): "active" | "completed" | "returned" | "cancelled" | "delayed" | "pending" | "unknown" {
  if (isTripCompletedWorkflow(trip)) return "completed";
  if (isTripReturnedWorkflow(trip)) return "returned";
  if (isTripCancelledWorkflow(trip)) return "cancelled";
  if (isTripReturningWorkflow(trip) || isTripActiveWorkflow(trip)) return "active";
  const status = getTripDisplayStatus(trip).trim().toLowerCase().replace(/[_-]+/g, " ");
  if (/delayed|late|exception|issue|critical|failed/.test(status)) return "delayed";
  if (/pending|booked|requested|new/.test(status)) return "pending";
  return "unknown";
}

function filterByPeriod(trips: DashboardTrip[], period: Period) {
  if (period === "All") return trips;
  const now = new Date();
  const start = new Date(now);
  if (period === "Today") start.setHours(0, 0, 0, 0);
  else { start.setDate(start.getDate() - 6); start.setHours(0, 0, 0, 0); }
  return trips.filter((trip) => {
    const rawDate = trip.createdAt || trip.created_at;
    if (!rawDate) return false;
    const timestamp = new Date(rawDate).getTime();
    return Number.isFinite(timestamp) && timestamp >= start.getTime() && timestamp <= now.getTime();
  });
}
