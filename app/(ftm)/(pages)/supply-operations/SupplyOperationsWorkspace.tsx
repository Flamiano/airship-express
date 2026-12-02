"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Check, ChevronDown, CircleAlert, Clock3, Package, Plus, RefreshCw, Route, Search, Truck, X } from "lucide-react";
import Image from "next/image";
import GlobalFooter from "../../components/global/GlobalFooter";
import GlobalNavbar from "../../components/global/GlobalNavbar";
import { fetchJson } from "../../lib/api";
import { useAutoDismissNotice } from "../../lib/useAutoDismissNotice";
import airshipLogo from "../../../../public/ftm/airship-logo.png";

type SupplyStatus = "pending" | "loaded" | "in_transit" | "delivered" | "issue";
type SupplyItem = {
  id: string;
  trip_id: string;
  item_name: string;
  description?: string | null;
  quantity: number;
  unit: string;
  weight_kg?: number | null;
  receiving_department?: string | null;
  delivery_location?: string | null;
  status: SupplyStatus;
  notes?: string | null;
  created_at?: string;
};
type SupplyEvent = { id: string; supply_item_id: string; status: SupplyStatus; remarks?: string | null; created_at?: string };
type CargoResponse = { cargo_type?: string; supply_storage_available?: boolean; supply_items?: SupplyItem[]; supply_events?: SupplyEvent[] };
type SupplyTrip = Record<string, unknown> & {
  id: string;
  status?: string;
  route_name?: string;
  routeName?: string;
  from_location?: string;
  to_location?: string;
  vehicle_id?: string;
  vehicle_plate?: string;
  driver_name?: string;
  routePlan?: Record<string, unknown> | null;
};
type TripCargo = { trip: SupplyTrip; items: SupplyItem[]; events: SupplyEvent[]; storageAvailable: boolean; error: string };
type InventorySupply = { id: string | number; item_code?: string; item_name?: string; category?: string; unit?: string; current_stock?: number | null; minimum_stock?: number | null; quarantine_stock?: number | null; storage_location?: string | null; status?: string | null; is_active?: boolean | null; description?: string | null; updated_at?: string | null };
type SupplyRoutePlan = Record<string, unknown> & { id: string | number; route_details?: Record<string, unknown> | null; routeDetails?: Record<string, unknown> | null };

const STATUS_OPTIONS: SupplyStatus[] = ["pending", "loaded", "in_transit", "delivered", "issue"];
const STATUS_LABEL: Record<SupplyStatus, string> = { pending: "Pending", loaded: "Loaded", in_transit: "In transit", delivered: "Delivered", issue: "Issue" };
const STATUS_STYLES: Record<SupplyStatus, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  loaded: "border-sky-200 bg-sky-50 text-sky-800",
  in_transit: "border-indigo-200 bg-indigo-50 text-indigo-800",
  delivered: "border-emerald-200 bg-emerald-50 text-emerald-800",
  issue: "border-rose-200 bg-rose-50 text-rose-800",
};

function detailsOf(trip: SupplyTrip) {
  const plan = trip.routePlan && typeof trip.routePlan === "object" ? trip.routePlan : {};
  return (plan.routeDetails || plan.route_details || trip.routeDetails || trip.route_details || {}) as Record<string, unknown>;
}

function isSupplyTrip(trip: SupplyTrip) {
  const details = detailsOf(trip);
  const purpose = [trip.transport_purpose, details.transport_purpose, details.purpose, details.transportPurpose].map((value) => String(value || "").toLowerCase()).join(" ");
  const manifest = [trip.supply_manifest, trip.cargo_description, details.supply_manifest, details.supplyManifest, details.cargo_description].map((value) => String(value || "").toLowerCase()).join(" ");
  const routeType = [trip.route_type, details.route_type, trip.routeType].map((value) => String(value || "").toLowerCase()).join(" ");
  return purpose.includes("supply") || manifest.includes("supply") || routeType.includes("warehouse");
}

function routeDetailsOf(plan: SupplyRoutePlan) {
  return (plan.route_details || plan.routeDetails || {}) as Record<string, unknown>;
}

function locationRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") return { address: value };
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function locationText(value: unknown) {
  const location = locationRecord(value);
  const text = [location.address, location.formatted_address, location.formatted, location.display_name, location.name, location.location]
    .map((part) => String(part || "").trim())
    .find((part) => part && !/^(destination|origin) (not recorded|unavailable)$/i.test(part));
  return text || "";
}

