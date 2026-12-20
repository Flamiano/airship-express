import { useMemo, useState } from "react";
import { isTripActiveWorkflow } from "../../../lib/tripWorkflow";
import type { DashboardBooking, DashboardTrip, DashboardVehicle } from "../page";

type Period = "All" | "Today" | "Week";

export default function SpecializedLogistics({ trips, vehicles, bookings }: { trips: DashboardTrip[]; vehicles: DashboardVehicle[]; bookings: DashboardBooking[] }) {
  const [period, setPeriod] = useState<Period>("All");
  const filteredTrips = useMemo(() => filterByPeriod(trips, period, (trip) => trip.createdAt || trip.created_at), [trips, period]);
  const filteredBookings = useMemo(() => filterByPeriod(bookings, period, (booking) => booking.created_at), [bookings, period]);
  const activeMissions = filteredTrips.filter((trip) => isTripActiveWorkflow(trip as Record<string, unknown>)).length;
  const pickupLocations = new Set(filteredBookings.map((booking) => booking.pickup_location?.trim()).filter(Boolean)).size;
  const deliveryLocations = new Set(filteredBookings.map((booking) => booking.dropoff_location?.trim()).filter(Boolean)).size;
  const capacityValues = vehicles.map((vehicle) => Number(vehicle.capacityKg)).filter((capacity) => Number.isFinite(capacity) && capacity > 0);
  const totalCapacity = capacityValues.reduce((total, capacity) => total + capacity, 0);

  const lastSevenDays = useMemo(() => {
    const today = new Date();
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + index);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      return { key, label: date.toLocaleDateString("en-PH", { weekday: "short" }), count: 0 };
    });
    const indexByDate = new Map(days.map((day, index) => [day.key, index]));
    let hasDatedTrips = false;
    trips.forEach((trip) => {
      const rawDate = trip.createdAt || trip.created_at;
      if (!rawDate) return;
      const date = new Date(rawDate);
      if (!Number.isFinite(date.getTime())) return;
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      const index = indexByDate.get(key);
      if (index == null) return;
      days[index].count += 1;
      hasDatedTrips = true;
    });
    return hasDatedTrips ? days : [];
  }, [trips]);
  const maxCount = Math.max(...lastSevenDays.map((day) => day.count), 1);

  const stats = [
    { icon: "fa-truck-fast", label: "Active trips", value: activeMissions.toLocaleString("en-PH") },
    { icon: "fa-location-dot", label: "Pickup locations", value: pickupLocations.toLocaleString("en-PH") },
    { icon: "fa-weight-hanging", label: "Registered capacity", value: `${totalCapacity.toLocaleString("en-PH")} kg`, note: capacityValues.length < vehicles.length ? "Some vehicles have no capacity recorded" : undefined },
    { icon: "fa-warehouse", label: "Delivery locations", value: deliveryLocations.toLocaleString("en-PH") },
  ];

  return (
    <section className="panel flex flex-shrink-0 flex-col rounded-2xl bg-panel-gradient p-4">
      <h2 className="panel-title mb-4 text-sm font-semibold uppercase tracking-wider text-text">Specialized Logistics</h2>
      <div className="mb-4 flex gap-2 text-xs">
        {(["All", "Today", "Week"] as const).map((option) => <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)} className={period === option ? "rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1.5 font-semibold text-[#a30040]" : "rounded-lg px-2.5 py-1.5 text-text-muted transition-colors hover:bg-white hover:text-text"}>{option}</button>)}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3">
        {stats.map((stat) => <div key={stat.label} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-outline-variant bg-surface p-2.5 shadow-sm">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-pink-50 text-brand"><i className={`fa-solid ${stat.icon}`} aria-hidden="true" /></span>
          <div className="min-w-0"><div className="truncate text-[11px] text-text-muted">{stat.label}</div><div className="data-value text-base">{stat.value}</div>{stat.note && <div className="text-[9px] leading-3 text-text-muted">{stat.note}</div>}</div>
        </div>)}
      </div>
      <div className="mt-auto border-t border-outline-variant pt-3">
        <div className="mb-2 flex justify-between text-xs"><span className="text-text-muted">Trips created · last 7 days</span><span className="font-semibold text-brand">{lastSevenDays.reduce((sum, day) => sum + day.count, 0).toLocaleString("en-PH")}</span></div>
        {lastSevenDays.length ? <><div className="flex h-20 w-full items-end gap-1" role="img" aria-label="Trips created during the last seven days">
          {lastSevenDays.map((day) => <div key={day.key} title={`${day.label}: ${day.count} trips`} className="group relative flex h-full flex-1 flex-col justify-end"><div className="w-full rounded-t-sm bg-[#d10b5c] transition-colors group-hover:bg-[#a30040]" style={{ height: `${day.count ? Math.max((day.count / maxCount) * 100, 7) : 0}%` }} /></div>)}
        </div><div className="mt-1 flex justify-between text-[10px] text-text-muted">{lastSevenDays.map((day) => <span key={`${day.key}-label`}>{day.label}</span>)}</div></> : <p className="py-5 text-center text-xs text-text-muted">No dated trip records in the last seven days.</p>}
      </div>
    </section>
  );
}

function filterByPeriod<T>(items: T[], period: Period, getDate: (item: T) => string | null | undefined) {
  if (period === "All") return items;
  const now = new Date();
  const start = new Date(now);
  if (period === "Today") start.setHours(0, 0, 0, 0);
  else { start.setDate(start.getDate() - 6); start.setHours(0, 0, 0, 0); }
  return items.filter((item) => {
    const value = getDate(item);
    if (!value) return false;
    const time = new Date(value).getTime();
    return Number.isFinite(time) && time >= start.getTime() && time <= now.getTime();
  });
}
