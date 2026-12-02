"use client";

import { useMemo, useState } from "react";
import { Activity, AlertTriangle, Building2, CheckCircle2, Clock3, MapPin, Package, Search, UserRound } from "lucide-react";
import type { DashboardTrip } from "../page";

type ActivityFilter = "all" | "active" | "completed" | "delayed";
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

function matchesFilter(status: string, filter: ActivityFilter) {
  if (filter === "all") return true;
  if (filter === "completed") return /complete|deliver|arrived|finished/i.test(status);
  if (filter === "delayed") return /delay|issue|failed|late|exception|critical/i.test(status);
  return /active|progress|transit|assigned|pickup|pending|dispatch|en route|scheduled/i.test(status)
    && !/complete|deliver|delay|failed|late|exception/i.test(status);
}

function formatDate(value: string | null | undefined, style: "short" | "medium" = "medium") {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString("en-PH", { dateStyle: style, timeStyle: "short" });
}

export default function MissionLogs({ trips }: { trips: DashboardTrip[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const counts = useMemo(() => ({
    all: trips.length,
    active: trips.filter((trip) => matchesFilter(String(trip.status || ""), "active")).length,
    completed: trips.filter((trip) => matchesFilter(String(trip.status || ""), "completed")).length,
    delayed: trips.filter((trip) => matchesFilter(String(trip.status || ""), "delayed")).length,
  }), [trips]);

  const filteredTrips = useMemo(() => {
    const term = query.trim().toLowerCase();
    return trips
      .filter((trip) => matchesFilter(String(trip.status || ""), filter))
      .filter((trip) => !term || [
        trip.id,
        tripPurpose(trip) === "company_supply" ? "Company Supply supply" : tripPurpose(trip) === "business_parcel" ? "Business Parcel parcel" : "",
        trip.status,
        trip.driverName,
        trip.driver,
        trip.fromLocation,
        trip.toLocation,
        trip.pickup_location,
        trip.destination_location,
        ...(trip.events || []).flatMap((event) => [event.status, event.remarks]),
      ].some((value) => String(value || "").toLowerCase().includes(term)))
      .sort((a, b) => (tripTimestamp(b)?.getTime() || 0) - (tripTimestamp(a)?.getTime() || 0));
  }, [trips, filter, query]);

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

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            { id: "all", label: "All trips", count: counts.all, icon: Activity },
            { id: "active", label: "In progress", count: counts.active, icon: Clock3 },
            { id: "completed", label: "Completed", count: counts.completed, icon: CheckCircle2 },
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

        <p className="mt-3 text-[11px] text-slate-500" aria-live="polite">Showing <span className="font-semibold text-slate-700">{filteredTrips.length}</span> of {trips.length} trip records</p>
      </div>

      {filteredTrips.length ? (
        <ol className="space-y-3">
          {filteredTrips.map((trip, index) => {
            const status = String(trip.status || "Status unavailable");
            const delayed = /delay|issue|failed|late|exception|critical/i.test(status);
            const completed = /complete|deliver|arrived|finished/i.test(status);
            const timestamp = tripTimestamp(trip);
            const events = [...(trip.events || [])].sort((a, b) => (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0));
            const origin = trip.fromLocation || trip.pickup_location || "Origin unavailable";
            const destination = trip.toLocation || trip.destination_location || "Destination unavailable";
            const statusClass = delayed ? "border-rose-100 bg-rose-50 text-rose-700" : completed ? "border-emerald-100 bg-emerald-50 text-emerald-700" : "border-pink-100 bg-pink-50 text-[#a30040]";
            const StatusIcon = delayed ? AlertTriangle : completed ? CheckCircle2 : Clock3;

            return (
              <li key={trip.id || index} className="relative">
                <span aria-hidden="true" className="absolute bottom-[-13px] left-[19px] top-10 w-px bg-pink-100 last:hidden" />
                <article className="relative grid min-w-0 grid-cols-[40px_minmax(0,1fr)] gap-3 rounded-2xl border border-pink-100/90 bg-white p-3.5 shadow-[0_4px_14px_rgba(81,16,48,0.04)] transition hover:border-pink-200 hover:shadow-[0_8px_20px_rgba(81,16,48,0.07)] sm:grid-cols-[44px_minmax(0,1fr)] sm:gap-4 sm:p-4">
                  <div className={`grid h-10 w-10 place-items-center rounded-xl ${delayed ? "bg-rose-50 text-rose-600" : completed ? "bg-emerald-50 text-emerald-600" : "bg-pink-50 text-[#b80049]"}`}>
                    <StatusIcon size={18} aria-hidden="true" />
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <p className="min-w-0 truncate text-[10px] font-bold uppercase tracking-[.1em] text-[#b80049]">Trip {trip.id || "ID unavailable"}</p>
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

                    {events.length > 0 && (
                      <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                        <p className="mb-2 text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">Latest updates</p>
                        <div className="space-y-2">
                          {events.map((event, eventIndex) => (
                            <div key={`${trip.id || index}-event-${eventIndex}`} className="grid grid-cols-[7px_minmax(0,1fr)_auto] items-start gap-2 text-[11px]">
                              <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#d10b5c]" />
                              <div className="min-w-0"><p className="font-semibold text-slate-700">{event.status || "Trip update"}</p>{event.remarks && <p className="mt-0.5 break-words leading-4 text-slate-500">{event.remarks}</p>}</div>
                              {event.created_at && <time className="text-[10px] text-slate-400">{formatDate(event.created_at, "short")}</time>}
                            </div>
                          ))}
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
          <div><span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-pink-50 text-[#b80049]"><Activity size={20} aria-hidden="true" /></span><p className="mt-3 text-sm font-semibold text-slate-800">{trips.length ? "No activity matches these filters" : "No trip activity recorded yet"}</p><p className="mt-1 text-xs text-slate-500">{trips.length ? "Try a different status or search term." : "Trip and dispatch updates will appear here when available."}</p></div>
        </div>
      )}
    </section>
  );
}