function routePlanDestination(plan: SupplyRoutePlan) {
  const details = routeDetailsOf(plan);
  const destinations = Array.isArray(plan.delivery_destinations)
    ? plan.delivery_destinations
    : Array.isArray(plan.deliveryDestinations)
      ? plan.deliveryDestinations
      : [];
  const routeStops = Array.isArray(details.stops) ? details.stops : [];
  return locationRecord(
    details.destination
      || details.dropoff
      || details.to
      || routeStops[routeStops.length - 1]
      || destinations[destinations.length - 1]
      || plan.dropoff_location
      || plan.destination_address
      || plan.destination_name,
  );
}

function supplyTripPayload(plan: SupplyRoutePlan) {
  const details = routeDetailsOf(plan);
  const origin = (details.origin || {}) as Record<string, unknown>;
  const destination = routePlanDestination(plan);
  const pointNumber = (...values: unknown[]) => {
    for (const value of values) {
      if (value === null || value === undefined || value === "") continue;
      const number = Number(value);
      if (Number.isFinite(number)) return number;
    }
    return null;
  };
  const id = String(plan.id);
  return {
    id: String(plan.trip_id || plan.tripId || `SUPPLY-${id}`),
    route_plan_id: id,
    courier: plan.courier || "Airship Express",
    courier_id: plan.courier_id || plan.courierId || null,
    from_location: plan.pickup_location || origin.address || origin.name || "Origin not recorded",
    to_location: destination.address || destination.name || "Destination not recorded",
    from_latitude: pointNumber(plan.pickup_latitude, plan.pickupLatitude, origin.lat, origin.latitude),
    from_longitude: pointNumber(plan.pickup_longitude, plan.pickupLongitude, origin.lng, origin.longitude),
    to_latitude: pointNumber(destination.lat, destination.latitude),
    to_longitude: pointNumber(destination.lng, destination.longitude),
    status: "planned",
    progress: 0,
    distance_km: plan.optimized_distance_km ?? plan.optimizedDistanceKm ?? plan.distance_km ?? plan.distanceKm ?? null,
    duration_minutes: plan.optimized_duration_min ?? plan.optimizedDurationMinutes ?? plan.estimated_duration_min ?? plan.durationMinutes ?? null,
    load_kg: details.cargo_weight_kg ?? details.cargoWeightKg ?? null,
    scheduled_at: plan.scheduled_at ?? plan.scheduledAt ?? null,
    stops: Array.isArray(details.stops) ? details.stops : [],
  };
}

function linkedRoutePlanId(trip: SupplyTrip) {
  const plan = trip.routePlan && typeof trip.routePlan === "object" ? trip.routePlan : {};
  return String(trip.route_plan_id || trip.routePlanId || plan.id || "");
}

function tripTitle(trip: SupplyTrip) {
  const routePlan = trip.routePlan && typeof trip.routePlan === "object" ? trip.routePlan : {};
  return String(trip.route_name || trip.routeName || routePlan.name || routePlan.route_name || detailsOf(trip).name || detailsOf(trip).route_name || `Supply trip ${trip.id}`);
}

function tripDestination(trip: SupplyTrip) {
  const details = detailsOf(trip);
  const routePlan = trip.routePlan && typeof trip.routePlan === "object" ? trip.routePlan as SupplyRoutePlan : null;
  const destination = details.destination || details.dropoff || details.to;
  return locationText(trip.to_location)
    || locationText(destination)
    || locationText(details.destination_address)
    || locationText(details.destination_name)
    || (routePlan ? locationText(routePlanDestination(routePlan)) : "")
    || locationText(trip.dropoff_location)
    || locationText(trip.destination_address)
    || locationText(trip.destination_name)
    || "Destination unavailable";
}

function tripStatusText(value?: string) {
  return String(value || "Scheduled").replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function Metric({ label, value, icon, tone }: { label: string; value: string | number; icon: React.ReactNode; tone: "rose" | "amber" | "emerald" | "slate" }) {
  const tones = { rose: "bg-rose-50 text-rose-700", amber: "bg-amber-50 text-amber-700", emerald: "bg-emerald-50 text-emerald-700", slate: "bg-slate-100 text-slate-600" };
  return <article className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}>{icon}</span><div className="min-w-0"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-0.5 truncate text-xl font-bold tracking-tight text-slate-950 tabular-nums">{value}</p></div></article>;
}

