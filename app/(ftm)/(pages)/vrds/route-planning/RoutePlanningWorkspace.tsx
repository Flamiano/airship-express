"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  GripVertical,
  Layers,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { fetchJson } from "../../../lib/api";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";
import type { OptimizationMode } from "../../../lib/optimize";
import { isWithinMetroManila, METRO_MANILA_BOUNDS } from "../../../lib/metroManilaGeo";
import { canCollectParcelOnRoute } from "../../../lib/routeParcelEligibility";
import type { LeafletMarker } from "../../../components/map/LeafletMap";
import { SkeletonMap } from "../../../components/global/PageSkeleton";

const LeafletMap = dynamic(() => import("../../../components/map/LeafletMap"), {
  ssr: false,
  loading: () => <SkeletonMap className="h-full min-h-[380px] w-full" />,
});

type LatLng = { lat: number; lng: number };
type TransportPurpose = "company_supply" | "business_parcel";
type RouteType =
  | "Hub-to-Hub"
  | "Warehouse-to-Warehouse"
  | "Warehouse-to-House"
  | "House-to-House"
  | "Hub-to-House"
  | "Custom Route";
type LocationKind = "hub" | "warehouse" | "customer" | "pickup" | "delivery" | "custom";
type ParcelEvent = {
  parcelId: string;
  trackingNumber: string;
  kind: "pickup" | "delivery";
  weightKg?: number;
};
type RoutePoint = {
  locationId: string;
  kind: LocationKind;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  parcelEvents?: ParcelEvent[];
};
type RouteStop = RoutePoint & {
  id: string;
  purpose: string;
  arrival: string;
  departure: string;
  durationMinutes: number;
  instructions: string;
  parcelReference: string;
  weightKg?: number | null;
};
type LocationOption = {
  id: string;
  name: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
  is_active?: boolean | null;
};
type ParcelRecord = {
  id: string;
  [key: string]: unknown;
  status?: string | null;
  tracking_number?: string | null;
  trackingNumber?: string | null;
  pickup_address?: string | null;
  pickupAddress?: string | null;
  pickup_location?: string | null;
  pickupLocation?: string | null;
  sender_address?: string | null;
  senderAddress?: string | null;
  dropoff_location?: string | null;
  dropoffLocation?: string | null;
  delivery_address?: string | null;
  deliveryAddress?: string | null;
  destination?: string | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  pickup_latitude?: number | null;
  pickup_longitude?: number | null;
  dest_lat?: number | null;
  dest_lng?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  lat?: number | null;
  lng?: number | null;
  courier?: string | null;
  weight_kg?: number | null;
  parcel_type?: string | null;
  parcelType?: string | null;
  notes?: string | null;
  route_plan_id?: string | null;
  routePlanId?: string | null;
};
type FleetVehicle = {
  id: string;
  plate_number?: string;
  vehicle_type?: string;
  name?: string;
  courier?: string | null;
  courierId?: string | null;
  capacityKg?: number;
  capacity_kg?: number;
  status?: string;
  availability?: string;
  active_trip?: unknown | null;
  trip_data_available?: boolean;
  fuelEfficiencyKmPerL?: number | null;
};
type Optimization = {
  engine?: string | null;
  fallback?: boolean;
  fallbackReason?: string | null;
  optimizedAt?: string | null;
  distanceKm?: number | null;
  osrmDistanceKm?: number | null;
  durationMinutes?: number | null;
  osrmDurationMinutes?: number | null;
  [key: string]: unknown;
};
type RoutePlanDetails = {
  transport_purpose?: string | null;
  purpose?: string | null;
  route_type?: string | null;
  routeType?: string | null;
  display_status?: string | null;
  origin?: RoutePoint;
  destination?: RoutePoint;
  stops?: RouteStop[];
  vehicle_type?: string | null;
  supply_manifest?: unknown;
  supply_category?: unknown;
  supply_units?: unknown;
  priority?: unknown;
  cargo_weight_kg?: unknown;
  notes?: unknown;
  optimization?: Optimization | null;
  [key: string]: unknown;
};
type RoutePlan = {
  id?: string | number | null;
  name?: string | null;
  route_name?: string | null;
  status?: string | null;
  route_details?: RoutePlanDetails | null;
  routeDetails?: RoutePlanDetails | null;
  transport_purpose?: string | null;
  purpose?: string | null;
  route_type?: string | null;
  route_geojson?: { route_geometry?: { coordinates?: unknown } | null } | null;
  routeGeojson?: { route_geometry?: { coordinates?: unknown } | null } | null;
  delivery_destinations?: unknown[] | null;
  parcel_ids?: unknown[] | null;
  vehicle_type?: string | null;
  scheduled_at?: unknown;
  expected_arrival?: unknown;
  notes?: string | null;
  [key: string]: unknown;
};
type SearchResult = {
  display_name?: string;
  name?: string;
  lat?: string | number;
  lon?: string | number;
  properties?: { name?: string; lat?: number; lon?: number };
  geometry?: { coordinates?: number[] };
};

type RouteForm = {
  id: string | null;
  name: string;
  purpose: TransportPurpose;
  routeType: RouteType;
  vehicleType: string;
  optimizationMode: OptimizationMode;
  vehicleId: string;
  driverId: string;
  parcelIds: string[];
  supplyManifest: string;
  supplyCategory: string;
  supplyUnits: string;
  origin: RoutePoint;
  destination: RoutePoint;
  stops: RouteStop[];
  scheduledAt: string;
  expectedArrival: string;
  priority: string;
  loadKg: string;
  notes: string;
  status: string;
  optimization: Optimization | null;
  polyline: LatLng[];
};

type TripWorkspaceItem = {
  tripId: string;
  label: string;
  form: RouteForm;
  selectedStopId: string | null;
  roadError: string;
  formError: string;
  lastSavedAt: string | null;
};

const ROUTE_TYPES: Array<{ value: RouteType; origin: LocationKind; destination: LocationKind }> = [
  { value: "Hub-to-Hub", origin: "hub", destination: "hub" },
  { value: "Warehouse-to-Warehouse", origin: "warehouse", destination: "warehouse" },
  { value: "Warehouse-to-House", origin: "warehouse", destination: "customer" },
  { value: "House-to-House", origin: "customer", destination: "customer" },
  { value: "Hub-to-House", origin: "hub", destination: "customer" },
  { value: "Custom Route", origin: "custom", destination: "custom" },
];

const VEHICLE_TYPE_PRESETS: Array<{
  value: string;
  label: string;
  shortLabel: string;
  defaultCapacityKg: number;
  defaultEfficiencyKmPerL: number;
  summary: string;
}> = [
  {
    value: "Van",
    label: "Delivery Van",
    shortLabel: "Van",
    defaultCapacityKg: 800,
    defaultEfficiencyKmPerL: 11,
    summary: "Multi-stop business parcels & medium warehouse transfers",
  },
  {
    value: "Motorcycle",
    label: "Motorcycle",
    shortLabel: "Moto",
    defaultCapacityKg: 25,
    defaultEfficiencyKmPerL: 42,
    summary: "Agile small-parcel & light supply runs in dense NCR streets",
  },
  {
    value: "Light Truck",
    label: "Light Truck",
    shortLabel: "Light",
    defaultCapacityKg: 2500,
    defaultEfficiencyKmPerL: 7.5,
    summary: "Consolidated company supplies & high-volume shipments",
  },
  {
    value: "Heavy Truck",
    label: "Heavy Truck",
    shortLabel: "Heavy",
    defaultCapacityKg: 8000,
    defaultEfficiencyKmPerL: 4.5,
    summary: "Bulk warehouse equipment, pallets & heavy facility transfers",
  },
];

const HUB_POINT: RoutePoint = {
  locationId: "airship-binondo",
  kind: "hub",
  name: "Airship Express Hub - Binondo, Manila",
  address: "Binondo, Manila, Metro Manila, Philippines",
  lat: 14.5995,
  lng: 120.9745,
};

const PLAN_STATUSES = [
  "Draft",
  "Scheduled",
  "Active",
  "In Progress",
  "Completed",
  "Cancelled",
] as const;

