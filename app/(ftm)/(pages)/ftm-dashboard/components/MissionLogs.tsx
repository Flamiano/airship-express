"use client";

import { useMemo, useState } from "react";
import { Activity, AlertTriangle, Ban, Building2, CheckCircle2, Clock3, MapPin, Package, RotateCcw, Search, UserRound } from "lucide-react";
import {
  getTripDisplayStatus,
  isTripActiveWorkflow,
  isTripCancelledWorkflow,
  isTripCompletedWorkflow,
  isTripReturnedWorkflow,
  isTripReturningWorkflow,
  stripStopMeta,
  tripStatusBadgeClass,
} from "../../../lib/tripWorkflow";
import type { DashboardTrip } from "../page";

type ActivityFilter = "all" | "active" | "returning" | "completed" | "returned" | "cancelled" | "delayed";
type TransportPurpose = "business_parcel" | "company_supply" | "unknown";

function tripPurpose(trip: DashboardTrip): TransportPurpose {
  const routePlan = trip.routePlan || trip.route_plan;
  const explicit = [
    trip.transport_purpose,
    trip.purpose,
    routePlan?.transport_purpose,
    routePlan?.purpose,
    routePlan?.routeDetails?.transport_purpose,
    routePlan?.routeDetails?.purpose,
    routePlan?.route_details?.transport_purpose,
    routePlan?.route_details?.purpose,
    trip.bookings?.transport_purpose,
    trip.bookings?.purpose,
  ].map((value) => String(value || "").trim().toLowerCase()).find(Boolean) || "";
  if (explicit.includes("supply")) return "company_supply";
  if (explicit.includes("parcel") || explicit.includes("business")) return "business_parcel";

  const routeType = String(routePlan?.route_type || "").toLowerCase();
  if (routeType) return routeType.includes("warehouse-to-warehouse") ? "company_supply" : "business_parcel";
  if (Array.isArray(trip.bookings?.parcel_ids) && trip.bookings.parcel_ids.length > 0) return "business_parcel";
  const supplyManifest = routePlan?.routeDetails?.supply_manifest || routePlan?.route_details?.supply_manifest;
  if (String(supplyManifest || "").trim()) return "company_supply";
  return "unknown";
}

