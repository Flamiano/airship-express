import { useMemo, useState } from "react";
import type { DashboardBooking, DashboardTrip } from "../page";

type Period = "All" | "Today" | "Week";
const STATUSES = ["Pending", "Assigned", "In transit", "Completed", "Delayed", "Other"] as const;

export default function ResourceData({ bookings, trips = [] }: { bookings: DashboardBooking[]; trips?: DashboardTrip[] }) {
  const [period, setPeriod] = useState<Period>("All");
  const filteredBookings = useMemo(() => filterByPeriod(bookings, period, (booking) => booking.created_at), [bookings, period]);
  const filteredTrips = useMemo(() => filterByPeriod(trips, period, (trip) => trip.createdAt || trip.created_at), [trips, period]);
  const bookingCounts = countStatuses(filteredBookings);
  const tripCounts = countStatuses(filteredTrips);
  const maxValue = Math.max(...STATUSES.map((status) => Math.max(bookingCounts[status], tripCounts[status])), 1);

  return <section className="panel min-h-[250px] flex-1 rounded-2xl bg-panel-gradient p-4">
    <h2 className="panel-title mb-1 text-sm font-semibold uppercase tracking-wider text-text">Resource Data</h2>
    <p className="mb-4 text-[10px] text-text-muted">Booking and trip records by current status</p>
    <div className="mb-4 flex items-center justify-between gap-2 text-xs"><div className="flex gap-1.5">{(["All", "Today", "Week"] as const).map((option) => <button key={option} type="button" aria-pressed={period === option} onClick={() => setPeriod(option)} className={period === option ? "rounded-lg border border-pink-200 bg-pink-50 px-2 py-1.5 font-semibold text-[#a30040]" : "rounded-lg px-2 py-1.5 text-text-muted hover:bg-white"}>{option}</button>)}</div><div className="flex gap-3 text-[10px] text-text-muted"><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#b80049]" />Bookings</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#f472b6]" />Trips</span></div></div>
    <div className="grid min-h-[130px] grid-cols-6 items-end gap-2 border-b border-border px-1 pb-2" role="img" aria-label="Booking and trip record counts by status">
      {STATUSES.map((status) => <div key={status} className="flex h-full min-w-0 flex-col items-center justify-end gap-1">
        <div className="flex h-full w-full items-end justify-center gap-1">
          <div title={`${bookingCounts[status]} bookings ${status.toLowerCase()}`} className="w-2.5 rounded-t bg-[#b80049]" style={{ height: `${bookingCounts[status] ? Math.max(bookingCounts[status] / maxValue * 84, 5) : 0}%` }} />
          <div title={`${tripCounts[status]} trips ${status.toLowerCase()}`} className="w-2.5 rounded-t bg-[#f472b6]" style={{ height: `${tripCounts[status] ? Math.max(tripCounts[status] / maxValue * 84, 5) : 0}%` }} />
        </div>
        <span className="w-full truncate text-center text-[9px] capitalize text-text-muted" title={status}>{status}</span>
      </div>)}
    </div>
    <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] text-text-muted"><span>{filteredBookings.length.toLocaleString("en-PH")} booking records</span><span className="text-right">{filteredTrips.length.toLocaleString("en-PH")} trip records</span></div>
  </section>;
}

function countStatuses<T extends { status?: string | null }>(records: T[]) {
  const counts: Record<(typeof STATUSES)[number], number> = { Pending: 0, Assigned: 0, "In transit": 0, Completed: 0, Delayed: 0, Other: 0 };
  records.forEach((record) => {
    const status = String(record.status || "").trim().toLowerCase().replace(/[_-]+/g, " ");
    if (/completed|delivered|finished|arrived/.test(status)) counts.Completed += 1;
    else if (/delayed|late|exception|issue|critical|failed/.test(status)) counts.Delayed += 1;
    else if (/in transit|transit|dispatch|moving|en route|on route/.test(status)) counts["In transit"] += 1;
    else if (/assigned|accepted|approved|ready/.test(status)) counts.Assigned += 1;
    else if (/pending|booked|requested|new/.test(status)) counts.Pending += 1;
    else counts.Other += 1;
  });
  return counts;
}

function filterByPeriod<T>(records: T[], period: Period, getDate: (record: T) => string | null | undefined) {
  if (period === "All") return records;
  const now = new Date();
  const start = new Date(now);
  if (period === "Today") start.setHours(0, 0, 0, 0);
  else { start.setDate(start.getDate() - 6); start.setHours(0, 0, 0, 0); }
  return records.filter((record) => {
    const rawDate = getDate(record);
    if (!rawDate) return false;
    const timestamp = new Date(rawDate).getTime();
    return Number.isFinite(timestamp) && timestamp >= start.getTime() && timestamp <= now.getTime();
  });
}