const STATUS_STYLES: Record<string, string> = {
  draft: "border-slate-200 bg-slate-50 text-slate-600",
  planned: "border-sky-200 bg-sky-50 text-sky-700",
  scheduled: "border-sky-200 bg-sky-50 text-sky-700",
  assigned: "border-pink-200 bg-pink-50 text-pink-700",
  vehicle_assigned: "border-pink-200 bg-pink-50 text-pink-700",
  driver_assigned: "border-pink-200 bg-pink-50 text-pink-700",
  ready: "border-pink-200 bg-pink-50 text-pink-700",
  active: "border-amber-200 bg-amber-50 text-amber-700",
  in_progress: "border-amber-200 bg-amber-50 text-amber-700",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  completed_with_remaining: "border-emerald-200 bg-emerald-50 text-emerald-700",
  cancelled: "border-rose-200 bg-rose-50 text-rose-700",
  failed: "border-rose-200 bg-rose-50 text-rose-700",
  booked: "border-blue-200 bg-blue-50 text-blue-700",
  picked_up: "border-amber-200 bg-amber-50 text-amber-800",
  in_transit: "border-sky-200 bg-sky-50 text-sky-800",
  delayed: "border-rose-200 bg-rose-50 text-rose-700",
  delivered: "border-emerald-200 bg-emerald-50 text-emerald-700",
  collected: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

const DEFAULT_HUBS: LocationOption[] = [
  {
    id: HUB_POINT.locationId,
    name: HUB_POINT.name,
    address: HUB_POINT.address,
    latitude: HUB_POINT.lat,
    longitude: HUB_POINT.lng,
  },
];

function dateInputValue(date = new Date()) {
  const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return adjusted.toISOString().slice(0, 16);
}

function pointFromLocation(location: LocationOption, kind: LocationKind): RoutePoint {
  return {
    locationId: location.id,
    kind,
    name: location.name,
    address: location.address,
    lat: location.latitude == null ? null : Number(location.latitude),
    lng: location.longitude == null ? null : Number(location.longitude),
  };
}

function blankPoint(kind: LocationKind = "custom"): RoutePoint {
  return { locationId: "", kind, name: "", address: "", lat: null, lng: null };
}

function createStop(
  kind: LocationKind = "delivery",
  purpose: TransportPurpose = "business_parcel"
): RouteStop {
  const defaultPurpose =
    purpose === "company_supply"
      ? kind === "pickup" || kind === "warehouse"
        ? "Supply dispatch / pickup"
        : "Facility / branch delivery"
      : kind === "pickup"
        ? "Parcel pickup"
        : "Delivery";
  return {
    ...blankPoint(kind),
    id: `stop-${crypto.randomUUID()}`,
    purpose: defaultPurpose,
    arrival: "",
    departure: "",
    durationMinutes: 10,
    instructions: "",
    parcelReference: "",
    weightKg: null,
  };
}

function statusLabel(raw: unknown) {
  const status = String(raw || "draft").toLowerCase();
  if (status === "planned") return "Scheduled";
  if (["vehicle_assigned", "driver_assigned", "ready", "assigned"].includes(status)) {
    return "Scheduled";
  }
  if (status === "active") return "Active";
  if (status === "in_progress") return "In Progress";
  if (status === "completed_with_remaining") return "Completed";
  return status.replace(/_/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
}

function statusCode(raw: string) {
  if (raw === "Scheduled") return "planned";
  if (raw === "Active") return "active";
  if (raw === "In Progress") return "in_progress";
  if (raw === "Completed") return "completed";
  if (raw === "Cancelled") return "cancelled";
  return "draft";
}

function routePoints(form: RouteForm): RoutePoint[] {
  return [form.origin, ...form.stops, form.destination];
}

function validPoint(point: RoutePoint) {
  return Boolean(
    point.name.trim() &&
      point.address.trim() &&
      !/^(resolving address|address unavailable)/i.test(point.address.trim()) &&
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lng) &&
      Math.abs(Number(point.lat)) <= 90 &&
      Math.abs(Number(point.lng)) <= 180 &&
      !(Number(point.lat) === 0 && Number(point.lng) === 0)
  );
}

function addressFromReverseGeocode(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const payload = value as Record<string, unknown>;
  const feature = Array.isArray(payload.features)
    ? payload.features.find((item) => item && typeof item === "object") as Record<string, unknown> | undefined
    : undefined;
  const properties = (feature?.properties && typeof feature.properties === "object"
    ? feature.properties
    : payload) as Record<string, unknown>;
  const displayName = String(properties.display_name || properties.formatted || "").trim();
  if (displayName) return displayName;

  const street = [properties.house_number || properties.housenumber, properties.road || properties.street]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
  const parts = [
    street,
    properties.name,
    properties.neighbourhood || properties.neighborhood,
    properties.suburb || properties.city_district || properties.district,
    properties.city || properties.town || properties.municipality,
    properties.state || properties.region,
    properties.postcode,
    properties.country,
  ].map((part) => String(part || "").trim()).filter(Boolean);
  return [...new Set(parts)].join(", ");
}

function cargoLoadForRoute(form: RouteForm, parcelById: Map<string, ParcelRecord>) {
  const manualLoad = Number(form.loadKg);
  if (Number.isFinite(manualLoad) && manualLoad > 0) {
    return { loadKg: manualLoad, complete: true };
  }

  const weights =
    form.purpose === "company_supply"
      ? form.stops.map((stop) => Number(stop.weightKg))
      : form.parcelIds.map((id) => Number(parcelById.get(id)?.weight_kg));
  const validWeights = weights.filter((weight) => Number.isFinite(weight) && weight > 0);
  return {
    loadKg: validWeights.reduce((total, weight) => total + weight, 0),
    complete: validWeights.length === weights.length,
  };
}

function preservesParcelEventOrder(
  origin: RoutePoint,
  stops: RouteStop[],
  destination: RoutePoint,
  parcelIds: string[]
) {
  const sequence = [origin, ...stops, destination];
  return parcelIds.every((parcelId) => {
    const pickupIndex = sequence.findIndex((point) =>
      point.parcelEvents?.some((event) => event.parcelId === parcelId && event.kind === "pickup")
    );
    const deliveryIndex = sequence.findIndex((point) =>
      point.parcelEvents?.some((event) => event.parcelId === parcelId && event.kind === "delivery")
    );
    return pickupIndex < 0 || deliveryIndex < 0 || pickupIndex < deliveryIndex;
  });
}

function parcelLocation(parcel: ParcelRecord, kind: ParcelEvent["kind"]): RoutePoint | null {
  const row = parcel as Record<string, unknown>;
  const firstValue = (...keys: string[]) =>
    keys.map((key) => row[key]).find((value) => value != null && String(value).trim()) as
      | string
      | number
      | undefined;
  const isPickup = kind === "pickup";
  const address = firstValue(
    ...(isPickup
      ? [
          "pickup_address",
          "pickupAddress",
          "pickup_location",
          "pickupLocation",
          "sender_address",
          "senderAddress",
          "origin_address",
          "originAddress",
        ]
      : [
          "dropoff_location",
          "dropoffLocation",
          "delivery_address",
          "deliveryAddress",
          "destination",
          "destination_address",
          "destinationAddress",
          "address",
        ])
  );
  if (!address) return null;
  const latitude = Number(
    firstValue(
      ...(isPickup
        ? [
            "pickup_lat",
            "pickup_latitude",
            "pickupLat",
            "pickupLatitude",
            "origin_lat",
            "originLatitude",
          ]
        : [
            "dest_lat",
            "destLat",
            "dropoff_latitude",
            "dropoffLatitude",
            "delivery_lat",
            "deliveryLatitude",
            "latitude",
            "lat",
          ])
    )
  );
  const longitude = Number(
    firstValue(
      ...(isPickup
        ? [
            "pickup_lng",
            "pickup_longitude",
            "pickupLng",
            "pickupLongitude",
            "origin_lng",
            "originLongitude",
          ]
        : [
            "dest_lng",
            "destLng",
            "dropoff_longitude",
            "dropoffLongitude",
            "delivery_lng",
            "deliveryLongitude",
            "longitude",
            "lng",
          ])
    )
  );
  const name = firstValue(
    ...(isPickup
      ? ["pickup_name", "pickupName", "sender_name", "senderName"]
      : ["recipient_name", "recipientName", "dropoff_name", "dropoffName"])
  );
  return {
    locationId: `parcel:${parcel.id}:${kind}`,
    kind: isPickup ? "pickup" : "delivery",
    name: String(
      name || String(address).split(",")[0] || (isPickup ? "Parcel pickup" : "Parcel delivery")
    ),
    address: String(address),
    lat: Number.isFinite(latitude) ? latitude : null,
    lng: Number.isFinite(longitude) ? longitude : null,
  };
}

function planDetails(plan: RoutePlan) {
  return plan.route_details || plan.routeDetails || {};
}

function inferPurposeFromPlan(plan: RoutePlan): TransportPurpose {
  const details = planDetails(plan);
  const explicit = String(
    details.transport_purpose || details.purpose || plan.transport_purpose || plan.purpose || ""
  ).toLowerCase();
  if (explicit.includes("supply") || explicit.includes("company")) return "company_supply";
  if (explicit.includes("parcel") || explicit.includes("business")) return "business_parcel";
  const rType = String(details.route_type || details.routeType || plan.route_type || "");
  if (rType === "Warehouse-to-Warehouse") return "company_supply";
  return "business_parcel";
}

function toLatLng(point: RoutePoint): LatLng | null {
  return validPoint(point) ? { lat: Number(point.lat), lng: Number(point.lng) } : null;
}

function formatKm(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? `${n.toFixed(1)} km` : "—";
}

function formatDuration(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes < 0) return "—";
  if (minutes > 0 && minutes < 1) return "<1 min";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${Math.ceil(minutes % 60)}m` : `${Math.max(0, Math.ceil(minutes))} min`;
}

function formatDate(value: unknown) {
  if (!value) return "Unscheduled";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime())
    ? "Unscheduled"
    : date.toLocaleString("en-PH", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function operationDateKey(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function scheduledOperationLabel(plan: RoutePlan, now: number) {
  const status = String(plan.status || "").trim().toLowerCase().replace(/[ -]+/g, "_");
  if (/complete|delivered/.test(status)) return "Completed";
  if (/active|progress|in_transit|started|dispatched/.test(status)) return "In progress";
  const scheduledAt = new Date(String(plan.scheduled_at || "")).getTime();
  return Number.isFinite(scheduledAt) && scheduledAt <= now ? "Due · needs operation" : "Upcoming today";
}

function mapRouteStatusToUi(plan: RoutePlan) {
  const detailStatus = planDetails(plan).display_status;
  return String(detailStatus || statusLabel(plan.status));
}

function newForm(purpose: TransportPurpose = "business_parcel"): RouteForm {
  return {
    id: null,
    name: "",
    purpose,
    routeType: purpose === "company_supply" ? "Warehouse-to-Warehouse" : "Hub-to-Hub",
    vehicleType: purpose === "company_supply" ? "Light Truck" : "Van",
    optimizationMode: "fastest",
    vehicleId: "",
    driverId: "",
    parcelIds: [],
    supplyManifest: "",
    supplyCategory: "Operational Supplies",
    supplyUnits: "",
    origin: { ...HUB_POINT },
    destination: blankPoint(purpose === "company_supply" ? "warehouse" : "hub"),
    stops: [],
    scheduledAt: dateInputValue(),
    expectedArrival: "",
    priority: "normal",
    loadKg: "",
    notes: "",
    status: "draft",
    optimization: null,
    polyline: [],
  };
}

function createTripWorkspaceItem(
  index: number,
  purpose: TransportPurpose = "business_parcel"
): TripWorkspaceItem {
  return {
    tripId: `trip-${crypto.randomUUID()}`,
    label: `Trip ${index}`,
    form: newForm(purpose),
    selectedStopId: null,
    roadError: "",
    formError: "",
    lastSavedAt: null,
  };
}

function cloneFormForTrip(source: RouteForm): RouteForm {
  return {
    ...source,
    id: null,
    name: source.name ? `${source.name} (Copy)` : "",
    parcelIds: [...source.parcelIds],
    origin: {
      ...source.origin,
      parcelEvents: source.origin.parcelEvents ? [...source.origin.parcelEvents] : undefined,
    },
    destination: {
      ...source.destination,
      parcelEvents: source.destination.parcelEvents ? [...source.destination.parcelEvents] : undefined,
    },
    stops: source.stops.map((stop) => ({
      ...stop,
      id: `stop-${crypto.randomUUID()}`,
      parcelEvents: stop.parcelEvents ? [...stop.parcelEvents] : undefined,
    })),
    optimization: source.optimization ? { ...source.optimization } : null,
    polyline: source.polyline.map((pt) => ({ ...pt })),
  };
}

function WaypointInputRow({
  roleLabel,
  point,
  locations,
  searchResults,
  searchBusy,
  targetId,
  placingTarget,
  canMoveUp,
  canMoveDown,
  onChange,
  onChooseLocation,
  onSearch,
  onChooseResult,
  onPlace,
  onMoveUp,
  onMoveDown,
  onRemove,
  dragHandleProps,
}: {
  roleLabel: string;
  point: RoutePoint;
  locations: LocationOption[];
  searchResults: SearchResult[];
  searchBusy: boolean;
  targetId: string;
  placingTarget: string | null;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onChange: (next: RoutePoint) => void;
  onChooseLocation: (location: LocationOption) => void;
  onSearch: () => void;
  onChooseResult: (result: SearchResult) => void;
  onPlace: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove?: () => void;
  dragHandleProps?: React.HTMLAttributes<HTMLSpanElement>;
}) {
  const [expanded, setExpanded] = useState(false);
  const searchRef = useRef(onSearch);
  useEffect(() => {
    searchRef.current = onSearch;
  }, [onSearch]);

  useEffect(() => {
    const query = point.address.trim();
    if (point.locationId || query.length < 3) return;
    const timeout = window.setTimeout(() => searchRef.current(), 320);
    return () => window.clearTimeout(timeout);
  }, [point.address, point.locationId, targetId]);

  const hasCoords =
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    !(Number(point.lat) === 0 && Number(point.lng) === 0);
  const insideNcr = hasCoords ? isWithinMetroManila(point.lat, point.lng) : true;
  const isPlacing = placingTarget === targetId;

  return (
    <div className="space-y-1">
      <div
        className={`group flex items-center gap-1 rounded-lg border px-2.5 py-1.5 transition ${
          hasCoords && !insideNcr
            ? "border-rose-300 bg-rose-50/40"
            : isPlacing
              ? "border-blue-600 bg-blue-50/40 ring-1 ring-blue-600"
              : "border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-1 focus-within:ring-blue-600"
        }`}
      >
        {dragHandleProps && (
          <span
            {...dragHandleProps}
            title="Drag to reorder stop"
            className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing"
          >
            <GripVertical size={13} />
          </span>
        )}

        <input
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={searchResults.length > 0}
          aria-controls={`${targetId}-suggestions`}
          aria-label={roleLabel}
          value={point.address}
          onChange={(event) =>
            onChange({
              ...point,
              address: event.target.value,
              name: event.target.value.split(",")[0] || "",
              locationId: "",
              lat: null,
              lng: null,
            })
          }
          placeholder={roleLabel}
          className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
        />

        {onMoveUp && (
          <button
            type="button"
            disabled={!canMoveUp}
            onClick={onMoveUp}
            aria-label="Move stop up"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
          >
            <ArrowUp size={12} />
          </button>
        )}

        {onMoveDown && (
          <button
            type="button"
            disabled={!canMoveDown}
            onClick={onMoveDown}
            aria-label="Move stop down"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
          >
            <ArrowDown size={12} />
          </button>
        )}

        <button
          type="button"
          onClick={onPlace}
          aria-pressed={isPlacing}
          title={isPlacing ? "Click on map to place" : "Place on map"}
          className={`rounded p-1 transition ${
            isPlacing
              ? "bg-blue-600 text-white"
              : "text-slate-400 hover:bg-slate-100 hover:text-blue-600"
          }`}
        >
          <MapPin size={13} />
        </button>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          title="Place details & saved hub"
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
            expanded
              ? "bg-slate-200 text-slate-800"
              : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          }`}
        >
          Pin
        </button>

        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove stop"
            className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {searchBusy && (
        <p role="status" className="px-1 text-[10px] text-slate-400">
          Finding Metro Manila addresses…
        </p>
      )}

      <div
        id={`${targetId}-suggestions`}
        role="listbox"
        aria-label={`${roleLabel} address suggestions`}
        hidden={searchResults.length === 0}
        className="max-h-36 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-md"
      >
        {searchResults.map((result, index) => (
          <button
            key={`${result.lat}-${result.lon}-${index}`}
            type="button"
            role="option"
            aria-selected="false"
            onClick={() => onChooseResult(result)}
            className="block w-full rounded px-2 py-1.5 text-left text-[11px] leading-snug text-slate-700 hover:bg-blue-50 hover:text-blue-900 focus:bg-blue-50 focus:outline-none"
          >
            {result.display_name ||
              result.name ||
              result.properties?.name ||
              "Address suggestion"}
          </button>
        ))}
      </div>

      {hasCoords && !insideNcr && (
        <p className="px-1 text-[10px] font-medium text-rose-600">
          Outside Metro Manila boundaries ({Number(point.lat).toFixed(4)},{" "}
          {Number(point.lng).toFixed(4)}).
        </p>
      )}

      {expanded && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/90 p-2.5 text-[11px]">
          <div className="grid grid-cols-2 gap-2">
            <label className="font-medium text-slate-600">
              Type
              <select
                value={point.kind}
                onChange={(event) =>
                  onChange({
                    ...point,
                    kind: event.target.value as LocationKind,
                    locationId: "",
                  })
                }
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="hub">Parcel hub</option>
                <option value="warehouse">Warehouse</option>
                <option value="customer">Customer / branch</option>
                <option value="pickup">Pickup point</option>
                <option value="delivery">Delivery point</option>
                <option value="custom">Custom</option>
              </select>
            </label>

            <label className="font-medium text-slate-600">
              Saved FTM Hub
              <select
                value={point.locationId.startsWith("geocode:") ? "" : point.locationId}
                onChange={(event) => {
                  const found = locations.find((location) => location.id === event.target.value);
                  if (found) onChooseLocation(found);
                  else onChange({ ...point, locationId: "" });
                }}
                className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
              >
                <option value="">Manual / Search</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block font-medium text-slate-600">
            Place label
            <input
              value={point.name}
              onChange={(event) =>
                onChange({
                  ...point,
                  name: event.target.value,
                  locationId: point.locationId.startsWith("geocode:") ? point.locationId : "",
                })
              }
              placeholder="Hub, branch, or recipient name"
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            />
          </label>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const key = status.toLowerCase().replace(/ /g, "_");
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
        STATUS_STYLES[key] || STATUS_STYLES.draft
      }`}
    >
      {status}
    </span>
  );
}

function PurposeBadge({ purpose }: { purpose: TransportPurpose }) {
  return purpose === "company_supply" ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
      <Building2 size={10} /> Company Supply
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
      <Package size={10} /> Business Parcel
    </span>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-sm sm:items-center sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="route-modal-title"
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl"
      >
        <header className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 id="route-modal-title" className="text-base font-bold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X size={16} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export default function RoutePlanningWorkspace() {
  const [plans, setPlans] = useState<RoutePlan[]>([]);
  const [todayKey, setTodayKey] = useState("");
  const [scheduleClock, setScheduleClock] = useState(() => Date.now());
  const [allVehicles, setAllVehicles] = useState<FleetVehicle[]>([]);
  const [vehicleAvailabilityKnown, setVehicleAvailabilityKnown] = useState(false);
  const [allParcels, setAllParcels] = useState<ParcelRecord[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>(DEFAULT_HUBS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [parcelLoadError, setParcelLoadError] = useState("");
  const [saveWarning, setSaveWarning] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");
  const [activeTab, setActiveTab] = useState<"workspace" | "management">("workspace");

  const initialTrip = useMemo(() => createTripWorkspaceItem(1, "business_parcel"), []);
  const [trips, setTrips] = useState<TripWorkspaceItem[]>([initialTrip]);
  const [activeTripId, setActiveTripId] = useState<string>(initialTrip.tripId);
  const [mapScope, setMapScope] = useState<"active" | "all">("active");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showOptions, setShowOptions] = useState(false);
  const [showParcelsDrawer, setShowParcelsDrawer] = useState(false);
  const [showMapLayers, setShowMapLayers] = useState(false);
  const [refreshTilesKey, setRefreshTilesKey] = useState(0);
  const [mapResetKey, setMapResetKey] = useState(0);
  const [draggedStopIndex, setDraggedStopIndex] = useState<number | null>(null);
  const [mapFocusRefresh, setMapFocusRefresh] = useState(0);
  const [optimizingAll, setOptimizingAll] = useState(false);

  const activeTrip = useMemo(
    () => trips.find((t) => t.tripId === activeTripId) || trips[0] || initialTrip,
    [trips, activeTripId, initialTrip]
  );

  const form = activeTrip.form;
  const roadError = activeTrip.roadError;
  const formError = activeTrip.formError;
  const selectedStopId = activeTrip.selectedStopId;
  const [routingRoads, setRoutingRoads] = useState(false);

  useEffect(() => {
    const refreshScheduleClock = () => {
      const now = Date.now();
      setScheduleClock(now);
      setTodayKey(operationDateKey(new Date(now)));
    };
    refreshScheduleClock();
    const interval = window.setInterval(refreshScheduleClock, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const todayScheduledPlans = useMemo(() => plans
    .filter((plan) => {
      if (!plan.scheduled_at || !todayKey) return false;
      const scheduledAt = new Date(String(plan.scheduled_at));
      if (!Number.isFinite(scheduledAt.getTime()) || operationDateKey(scheduledAt) !== todayKey) return false;
      return !/cancel/.test(String(plan.status || "").toLowerCase());
    })
    .sort((a, b) => new Date(String(a.scheduled_at)).getTime() - new Date(String(b.scheduled_at)).getTime()),
  [plans, todayKey]);

  const updateActiveTrip = useCallback(
    (updater: (prev: TripWorkspaceItem) => TripWorkspaceItem) => {
      setTrips((prevTrips) =>
        prevTrips.map((t) => (t.tripId === activeTrip.tripId ? updater(t) : t))
      );
    },
    [activeTrip.tripId]
  );

  const setForm = useCallback(
    (next: RouteForm | ((prev: RouteForm) => RouteForm)) => {
      setRoutingRoads(false);
      updateActiveTrip((prev) => {
        const nextForm = typeof next === "function" ? next(prev.form) : next;
        const routePointCount = routePoints(nextForm).filter(validPoint).length;
        const routeSequence = (value: RouteForm) =>
          JSON.stringify(routePoints(value).map((point) => [point.lat, point.lng]));
        const routeChanged = routeSequence(nextForm) !== routeSequence(prev.form);
        const hasNewOptimization =
          Boolean(nextForm.optimization?.optimizedAt) &&
          nextForm.optimization?.optimizedAt !== prev.form.optimization?.optimizedAt;
        const loadedAnotherPlan = Boolean(nextForm.id && nextForm.id !== prev.form.id);
        const shouldInvalidateRoute = routeChanged && !hasNewOptimization && !loadedAnotherPlan;
        const safeForm = shouldInvalidateRoute
          ? { ...nextForm, optimization: null, polyline: [] }
          : nextForm;
        return {
          ...prev,
          form:
            routePointCount < 2 && nextForm.polyline.length
              ? { ...safeForm, polyline: [] }
              : safeForm,
          roadError: routePointCount < 2 || routeChanged ? "" : prev.roadError,
        };
      });
    },
    [setRoutingRoads, updateActiveTrip]
  );

  const setRoadError = useCallback(
    (msg: string) => updateActiveTrip((prev) => ({ ...prev, roadError: msg })),
    [updateActiveTrip]
  );

  const setFormError = useCallback(
    (msg: string) => updateActiveTrip((prev) => ({ ...prev, formError: msg })),
    [updateActiveTrip]
  );

  const setSelectedStopId = useCallback(
    (id: string | null) => updateActiveTrip((prev) => ({ ...prev, selectedStopId: id })),
    [updateActiveTrip]
  );

  const [searchResults, setSearchResults] = useState<Record<string, SearchResult[]>>({});
  const [searchBusy, setSearchBusy] = useState<string | null>(null);
  const searchSequence = useRef<Record<string, number>>({});
  const [placingTarget, setPlacingTarget] = useState<string | null>(null);
  const [resolvingPinIds, setResolvingPinIds] = useState<string[]>([]);
  const [optimizing, setOptimizing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inspectPlan, setInspectPlan] = useState<RoutePlan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoutePlan | null>(null);
  const [deletingPlan, setDeletingPlan] = useState(false);

  const [savedRouteQuery, setSavedRouteQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [routeTypeFilter, setRouteTypeFilter] = useState("all");
  const [purposeFilter, setPurposeFilter] = useState<"all" | TransportPurpose>("all");

  const [parcelQuery, setParcelQuery] = useState("");
  const [parcelStatusFilter, setParcelStatusFilter] = useState("all");

  const loadData = useCallback(async () => {
    try {
      const [planRows, vehicleRows, locationRows, parcelRows] = await Promise.all([
        fetchJson("/api/route-plans?includeClosed=true", { cache: "no-store" }),
        fetchJson("/api/vehicles?include_assignments=true", { cache: "no-store" }).catch(() => null),
        fetchJson("/api/route-locations", { cache: "no-store" }).catch(() => []),
        fetchJson("/api/parcels?history=true", { cache: "no-store" }).catch((error) => ({
          error:
            error instanceof Error ? error.message : "Unable to load Parcel Management data.",
        })),
      ]);
      setPlans(Array.isArray(planRows) ? planRows : []);
      setAllVehicles(Array.isArray(vehicleRows) ? vehicleRows : []);
      setVehicleAvailabilityKnown(
        Array.isArray(vehicleRows) && vehicleRows.every((vehicle: FleetVehicle) => vehicle.trip_data_available !== false)
      );
      setLocations(Array.isArray(locationRows) && locationRows.length ? locationRows : DEFAULT_HUBS);
      setAllParcels(Array.isArray(parcelRows) ? parcelRows : []);
      setParcelLoadError(
        Array.isArray(parcelRows)
          ? ""
          : String(parcelRows?.error || "Unable to load Parcel Management data.")
      );
      setLoadError("");
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Unable to load route planning data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  function resetRouteCreationState() {
    Object.keys(searchSequence.current).forEach((target) => {
      searchSequence.current[target] += 1;
    });
    const fresh = createTripWorkspaceItem(1, form.purpose);
    setTrips([fresh]);
    setActiveTripId(fresh.tripId);
    setSavedRouteQuery("");
    setStatusFilter("all");
    setRouteTypeFilter("all");
    setPurposeFilter("all");
    setSearchResults({});
    setSearchBusy(null);
    setPlacingTarget(null);
    setRoutingRoads(false);
    setOptimizing(false);
    setParcelQuery("");
    setParcelStatusFilter("all");
    setNotice("Workspace reset to a fresh unsaved trip preview.");
  }

  function handleAddTrip() {
    const nextIdx = trips.length + 1;
    const item = createTripWorkspaceItem(nextIdx, form.purpose);
    setTrips((prev) => [...prev, item]);
    setActiveTripId(item.tripId);
    setNotice(`${item.label} added to multi-trip planner.`);
  }

  function handleDuplicateTrip() {
    const nextIdx = trips.length + 1;
    const item: TripWorkspaceItem = {
      tripId: `trip-${crypto.randomUUID()}`,
      label: `Trip ${nextIdx}`,
      form: cloneFormForTrip(form),
      selectedStopId: null,
      roadError: "",
      formError: "",
      lastSavedAt: null,
    };
    setTrips((prev) => [...prev, item]);
    setActiveTripId(item.tripId);
    setNotice(`Duplicated ${activeTrip.label} into ${item.label}.`);
  }

  function handleRemoveTrip(tripId: string) {
    if (trips.length <= 1) return;
    const remaining = trips.filter((t) => t.tripId !== tripId);
    setTrips(remaining);
    if (activeTripId === tripId) {
      setActiveTripId(remaining[0].tripId);
    }
  }

  function handlePurposeChange(nextPurpose: TransportPurpose) {
    setForm((prev) => {
      const nextRouteType: RouteType =
        nextPurpose === "company_supply"
          ? prev.routeType === "Hub-to-House" || prev.routeType === "House-to-House"
            ? "Warehouse-to-Warehouse"
            : prev.routeType
          : prev.routeType;
      const nextVehicleType =
        nextPurpose === "company_supply" && prev.vehicleType === "Motorcycle"
          ? "Light Truck"
          : prev.vehicleType;
      return {
        ...prev,
        purpose: nextPurpose,
        routeType: nextRouteType,
        vehicleType: nextVehicleType,
        parcelIds: nextPurpose === "company_supply" ? [] : prev.parcelIds,
        optimization: null,
      };
    });
    setFormError("");
  }

  const vehicleTypeSpecs = useMemo(() => {
    const map = new Map<
      string,
      {
        type: string;
        label: string;
        shortLabel: string;
        registeredCount: number;
        availableCount: number;
        maxCapacityKg: number | null;
        avgEfficiencyKmPerL: number | null;
        summary: string;
      }
    >();

    for (const preset of VEHICLE_TYPE_PRESETS) {
      map.set(preset.value.toLowerCase(), {
        type: preset.value,
        label: preset.label,
        shortLabel: preset.shortLabel,
        registeredCount: 0,
        availableCount: 0,
        maxCapacityKg: preset.defaultCapacityKg,
        avgEfficiencyKmPerL: preset.defaultEfficiencyKmPerL,
        summary: preset.summary,
      });
    }

    for (const v of allVehicles) {
      const rawType = String(v.vehicle_type || v.name || "").trim();
      if (!rawType) continue;
      const key = rawType.toLowerCase();
      const cap = Number(v.capacityKg ?? v.capacity_kg);
      const eff = Number(v.fuelEfficiencyKmPerL);
      const existing = map.get(key);
      if (existing) {
        existing.registeredCount += 1;
        const availability = String(v.availability || v.status || "").trim().toLowerCase();
        if (availability === "available" && !v.active_trip) existing.availableCount += 1;
        if (Number.isFinite(cap) && cap > 0) {
          existing.maxCapacityKg =
            existing.maxCapacityKg == null ? cap : Math.max(existing.maxCapacityKg, cap);
        }
        if (Number.isFinite(eff) && eff > 0) {
          existing.avgEfficiencyKmPerL =
            existing.avgEfficiencyKmPerL == null
              ? eff
              : Number(((existing.avgEfficiencyKmPerL + eff) / 2).toFixed(1));
        }
      } else {
        map.set(key, {
          type: rawType,
          label: rawType,
          shortLabel: rawType.split(" ")[0] || rawType,
          registeredCount: 1,
          availableCount:
            String(v.availability || v.status || "").trim().toLowerCase() === "available" && !v.active_trip
              ? 1
              : 0,
          maxCapacityKg: Number.isFinite(cap) && cap > 0 ? cap : null,
          avgEfficiencyKmPerL: Number.isFinite(eff) && eff > 0 ? eff : null,
          summary: "Registered FTM vehicle specification",
        });
      }
    }

    return Array.from(map.values());
  }, [allVehicles]);

  const activeVehicleSpec = useMemo(() => {
    const found = vehicleTypeSpecs.find(
      (s) => s.type.toLowerCase() === form.vehicleType.toLowerCase()
    );
    return (
      found || {
        type: form.vehicleType || "Van",
        label: form.vehicleType || "Delivery Van",
        shortLabel: form.vehicleType || "Van",
        registeredCount: 0,
        availableCount: 0,
        maxCapacityKg: null,
        avgEfficiencyKmPerL: null,
        summary: "Selected vehicle type",
      }
    );
  }, [vehicleTypeSpecs, form.vehicleType]);

  const parcelById = useMemo(() => {
    const m = new Map<string, ParcelRecord>();
    for (const p of allParcels) m.set(String(p.id), p);
    return m;
  }, [allParcels]);

  const cargoLoad = useMemo(() => cargoLoadForRoute(form, parcelById), [form, parcelById]);
  const calculatedCargoKg = cargoLoad.loadKg;

  const capacityCheck = useMemo(() => {
    const cap = activeVehicleSpec.maxCapacityKg;
    const error = !cargoLoad.complete
      ? "Enter the total cargo weight or provide a valid weight for every selected parcel or supply stop."
      : cap && cap > 0 && calculatedCargoKg > cap
        ? `Total load (${calculatedCargoKg} kg) exceeds ${activeVehicleSpec.label} capacity (${cap} kg).`
        : "";
    return {
      valid: !error,
      error,
      ratio: cap && cap > 0 ? Math.round((calculatedCargoKg / cap) * 100) : null,
      cap: cap && cap > 0 ? cap : null,
      loadKg: calculatedCargoKg,
    };
  }, [activeVehicleSpec.label, activeVehicleSpec.maxCapacityKg, cargoLoad.complete, calculatedCargoKg]);

  const boundaryIssues = useMemo(() => {
    const issues: string[] = [];
    const items = [
      { label: "Origin", point: form.origin },
      ...form.stops.map((stop, index) => ({ label: `Stop #${index + 1}`, point: stop })),
      { label: "Destination", point: form.destination },
    ];
    items.forEach(({ label, point }) => {
      if (!validPoint(point)) {
        issues.push(`${label} must have a name, address, and valid coordinates.`);
      } else if (!isWithinMetroManila(point.lat, point.lng)) {
        issues.push(`${label} (${point.name || point.address}) is outside Metro Manila.`);
      }
    });
    return issues;
  }, [form.origin, form.stops, form.destination]);

  const handleSearchAddress = useCallback(async (targetKey: string, queryText: string) => {
    const trimmed = queryText.trim();
    if (trimmed.length < 3) return;
    const seq = (searchSequence.current[targetKey] || 0) + 1;
    searchSequence.current[targetKey] = seq;
    setSearchBusy(targetKey);
    try {
      const params = new URLSearchParams({
        q: `${trimmed}, Metro Manila, Philippines`,
        format: "json",
        addressdetails: "1",
        limit: "6",
        countrycodes: "ph",
        viewbox: `${METRO_MANILA_BOUNDS.minLng},${METRO_MANILA_BOUNDS.maxLat},${METRO_MANILA_BOUNDS.maxLng},${METRO_MANILA_BOUNDS.minLat}`,
        bounded: "1",
      });
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
        { headers: { Accept: "application/json" } }
      );
      if (!response.ok) return;
      const data = (await response.json()) as SearchResult[];
      if (searchSequence.current[targetKey] === seq) {
        setSearchResults((prev) => ({
          ...prev,
          [targetKey]: Array.isArray(data) ? data : [],
        }));
      }
    } catch {
      // Transient geocoding failure
    } finally {
      if (searchSequence.current[targetKey] === seq) {
        setSearchBusy(null);
      }
    }
  }, []);

  const resolvePinnedAddress = useCallback(async (targetId: string, locationId: string, latlng: LatLng) => {
    setResolvingPinIds((current) => [...current, locationId]);
    try {
      const query = new URLSearchParams({ lat: String(latlng.lat), lon: String(latlng.lng) });
      const result = await fetchJson(`/api/geocode/reverse?${query.toString()}`, { cache: "no-store" });
      const address = addressFromReverseGeocode(result);
      if (!address) throw new Error("No mapped address was returned for that location.");

      setForm((current) => {
        const resolved = <T extends RoutePoint>(point: T): T => point.locationId === locationId
          ? { ...point, name: address, address } as T
          : point;
        if (targetId === "origin") return { ...current, origin: resolved(current.origin) };
        if (targetId === "destination") return { ...current, destination: resolved(current.destination) };
        return { ...current, stops: current.stops.map((stop) => stop.id === targetId ? resolved(stop) : stop) };
      });
      setFormError("");
    } catch {
      setForm((current) => {
        const unresolved = <T extends RoutePoint>(point: T): T => point.locationId === locationId
          ? { ...point, name: "Pinned location", address: "Address unavailable - search for an address or pin again" } as T
          : point;
        if (targetId === "origin") return { ...current, origin: unresolved(current.origin) };
        if (targetId === "destination") return { ...current, destination: unresolved(current.destination) };
        return { ...current, stops: current.stops.map((stop) => stop.id === targetId ? unresolved(stop) : stop) };
      });
      setFormError("We couldn't resolve an address for the pinned location. Search for an address or try pinning it again.");
    } finally {
      setResolvingPinIds((current) => current.filter((id) => id !== locationId));
    }
  }, [setForm, setFormError]);

  const routeOrigin = form.origin;
  const routeStops = form.stops;
  const routeDestination = form.destination;
  const routingLocations = useMemo(
    () => [routeOrigin, ...routeStops, routeDestination],
    [routeOrigin, routeStops, routeDestination]
  );

  useEffect(() => {
    const routeLocations = routingLocations;
    if (
      routeLocations.length < 2 ||
      routeLocations.some(
        (point) => !validPoint(point) || !isWithinMetroManila(point.lat, point.lng)
      )
    ) {
      return;
    }
    const pts = routeLocations.map(toLatLng).filter((pt): pt is LatLng => pt !== null);
    if (pts.length < 2) return;

    let cancelled = false;
    const runOsrm = async () => {
      setRoutingRoads(true);
      setRoadError("");
      try {
        const coords = pts.map((p) => `${p.lng},${p.lat}`).join(";");
        const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`OSRM routing returned ${res.status}`);
        const json = await res.json();
        const routeObj = json?.routes?.[0];
        const rawCoords = routeObj?.geometry?.coordinates;
        if (cancelled) return;
        if (routeObj && Array.isArray(rawCoords) && rawCoords.length > 1) {
          const line: LatLng[] = rawCoords
            .filter(
              (c: unknown): c is [number, number] =>
                Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number"
            )
            .map(([lng, lat]) => ({ lat, lng }));
          const distKm =
            typeof routeObj.distance === "number"
              ? Number((routeObj.distance / 1000).toFixed(2))
              : undefined;
          const durMin =
            typeof routeObj.duration === "number"
              ? routeObj.duration / 60
              : undefined;
          if (
            typeof distKm !== "number"
            || !Number.isFinite(distKm)
            || distKm < 0
            || typeof durMin !== "number"
            || !Number.isFinite(durMin)
            || durMin < 0
          ) {
            throw new Error("OSRM returned road geometry without valid distance and travel-time data.");
          }
          setForm((prev) => ({
            ...prev,
            polyline: line,
            optimization: {
              ...(prev.optimization || {}),
              costSource: "osrm",
              distanceKm: distKm,
              durationMinutes: durMin,
              osrmDistanceKm: distKm,
              osrmDurationMinutes: durMin,
              geometrySource: "osrm",
            },
          }));
        } else {
          throw new Error(
            json?.message || "OSRM did not return drivable road geometry for this stop sequence."
          );
        }
      } catch (err) {
        if (!cancelled) {
          setRoadError(
            err instanceof Error
              ? `OSRM road geometry unavailable: ${err.message}`
              : "OSRM road geometry unavailable."
          );
          setForm((prev) => ({
            ...prev,
            polyline: [],
            optimization: prev.optimization
              ? {
                  ...prev.optimization,
                  costSource: undefined,
                  distanceKm: null,
                  durationMinutes: null,
                  osrmDistanceKm: null,
                  osrmDurationMinutes: null,
                  geometrySource: null,
                }
              : null,
          }));
        }
      } finally {
        if (!cancelled) setRoutingRoads(false);
      }
    };

    const timer = window.setTimeout(() => void runOsrm(), 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [routingLocations, setForm, setRoadError]);

  async function optimizeTripForm(targetForm: RouteForm): Promise<{
    nextForm: RouteForm;
    message: string;
    isError: boolean;
  }> {
    if (targetForm.stops.some((stop) => typeof stop.id !== "string" || !stop.id.trim())) {
      return {
        nextForm: targetForm,
        message: "Each pickup or delivery stop needs a valid ID. Remove and re-add the incomplete stop, then try again.",
        isError: true,
      };
    }

    const targetVehicleSpec = vehicleTypeSpecs.find(
      (spec) => spec.type.toLowerCase() === targetForm.vehicleType.toLowerCase()
    ) ?? {
      ...activeVehicleSpec,
      type: targetForm.vehicleType || "Van",
      label: targetForm.vehicleType || "Delivery Van",
      shortLabel: targetForm.vehicleType || "Van",
      maxCapacityKg: null,
      avgEfficiencyKmPerL: null,
      summary: "Selected vehicle type",
    };
    const ptsList = routePoints(targetForm);
    const invalidLocation = ptsList.find((point) => !validPoint(point));
    if (invalidLocation) {
      return {
        nextForm: targetForm,
        message: "Origin, destination, and every stop need valid coordinates before optimizing.",
        isError: true,
      };
    }

    const outsideLocation = ptsList.find(
      (point) => !isWithinMetroManila(point.lat, point.lng)
    );
    if (outsideLocation) {
      return {
        nextForm: targetForm,
        message: `${
          outsideLocation.name || outsideLocation.address
        } is outside Metro Manila geographic boundaries.`,
        isError: true,
      };
    }

    const cap = targetVehicleSpec.maxCapacityKg;
    const loadInfo = cargoLoadForRoute(targetForm, parcelById);
    const loadKg = loadInfo.loadKg;

    if (!loadInfo.complete) {
      return {
        nextForm: targetForm,
        message:
          "Enter the total cargo weight or provide a valid weight for every selected parcel or supply stop.",
        isError: true,
      };
    }

    if (cap && cap > 0 && loadKg > cap) {
      return {
        nextForm: targetForm,
        message: `Cargo load (${loadKg} kg) exceeds ${targetVehicleSpec.label} capacity (${cap} kg). Choose a higher-capacity vehicle type or reduce cargo.`,
        isError: true,
      };
    }

    if (targetForm.stops.length === 0) {
      const coordinates = `${targetForm.origin.lng},${targetForm.origin.lat};${targetForm.destination.lng},${targetForm.destination.lat}`;
      const endpoints = [
        "https://router.project-osrm.org/route/v1/driving/",
        "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
      ];

      try {
        let roadRoute: {
          distanceKm: number;
          durationMinutes: number;
          polyline: LatLng[];
        } | null = null;

        for (const endpoint of endpoints) {
          try {
            const url = new URL(`${endpoint}${coordinates}`);
            url.searchParams.set("overview", "full");
            url.searchParams.set("geometries", "geojson");
            url.searchParams.set("steps", "false");
            const response = await fetch(url, {
              headers: { Accept: "application/json" },
              cache: "no-store",
              signal: AbortSignal.timeout(10_000),
            });
            if (!response.ok) continue;

            const payload = await response.json();
            const route = payload?.routes?.[0];
            const rawCoordinates = route?.geometry?.coordinates;
            if (
              payload?.code !== "Ok"
              || typeof route?.distance !== "number"
              || !Number.isFinite(route.distance)
              || route.distance < 0
              || typeof route?.duration !== "number"
              || !Number.isFinite(route.duration)
              || route.duration < 0
              || route?.geometry?.type !== "LineString"
              || !Array.isArray(rawCoordinates)
            ) continue;

            const polyline: LatLng[] = rawCoordinates.flatMap((coordinate: unknown) => {
              if (!Array.isArray(coordinate) || coordinate.length < 2) return [];
              const [lng, lat] = coordinate;
              return typeof lat === "number" && Number.isFinite(lat)
                && typeof lng === "number" && Number.isFinite(lng)
                ? [{ lat, lng }]
                : [];
            });
            if (polyline.length < 2) continue;

            roadRoute = {
              distanceKm: route.distance / 1000,
              durationMinutes: route.duration / 60,
              polyline,
            };
            break;
          } catch {
            // Try the next real OSRM road-routing endpoint.
          }
        }

        if (!roadRoute) {
          throw new Error("Road-network routing is unavailable for this direct route. No distance, ETA, or route line was fabricated.");
        }

        const nextOpt: Optimization = {
          ...(targetForm.optimization || {}),
          costSource: "osrm",
          engine: "osrm-direct",
          directRoute: true,
          fallback: false,
          distanceKm: roadRoute.distanceKm,
          osrmDistanceKm: roadRoute.distanceKm,
          durationMinutes: roadRoute.durationMinutes,
          osrmDurationMinutes: roadRoute.durationMinutes,
          distanceSavedKm: 0,
          baselineDistanceKm: roadRoute.distanceKm,
          baselineDurationMinutes: roadRoute.durationMinutes,
          optimizedAt: new Date().toISOString(),
          optimizationMode: targetForm.optimizationMode,
          geometrySource: "osrm",
        };

        return {
          nextForm: { ...targetForm, polyline: roadRoute.polyline, optimization: nextOpt },
          message: "Direct origin-to-destination road route calculated using OSRM.",
          isError: false,
        };
      } catch (error) {
        return {
          nextForm: targetForm,
          message: error instanceof Error
            ? error.message
            : "Road-network routing failed for this direct route.",
          isError: true,
        };
      }
    }

    try {
      const payload = {
        origin: {
          lat: Number(targetForm.origin.lat),
          lng: Number(targetForm.origin.lng),
        },
        destination: {
          lat: Number(targetForm.destination.lat),
          lng: Number(targetForm.destination.lng),
        },
        stops: targetForm.stops.map((stop) => ({
          id: stop.id,
          lat: Number(stop.lat),
          lng: Number(stop.lng),
          ...(Number.isFinite(Number(stop.weightKg)) && Number(stop.weightKg) >= 0
            ? { weightKg: Number(stop.weightKg) }
            : {}),
          ...(stop.parcelEvents?.length
            ? {
                parcelEvents: stop.parcelEvents.map((event) => ({
                  parcelId: event.parcelId,
                  kind: event.kind,
                  ...(event.weightKg != null ? { weightKg: event.weightKg } : {}),
                })),
              }
            : {}),
        })),
        vehicleCount: 1,
        cargoWeightKg: loadKg,
        vehicleCapacityKg: cap ?? undefined,
        fuelEfficiencyKmPerL: targetVehicleSpec.avgEfficiencyKmPerL ?? undefined,
        optimizationMode: targetForm.optimizationMode,
      };

      const result = await fetchJson("/api/optimize-route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!Array.isArray(result?.orderedStopIds)) {
        throw new Error("The optimizer response is missing its ordered stop IDs.");
      }
      const stopsById = new Map(targetForm.stops.map((stop) => [stop.id, stop]));
      const optimizedStops: RouteStop[] = result.orderedStopIds.map((id: unknown) => {
        if (typeof id !== "string") {
          throw new Error("The optimizer returned an invalid stop ID.");
        }
        const stop = stopsById.get(id);
        if (!stop) throw new Error("The optimizer returned a stop that is not in this route.");
        return stop;
      });
      if (
        optimizedStops.length !== targetForm.stops.length ||
        new Set(result.orderedStopIds).size !== targetForm.stops.length
      ) {
        throw new Error("The optimizer did not return every route stop exactly once.");
      }
      const precedenceOk = preservesParcelEventOrder(
        targetForm.origin,
        optimizedStops,
        targetForm.destination,
        targetForm.parcelIds
      );

      if (!precedenceOk) {
        return {
          nextForm: targetForm,
          message:
            "Optimizer returned a sequence that violates parcel pickup-before-delivery order. Kept existing sequence.",
          isError: true,
        };
      }

      const engineName = String(result?.engine || result?.optimizer || "OR-Tools");
      const isDirectRoute = targetForm.stops.length === 0 && result?.directRoute === true;
      const fallbackUsed = !isDirectRoute && (
        result?.engine !== "or-tools" || Boolean(result?.fallback || result?.fallbackUsed)
      );
      const fallbackReason = result?.fallbackReason || result?.reason || "";
      const optimizedDistanceKm = Number(result?.distanceMi) * 1.609344;
      const optimizedDurationMinutes = Number(result?.etaMinutes);
      const optimizedPolyline: LatLng[] = Array.isArray(result?.polyline)
        ? result.polyline.flatMap((point: unknown) => {
            if (!point || typeof point !== "object" || Array.isArray(point)) return [];
            const coordinates = point as Record<string, unknown>;
            const lat = Number(coordinates.lat);
            const lng = Number(coordinates.lng);
            return Number.isFinite(lat) && Number.isFinite(lng) ? [{ lat, lng }] : [];
          })
        : [];
      if (
        !Number.isFinite(optimizedDistanceKm) ||
        !Number.isFinite(optimizedDurationMinutes)
      ) {
        throw new Error("The optimizer returned incomplete road-network metrics.");
      }

      const nextOpt: Optimization = {
        ...(targetForm.optimization || {}),
        ...result,
        engine: engineName,
        fallback: fallbackUsed,
        fallbackReason,
        distanceKm: optimizedDistanceKm,
        durationMinutes: optimizedDurationMinutes,
        distanceSavedKm: Number(result?.distanceSavedMi) * 1.609344,
        baselineDistanceKm: Number(result?.baselineDistanceMi) * 1.609344,
        optimizedAt: new Date().toISOString(),
        optimizationMode: targetForm.optimizationMode,
        geometrySource: optimizedPolyline.length >= 2 ? "osrm" : null,
      };

      return {
        nextForm: {
          ...targetForm,
          stops: optimizedStops,
          polyline: optimizedPolyline.length >= 2 ? optimizedPolyline : [],
          optimization: nextOpt,
        },
        message: isDirectRoute
          ? "Direct origin-to-destination road route calculated using OSRM."
          : fallbackUsed
          ? `Optimized with fallback (${engineName})${fallbackReason ? `: ${fallbackReason}` : ""}.`
          : optimizedPolyline.length >= 2
            ? `Route optimized using ${engineName}.`
            : `Stop order optimized using ${engineName}, but OSRM road geometry is unavailable.`,
        isError: false,
      };
    } catch (error) {
      return {
        nextForm: targetForm,
        message:
          error instanceof Error
            ? error.message
            : "Road routing and optimization service unavailable.",
        isError: true,
      };
    }
  }

  async function handleOptimizeActiveTrip() {
    setOptimizing(true);
    setFormError("");
    try {
      const { nextForm, message, isError } = await optimizeTripForm(form);
      setForm(nextForm);
      if (isError) {
        setRoadError("");
      } else if (!nextForm.polyline.length) {
        setRoadError(
          "Optimized road geometry is unavailable. The map shows stops only; no straight-line route is drawn."
        );
      } else {
        setRoadError("");
      }
      if (isError) setFormError(message);
      else setNotice(`${activeTrip.label}: ${message}`);
    } finally {
      setOptimizing(false);
    }
  }

  async function handleOptimizeAllTrips() {
    setOptimizingAll(true);
    try {
      const updated = await Promise.all(
        trips.map(async (trip) => {
          const { nextForm, message, isError } = await optimizeTripForm(trip.form);
          return {
            ...trip,
            form: nextForm,
            formError: isError ? message : "",
            roadError:
              nextForm.polyline.length > 1
                ? ""
                : "Road geometry unavailable. Stop markers are shown without a route line.",
          };
        })
      );
      setTrips(updated);
      setNotice(`Completed optimization pass across ${updated.length} trip(s).`);
    } finally {
      setOptimizingAll(false);
    }
  }

  async function handleSaveRoutePlan(event?: FormEvent) {
    if (event) event.preventDefault();
    if (saving || optimizing || optimizingAll) return;
    setFormError("");
    setSaveWarning("");

    if (routePoints(form).some((point) => resolvingPinIds.includes(point.locationId))) {
      setFormError("Please wait for the pinned location address to finish resolving before saving.");
      return;
    }

    if (!validPoint(form.origin) || !validPoint(form.destination)) {
      setFormError("Please provide valid origin and destination addresses. A pinned location must resolve to an address before saving.");
      return;
    }

    if (boundaryIssues.length > 0) {
      setFormError(boundaryIssues.join(" "));
      return;
    }

    if (
      !preservesParcelEventOrder(form.origin, form.stops, form.destination, form.parcelIds)
    ) {
      setFormError(
        "Parcel pickup stops must appear before their corresponding delivery stops."
      );
      return;
    }

    if (!capacityCheck.valid) {
      setFormError(capacityCheck.error);
      return;
    }

    setSaving(true);
    try {
      const generatedName =
        form.name.trim() ||
        `${
          form.purpose === "company_supply" ? "Supply" : "Parcel"
        } Route · ${form.origin.name.split(",")[0]} → ${form.destination.name.split(",")[0]}`;

      const payload: Record<string, unknown> = {
        name: generatedName,
        pickup_location: form.origin.address || form.origin.name,
        pickup_latitude: Number(form.origin.lat),
        pickup_longitude: Number(form.origin.lng),
        delivery_destinations: [
          {
            id: form.destination.locationId,
            name: form.destination.name,
            address: form.destination.address,
            lat: Number(form.destination.lat),
            lng: Number(form.destination.lng),
          },
        ],
        distance_km: form.optimization?.distanceKm ?? null,
        optimized_distance_km: form.optimization?.distanceKm ?? null,
        estimated_duration_min: form.optimization?.durationMinutes ?? null,
        optimized_duration_min: form.optimization?.durationMinutes ?? null,
        baseline_distance_km:
          form.optimization?.osrmDistanceKm ?? form.optimization?.distanceKm ?? null,
        baseline_duration_min:
          form.optimization?.osrmDurationMinutes ?? form.optimization?.durationMinutes ?? null,
        route_type: form.routeType,
        vehicle_type: form.vehicleType,
        optimization_mode: form.optimizationMode,
        status: statusCode(form.status),
        scheduled_at: form.scheduledAt || null,
        expected_arrival: form.expectedArrival || null,
        parcel_ids: form.parcelIds,
        route_details: {
          name: generatedName,
          scheduled_at: form.scheduledAt || null,
          expected_arrival: form.expectedArrival || null,
          transport_purpose: form.purpose,
          route_type: form.routeType,
          vehicle_type: form.vehicleType,
          optimization_mode: form.optimizationMode,
          vehicle_capacity_kg: capacityCheck.cap,
          cargo_weight_kg: capacityCheck.loadKg,
          supply_manifest: form.supplyManifest,
          supply_category: form.supplyCategory,
          supply_units: form.supplyUnits,
          origin: form.origin,
          destination: form.destination,
          stops: form.stops,
          included_parcel_ids: form.parcelIds,
          priority: form.priority,
          notes: form.notes,
          optimization: form.optimization,
        },
        baseline_route: { stops: [form.origin, ...form.stops, form.destination] },
        optimized_route: { stops: [form.origin, ...form.stops, form.destination] },
        stop_sequence: {
          baseline: [form.origin, ...form.stops, form.destination],
          optimized: [form.origin, ...form.stops, form.destination],
          optimizedStopIds: form.stops.map((stop) => stop.id),
        },
        route_geojson:
          form.polyline.length > 0
            ? {
                route_geometry: {
                  type: "LineString",
                  coordinates: form.polyline.map((p) => [p.lng, p.lat]),
                },
              }
            : null,
      };

      const saved = form.id
        ? await fetchJson(`/api/route-plans/${form.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetchJson("/api/route-plans", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      const linkWarning = typeof saved?.parcel_link_warning === "string"
        ? saved.parcel_link_warning
        : "";
      const setupSql = typeof saved?.parcel_setup_sql === "string"
        ? saved.parcel_setup_sql
        : "";
      setSaveWarning(
        linkWarning
          ? `${linkWarning}${setupSql ? ` Apply ${setupSql} to the configured FTM Supabase project.` : ""}`
          : ""
      );
      const wasUpdate = Boolean(form.id);
      updateActiveTrip((prev) => ({
        ...prev,
        form: newForm(form.purpose),
        selectedStopId: null,
        roadError: "",
        formError: "",
        lastSavedAt: new Date().toISOString(),
      }));
      Object.keys(searchSequence.current).forEach((target) => {
        searchSequence.current[target] += 1;
      });
      setSearchResults({});
      setSearchBusy(null);
      setPlacingTarget(null);
      setShowOptions(false);
      setShowParcelsDrawer(false);
      setMapScope("active");
      setMapResetKey((key) => key + 1);
      setNotice(
        wasUpdate
          ? `Updated saved route plan "${generatedName}". Planner fields and map have been reset.`
          : `Saved new route plan "${generatedName}". Planner fields and map have been reset.`
      );
      await loadData();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Failed to save route plan.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeletePlan() {
    if (!deleteTarget) return;
    setDeletingPlan(true);
    try {
      await fetchJson(`/api/route-plans/${deleteTarget.id}`, { method: "DELETE" });
      if (form.id === String(deleteTarget.id)) {
        setForm((prev) => ({ ...prev, id: null }));
      }
      setNotice(`Deleted route plan "${deleteTarget.name || deleteTarget.id}".`);
      setDeleteTarget(null);
      if (inspectPlan?.id === deleteTarget.id) setInspectPlan(null);
      await loadData();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Failed to delete route plan.");
    } finally {
      setDeletingPlan(false);
    }
  }

  function handleLoadPlanIntoTrip(plan: RoutePlan) {
    const details = planDetails(plan);
    const purpose = inferPurposeFromPlan(plan);
    const originCandidate = (details.origin || plan.depot) as Record<string, unknown> | undefined;
    const origin: RoutePoint =
      originCandidate && typeof originCandidate === "object"
        ? {
            ...HUB_POINT,
            ...originCandidate,
            address: String(
              originCandidate.address || originCandidate.name || plan.pickup_location || ""
            ),
            name: String(originCandidate.name || plan.pickup_location || "Origin"),
          }
        : {
            ...HUB_POINT,
            name: String(plan.pickup_location || HUB_POINT.name),
            address: String(plan.pickup_location || HUB_POINT.address),
            lat: plan.pickup_latitude == null ? HUB_POINT.lat : Number(plan.pickup_latitude),
            lng: plan.pickup_longitude == null ? HUB_POINT.lng : Number(plan.pickup_longitude),
          };
    const destinationCandidate = (details.destination ||
      (Array.isArray(plan.delivery_destinations)
        ? plan.delivery_destinations[plan.delivery_destinations.length - 1]
        : null)) as Record<string, unknown> | undefined;
    const destination: RoutePoint =
      destinationCandidate && typeof destinationCandidate === "object"
        ? {
            ...blankPoint(purpose === "company_supply" ? "warehouse" : "hub"),
            ...destinationCandidate,
            address: String(destinationCandidate.address || destinationCandidate.name || ""),
            name: String(
              destinationCandidate.name || destinationCandidate.address || "Destination"
            ),
          }
        : (() => {
            const stop = plan.delivery_destinations?.[0] as Record<string, unknown> | undefined;
            return stop
              ? ({
                  ...blankPoint(purpose === "company_supply" ? "warehouse" : "hub"),
                  ...stop,
                  name: String(stop.name || stop.address || "Destination"),
                  address: String(stop.address || stop.name || ""),
                  lat: Number(stop.lat ?? stop.latitude),
                  lng: Number(stop.lng ?? stop.longitude),
                } as RoutePoint)
              : blankPoint(purpose === "company_supply" ? "warehouse" : "hub");
          })();
    const stops: RouteStop[] = Array.isArray(details.stops) ? details.stops : [];
    const savedGeometryIsRoadBased = details.optimization?.geometrySource === "osrm";
    const rawCoords = savedGeometryIsRoadBased
      ? plan.route_geojson?.route_geometry?.coordinates ??
        plan.routeGeojson?.route_geometry?.coordinates
      : null;
    const polyline: LatLng[] = Array.isArray(rawCoords)
      ? rawCoords
          .filter(
            (c: unknown): c is [number, number] =>
              Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number"
          )
          .map(([lng, lat]) => ({ lat, lng }))
      : [];

    const nextForm: RouteForm = {
      id: String(plan.id || ""),
      name: String(plan.name || plan.route_name || ""),
      purpose,
      routeType: (details.route_type ||
        plan.route_type ||
        (purpose === "company_supply" ? "Warehouse-to-Warehouse" : "Hub-to-Hub")) as RouteType,
      vehicleType: String(
        details.vehicle_type ||
          plan.vehicle_type ||
          (purpose === "company_supply" ? "Light Truck" : "Van")
      ),
      optimizationMode: String(
        details.optimization_mode ||
          details.optimizationMode ||
          details.optimization?.optimizationMode ||
          "fastest"
      ) as OptimizationMode,
      vehicleId: String(plan.vehicle_id || plan.vehicleId || ""),
      driverId: String(plan.driver_id || plan.driverId || ""),
      parcelIds: Array.isArray(details.included_parcel_ids)
        ? details.included_parcel_ids.map(String)
        : Array.isArray(plan.parcel_ids)
          ? plan.parcel_ids.map(String)
          : [],
      supplyManifest: String(details.supply_manifest || ""),
      supplyCategory: String(details.supply_category || "Operational Supplies"),
      supplyUnits: String(details.supply_units || ""),
      origin,
      destination,
      stops,
      scheduledAt: plan.scheduled_at
        ? dateInputValue(new Date(String(plan.scheduled_at)))
        : dateInputValue(),
      expectedArrival: plan.expected_arrival
        ? dateInputValue(new Date(String(plan.expected_arrival)))
        : "",
      priority: String(details.priority || "normal"),
      loadKg: details.cargo_weight_kg != null ? String(details.cargo_weight_kg) : "",
      notes: String(details.notes || plan.notes || ""),
      status: mapRouteStatusToUi(plan),
      optimization: details.optimization?.costSource === "osrm" ? details.optimization : null,
      polyline,
    };

    updateActiveTrip((prev) => ({ ...prev, form: nextForm, roadError: "" }));
    setSelectedStopId(null);
    setInspectPlan(null);
    setActiveTab("workspace");
    setNotice(`Loaded "${nextForm.name || "Saved Route"}" into ${activeTrip.label}.`);
  }

  const moveStop = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= form.stops.length) return;
    setForm((prev) => {
      const next = [...prev.stops];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return { ...prev, stops: next };
    });
  };

  const mapMarkers: LeafletMarker[] = useMemo(() => {
    const markers: LeafletMarker[] = [];
    const targetTrips = mapScope === "all" ? trips : [activeTrip];

    targetTrips.forEach((trip) => {
      const f = trip.form;
      const prefix = trips.length > 1 ? `[${trip.label}] ` : "";
      const oLl = toLatLng(f.origin);
      if (oLl) {
        markers.push({
          id: `${trip.tripId}-origin`,
          position: oLl,
          label: `${prefix}Origin: ${f.origin.name || f.origin.address}`,
          color: trip.tripId === activeTrip.tripId ? "#2563eb" : "#64748b",
        });
      }

      f.stops.forEach((stop, sIdx) => {
        const sLl = toLatLng(stop);
        if (!sLl) return;
        const isPickup =
          stop.kind === "pickup" || stop.parcelEvents?.some((e) => e.kind === "pickup");
        markers.push({
          id: `${trip.tripId}::${stop.id}`,
          position: sLl,
          label: `${prefix}Stop ${sIdx + 1}: ${stop.name || stop.address} (${stop.purpose})`,
          color:
            trip.tripId === activeTrip.tripId
              ? isPickup
                ? "#d97706"
                : "#0284c7"
              : "#94a3b8",
        });
      });

      const dLl = toLatLng(f.destination);
      if (dLl) {
        markers.push({
          id: `${trip.tripId}-destination`,
          position: dLl,
          label: `${prefix}Destination: ${f.destination.name || f.destination.address}`,
          color: trip.tripId === activeTrip.tripId ? "#dc2626" : "#475569",
        });
      }
    });

    return markers;
  }, [mapScope, trips, activeTrip]);

  const activePolyline = useMemo(
    () => (form.polyline.length >= 2 ? form.polyline : []),
    [form.polyline]
  );

  const activeRouteFocusPoints = useMemo(() => {
    const waypoints = routePoints(form)
      .map(toLatLng)
      .filter((point): point is LatLng => point !== null);
    return waypoints.length >= 2 ? [...activePolyline, ...waypoints] : [];
  }, [activePolyline, form]);

  const mapRoutePaths = useMemo(() => {
    if (mapScope !== "all") return [];
    const colors = ["#0284c7", "#059669", "#d97706", "#7c3aed", "#0f766e"];
    return trips.flatMap((trip, index) => {
      const points = trip.form.polyline.length >= 2 ? trip.form.polyline : [];
      return points.length >= 2
        ? [
            {
              points,
              color: trip.tripId === activeTrip.tripId ? "#2563eb" : colors[index % colors.length],
              label: trip.label,
            },
          ]
        : [];
    });
  }, [mapScope, trips, activeTrip.tripId]);

  const allRouteFocusPoints = useMemo(() => {
    if (mapScope !== "all") return [];
    return trips.flatMap((trip) => {
      const waypoints = routePoints(trip.form)
        .map(toLatLng)
        .filter((point): point is LatLng => point !== null);
      if (waypoints.length < 2) return [];
      return [...(trip.form.polyline.length >= 2 ? trip.form.polyline : []), ...waypoints];
    });
  }, [mapScope, trips]);

  const mapFocusPoints = mapScope === "all" ? allRouteFocusPoints : activeRouteFocusPoints;

  const tripFocusSignature = (trip: TripWorkspaceItem) => {
    const waypoints = routePoints(trip.form)
      .map((point) => `${point.locationId}:${point.lat},${point.lng}`)
      .join(";");
    const roadPath = trip.form.polyline.map((point) => `${point.lat},${point.lng}`).join(";");
    return `${trip.tripId}:${trip.form.id || "draft"}:${waypoints}:${roadPath}:${
      trip.form.optimization?.optimizedAt || ""
    }`;
  };

  const mapFocusKey = `${
    mapScope === "all"
      ? `all:${trips.map(tripFocusSignature).join("|")}:${activeTrip.tripId}:${selectedStopId || ""}`
      : `active:${tripFocusSignature(activeTrip)}:${selectedStopId || ""}`
  }:${mapFocusRefresh}`;

  const filteredPlans = useMemo(() => {
    return plans.filter((plan) => {
      const uiStatus = mapRouteStatusToUi(plan);
      if (statusFilter !== "all" && uiStatus.toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      const pPurpose = inferPurposeFromPlan(plan);
      if (purposeFilter !== "all" && pPurpose !== purposeFilter) return false;
      const pType = String(plan.route_type || planDetails(plan).route_type || "");
      if (routeTypeFilter !== "all" && pType !== routeTypeFilter) return false;
      const q = savedRouteQuery.trim().toLowerCase();
      if (q) {
        const details = planDetails(plan);
        const hay = `${plan.name || ""} ${plan.route_name || ""} ${pType} ${
          details.origin?.name || details.origin?.address || ""
        } ${details.destination?.name || details.destination?.address || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [plans, statusFilter, purposeFilter, routeTypeFilter, savedRouteQuery]);

  const filteredParcels = useMemo(() => {
    return allParcels.filter((p) => {
      if (parcelStatusFilter !== "all") {
        const st = String(p.status || "").toLowerCase();
        if (st !== parcelStatusFilter.toLowerCase()) return false;
      }
      const q = parcelQuery.trim().toLowerCase();
      if (q) {
        const hay = `${p.tracking_number || p.trackingNumber || p.id} ${
          p.pickup_address || p.pickup_location || ""
        } ${p.dropoff_location || p.delivery_address || p.destination || ""} ${
          p.courier || ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allParcels, parcelStatusFilter, parcelQuery]);

  const roadMetricsAvailable = form.optimization?.costSource === "osrm";
  const totalRoadKm = roadMetricsAvailable
    ? form.optimization?.distanceKm ?? form.optimization?.osrmDistanceKm ?? null
    : null;
  const totalDurationMin = roadMetricsAvailable
    ? form.optimization?.durationMinutes ?? form.optimization?.osrmDurationMinutes ?? null
    : null;
  const estimatedFuelLiters =
    totalRoadKm != null &&
    activeVehicleSpec.avgEfficiencyKmPerL &&
    activeVehicleSpec.avgEfficiencyKmPerL > 0
      ? Number(totalRoadKm) / activeVehicleSpec.avgEfficiencyKmPerL
      : null;
  const scheduledDepartureMs = form.scheduledAt ? new Date(form.scheduledAt).getTime() : Number.NaN;
  const estimatedArrivalMs = scheduledDepartureMs + Number(totalDurationMin) * 60_000;
  const estimatedArrival =
    totalDurationMin != null && Number.isFinite(estimatedArrivalMs)
      ? formatDate(new Date(estimatedArrivalMs).toISOString())
      : "—";

  const handleCopyRouteSummary = () => {
    const summaryText = [
      `${form.name || activeTrip.label} (${activeVehicleSpec.label})`,
      `Origin: ${form.origin.address || form.origin.name || "—"}`,
      ...form.stops.map((s, i) => `Stop ${i + 1}: ${s.address || s.name || "—"}`),
      `Destination: ${form.destination.address || form.destination.name || "—"}`,
      `Distance: ${formatKm(totalRoadKm)} · Time: ${formatDuration(totalDurationMin)}`,
    ].join("\n");
    void navigator.clipboard?.writeText(summaryText);
    setNotice("Copied route summary to clipboard.");
  };

  return (
    <div className="ftm-route-workspace relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-slate-100 text-slate-800">
      {/* Compact Top Utility Strip (Trips, Saved Plans Tab, Quick Actions) */}
      <header className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 pr-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white">
              <RouteIcon size={15} />
            </span>
            <span className="text-xs font-bold tracking-tight text-slate-900">
              Route Planning
            </span>
            <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline-block">
              Metro Manila NCR
            </span>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab("workspace")}
              className={`rounded-md px-2.5 py-1 transition ${
                activeTab === "workspace"
                  ? "bg-white text-blue-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Directions ({trips.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("management")}
              className={`rounded-md px-2.5 py-1 transition ${
                activeTab === "management"
                  ? "bg-white text-blue-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Saved Plans ({plans.length})
            </button>
          </div>

          {activeTab === "workspace" && (
            <div className="flex flex-wrap items-center gap-1">
              {trips.map((trip) => {
                const isCurrent = trip.tripId === activeTrip.tripId;
                return (
                  <div
                    key={trip.tripId}
                    className={`inline-flex items-center rounded-md border text-[11px] font-semibold transition ${
                      isCurrent
                        ? "border-blue-300 bg-blue-50/80 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTripId(trip.tripId);
                        setTrips((current) =>
                          current.map((item) =>
                            item.tripId === trip.tripId ? { ...item, selectedStopId: null } : item
                          )
                        );
                      }}
                      className="flex items-center gap-1 px-2 py-1"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          trip.form.purpose === "company_supply"
                            ? "bg-indigo-500"
                            : "bg-blue-600"
                        }`}
                      />
                      <span>{trip.label}</span>
                    </button>
                    {trips.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTrip(trip.tripId)}
                        aria-label={`Remove ${trip.label}`}
                        className="pr-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={handleAddTrip}
                className="inline-flex items-center gap-0.5 rounded-md border border-dashed border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-blue-400 hover:text-blue-700"
              >
                <Plus size={12} /> Trip
              </button>
              <button
                type="button"
                onClick={handleDuplicateTrip}
                title="Duplicate active trip"
                className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                <Copy size={11} />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {trips.length > 1 && activeTab === "workspace" && (
            <button
              type="button"
              disabled={saving || optimizing || optimizingAll}
              onClick={() => void handleOptimizeAllTrips()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Layers size={12} />
              {optimizingAll ? "Optimizing All…" : "Optimize All"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveRoutePlan()}
            disabled={saving || optimizing || optimizingAll}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save size={12} />
            {saving ? "Saving…" : form.id ? "Update Plan" : "Save Plan"}
          </button>
          <button
            type="button"
            onClick={resetRouteCreationState}
            title="Reset workspace"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </header>

      {/* Floating Status / Error Banners */}
      {(loadError || parcelLoadError || saveWarning || notice || formError || roadError) && (
        <div className="z-30 space-y-1 border-b border-slate-200 bg-white/95 px-3 py-1.5 text-xs">
          {loadError && (
            <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-800">
              <span className="flex items-center gap-1.5 font-medium">
                <AlertTriangle size={14} /> {loadError}
              </span>
              <button
                type="button"
                onClick={() => void loadData()}
                className="rounded bg-rose-700 px-2 py-0.5 text-[11px] font-semibold text-white"
              >
                Retry
              </button>
            </div>
          )}
          {parcelLoadError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">
              Parcel list warning: {parcelLoadError}
            </div>
          )}
          {saveWarning && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900" role="status">
              Route saved. Parcel links are pending: {saveWarning}
            </div>
          )}
          {notice && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-900">
              <span className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 size={14} className="text-emerald-600" /> {notice}
              </span>
              <button
                type="button"
                onClick={() => setNotice("")}
                className="text-emerald-700 hover:text-emerald-900"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {formError && (
            <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-800">
              <span className="flex items-center gap-1.5 font-medium">
                <AlertTriangle size={14} /> {formError}
              </span>
              <button
                type="button"
                onClick={() => setFormError("")}
                className="text-rose-700 hover:text-rose-900"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {roadError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">
              {roadError}
            </div>
          )}
        </div>
      )}

      {todayScheduledPlans.length > 0 && (
        <section
          aria-label="Today's scheduled route reminders"
          className="z-20 border-b border-rose-100 bg-rose-50/70 px-3 py-2"
          role="status"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-rose-700 shadow-sm ring-1 ring-rose-100">
              <CalendarClock size={15} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="text-xs font-bold text-slate-900">Today&apos;s route schedule</h2>
                <p className="text-[11px] text-slate-600">
                  {todayScheduledPlans.length} scheduled {todayScheduledPlans.length === 1 ? "route" : "routes"} · review and operate each trip on time.
                </p>
              </div>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {todayScheduledPlans.map((plan) => {
                  const title = String(plan.name || plan.route_name || "Scheduled route");
                  const purpose = inferPurposeFromPlan(plan);
                  const operationState = scheduledOperationLabel(plan, scheduleClock);
                  const done = operationState === "Completed";
                  const inProgress = operationState === "In progress";
                  return (
                    <li key={String(plan.id || title)} className="flex max-w-full items-center gap-2 rounded-lg border border-rose-100 bg-white px-2.5 py-1.5 shadow-sm">
                      <span className="shrink-0 text-[10px] font-bold text-slate-500">
                        {new Date(String(plan.scheduled_at)).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })}
                      </span>
                      <PurposeBadge purpose={purpose} />
                      <span className="max-w-[220px] truncate text-[11px] font-semibold text-slate-800" title={title}>{title}</span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${done ? "bg-emerald-50 text-emerald-700" : inProgress ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-800"}`}>
                        {operationState}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadPlanIntoTrip(plan)}
                        className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                      >
                        Open route
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <div className="flex-1 p-4">
          <SkeletonMap className="h-full w-full rounded-xl" />
        </div>
      ) : activeTab === "workspace" ? (
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Left Google Maps-style Directions Panel */}
          <aside
            id="ftm-route-sidebar"
            aria-label="Route planning controls"
            className={`z-20 flex h-full shrink-0 flex-col border-r border-slate-200 bg-white shadow-xl transition-all duration-200 ${
              sidebarOpen ? "w-full sm:w-[410px]" : "w-0 overflow-hidden border-r-0"
            }`}
          >
            {/* Compact route controls; purpose and vehicle selection live together in Options. */}
            <div className="flex justify-end border-b border-slate-200 px-3 py-1">
              <button
                type="button"
                onClick={resetRouteCreationState}
                title="Clear and reset route"
                aria-label="Clear and reset route"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={17} />
              </button>
            </div>
            {/* Scrollable Waypoints, Options & Route Summary */}
            <div className="flex-1 overflow-y-auto px-4 py-3">
              <div className="flex gap-3">
                {/* Connected Left Timeline Rail */}
                <div className="flex w-5 flex-col items-center pt-3">
                  <span className="h-3 w-3 rounded-full border-2 border-slate-600 bg-white" />
                  {form.stops.map((stop) => (
                    <React.Fragment key={stop.id}>
                      <span className="my-1 h-6 border-l-2 border-dotted border-slate-400" />
                      <span
                        className={`h-2.5 w-2.5 rounded-full border-2 bg-white ${
                          stop.kind === "pickup"
                            ? "border-amber-600"
                            : "border-sky-600"
                        }`}
                      />
                    </React.Fragment>
                  ))}
                  <span className="my-1 h-6 border-l-2 border-dotted border-slate-400" />
                  <MapPin size={16} className="shrink-0 fill-rose-600 text-rose-600" />
                </div>

                {/* Stacked Waypoint Input Rows */}
                <div className="min-w-0 flex-1 space-y-2">
                  <WaypointInputRow
                    roleLabel="Choose starting point, or click map"
                    point={form.origin}
                    locations={locations}
                    searchResults={searchResults.origin || []}
                    searchBusy={searchBusy === "origin"}
                    targetId="origin"
                    placingTarget={placingTarget}
                    onChange={(next) => setForm((prev) => ({ ...prev, origin: next }))}
                    onChooseLocation={(loc) =>
                      setForm((prev) => ({
                        ...prev,
                        origin: pointFromLocation(loc, prev.origin.kind),
                      }))
                    }
                    onSearch={() => void handleSearchAddress("origin", form.origin.address)}
                    onChooseResult={(res) => {
                      const lat = Number(
                        res.lat ?? res.properties?.lat ?? res.geometry?.coordinates?.[1]
                      );
                      const lng = Number(
                        res.lon ?? res.properties?.lon ?? res.geometry?.coordinates?.[0]
                      );
                      if (!isWithinMetroManila(lat, lng)) {
                        setFormError(
                          "Choose an address whose coordinates are within Metro Manila."
                        );
                        setSearchResults((prev) => ({ ...prev, origin: [] }));
                        return;
                      }
                      setFormError("");
                      setForm((prev) => ({
                        ...prev,
                        origin: {
                          ...prev.origin,
                          locationId: `geocode:${Date.now()}`,
                          name:
                            prev.origin.name.trim() ||
                            String(res.display_name || res.name || "Origin").split(",")[0],
                          address: String(res.display_name || res.name || prev.origin.address),
                          lat: Number.isFinite(lat) ? lat : null,
                          lng: Number.isFinite(lng) ? lng : null,
                        },
                      }));
                      setSearchResults((prev) => ({ ...prev, origin: [] }));
                    }}
                    onPlace={() =>
                      setPlacingTarget((prev) => (prev === "origin" ? null : "origin"))
                    }
                  />

                  {form.stops.map((stop, index) => (
                    <div
                      key={stop.id}
                      draggable
                      onDragStart={() => setDraggedStopIndex(index)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (draggedStopIndex !== null && draggedStopIndex !== index) {
                          moveStop(draggedStopIndex, index);
                        }
                        setDraggedStopIndex(null);
                      }}
                    >
                      <WaypointInputRow
                        roleLabel={`Stop ${index + 1} (${stop.purpose})`}
                        point={stop}
                        locations={locations}
                        searchResults={searchResults[stop.id] || []}
                        searchBusy={searchBusy === stop.id}
                        targetId={stop.id}
                        placingTarget={placingTarget}
                        canMoveUp={index > 0}
                        canMoveDown={index < form.stops.length - 1}
                        onChange={(next) =>
                          setForm((prev) => ({
                            ...prev,
                            stops: prev.stops.map((item) =>
                              item.id === stop.id ? { ...item, ...next } : item
                            ),
                          }))
                        }
                        onChooseLocation={(loc) =>
                          setForm((prev) => ({
                            ...prev,
                            stops: prev.stops.map((item) =>
                              item.id === stop.id
                                ? { ...item, ...pointFromLocation(loc, item.kind) }
                                : item
                            ),
                          }))
                        }
                        onSearch={() => void handleSearchAddress(stop.id, stop.address)}
                        onChooseResult={(res) => {
                          const lat = Number(
                            res.lat ?? res.properties?.lat ?? res.geometry?.coordinates?.[1]
                          );
                          const lng = Number(
                            res.lon ?? res.properties?.lon ?? res.geometry?.coordinates?.[0]
                          );
                          if (!isWithinMetroManila(lat, lng)) {
                            setFormError(
                              "Choose an address whose coordinates are within Metro Manila."
                            );
                            setSearchResults((prev) => ({ ...prev, [stop.id]: [] }));
                            return;
                          }
                          setFormError("");
                          setForm((prev) => ({
                            ...prev,
                            stops: prev.stops.map((item) =>
                              item.id === stop.id
                                ? {
                                    ...item,
                                    locationId: `geocode:${Date.now()}`,
                                    name:
                                      item.name.trim() ||
                                      String(res.display_name || res.name || "Stop").split(
                                        ","
                                      )[0],
                                    address: String(
                                      res.display_name || res.name || item.address
                                    ),
                                    lat: Number.isFinite(lat) ? lat : null,
                                    lng: Number.isFinite(lng) ? lng : null,
                                  }
                                : item
                            ),
                          }));
                          setSearchResults((prev) => ({ ...prev, [stop.id]: [] }));
                        }}
                        onPlace={() =>
                          setPlacingTarget((prev) => (prev === stop.id ? null : stop.id))
                        }
                        onMoveUp={() => moveStop(index, index - 1)}
                        onMoveDown={() => moveStop(index, index + 1)}
                        onRemove={() =>
                          setForm((prev) => ({
                            ...prev,
                            stops: prev.stops.filter((_, i) => i !== index),
                          }))
                        }
                      />
                    </div>
                  ))}

                  <WaypointInputRow
                    roleLabel="Choose destination"
                    point={form.destination}
                    locations={locations}
                    searchResults={searchResults.destination || []}
                    searchBusy={searchBusy === "destination"}
                    targetId="destination"
                    placingTarget={placingTarget}
                    onChange={(next) => setForm((prev) => ({ ...prev, destination: next }))}
                    onChooseLocation={(loc) =>
                      setForm((prev) => ({
                        ...prev,
                        destination: pointFromLocation(loc, prev.destination.kind),
                      }))
                    }
                    onSearch={() =>
                      void handleSearchAddress("destination", form.destination.address)
                    }
                    onChooseResult={(res) => {
                      const lat = Number(
                        res.lat ?? res.properties?.lat ?? res.geometry?.coordinates?.[1]
                      );
                      const lng = Number(
                        res.lon ?? res.properties?.lon ?? res.geometry?.coordinates?.[0]
                      );
                      if (!isWithinMetroManila(lat, lng)) {
                        setFormError(
                          "Choose an address whose coordinates are within Metro Manila."
                        );
                        setSearchResults((prev) => ({ ...prev, destination: [] }));
                        return;
                      }
                      setFormError("");
                      setForm((prev) => ({
                        ...prev,
                        destination: {
                          ...prev.destination,
                          locationId: `geocode:${Date.now()}`,
                          name:
                            prev.destination.name.trim() ||
                            String(res.display_name || res.name || "Destination").split(",")[0],
                          address: String(
                            res.display_name || res.name || prev.destination.address
                          ),
                          lat: Number.isFinite(lat) ? lat : null,
                          lng: Number.isFinite(lng) ? lng : null,
                        },
                      }));
                      setSearchResults((prev) => ({ ...prev, destination: [] }));
                    }}
                    onPlace={() =>
                      setPlacingTarget((prev) =>
                        prev === "destination" ? null : "destination"
                      )
                    }
                  />
                </div>
              </div>

              {/* + Add destination & Options Action Row */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pl-8 text-xs">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const s = createStop("delivery", form.purpose);
                      setForm((prev) => ({
                        ...prev,
                        stops: [...prev.stops, s],
                        optimization: null,
                        polyline: [],
                      }));
                      setSelectedStopId(s.id);
                    }}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-blue-700"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                      <Plus size={12} />
                    </span>
                    Add destination
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const s = createStop("pickup", form.purpose);
                      setForm((prev) => ({ ...prev, stops: [...prev.stops, s] }));
                      setSelectedStopId(s.id);
                    }}
                    className="text-[11px] font-medium text-amber-700 hover:underline"
                  >
                    + Pickup
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowOptions((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100"
                >
                  <SlidersHorizontal size={12} />
                  Options
                </button>
              </div>

              {/* Always-visible shared purpose and vehicle controls */}
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <label className="min-w-0 font-medium text-slate-600">
                    Purpose
                    <select
                      value={form.purpose}
                      onChange={(event) => handlePurposeChange(event.target.value as TransportPurpose)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    >
                      <option value="business_parcel">Business Parcel</option>
                      <option value="company_supply">Company Supply</option>
                    </select>
                  </label>

                  <label className="min-w-0 font-medium text-slate-600">
                    Vehicle type
                    <select
                      value={form.vehicleType}
                      onChange={(event) =>
                        setForm((prev) => ({
                          ...prev,
                          vehicleType: event.target.value,
                          optimization: null,
                          polyline: [],
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    >
                      {!vehicleTypeSpecs.some((spec) => spec.type === form.vehicleType) && (
                        <option value={form.vehicleType}>{form.vehicleType}</option>
                      )}
                      {vehicleTypeSpecs.map((spec) => (
                        <option key={spec.type} value={spec.type}>
                          {spec.label} · {vehicleAvailabilityKnown ? `${spec.availableCount} available` : "availability unavailable"} · {spec.maxCapacityKg ? `${spec.maxCapacityKg} kg` : "capacity not set"}
                        </option>
                      ))}
                    </select>
                    <span className="mt-1 block text-[10px] font-normal leading-4 text-slate-500">
                      {vehicleAvailabilityKnown
                        ? `${activeVehicleSpec.registeredCount} registered · ${activeVehicleSpec.availableCount} available`
                        : "Availability unavailable"}
                    </span>
                  </label>
                </div>
              </div>

              {/* Expandable Route Options (Route Name, Type, Schedule, Cargo, Supply) */}
              {showOptions && (
                <div className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="font-medium text-slate-600">
                      Route Name
                      <input
                        value={form.name}
                        onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                        placeholder="e.g. North NCR Run"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                    </label>

                    <label className="font-medium text-slate-600">
                      Route type
                      <select
                        value={form.routeType}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, routeType: e.target.value as RouteType }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        {ROUTE_TYPES.map((routeType) => (
                          <option key={routeType.value} value={routeType.value}>
                            {routeType.value}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <label className="font-medium text-slate-600">
                      Optimization
                      <select
                        value={form.optimizationMode}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            optimizationMode: e.target.value as OptimizationMode,
                            optimization: null,
                            polyline: [],
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="fastest">Fastest by road time</option>
                        <option value="shortest">Shortest by road distance</option>
                        <option value="balanced">Balanced distance &amp; time</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="font-medium text-slate-600">
                      Cargo Load (kg)
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={form.loadKg}
                        onChange={(e) => setForm((prev) => ({ ...prev, loadKg: e.target.value }))}
                        placeholder={`${calculatedCargoKg.toFixed(1)} kg`}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                    </label>

                    <label className="font-medium text-slate-600">
                      Departure
                      <input
                        type="datetime-local"
                        value={form.scheduledAt}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, scheduledAt: e.target.value }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                    </label>
                  </div>

                  {form.purpose === "company_supply" && (
                    <label className="block font-medium text-slate-600">
                      Supply Manifest
                      <input
                        value={form.supplyManifest}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, supplyManifest: e.target.value }))
                        }
                        placeholder="Requisition / manifest notes"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                    </label>
                  )}

                  <div
                    className={`rounded-lg border p-2 text-[11px] ${
                      !capacityCheck.valid
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span>{activeVehicleSpec.label}</span>
                      <span className="font-semibold">
                        {capacityCheck.loadKg.toFixed(1)}
                        {capacityCheck.cap ? ` / ${capacityCheck.cap} kg` : " kg"}
                      </span>
                    </div>
                    {!capacityCheck.valid && (
                      <p className="mt-1 text-[10px] font-semibold text-rose-700">
                        {capacityCheck.error}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Primary Route Summary Card (Bottom of Left Panel) */}
              <div className="mt-4 rounded-xl border border-slate-200 border-l-4 border-l-blue-600 bg-blue-50/40 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <PurposeBadge purpose={form.purpose} />
                      <span className="text-[10px] font-semibold text-slate-500">
                        {routingRoads
                          ? "Routing…"
                          : form.optimization?.engine || activeVehicleSpec.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-slate-900">
                      {form.name || `${activeTrip.label} · ${form.routeType}`}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {form.stops.length === 0
                        ? "Direct route"
                        : `${form.stops.length} stop${form.stops.length === 1 ? "" : "s"}`} · ETA{" "}
                      {estimatedArrival}
                      {estimatedFuelLiters != null
                        ? ` · ~${estimatedFuelLiters.toFixed(1)} L`
                        : ""}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-sm font-bold text-emerald-700">
                      {formatDuration(totalDurationMin)}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-600">
                      {formatKm(totalRoadKm)}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleOptimizeActiveTrip()}
                    disabled={saving || optimizing || optimizingAll}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Sparkles size={13} />
                    {optimizing ? "Optimizing…" : "Optimize Route"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveRoutePlan()}
                    disabled={saving || optimizing || optimizingAll}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Save size={13} />
                    {saving ? "Saving…" : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyRouteSummary}
                    title="Copy route summary"
                    className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50"
                  >
                    <Copy size={13} />
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* Collapse / Expand Sidebar Pill */}
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-controls="ftm-route-sidebar"
            aria-expanded={sidebarOpen}
            aria-label={sidebarOpen ? "Collapse directions panel" : "Expand directions panel"}
            className="z-30 my-auto flex h-12 w-5 shrink-0 items-center justify-center rounded-r-lg border border-l-0 border-slate-300 bg-white text-slate-600 shadow hover:bg-slate-50"
          >
            {sidebarOpen ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
          </button>

          {/* Full-Bleed Map Canvas */}
          <main className="relative min-w-0 flex-1 h-full">
            {/* Top Floating Search / Filter & Parcel Pill Bar */}
            <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {form.purpose === "business_parcel" && (
                  <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 shadow-md">
                    <Search size={14} className="text-slate-400" />
                    <input
                      value={parcelQuery}
                      onChange={(e) => setParcelQuery(e.target.value)}
                      placeholder="Search tracking or address…"
                      className="w-44 bg-transparent text-xs text-slate-800 outline-none sm:w-56"
                    />
                    {parcelQuery && (
                      <button
                        type="button"
                        onClick={() => setParcelQuery("")}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectedStopId(null);
                    setMapFocusRefresh((value) => value + 1);
                  }}
                  className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md hover:bg-slate-50"
                >
                  <MapPin size={13} className="text-blue-600" />
                  Fit route
                </button>

                {form.purpose === "business_parcel" && (
                  <button
                    type="button"
                    onClick={() => setShowParcelsDrawer((v) => !v)}
                    aria-expanded={showParcelsDrawer}
                    aria-label={`Parcel selection: ${form.parcelIds.length} selected, ${parcelLoadError ? "list unavailable" : `${allParcels.length} records loaded`}`}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-md hover:bg-slate-50"
                  >
                    <Package size={13} className="text-blue-600" />
                    <span>{form.parcelIds.length} selected · {loading ? "Loading" : parcelLoadError ? "unavailable" : `${allParcels.length} records`}</span>
                  </button>
                )}

                {trips.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setMapScope((prev) => (prev === "active" ? "all" : "active"))
                    }
                    className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md hover:bg-slate-50"
                  >
                    <Layers size={13} className="text-slate-600" />
                    {mapScope === "all" ? `All ${trips.length} trips` : activeTrip.label}
                  </button>
                )}
              </div>

              <div className="pointer-events-auto hidden items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-[11px] text-slate-600 shadow-sm md:flex">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-blue-600" /> Origin
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> Pickup
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-sky-500" /> Delivery
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-rose-600" /> Dest
                </span>
              </div>
            </div>

            {placingTarget && (
              <div className="pointer-events-none absolute top-14 left-1/2 z-20 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-1.5 text-xs font-medium text-white shadow-lg">
                Click on the Metro Manila map to place {placingTarget}
              </div>
            )}

            {/* Floating Eligible Parcels Drawer */}
            {form.purpose === "business_parcel" && showParcelsDrawer && (
              <div className="absolute top-14 left-3 z-20 max-h-[65vh] w-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-2xl sm:w-96">
                <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Eligible Business Parcels
                    </h3>
                    <p className="text-[10px] text-slate-500">
                      Pickup before delivery order is preserved.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={parcelStatusFilter}
                      onChange={(e) => setParcelStatusFilter(e.target.value)}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] text-slate-700"
                    >
                      <option value="all">All</option>
                      <option value="booked">Booked</option>
                      <option value="picked_up">Picked up</option>
                      <option value="in_transit">In transit</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowParcelsDrawer(false)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                {filteredParcels.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No matching parcels found.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredParcels.slice(0, 30).map((parcel) => {
                      const checked = form.parcelIds.includes(String(parcel.id));
                      const eligible =
                        checked ||
                        canCollectParcelOnRoute(parcel, {
                          id: form.id || activeTrip.tripId,
                          status: form.status,
                          parcel_ids: form.parcelIds,
                          route_details: {
                            origin: form.origin,
                            destination: form.destination,
                            stops: form.stops,
                          },
                          route_geojson: {
                            route_geometry: {
                              coordinates: form.polyline.map(({ lat, lng }) => [lng, lat]),
                            },
                          },
                        });
                      const tracking =
                        parcel.tracking_number || parcel.trackingNumber || parcel.id;
                      const dest =
                        parcel.dropoff_location ||
                        parcel.delivery_address ||
                        parcel.destination ||
                        "Metro Manila";
                      return (
                        <label
                          key={String(parcel.id)}
                          className={`flex cursor-pointer items-start gap-2.5 py-2 text-xs transition hover:bg-slate-50 ${
                            checked ? "bg-blue-50/40" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!eligible}
                            onChange={(e) => {
                              if (e.target.checked) {
                                const pickupPt = parcelLocation(parcel, "pickup");
                                const deliveryPt = parcelLocation(parcel, "delivery");
                                if (
                                  !pickupPt ||
                                  !validPoint(pickupPt) ||
                                  !deliveryPt ||
                                  !validPoint(deliveryPt)
                                ) {
                                  setFormError(
                                    `Parcel ${String(
                                      tracking
                                    )} needs valid pickup and delivery locations before it can be routed.`
                                  );
                                  return;
                                }
                                const rawWeightKg = Number(parcel.weight_kg);
                                const weightKg =
                                  Number.isFinite(rawWeightKg) && rawWeightKg > 0
                                    ? rawWeightKg
                                    : undefined;
                                const addedStops: RouteStop[] = [
                                  {
                                    ...pickupPt,
                                    id: `stop-pickup-${parcel.id}-${crypto
                                      .randomUUID()
                                      .slice(0, 6)}`,
                                    purpose: "Parcel pickup",
                                    arrival: "",
                                    departure: "",
                                    durationMinutes: 10,
                                    instructions: `Collect ${String(tracking)}`,
                                    parcelReference: String(tracking),
                                    weightKg,
                                    parcelEvents: [
                                      {
                                        parcelId: String(parcel.id),
                                        trackingNumber: String(tracking),
                                        kind: "pickup",
                                        weightKg,
                                      },
                                    ],
                                  },
                                  {
                                    ...deliveryPt,
                                    id: `stop-delivery-${parcel.id}-${crypto
                                      .randomUUID()
                                      .slice(0, 6)}`,
                                    purpose: "Parcel delivery",
                                    arrival: "",
                                    departure: "",
                                    durationMinutes: 10,
                                    instructions: `Deliver ${String(tracking)}`,
                                    parcelReference: String(tracking),
                                    weightKg,
                                    parcelEvents: [
                                      {
                                        parcelId: String(parcel.id),
                                        trackingNumber: String(tracking),
                                        kind: "delivery",
                                        weightKg,
                                      },
                                    ],
                                  },
                                ];
                                setFormError("");
                                setForm((prev) => ({
                                  ...prev,
                                  parcelIds: [...prev.parcelIds, String(parcel.id)],
                                  stops: [...prev.stops, ...addedStops],
                                }));
                              } else {
                                setForm((prev) => ({
                                  ...prev,
                                  parcelIds: prev.parcelIds.filter(
                                    (id) => id !== String(parcel.id)
                                  ),
                                  stops: prev.stops.filter(
                                    (s) =>
                                      !s.parcelEvents?.some(
                                        (ev) => ev.parcelId === String(parcel.id)
                                      )
                                  ),
                                }));
                              }
                            }}
                            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900">
                                {String(tracking)}
                              </span>
                              <StatusBadge status={String(parcel.status || "booked")} />
                              {parcel.weight_kg != null && (
                                <span className="text-[11px] text-slate-500">
                                  {Number(parcel.weight_kg)} kg
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              To: {String(dest)}
                            </p>
                            {!eligible && (
                              <p className="text-[10px] text-amber-700">
                                Pickup must be on this route and uncollected.
                              </p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <LeafletMap
              key={mapResetKey}
              className="ftm-route-map relative z-0 h-full w-full"
              markers={mapMarkers}
              paths={mapScope === "active" && activePolyline.length > 1 ? [activePolyline] : []}
              coloredPaths={mapRoutePaths}
              center={{ lat: 14.5736108, lng: 121.0329706 }}
              zoom={12}
              minZoom={10}
              maxZoom={19}
              zoomSnap={0.25}
              zoomDelta={0.5}
              focusKey={mapFocusKey}
              focusPoints={mapFocusPoints}
              focusMaxZoom={13}
              refreshTilesKey={refreshTilesKey}
              onMarkerClick={(marker) => {
                const selection = trips
                  .flatMap((trip) => trip.form.stops.map((stop) => ({ trip, stop })))
                  .find(({ trip, stop }) => marker.id === `${trip.tripId}::${stop.id}`);
                if (!selection) return;
                setActiveTripId(selection.trip.tripId);
                setSidebarOpen(true);
                setTrips((current) =>
                  current.map((item) =>
                    item.tripId === selection.trip.tripId
                      ? { ...item, selectedStopId: selection.stop.id }
                      : item
                  )
                );
              }}
              onMapClick={(latlng: LatLng) => {
                if (!placingTarget) return;
                const inside = isWithinMetroManila(latlng.lat, latlng.lng);
                if (!inside) {
                  setFormError(
                    `Pinned point (${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(
                      4
                    )}) is outside Metro Manila.`
                  );
                  setPlacingTarget(null);
                  return;
                }
                const locationId = `pin:${Date.now()}-${Math.random().toString(36).slice(2)}`;
                const pendingLabel = "Resolving address";
                if (placingTarget === "origin") {
                  setForm((prev) => ({
                    ...prev,
                    origin: {
                      ...prev.origin,
                      locationId,
                      name: pendingLabel,
                      address: pendingLabel,
                      lat: latlng.lat,
                      lng: latlng.lng,
                    },
                  }));
                } else if (placingTarget === "destination") {
                  setForm((prev) => ({
                    ...prev,
                    destination: {
                      ...prev.destination,
                      locationId,
                      name: pendingLabel,
                      address: pendingLabel,
                      lat: latlng.lat,
                      lng: latlng.lng,
                    },
                  }));
                } else {
                  setForm((prev) => ({
                    ...prev,
                    stops: prev.stops.map((s) =>
                      s.id === placingTarget
                        ? {
                            ...s,
                            locationId,
                            name: pendingLabel,
                            address: pendingLabel,
                            lat: latlng.lat,
                            lng: latlng.lng,
                          }
                        : s
                    ),
                  }));
                }
                setFormError("");
                setPlacingTarget(null);
                void resolvePinnedAddress(placingTarget, locationId, latlng);
              }}
            />

            {form.polyline.length < 2 && (
              <div
                className="pointer-events-none absolute top-14 right-3 z-10 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow"
                role="status"
              >
                {routingRoads
                  ? "Loading road network…"
                  : roadError
                    ? "Road geometry unavailable · showing stops only"
                    : "Select origin & destination for road route"}
              </div>
            )}

            <div className="absolute bottom-6 left-4 z-10">
              <button
                type="button"
                onClick={() => setShowMapLayers((open) => !open)}
                aria-expanded={showMapLayers}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-lg hover:bg-slate-50"
              >
                <Layers size={15} className="text-slate-700" />
                <span>Layers</span>
              </button>
              {showMapLayers && <div role="menu" aria-label="Map layers" className="absolute bottom-full left-0 mb-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"><span>Street map</span><Check size={14} className="text-emerald-600" /></div>
                <button type="button" role="menuitem" onClick={() => { setRefreshTilesKey((key) => key + 1); setShowMapLayers(false); }} className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"><RefreshCw size={13} /> Reload map tiles</button>
              </div>}
            </div>
          </main>
        </div>
      ) : (
        /* Saved Plans & History */
        <section className="ftm-saved-plans flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
          <div className="mx-auto w-full max-w-[1480px]">
            <header className="ftm-saved-header">
              <div className="flex min-w-0 items-start gap-3">
                <span className="ftm-saved-heading-icon"><RouteIcon size={19} /></span>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#a0144d]">Route library</p>
                  <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Saved Route Plans</h2>
                  <p className="mt-1 text-xs text-slate-500">Review route details, load a plan into a trip, or remove an outdated plan.</p>
                </div>
              </div>
              <div className="ftm-saved-count"><strong>{filteredPlans.length}</strong><span>{filteredPlans.length === 1 ? "plan" : "plans"} shown</span><span className="ftm-saved-count-total">of {plans.length}</span></div>
            </header>

            <div className="ftm-saved-toolbar" role="search" aria-label="Filter saved route plans">
              <label className="ftm-saved-search">
                <Search size={16} aria-hidden="true" />
                <span className="sr-only">Search route plans</span>
                <input
                  value={savedRouteQuery}
                  onChange={(e) => setSavedRouteQuery(e.target.value)}
                  placeholder="Search route name or location"
                />
              </label>
              <label className="ftm-saved-filter">
                <span>Purpose</span>
                <select value={purposeFilter} onChange={(e) => setPurposeFilter(e.target.value as "all" | TransportPurpose)}>
                  <option value="all">All purposes</option>
                  <option value="business_parcel">Business Parcel</option>
                  <option value="company_supply">Company Supply</option>
                </select>
              </label>
              <label className="ftm-saved-filter">
                <span>Status</span>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All statuses</option>
                  {PLAN_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </label>
              <label className="ftm-saved-filter">
                <span>Route type</span>
                <select value={routeTypeFilter} onChange={(e) => setRouteTypeFilter(e.target.value)}>
                  <option value="all">All route types</option>
                  {ROUTE_TYPES.map((rt) => <option key={rt.value} value={rt.value}>{rt.value}</option>)}
                </select>
              </label>
            </div>

            {filteredPlans.length === 0 ? (
              <div className="ftm-saved-empty">
                <span className="ftm-saved-empty-icon"><RouteIcon size={20} /></span>
                <h3>{plans.length ? "No matching route plans" : "No saved routes yet"}</h3>
                <p>{plans.length ? "Try changing your search or filters." : "Create and save a route to keep it available here."}</p>
                <button type="button" onClick={() => setActiveTab("workspace")} className="ftm-saved-primary">Open route planner</button>
              </div>
            ) : (
              <div className="ftm-saved-list" aria-label="Saved route plans">
                {filteredPlans.map((plan) => {
                  const details = planDetails(plan);
                  const purpose = inferPurposeFromPlan(plan);
                  const originLabel = String(details.origin?.name || details.origin?.address || "Origin not set");
                  const destLabel = String(details.destination?.name || details.destination?.address || "Destination not set");
                  const stopCount = Array.isArray(details.stops) ? details.stops.length : 0;
                  const planTitle = String(plan.name || plan.route_name || `Route ${plan.id}`);
                  const vehicleType = String(details.vehicle_type || plan.vehicle_type || "Vehicle type not set");
                  const routeType = String(details.route_type || plan.route_type || "Custom route");
                  return (
                    <article key={String(plan.id)} className="ftm-saved-route-card">
                      <div className="ftm-saved-route-content">
                        <div className="ftm-saved-route-title-row">
                          <h3 title={planTitle}>{planTitle}</h3>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <PurposeBadge purpose={purpose} />
                            <StatusBadge status={mapRouteStatusToUi(plan)} />
                          </div>
                        </div>
                        <div className="ftm-saved-route-path">
                          <div className="ftm-saved-endpoint"><span className="ftm-saved-origin-dot" /><span><small>Origin</small><strong title={originLabel}>{originLabel}</strong></span></div>
                          <span className="ftm-saved-path-connector" aria-hidden="true" />
                          <div className="ftm-saved-endpoint"><span className="ftm-saved-destination-dot" /><span><small>Destination</small><strong title={destLabel}>{destLabel}</strong></span></div>
                        </div>
                        <div className="ftm-saved-route-meta">
                          <span><strong>{stopCount}</strong> intermediate {stopCount === 1 ? "stop" : "stops"}</span>
                          <span>{routeType}</span>
                          <span>{vehicleType}</span>
                          <span>{formatDate(plan.scheduled_at)}</span>
                        </div>
                      </div>
                      <div className="ftm-saved-route-actions">
                        <button type="button" onClick={() => setInspectPlan(plan)} className="ftm-saved-secondary"><Eye size={14} /> Details</button>
                        <button type="button" onClick={() => handleLoadPlanIntoTrip(plan)} className="ftm-saved-primary" aria-label={`Load ${planTitle} into ${activeTrip.label}`}><span>Load into {activeTrip.label}</span><ChevronRight size={15} /></button>
                        <button type="button" onClick={() => setDeleteTarget(plan)} aria-label={`Delete plan ${planTitle}`} title="Delete route plan" className="ftm-saved-delete"><Trash2 size={15} /></button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {inspectPlan && (
        <Modal
          title={String(inspectPlan.name || inspectPlan.route_name || "Route Plan Details")}
          onClose={() => setInspectPlan(null)}
        >
          <div className="space-y-3 text-xs text-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <PurposeBadge purpose={inferPurposeFromPlan(inspectPlan)} />
              <StatusBadge status={mapRouteStatusToUi(inspectPlan)} />
              <span className="text-slate-500">
                Scheduled: {formatDate(inspectPlan.scheduled_at)}
              </span>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
              <p>
                <strong>Origin:</strong>{" "}
                {planDetails(inspectPlan).origin?.name ||
                  planDetails(inspectPlan).origin?.address ||
                  "—"}
              </p>
              <p className="mt-1">
                <strong>Destination:</strong>{" "}
                {planDetails(inspectPlan).destination?.name ||
                  planDetails(inspectPlan).destination?.address ||
                  "—"}
              </p>
              <p className="mt-1">
                <strong>Intermediate Stops:</strong> {planDetails(inspectPlan).stops?.length ?? 0}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInspectPlan(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => handleLoadPlanIntoTrip(inspectPlan)}
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Load into {activeTrip.label}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="Delete Saved Route Plan?" onClose={() => setDeleteTarget(null)}>
          <div className="space-y-4 text-xs text-slate-700">
            <p>
              Are you sure you want to delete{" "}
              <strong>
                {String(deleteTarget.name || deleteTarget.route_name || deleteTarget.id)}
              </strong>
              ? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPlan}
                onClick={() => void handleConfirmDeletePlan()}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingPlan ? "Deleting…" : "Delete Plan"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