function PurposeBadge({ purpose }: { purpose: TransportPurpose }) {
  const Icon = purpose === "company_supply" ? Building2 : Package;
  const label = purpose === "company_supply" ? "Company Supply" : purpose === "business_parcel" ? "Business Parcel" : "Type not recorded";
  const style = purpose === "company_supply" ? "border-violet-100 bg-violet-50 text-violet-700" : purpose === "business_parcel" ? "border-blue-100 bg-blue-50 text-blue-700" : "border-slate-200 bg-slate-50 text-slate-500";
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-semibold ${style}`}><Icon size={11} aria-hidden="true" />{label}</span>;
}

function tripTimestamp(trip: DashboardTrip) {
  const eventDates = (trip.events || []).map((event) => event.created_at).filter(Boolean) as string[];
  const value = eventDates.sort((a, b) => (Date.parse(b) || 0) - (Date.parse(a) || 0))[0]
    || trip.updatedAt || trip.updated_at || trip.createdAt || trip.created_at;
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function matchesFilter(trip: DashboardTrip, filter: ActivityFilter) {
  if (filter === "all") return true;
  if (filter === "returning") return isTripReturningWorkflow(trip);
  if (filter === "returned") return isTripReturnedWorkflow(trip);
  if (filter === "cancelled") return isTripCancelledWorkflow(trip);
  if (filter === "completed") return isTripCompletedWorkflow(trip);
  if (filter === "delayed") {
    return (
      !isTripReturningWorkflow(trip)
      && !isTripReturnedWorkflow(trip)
      && !isTripCancelledWorkflow(trip)
      && !isTripCompletedWorkflow(trip)
      && /delay|issue|failed|late|exception|critical/i.test(getTripDisplayStatus(trip))
    );
  }
  return isTripActiveWorkflow(trip);
}

function formatDate(value: string | null | undefined, style: "short" | "medium" = "medium") {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString("en-PH", { dateStyle: style, timeStyle: "short" });
}

function recordLocation(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const location = value as Record<string, unknown>;
  return String(location.address || location.formatted_address || location.formatted || location.display_name || location.name || location.location || "").trim();
}

function routePlanEndpoints(plan: Record<string, unknown>) {
  const details = (plan.route_details || plan.routeDetails || {}) as Record<string, unknown>;
  const detailStops = Array.isArray(details.stops) ? details.stops : [];
  const deliveryStops = Array.isArray(plan.delivery_destinations) ? plan.delivery_destinations
    : Array.isArray(plan.deliveryDestinations) ? plan.deliveryDestinations : [];
  const origin = [plan.pickup_location, details.origin, details.from, plan.depot].map(recordLocation).find(Boolean);
  const destination = [
    details.destination,
    details.dropoff,
    details.to,
    detailStops[detailStops.length - 1],
    deliveryStops[deliveryStops.length - 1],
    plan.destination,
  ].map(recordLocation).find(Boolean);
  return { origin: origin || "Origin not recorded", destination: destination || "Destination not recorded" };
}

export default function MissionLogs({ trips, routePlans = [] }: { trips: DashboardTrip[]; routePlans?: Array<Record<string, unknown>> }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const assignedTrips = useMemo(() => trips.filter((trip) => Boolean(
    String(trip.driver_id || trip.driverId || "").trim()
    && String(trip.vehicle_id || trip.vehicleId || "").trim()
  )), [trips]);
  const counts = useMemo(() => ({
    all: assignedTrips.length,
    active: assignedTrips.filter((trip) => matchesFilter(trip, "active")).length,
    returning: assignedTrips.filter((trip) => matchesFilter(trip, "returning")).length,
    completed: assignedTrips.filter((trip) => matchesFilter(trip, "completed")).length,
    returned: assignedTrips.filter((trip) => matchesFilter(trip, "returned")).length,
    cancelled: assignedTrips.filter((trip) => matchesFilter(trip, "cancelled")).length,
    delayed: assignedTrips.filter((trip) => matchesFilter(trip, "delayed")).length,
  }), [assignedTrips]);

  const filteredTrips = useMemo(() => {
    const term = query.trim().toLowerCase();
    return assignedTrips
      .filter((trip) => matchesFilter(trip, filter))
      .filter((trip) => !term || [
        trip.id,
        trip.route_name,
        trip.routeName,
        trip.routePlan?.name,
        trip.routePlan?.route_name,
        tripPurpose(trip) === "company_supply" ? "Company Supply supply" : tripPurpose(trip) === "business_parcel" ? "Business Parcel parcel" : "",
        getTripDisplayStatus(trip),
        trip.status,
        trip.driverName,
        trip.driver,
        trip.fromLocation,
        trip.toLocation,
        trip.pickup_location,
        trip.destination_location,
        ...(trip.events || []).flatMap((event) => [event.status, stripStopMeta(event.remarks)]),
      ].some((value) => String(value || "").toLowerCase().includes(term)))
      .sort((a, b) => (tripTimestamp(b)?.getTime() || 0) - (tripTimestamp(a)?.getTime() || 0));
  }, [assignedTrips, filter, query]);

  return (
    <section className="w-full space-y-4" aria-label="Operational activity records">
      <div className="rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_5px_18px_rgba(81,16,48,0.045)] sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#b80049]">Mission records</p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950">Activity log</h2>
            <p className="mt-1 text-xs text-slate-500">Live trip status, dispatch updates, and delivery activity.</p>
          </div>
          <label className="relative block w-full xl:max-w-sm">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search route, driver, or update" aria-label="Search activity records" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-pink-400 focus:bg-white focus:ring-2 focus:ring-pink-100" />
          </label>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          {([
            { id: "all", label: "All trips", count: counts.all, icon: Activity },
            { id: "active", label: "In progress", count: counts.active, icon: Clock3 },
            { id: "returning", label: "Returning", count: counts.returning, icon: RotateCcw },
            { id: "completed", label: "Completed", count: counts.completed, icon: CheckCircle2 },
            { id: "returned", label: "Returned", count: counts.returned, icon: RotateCcw },
            { id: "cancelled", label: "Cancelled", count: counts.cancelled, icon: Ban },
            { id: "delayed", label: "Needs attention", count: counts.delayed, icon: AlertTriangle },
          ] as const).map((item) => {
            const Icon = item.icon;
            const selected = filter === item.id;
            return (
              <button key={item.id} type="button" aria-pressed={selected} onClick={() => setFilter(item.id)} className={`flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${selected ? "border-pink-200 bg-pink-50/70 text-[#a30040] shadow-sm" : "border-slate-100 bg-slate-50/70 text-slate-600 hover:border-pink-100 hover:bg-white"}`}>
                <Icon size={16} aria-hidden="true" className={selected ? "shrink-0 text-[#b80049]" : "shrink-0 text-slate-400"} />
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{item.label}</span>
                <span className={`text-sm font-bold tabular-nums ${selected ? "text-[#a30040]" : "text-slate-800"}`}>{item.count}</span>
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-[11px] text-slate-500" aria-live="polite">Showing <span className="font-semibold text-slate-700">{filteredTrips.length}</span> of {assignedTrips.length} trips with a driver and vehicle assigned</p>
      </div>

      {filteredTrips.length ? (
        <ol className="space-y-3">
          {filteredTrips.map((trip, index) => {
            const status = getTripDisplayStatus(trip);
            const returning = isTripReturningWorkflow(trip);
            const returned = isTripReturnedWorkflow(trip);
            const cancelled = isTripCancelledWorkflow(trip);
            const completed = isTripCompletedWorkflow(trip);
            const delayed = !returning && !returned && !cancelled && !completed && /delay|issue|failed|late|exception|critical/i.test(status);
            const timestamp = tripTimestamp(trip);
            const events = [...(trip.events || [])].sort((a, b) => (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0));
            const routePlan = trip.routePlan || trip.route_plan;
            const routePlanName = [
              trip.route_name,
              trip.routeName,
              trip.name,
              routePlan?.name,
              routePlan?.route_name,
              routePlan?.routeName,
              routePlan?.routeDetails?.route_name,
              routePlan?.route_details?.route_name,
            ].map((value) => String(value || "").trim()).find(Boolean);
            const origin = trip.fromLocation || trip.pickup_location || "Origin unavailable";
            const destination = trip.toLocation || trip.destination_location || "Destination unavailable";
            const statusClass = tripStatusBadgeClass(status);
            const StatusIcon = returned || returning ? RotateCcw : cancelled ? Ban : delayed ? AlertTriangle : completed ? CheckCircle2 : Clock3;
            const iconSurfaceClass = returning
              ? "bg-amber-50 text-amber-600"
              : returned
              ? "bg-sky-50 text-sky-600"
              : cancelled || delayed
              ? "bg-rose-50 text-rose-600"
              : completed
              ? "bg-emerald-50 text-emerald-600"
              : "bg-pink-50 text-[#b80049]";

            return (
              <li key={trip.id || index} className="relative">
                <span aria-hidden="true" className="absolute bottom-[-13px] left-[19px] top-10 w-px bg-pink-100 last:hidden" />
                <article className="relative grid min-w-0 grid-cols-[40px_minmax(0,1fr)] gap-3 rounded-2xl border border-pink-100/90 bg-white p-3.5 shadow-[0_4px_14px_rgba(81,16,48,0.04)] transition hover:border-pink-200 hover:shadow-[0_8px_20px_rgba(81,16,48,0.07)] sm:grid-cols-[44px_minmax(0,1fr)] sm:gap-4 sm:p-4">
                  <div className={`grid h-10 w-10 place-items-center rounded-xl ${iconSurfaceClass}`}>
                    <StatusIcon size={18} aria-hidden="true" />
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-bold uppercase tracking-[.1em] text-[#b80049]">{routePlanName || `Trip ${trip.id || "ID unavailable"}`}</p>
                          {routePlanName && trip.id && <p className="mt-0.5 truncate font-mono text-[9px] text-slate-400">Trip {trip.id}</p>}
                        </div>
                        <PurposeBadge purpose={tripPurpose(trip)} />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${statusClass}`}><StatusIcon size={12} aria-hidden="true" />{status}</span>
                        <time className="hidden text-[11px] text-slate-400 sm:inline" dateTime={timestamp?.toISOString()}>{timestamp ? timestamp.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }) : "Time unavailable"}</time>
                      </div>
                    </div>

                    <div className="mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)_18px_minmax(0,1fr)] items-start gap-2">
                      <div className="min-w-0">
                        <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Origin</p>
                        <p className="mt-0.5 break-words text-xs font-semibold leading-4 text-slate-800">{origin}</p>
                      </div>
                      <span className="pt-3 text-center text-sm font-bold text-[#cf4b7e]" aria-label="to">{"\u2192"}</span>
                      <div className="min-w-0">
                        <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Destination</p>
                        <p className="mt-0.5 break-words text-xs font-semibold leading-4 text-slate-800">{destination}</p>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5"><UserRound size={13} aria-hidden="true" className="text-slate-400" />{trip.driverName || trip.driver || "Driver unassigned"}</span>
                      <span className="inline-flex items-center gap-1.5"><MapPin size={13} aria-hidden="true" className="text-slate-400" />{events.length} {events.length === 1 ? "update" : "updates"}</span>
                      <time className="inline-flex items-center gap-1.5 sm:hidden" dateTime={timestamp?.toISOString()}><Clock3 size={13} aria-hidden="true" />{formatDate(timestamp?.toISOString() || null, "short")}</time>
                      {trip.pickup_proof_url && <a className="font-semibold text-[#a30040] hover:underline" href={trip.pickup_proof_url} target="_blank" rel="noreferrer">Pickup proof</a>}
                      {(trip.proof_of_delivery?.delivery_photo_url || trip.proof_of_delivery?.receiver_signature_url || trip.proofOfDelivery?.delivery_photo_url || trip.proofOfDelivery?.receiver_signature_url) && <a className="font-semibold text-[#a30040] hover:underline" href={trip.proof_of_delivery?.delivery_photo_url || trip.proof_of_delivery?.receiver_signature_url || trip.proofOfDelivery?.delivery_photo_url || trip.proofOfDelivery?.receiver_signature_url || "#"} target="_blank" rel="noreferrer">Delivery proof</a>}
                      {(trip.proof_of_delivery?.receiver_name || trip.proofOfDelivery?.receiver_name) && <span>Received by {trip.proof_of_delivery?.receiver_name || trip.proofOfDelivery?.receiver_name}</span>}
                    </div>

                    {(trip.outcome_summary || (trip.active_return_tasks && trip.active_return_tasks.length > 0)) && (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                        {(trip.active_return_tasks?.length ?? 0) > 0 && (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                            {trip.active_return_tasks?.length} returning to origin
                          </span>
                        )}
                        {(trip.outcome_summary?.returned_parcel_ids?.length ?? 0) > 0 && (
                          <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-700">
                            {trip.outcome_summary?.returned_parcel_ids.length} returned
                          </span>
                        )}
                        {(trip.outcome_summary?.missing_parcel_ids?.length ?? 0) > 0 && (
                          <span className="rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                            {trip.outcome_summary?.missing_parcel_ids.length} missing
                          </span>
                        )}
                        {trip.outcome_summary?.cancellation_reason && (
                          <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                            Cancelled: {trip.outcome_summary.cancellation_reason}
                          </span>
                        )}
                        {!trip.outcome_summary?.cancellation_reason && trip.outcome_summary?.delivery_issue_reason && (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                            Issue: {trip.outcome_summary.delivery_issue_reason}
                          </span>
                        )}
                      </div>
                    )}

                    {events.length > 0 && (
                      <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                        <p className="mb-2 text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">Latest updates</p>
                        <div className="space-y-2">
                          {events.map((event, eventIndex) => {
                            const cleanRemarks = stripStopMeta(event.remarks);
                            return (
                              <div key={`${trip.id || index}-event-${eventIndex}`} className="grid grid-cols-[7px_minmax(0,1fr)_auto] items-start gap-2 text-[11px]">
                                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#d10b5c]" />
                                <div className="min-w-0"><p className="font-semibold text-slate-700">{event.status || "Trip update"}</p>{cleanRemarks && <p className="mt-0.5 break-words leading-4 text-slate-500">{cleanRemarks}</p>}</div>
                                {event.created_at && <time className="text-[10px] text-slate-400">{formatDate(event.created_at, "short")}</time>}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="grid min-h-52 place-items-center rounded-2xl border border-dashed border-pink-200 bg-white px-5 text-center shadow-[0_4px_14px_rgba(81,16,48,0.035)]">
          <div><span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-pink-50 text-[#b80049]"><Activity size={20} aria-hidden="true" /></span><p className="mt-3 text-sm font-semibold text-slate-800">{assignedTrips.length ? "No activity matches these filters" : trips.length ? "No trips have both resources assigned" : "No trip activity recorded yet"}</p><p className="mt-1 text-xs text-slate-500">{assignedTrips.length ? "Try a different status or search term." : trips.length ? "Saved plans and unassigned trips stay separate until both a driver and vehicle are assigned." : "Trip and dispatch updates will appear here when available."}</p></div>
        </div>
      )}

      <section className="space-y-3" aria-label="Saved route plans">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-pink-100 pb-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#b80049]">Route library</p>
            <h3 className="mt-1 text-lg font-bold tracking-tight text-slate-950">Saved route plans</h3>
            <p className="mt-1 text-xs text-slate-500">Planned routes are listed separately from trips and dispatch activity.</p>
          </div>
          <span className="rounded-full border border-pink-100 bg-white px-3 py-1 text-xs font-semibold text-slate-600">{routePlans.length} {routePlans.length === 1 ? "plan" : "plans"}</span>
        </div>
        {routePlans.length ? (
          <ol className="grid gap-3 xl:grid-cols-2">
            {routePlans.map((plan, index) => {
              const details = (plan.route_details || plan.routeDetails || {}) as Record<string, unknown>;
              const name = [plan.name, plan.route_name, plan.routeName, details.route_name, details.routeName]
                .map((value) => String(value || "").trim()).find(Boolean) || `Saved route plan ${plan.id || index + 1}`;
              const endpoints = routePlanEndpoints(plan);
              const status = String(plan.status || "Status not recorded").replace(/_/g, " ");
              const updated = typeof (plan.updated_at || plan.created_at) === "string" ? String(plan.updated_at || plan.created_at) : null;
              return (
                <li key={String(plan.id || index)}>
                  <article className="h-full rounded-2xl border border-pink-100 bg-white p-4 shadow-[0_4px_14px_rgba(81,16,48,0.04)]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[9px] font-bold uppercase tracking-[.13em] text-[#b80049]">Saved route plan</p>
                        <h4 className="mt-1 truncate text-sm font-bold text-slate-900">{name}</h4>
                        {plan.id != null && <p className="mt-0.5 truncate font-mono text-[9px] text-slate-400">Plan {String(plan.id)}</p>}
                      </div>
                      <span className="rounded-full border border-pink-100 bg-pink-50 px-2.5 py-1 text-[10px] font-semibold capitalize text-[#a30040]">{status}</span>
                    </div>
                    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] items-start gap-2 border-t border-slate-100 pt-3">
                      <div className="min-w-0"><p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Origin</p><p className="mt-1 break-words text-xs font-medium text-slate-700">{endpoints.origin}</p></div>
                      <span className="pt-3 text-center text-xs font-bold text-[#cf4b7e]" aria-hidden="true">→</span>
                      <div className="min-w-0"><p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Destination</p><p className="mt-1 break-words text-xs font-medium text-slate-700">{endpoints.destination}</p></div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                      {Boolean(plan.route_type) && <span>{String(plan.route_type).replace(/_/g, " ")}</span>}
                      {updated && <time dateTime={updated}>Updated {formatDate(updated, "short")}</time>}
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="rounded-xl border border-dashed border-pink-200 bg-white px-4 py-6 text-center text-xs text-slate-500">No saved route plans recorded.</p>
        )}
      </section>
    </section>
  );
}