export default function SupplyOperationsPage() {
  const [trips, setTrips] = useState<TripCargo[]>([]);
  const [inventory, setInventory] = useState<InventorySupply[]>([]);
  const [inventoryError, setInventoryError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [storageAvailable, setStorageAvailable] = useState<boolean | null>(null);
  const [search, setSearch] = useState("");
  const [inventorySearch, setInventorySearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | SupplyStatus>("all");
  const [selectedTripId, setSelectedTripId] = useState("");
  const [isWarehouseStockOpen, setIsWarehouseStockOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updatingItemId, setUpdatingItemId] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");
  const [form, setForm] = useState({ catalog_item_id: "", description: "", quantity: "", weight_kg: "", receiving_department: "", notes: "" });

  const refresh = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [tripRequest, routePlanRequest, inventoryRequest] = await Promise.allSettled([
        fetchJson("/api/trips?all=true", { cache: "no-store" }),
        fetchJson("/api/route-plans?includeClosed=true", { cache: "no-store" }),
        fetchJson("/api/vrds/supply-inventory", { cache: "no-store" }) as Promise<{ items?: InventorySupply[] }>,
      ]);
      if (inventoryRequest.status === "fulfilled") {
        setInventory(Array.isArray(inventoryRequest.value.items) ? inventoryRequest.value.items : []);
        setInventoryError("");
      } else {
        setInventory([]);
        setInventoryError(inventoryRequest.reason instanceof Error ? inventoryRequest.reason.message : "Unable to load Supply Chain stock.");
      }
      if (tripRequest.status === "rejected") throw tripRequest.reason;
      let tripRows = tripRequest.value;
      if (!Array.isArray(tripRows)) throw new Error("Supply trips returned an invalid response.");

      let routePlanError = "";
      if (routePlanRequest.status === "fulfilled") {
        if (!Array.isArray(routePlanRequest.value)) {
          routePlanError = "Saved route plans returned an invalid response.";
        } else {
          const plans = (routePlanRequest.value as SupplyRoutePlan[]).filter((plan) =>
            isSupplyTrip(plan as unknown as SupplyTrip)
            && !["cancelled", "completed", "completed_with_remaining", "failed"].includes(String(plan.status || "").toLowerCase())
          );
          const linkedIds = new Set((tripRows as SupplyTrip[]).map(linkedRoutePlanId).filter(Boolean));
          const existingTripIds = new Set((tripRows as SupplyTrip[]).map((trip) => String(trip.id)));
          const unlinkedPlans = plans.filter((plan) => {
            const planId = String(plan.id);
            const routePlanTripId = String(plan.trip_id || plan.tripId || "");
            return !linkedIds.has(planId) && !(routePlanTripId && existingTripIds.has(routePlanTripId));
          });
          const provisionErrors: string[] = [];

          for (let offset = 0; offset < unlinkedPlans.length; offset += 5) {
            const batch = unlinkedPlans.slice(offset, offset + 5);
            const results = await Promise.allSettled(batch.map((plan) => fetchJson("/api/trips", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(supplyTripPayload(plan)),
            })));
            results.forEach((result) => {
              if (result.status === "rejected") {
                provisionErrors.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
              }
            });
          }

          if (unlinkedPlans.length) {
            try {
              tripRows = await fetchJson("/api/trips?all=true", { cache: "no-store" });
              if (!Array.isArray(tripRows)) throw new Error("Supply trips returned an invalid response.");
            } catch (reason) {
              routePlanError = reason instanceof Error ? reason.message : "Unable to load saved company-supply routes.";
              tripRows = tripRequest.value;
            }
          }

          const refreshedPlanIds = new Set((tripRows as SupplyTrip[]).map(linkedRoutePlanId).filter(Boolean));
          const refreshedTripIds = new Set((tripRows as SupplyTrip[]).map((trip) => String(trip.id)));
          const remainingPlans = unlinkedPlans.filter((plan) => {
            const routePlanTripId = String(plan.trip_id || plan.tripId || "");
            return !refreshedPlanIds.has(String(plan.id)) && !(routePlanTripId && refreshedTripIds.has(routePlanTripId));
          });
          if (remainingPlans.length) {
            routePlanError = `${remainingPlans.length} saved company-supply route${remainingPlans.length === 1 ? "" : "s"} could not be prepared for Supply Operations.${provisionErrors[0] ? ` ${provisionErrors[0]}` : ""}`;
          }
        }
      } else {
        routePlanError = routePlanRequest.reason instanceof Error
          ? `Unable to load saved supply routes: ${routePlanRequest.reason.message}`
          : "Unable to load saved supply routes.";
      }

      const supplyTrips = (tripRows as SupplyTrip[]).filter(isSupplyTrip);
      const loadedRows: TripCargo[] = [];
      for (let offset = 0; offset < supplyTrips.length; offset += 6) {
        const batch = supplyTrips.slice(offset, offset + 6);
        const rows = await Promise.all(batch.map(async (trip) => {
          try {
            const cargo = await fetchJson(`/api/trips/${encodeURIComponent(trip.id)}/cargo`, { cache: "no-store" }) as CargoResponse;
            const currentStorageAvailable = cargo.supply_storage_available !== false;
            setStorageAvailable((current) => current === null ? currentStorageAvailable : current && currentStorageAvailable);
            return { trip, items: Array.isArray(cargo.supply_items) ? cargo.supply_items : [], events: Array.isArray(cargo.supply_events) ? cargo.supply_events : [], storageAvailable: currentStorageAvailable, error: "" };
          } catch (reason) {
            return { trip, items: [], events: [], storageAvailable: false, error: reason instanceof Error ? reason.message : "Unable to load this supply manifest." };
          }
        }));
        loadedRows.push(...rows);
      }
      setTrips(loadedRows);
      setStorageAvailable(loadedRows.every((row) => row.storageAvailable));
      setSelectedTripId((current) => loadedRows.some((row) => row.trip.id === current) ? current : loadedRows[0]?.trip.id || "");
      const failures = loadedRows.filter((row) => row.error);
      const warnings = [
        routePlanError,
        failures.length ? `${failures.length} supply manifest${failures.length === 1 ? "" : "s"} could not be loaded.` : "",
      ].filter(Boolean);
      if (warnings.length) setError(warnings.join(" "));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load supply operations.");
      setTrips([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const allItems = useMemo(() => trips.flatMap((row) => row.items.map((item) => ({ ...item, trip: row.trip, events: row.events.filter((event) => event.supply_item_id === item.id) }))), [trips]);
  const catalogItems = useMemo(() => inventory.filter((item) => item.is_active !== false), [inventory]);
  const availableCatalogItems = useMemo(() => catalogItems.filter((item) => Math.max(0, Number(item.current_stock || 0) - Number(item.quarantine_stock || 0)) > 0), [catalogItems]);
  const selectedCatalogItem = useMemo(() => catalogItems.find((item) => String(item.id) === form.catalog_item_id), [catalogItems, form.catalog_item_id]);
  const selectedSupplyTrip = useMemo(() => trips.find((row) => row.trip.id === selectedTripId)?.trip, [trips, selectedTripId]);
  const departmentOptions = useMemo(() => Array.from(new Set(allItems.map((item) => String(item.receiving_department || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [allItems]);
  const itemWeightOptions = useMemo(() => Array.from(new Set(allItems
    .filter((item) => selectedCatalogItem && item.item_name.trim().toLowerCase() === String(selectedCatalogItem.item_name || "").trim().toLowerCase())
    .map((item) => item.weight_kg == null ? "" : String(item.weight_kg))
    .filter(Boolean))), [allItems, selectedCatalogItem]);
  const selectedStockAvailable = selectedCatalogItem
    ? Math.max(0, Number(selectedCatalogItem.current_stock || 0) - Number(selectedCatalogItem.quarantine_stock || 0))
    : 0;
  const quantityOptions = useMemo(() => {
    if (!selectedStockAvailable) return [] as number[];
    const options = new Set(Array.from({ length: Math.min(50, Math.floor(selectedStockAvailable)) }, (_, index) => index + 1));
    options.add(selectedStockAvailable);
    return Array.from(options).sort((a, b) => a - b);
  }, [selectedStockAvailable]);
  const openAddItem = () => {
    setForm({
      catalog_item_id: "",
      description: "",
      quantity: "",
      weight_kg: "",
      receiving_department: "",
      notes: "",
    });
    setIsAddOpen(true);
  };
  const counts = useMemo(() => ({
    trips: trips.length,
    items: allItems.length,
    pending: allItems.filter((item) => item.status === "pending" || item.status === "loaded").length,
    delivered: allItems.filter((item) => item.status === "delivered").length,
    issues: allItems.filter((item) => item.status === "issue").length,
  }), [allItems, trips.length]);
  const filteredItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!term) return true;
      return [item.item_name, item.description, item.receiving_department, item.delivery_location, item.trip.id, tripTitle(item.trip), tripDestination(item.trip)].some((value) => String(value || "").toLowerCase().includes(term));
    });
  }, [allItems, search, statusFilter]);
  const visibleInventory = useMemo(() => {
    const term = inventorySearch.trim().toLowerCase();
    return inventory.filter((item) => item.is_active !== false && (!term || [item.item_code, item.item_name, item.category, item.storage_location, item.status].some((value) => String(value || "").toLowerCase().includes(term))));
  }, [inventory, inventorySearch]);
  const inventoryNeedsAttention = inventory.filter((item) => item.is_active !== false && (Number(item.current_stock || 0) <= 0 || Number(item.current_stock || 0) <= Number(item.minimum_stock || 0))).length;
  const addItem = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTripId || saving) return;
    if (!selectedCatalogItem) {
      setError("Choose an active warehouse item before adding it to the manifest.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const selectedDestination = selectedSupplyTrip ? tripDestination(selectedSupplyTrip) : "";
      const item = await fetchJson(`/api/trips/${encodeURIComponent(selectedTripId)}/cargo`, { method: "POST", body: JSON.stringify({ item_name: selectedCatalogItem.item_name, description: form.description.trim() || null, quantity: Number(form.quantity), unit: selectedCatalogItem.unit || "unit", weight_kg: form.weight_kg ? Number(form.weight_kg) : null, receiving_department: form.receiving_department || null, delivery_location: selectedDestination && selectedDestination !== "Destination unavailable" ? selectedDestination : null, notes: form.notes.trim() || null }) }) as SupplyItem;
      setTrips((current) => current.map((row) => row.trip.id === selectedTripId ? { ...row, items: [...row.items, item] } : row));
      setForm({ catalog_item_id: "", description: "", quantity: "", weight_kg: "", receiving_department: "", notes: "" });
      setIsAddOpen(false);
      setNotice("Supply item added to the trip manifest.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to add supply item.");
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (tripId: string, itemId: string, status: SupplyStatus) => {
    setUpdatingItemId(itemId);
    setError("");
    try {
      const updated = await fetchJson(`/api/trips/${encodeURIComponent(tripId)}/cargo`, { method: "PATCH", body: JSON.stringify({ item_id: itemId, status }) }) as SupplyItem;
      setTrips((current) => current.map((row) => row.trip.id === tripId ? { ...row, items: row.items.map((item) => item.id === itemId ? updated : item) } : row));
      setNotice("Supply status updated.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update supply status.");
    } finally {
      setUpdatingItemId("");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <GlobalNavbar />
      <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-rose-700"><Package className="h-4 w-4" /> Freight operations</div><h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">Supply Operations</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Coordinate company supplies across planned trips, manage manifests, and track fulfillment status.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setIsWarehouseStockOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700"><Package className="h-4 w-4" /> Warehouse stock <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-600">{loading ? "…" : inventory.length}</span></button>
            <a href="/vrds/route-planning" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"><Route className="h-4 w-4" /> Plan supply route</a>
            <button type="button" onClick={() => void refresh(true)} disabled={refreshing} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh</button>
            <button type="button" onClick={openAddItem} disabled={!trips.length || storageAvailable === false} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300"><Plus className="h-4 w-4" /> Add supply item</button>
          </div>
        </header>

        {error && <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span><button type="button" onClick={() => void refresh(true)} className="ml-auto shrink-0 font-semibold underline underline-offset-2">Retry</button></div>}
        {storageAvailable === false && !loading && <div role="status" className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Itemized supply storage is unavailable. Apply <code className="font-mono text-xs">supabase/migrations/20261129_create_trip_supply_items.sql</code> to enable supply manifests and status history.</span></div>}
        {notice && <div role="status" className="mb-5 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><Check className="h-4 w-4" />{notice}</div>}

        <section aria-label="Supply summary" className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Company supply trips" value={loading ? "—" : counts.trips} icon={<Truck className="h-5 w-5" />} tone="rose" />
          <Metric label="Manifest line items" value={loading ? "—" : counts.items} icon={<Package className="h-5 w-5" />} tone="slate" />
          <Metric label="Open fulfillment" value={loading ? "—" : counts.pending} icon={<Clock3 className="h-5 w-5" />} tone="amber" />
          <Metric label="Needs attention" value={loading ? "—" : counts.issues} icon={<AlertTriangle className="h-5 w-5" />} tone={counts.issues ? "rose" : "emerald"} />
        </section>

        {isWarehouseStockOpen && <div className="fixed inset-0 z-[1550] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsWarehouseStockOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="warehouse-stock-title" onKeyDown={(event) => { if (event.key === "Escape") setIsWarehouseStockOpen(false); }} className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
          <div className="relative flex flex-col gap-3 border-b border-slate-200 p-4 pr-14 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3"><Image src={airshipLogo} alt="Airship Express" width={120} height={60} className="h-10 w-auto max-w-24 shrink-0 object-contain sm:max-w-[120px]" /><span aria-hidden="true" className="h-9 w-px shrink-0 bg-slate-200" /><div className="min-w-0"><h2 id="warehouse-stock-title" className="text-base font-bold text-slate-950">Warehouse stock</h2><p className="mt-0.5 text-xs text-slate-500">Active supply items from the connected Supply Chain inventory.</p></div></div>
            <div className="flex items-center gap-3"><span className="whitespace-nowrap text-xs text-slate-500">{loading ? "Loading stock…" : `${visibleInventory.length} of ${inventory.length} active items`}{!loading && inventoryNeedsAttention > 0 ? ` · ${inventoryNeedsAttention} low or out of stock` : ""}</span><label className="relative min-w-0 sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} placeholder="Search warehouse stock" className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-rose-400 focus:ring-2 focus:ring-rose-100" /></label></div>
            <button type="button" onClick={() => setIsWarehouseStockOpen(false)} aria-label="Close warehouse stock" className="absolute right-4 top-4 rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button>
          </div>
          {inventoryError ? <div role="alert" className="flex items-center gap-2 px-4 py-5 text-sm text-rose-800"><CircleAlert className="h-4 w-4 shrink-0" /><span>{inventoryError}</span><button type="button" onClick={() => void refresh(true)} className="ml-auto shrink-0 font-semibold underline underline-offset-2">Retry</button></div>
            : loading ? <div className="space-y-2 p-4" aria-label="Loading warehouse stock">{[0, 1].map((index) => <div key={index} className="h-11 animate-pulse rounded-lg bg-slate-100" />)}</div>
            : !visibleInventory.length ? <div className="px-4 py-8 text-center"><Package className="mx-auto h-6 w-6 text-slate-300" /><p className="mt-2 text-sm font-medium text-slate-700">{inventory.length ? "No stock items match your search" : "No active warehouse stock found"}</p><p className="mt-1 text-xs text-slate-500">Inventory updates from Supply Management appear here automatically.</p></div>
            : <div className="max-h-[360px] overflow-auto"><table className="w-full min-w-[720px] border-collapse text-left"><thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2.5">Item</th><th className="px-4 py-2.5">Category</th><th className="px-4 py-2.5">Available stock</th><th className="px-4 py-2.5">Minimum</th><th className="px-4 py-2.5">Storage</th><th className="px-4 py-2.5">Condition</th></tr></thead><tbody className="divide-y divide-slate-100">{visibleInventory.map((item) => { const stock = Number(item.current_stock || 0); const minimum = Number(item.minimum_stock || 0); const condition = stock <= 0 ? "Out of stock" : stock <= minimum ? "Low stock" : "Available"; const tone = stock <= 0 ? "border-rose-200 bg-rose-50 text-rose-700" : stock <= minimum ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-700"; return <tr key={item.id} className="hover:bg-slate-50/70"><td className="px-4 py-3"><p className="text-sm font-semibold text-slate-900">{item.item_name || "Unnamed supply"}</p><p className="mt-0.5 text-[11px] text-slate-500">{item.item_code || `Item ${item.id}`}</p></td><td className="px-4 py-3 text-sm text-slate-600">{item.category || "Uncategorized"}</td><td className="whitespace-nowrap px-4 py-3 text-sm font-semibold tabular-nums text-slate-900">{stock.toLocaleString()} <span className="font-normal text-slate-500">{item.unit || "unit"}</span></td><td className="whitespace-nowrap px-4 py-3 text-sm tabular-nums text-slate-600">{minimum.toLocaleString()} {item.unit || "unit"}</td><td className="max-w-48 truncate px-4 py-3 text-sm text-slate-600">{item.storage_location || "Not specified"}</td><td className="px-4 py-3"><span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}>{condition}</span>{Number(item.quarantine_stock || 0) > 0 && <span className="ml-1 text-[10px] text-slate-500">{Number(item.quarantine_stock).toLocaleString()} quarantined</span>}</td></tr>; })}</tbody></table></div>}
        </section></div>}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div><h2 className="text-base font-bold text-slate-950">Supply manifests</h2><p className="mt-0.5 text-xs text-slate-500">Supply cargo items linked to company-supply trips.</p></div>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
              <label className="relative min-w-0 flex-1 sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search items, trip or destination" className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-rose-400 focus:ring-2 focus:ring-rose-100" /></label>
              <label className="relative"><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | SupplyStatus)} className="h-10 w-full appearance-none rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-sm font-medium text-slate-700 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 sm:w-40"><option value="all">All statuses</option>{STATUS_OPTIONS.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /></label>
            </div>
          </div>

          {loading ? <div className="space-y-3 p-5" aria-label="Loading supply manifests">{[0, 1, 2].map((index) => <div key={index} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}</div>
            : !trips.length ? <div className="px-5 py-14 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500"><Package className="h-6 w-6" /></span><h3 className="mt-4 text-base font-semibold text-slate-900">No company-supply trips found</h3><p className="mx-auto mt-1 max-w-md text-sm leading-6 text-slate-500">Save a Company Supply route in Route Planning. Saved supply routes appear here so you can add and track their manifest items.</p><a href="/vrds/route-planning" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800">Open Route Planning <ArrowRight className="h-4 w-4" /></a></div>
            : !filteredItems.length ? <div className="px-5 py-12 text-center"><Package className="mx-auto h-7 w-7 text-slate-300" /><h3 className="mt-3 text-sm font-semibold text-slate-800">{allItems.length ? "No items match these filters" : "No itemized supplies yet"}</h3><p className="mt-1 text-xs text-slate-500">{allItems.length ? "Adjust the search or status filter." : "Add supply lines to a company-supply trip to track fulfillment."}</p>{!allItems.length && <button type="button" onClick={openAddItem} disabled={storageAvailable === false} className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700 disabled:opacity-50"><Plus className="h-4 w-4" /> Add first item</button>}</div>
            : <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Supply item</th><th className="px-4 py-3">Trip / destination</th><th className="px-4 py-3">Quantity</th><th className="px-4 py-3">Weight</th><th className="px-4 py-3">Receiving team</th><th className="px-4 py-3">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => <tr key={`${item.trip_id}-${item.id}`} className="align-top transition hover:bg-slate-50/70">
                    <td className="max-w-[260px] px-4 py-3.5"><p className="truncate text-sm font-semibold text-slate-900">{item.item_name}</p>{item.description && <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">{item.description}</p>}{item.notes && <p className="mt-1 text-[11px] text-slate-500">Note: {item.notes}</p>}</td>
                    <td className="max-w-[260px] px-4 py-3.5"><a href={`/vrds/missions?trip=${encodeURIComponent(item.trip_id)}`} className="block truncate text-sm font-medium text-slate-800 hover:text-rose-700">{tripTitle(item.trip)}</a><p className="mt-0.5 truncate text-xs text-slate-500">{tripDestination(item.trip)}</p><p className="mt-1 text-[10px] text-slate-400">{item.trip.status ? tripStatusText(item.trip.status) : "Trip status not recorded"}</p></td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-sm font-semibold tabular-nums text-slate-800">{Number(item.quantity)} <span className="font-normal text-slate-500">{item.unit || "unit"}</span></td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-sm tabular-nums text-slate-700">{item.weight_kg == null ? "Not recorded" : `${Number(item.weight_kg)} kg`}</td>
                    <td className="max-w-[180px] px-4 py-3.5 text-sm text-slate-700"><span className="block truncate">{item.receiving_department || "Not specified"}</span>{item.delivery_location && <span className="mt-0.5 block truncate text-xs text-slate-500">{item.delivery_location}</span>}</td>
                    <td className="px-4 py-3.5"><div className="flex min-w-36 flex-col items-start gap-1.5"><span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLES[item.status] || STATUS_STYLES.pending}`}>{STATUS_LABEL[item.status] || tripStatusText(item.status)}</span><select aria-label={`Update ${item.item_name} status`} disabled={updatingItemId === item.id} value={item.status} onChange={(event) => void updateStatus(item.trip_id, item.id, event.target.value as SupplyStatus)} className="max-w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 disabled:opacity-50">{STATUS_OPTIONS.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}</select>{updatingItemId === item.id && <span className="text-[10px] text-slate-400">Saving status…</span>}</div></td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
          {!loading && !!trips.length && <div className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><span>Showing {filteredItems.length} of {allItems.length} itemized supply lines across {trips.length} trips</span><span>{counts.delivered} delivered · {counts.issues} flagged</span></div>}
        </section>

        {isAddOpen && <div className="fixed inset-0 z-[1600] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsAddOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="add-supply-title" className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"><header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-rose-700">Supply manifest</p><h2 id="add-supply-title" className="mt-1 text-lg font-bold text-slate-950">Add supply item</h2><p className="mt-1 text-xs text-slate-500">Add a trackable line to an existing company-supply trip.</p></div><button type="button" onClick={() => setIsAddOpen(false)} aria-label="Close add supply dialog" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button></header>
          <form onSubmit={(event) => void addItem(event)} className="min-h-0 space-y-4 overflow-y-auto p-5">
            <label className="block space-y-1.5"><span className="text-xs font-semibold text-slate-700">Company-supply trip</span><select required value={selectedTripId} onChange={(event) => setSelectedTripId(event.target.value)} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100">{trips.map((row) => <option key={row.trip.id} value={row.trip.id}>{tripTitle(row.trip)} — {tripDestination(row.trip)}</option>)}</select></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700">Warehouse item <span className="text-rose-600">*</span></span>
                <select required value={form.catalog_item_id} onChange={(event) => {
                  const item = catalogItems.find((candidate) => String(candidate.id) === event.target.value);
                  const stock = item ? Math.max(0, Number(item.current_stock || 0) - Number(item.quarantine_stock || 0)) : 0;
                  const knownWeights = item ? Array.from(new Set(allItems.filter((row) => row.item_name.trim().toLowerCase() === String(item.item_name || "").trim().toLowerCase()).map((row) => row.weight_kg == null ? "" : String(row.weight_kg)).filter(Boolean))) : [];
                  setForm((current) => {
                    const requestedQuantity = Number(current.quantity);
                    const quantityStillValid = current.quantity !== "" && Number.isFinite(requestedQuantity) && requestedQuantity > 0 && requestedQuantity <= stock;
                    return {
                      ...current,
                      catalog_item_id: event.target.value,
                      quantity: quantityStillValid ? current.quantity : "",
                      weight_kg: knownWeights.length === 1 ? knownWeights[0] : "",
                    };
                  });
                }} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100">
                  <option value="">Choose an active item with stock</option>
                  {availableCatalogItems.map((item) => <option key={String(item.id)} value={String(item.id)}>{item.item_code ? `${item.item_code} — ` : ""}{item.item_name} · {Math.max(0, Number(item.current_stock || 0) - Number(item.quarantine_stock || 0))} {item.unit || "unit"} available</option>)}
                </select>
                {selectedCatalogItem && <span className="block text-[11px] text-slate-500">Warehouse stock snapshot: {selectedStockAvailable} {selectedCatalogItem.unit || "unit"}. Adding a manifest line does not reserve stock.</span>}
                {!availableCatalogItems.length && <span className="block text-[11px] text-amber-700">No active warehouse items with available stock were found.</span>}
              </label>
              <label className="space-y-1.5"><span className="text-xs font-semibold text-slate-700">Quantity <span className="text-rose-600">*</span></span><select required disabled={!selectedCatalogItem || !quantityOptions.length} value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 disabled:bg-slate-50 disabled:text-slate-400"><option value="">Choose quantity</option>{quantityOptions.map((quantity) => <option key={quantity} value={String(quantity)}>{quantity} {selectedCatalogItem?.unit || "unit"}</option>)}</select></label>
              <label className="space-y-1.5"><span className="text-xs font-semibold text-slate-700">Unit</span><select aria-label="Inventory unit" disabled={!selectedCatalogItem} value={selectedCatalogItem?.unit || "unit"} onChange={() => undefined} className="h-10 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-700 disabled:text-slate-400"><option value={selectedCatalogItem?.unit || "unit"}>{selectedCatalogItem?.unit || "Selected item unit"}</option></select></label>
              <label className="space-y-1.5"><span className="text-xs font-semibold text-slate-700">Weight (kg)</span><select value={form.weight_kg} onChange={(event) => setForm((current) => ({ ...current, weight_kg: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"><option value="">Not recorded</option>{itemWeightOptions.map((weight) => <option key={weight} value={weight}>{weight} kg (previously recorded)</option>)}</select></label>
              <label className="space-y-1.5"><span className="text-xs font-semibold text-slate-700">Receiving department</span><select value={form.receiving_department} onChange={(event) => setForm((current) => ({ ...current, receiving_department: event.target.value }))} className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"><option value="">Not specified</option>{departmentOptions.map((department) => <option key={department} value={department}>{department}</option>)}</select></label>
              <label className="space-y-1.5 sm:col-span-2"><span className="text-xs font-semibold text-slate-700">Item description</span><textarea maxLength={300} rows={2} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} placeholder="Add item details" className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100" /></label>
              <label className="space-y-1.5 sm:col-span-2"><span className="text-xs font-semibold text-slate-700">Handling notes</span><textarea maxLength={500} rows={2} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Add instructions for handling or receiving" className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100" /></label>
            </div>
            {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p>}
            <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setIsAddOpen(false)} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button><button type="submit" disabled={saving || !form.catalog_item_id || !form.quantity} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-wait disabled:bg-slate-300">{saving ? <><RefreshCw className="h-4 w-4 animate-spin" /> Saving</> : <><Plus className="h-4 w-4" /> Add to manifest</>}</button></footer>
          </form>
        </section></div>}
      </main>
      <GlobalFooter />
    </div>
  );
}
