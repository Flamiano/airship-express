"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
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
import dynamic from "next/dynamic";
import type { FormEvent, ReactNode } from "react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { SkeletonMap } from "../../../components/global/PageSkeleton";
import type { LeafletMarker } from "../../../components/map/LeafletMap";
import { BranchLocationSelector } from "../../../components/shared/BranchLocationSelector";
import { fetchJson } from "../../../lib/api";
import {
  isWithinMetroManila,
  METRO_MANILA_BOUNDS,
} from "../../../lib/metroManilaGeo";
import {
  extractOsrmRouteGeometry,
  sliceOsrmPolylineForLegs,
  type DriverToPickupLeg,
  type OptimizationMode,
  type RouteLegGeometry,
  type StopScheduleItem,
  type VehicleRouteResult,
} from "../../../lib/optimize";
import type { IncomingTransportRequest } from "../../../lib/incomingTransportTypes";
import {
  classifyVehicleCategory,
  DEFAULT_VEHICLE_INCENTIVE_POLICY,
  extractLegacyMotorcycleConfig,
  normalizeVehicleIncentivePolicy,
  type VehicleIncentivePolicyConfig,
} from "../../../lib/driverIncentives";
import {
  determineWorkflowForVehicle,
  WORKFLOW_LABELS,
  WORKFLOW_STEPS,
} from "../../../lib/transportationWorkflows";
import {
  clusterParcelsByBarangay,
  checkMotorcycleParcelSafety,
  DEFAULT_MOTORCYCLE_CONFIG,
  extractBarangayArea,
  normalizeMotorcycleConfig,
  splitClusterParcelsIntoBatches,
  type MotorcycleOperationsConfig,
  type MotorcycleParcelInput,
} from "../../../lib/motorcycleOperations";
import { canCollectParcelOnRoute } from "../../../lib/routeParcelEligibility";
import { SERVICE_AREA_CITIES, SERVICE_CITY_BOUNDS } from "../../../lib/serviceAreas";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";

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
type LocationKind =
  | "hub"
  | "warehouse"
  | "customer"
  | "pickup"
  | "delivery"
  | "custom";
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
  serviceTimeMinutes?: number;
  timeWindowStartMin?: number | null;
  timeWindowEndMin?: number | null;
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
  fuel_efficiency_km_per_l?: number | null;
  fuel_efficiency?: number | null;
  locationLat?: number | null;
  locationLng?: number | null;
  location_lat?: number | null;
  location_lng?: number | null;
};
type DriverLocationPoint = {
  lat: number;
  lng: number;
  label: string;
  vehicleId?: string;
};
type Optimization = {
  engine?: string | null;
  isOrToolsOptimized?: boolean;
  manuallyAdjusted?: boolean;
  fallback?: boolean;
  fallbackReason?: string | null;
  optimizedAt?: string | null;
  distanceKm?: number | null;
  osrmDistanceKm?: number | null;
  baselineDistanceKm?: number | null;
  distanceSavedKm?: number | null;
  durationMinutes?: number | null;
  osrmDurationMinutes?: number | null;
  baselineEtaMinutes?: number | null;
  etaImprovementMin?: number | null;
  fuelEfficiencyKmPerL?: number | null;
  baselineFuelLiters?: number | null;
  optimizedFuelLiters?: number | null;
  fuelSavedLiters?: number | null;
  fuelSavingsPct?: number | null;
  fleetUtilizationPct?: number | null;
  vehiclesUsed?: number | null;
  routes?: VehicleRouteResult[] | null;
  solverMetadata?: Record<string, unknown> | null;
  driverToPickup?: DriverToPickupLeg | null;
  legPolylines?: RouteLegGeometry[] | null;
  geometrySignature?: string | null;
  totalWithApproachDistanceKm?: number | null;
  totalWithApproachEtaMinutes?: number | null;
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
  driver_location?: DriverLocationPoint | null;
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
  linkedTransportRequestIds: string[];
  supplyManifest: string;
  supplyCategory: string;
  supplyUnits: string;
  origin: RoutePoint;
  destination: RoutePoint;
  driverLocation?: DriverLocationPoint | null;
  stops: RouteStop[];
  baselineStops?: RouteStop[];
  maxRouteDurationMin?: number | null;
  manuallyAdjusted?: boolean;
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

const ROUTE_TYPES: Array<{
  value: RouteType;
  origin: LocationKind;
  destination: LocationKind;
}> = [
  { value: "Hub-to-Hub", origin: "hub", destination: "hub" },
  {
    value: "Warehouse-to-Warehouse",
    origin: "warehouse",
    destination: "warehouse",
  },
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

function pointFromLocation(
  location: LocationOption,
  kind: LocationKind,
): RoutePoint {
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
  purpose: TransportPurpose = "business_parcel",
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
  if (
    ["vehicle_assigned", "driver_assigned", "ready", "assigned"].includes(
      status,
    )
  ) {
    return "Scheduled";
  }
  if (status === "active") return "Active";
  if (status === "in_progress") return "In Progress";
  if (status === "completed_with_remaining") return "Completed";
  return status
    .replace(/_/g, " ")
    .replace(/^\w/, (letter) => letter.toUpperCase());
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
    !(Number(point.lat) === 0 && Number(point.lng) === 0),
  );
}

function isHubPickupPoint(point: RoutePoint | null): boolean {
  if (!point) return true;
  if (/binondo|airship express hub|branch hub/i.test(`${point.name} ${point.address}`)) {
    return true;
  }
  return Boolean(
    point.lat != null &&
      point.lng != null &&
      HUB_POINT.lat != null &&
      HUB_POINT.lng != null &&
      Math.abs(Number(point.lat) - HUB_POINT.lat) < 0.004 &&
      Math.abs(Number(point.lng) - HUB_POINT.lng) < 0.004,
  );
}

function cityFallbackCoords(addressText: string): { lat: number; lng: number } | null {
  const lower = addressText.toLowerCase();
  const city = SERVICE_AREA_CITIES.find((c) => lower.includes(c.toLowerCase()));
  if (!city) return null;
  const bounds = SERVICE_CITY_BOUNDS[city];
  if (!bounds) return null;
  return {
    lat: Number(((bounds.minLat + bounds.maxLat) / 2).toFixed(6)),
    lng: Number(((bounds.minLng + bounds.maxLng) / 2).toFixed(6)),
  };
}

function addressFromReverseGeocode(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const payload = value as Record<string, unknown>;
  const feature = Array.isArray(payload.features)
    ? (payload.features.find((item) => item && typeof item === "object") as
        | Record<string, unknown>
        | undefined)
    : undefined;
  const properties = (
    feature?.properties && typeof feature.properties === "object"
      ? feature.properties
      : payload
  ) as Record<string, unknown>;
  const displayName = String(
    properties.display_name || properties.formatted || "",
  ).trim();
  if (displayName) return displayName;

  const street = [
    properties.house_number || properties.housenumber,
    properties.road || properties.street,
  ]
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
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean);
  return [...new Set(parts)].join(", ");
}

function cargoLoadForRoute(
  form: RouteForm,
  parcelById: Map<string, ParcelRecord>,
) {
  const manualLoad = Number(form.loadKg);
  if (Number.isFinite(manualLoad) && manualLoad > 0) {
    return { loadKg: manualLoad, complete: true };
  }

  const weights =
    form.purpose === "company_supply"
      ? form.stops.map((stop) => Number(stop.weightKg))
      : form.parcelIds.map((id) => Number(parcelById.get(id)?.weight_kg));
  const validWeights = weights.filter(
    (weight) => Number.isFinite(weight) && weight > 0,
  );
  return {
    loadKg: validWeights.reduce((total, weight) => total + weight, 0),
    complete: validWeights.length === weights.length,
  };
}

function preservesParcelEventOrder(
  origin: RoutePoint,
  stops: RouteStop[],
  destination: RoutePoint,
  parcelIds: string[],
) {
  const sequence = [origin, ...stops, destination];
  return parcelIds.every((parcelId) => {
    const pickupIndex = sequence.findIndex((point) =>
      point.parcelEvents?.some(
        (event) => event.parcelId === parcelId && event.kind === "pickup",
      ),
    );
    const deliveryIndex = sequence.findIndex((point) =>
      point.parcelEvents?.some(
        (event) => event.parcelId === parcelId && event.kind === "delivery",
      ),
    );
    return pickupIndex < 0 || deliveryIndex < 0 || pickupIndex < deliveryIndex;
  });
}

function parcelLocation(
  parcel: ParcelRecord,
  kind: ParcelEvent["kind"],
): RoutePoint | null {
  const row = parcel as Record<string, unknown>;
  const firstValue = (...keys: string[]) =>
    keys
      .map((key) => row[key])
      .find((value) => value != null && String(value).trim()) as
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
        ]),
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
          ]),
    ),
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
          ]),
    ),
  );
  const name = firstValue(
    ...(isPickup
      ? ["pickup_name", "pickupName", "sender_name", "senderName"]
      : ["recipient_name", "recipientName", "dropoff_name", "dropoffName"]),
  );
  const hasValidCoords = Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0);
  if (isPickup && !hasValidCoords && /binondo|airship express hub|branch hub/i.test(String(address))) {
    return {
      locationId: `parcel:${parcel.id}:${kind}`,
      kind: "pickup",
      name: HUB_POINT.name,
      address: HUB_POINT.address,
      lat: HUB_POINT.lat,
      lng: HUB_POINT.lng,
    };
  }
  return {
    locationId: `parcel:${parcel.id}:${kind}`,
    kind: isPickup ? "pickup" : "delivery",
    name: String(
      name ||
        String(address).split(",")[0] ||
        (isPickup ? "Parcel pickup" : "Parcel delivery"),
    ),
    address: String(address),
    lat: hasValidCoords ? latitude : null,
    lng: hasValidCoords ? longitude : null,
  };
}

function planDetails(plan: RoutePlan) {
  return plan.route_details || plan.routeDetails || {};
}

function inferPurposeFromPlan(plan: RoutePlan): TransportPurpose {
  const details = planDetails(plan);
  const explicit = String(
    details.transport_purpose ||
      details.purpose ||
      plan.transport_purpose ||
      plan.purpose ||
      "",
  ).toLowerCase();
  if (explicit.includes("supply") || explicit.includes("company"))
    return "company_supply";
  if (explicit.includes("parcel") || explicit.includes("business"))
    return "business_parcel";
  const rType = String(
    details.route_type || details.routeType || plan.route_type || "",
  );
  if (rType === "Warehouse-to-Warehouse") return "company_supply";
  return "business_parcel";
}

function toLatLng(point: RoutePoint): LatLng | null {
  return validPoint(point)
    ? { lat: Number(point.lat), lng: Number(point.lng) }
    : null;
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
  return hours
    ? `${hours}h ${Math.ceil(minutes % 60)}m`
    : `${Math.max(0, Math.ceil(minutes))} min`;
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
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function scheduledOperationLabel(plan: RoutePlan, now: number) {
  const status = String(plan.status || "")
    .trim()
    .toLowerCase()
    .replace(/[ -]+/g, "_");
  if (/complete|delivered/.test(status)) return "Completed";
  if (/active|progress|in_transit|started|dispatched/.test(status))
    return "In progress";
  const scheduledAt = new Date(String(plan.scheduled_at || "")).getTime();
  return Number.isFinite(scheduledAt) && scheduledAt <= now
    ? "Due · needs operation"
    : "Upcoming today";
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
    routeType:
      purpose === "company_supply" ? "Warehouse-to-Warehouse" : "Hub-to-Hub",
    vehicleType: purpose === "company_supply" ? "Light Truck" : "Van",
    optimizationMode: "fastest",
    vehicleId: "",
    driverId: "",
    parcelIds: [],
    linkedTransportRequestIds: [],
    supplyManifest: "",
    supplyCategory: "Operational Supplies",
    supplyUnits: "",
    origin: { ...HUB_POINT },
    destination: blankPoint(purpose === "company_supply" ? "warehouse" : "hub"),
    driverLocation: null,
    stops: [],
    baselineStops: [],
    maxRouteDurationMin: null,
    manuallyAdjusted: false,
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
  purpose: TransportPurpose = "business_parcel",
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
    linkedTransportRequestIds: [],
    origin: {
      ...source.origin,
      parcelEvents: source.origin.parcelEvents
        ? [...source.origin.parcelEvents]
        : undefined,
    },
    destination: {
      ...source.destination,
      parcelEvents: source.destination.parcelEvents
        ? [...source.destination.parcelEvents]
        : undefined,
    },
    driverLocation: source.driverLocation ? { ...source.driverLocation } : null,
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
  const insideNcr = hasCoords
    ? isWithinMetroManila(point.lat, point.lng)
    : true;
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
          <BranchLocationSelector
            compact
            required={false}
            branchLabel="Branch"
            locationLabel="Location"
            branchId={point.locationId.startsWith("branch:") ? point.locationId.slice(7) : ""}
            locationId={point.locationId.startsWith("branch-loc:") ? point.locationId.slice(11) : ""}
            onSelect={(sel) => {
              if (!sel.branchId) {
                onChange({ ...point, locationId: "", lat: null, lng: null });
                return;
              }
              onChange({
                ...point,
                locationId: sel.locationId ? `branch-loc:${sel.locationId}` : `branch:${sel.branchId}`,
                name: sel.resolvedLabel || point.name,
                address: sel.resolvedAddress || point.address,
                lat: sel.latitude ?? point.lat,
                lng: sel.longitude ?? point.lng,
              });
            }}
          />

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
                value={
                  point.locationId.startsWith("geocode:")
                    ? ""
                    : point.locationId
                }
                onChange={(event) => {
                  const found = locations.find(
                    (location) => location.id === event.target.value,
                  );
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
                  locationId: point.locationId.startsWith("geocode:")
                    ? point.locationId
                    : "",
                })
              }
              placeholder="Hub, branch, or recipient name"
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
            />
          </label>

          {"serviceTimeMinutes" in point || targetId.startsWith("stop") ? (
            <div className="grid grid-cols-3 gap-1.5">
              <label className="font-medium text-slate-600">
                Service (min)
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={(point as RouteStop).serviceTimeMinutes ?? 5}
                  onChange={(event) =>
                    onChange({
                      ...point,
                      serviceTimeMinutes: Math.max(
                        0,
                        Number(event.target.value) || 0,
                      ),
                    } as RouteStop)
                  }
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-800"
                />
              </label>
              <label className="font-medium text-slate-600">
                TW Start (min)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  placeholder="Any"
                  value={(point as RouteStop).timeWindowStartMin ?? ""}
                  onChange={(event) =>
                    onChange({
                      ...point,
                      timeWindowStartMin:
                        event.target.value === ""
                          ? null
                          : Math.max(0, Number(event.target.value)),
                    } as RouteStop)
                  }
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-800"
                />
              </label>
              <label className="font-medium text-slate-600">
                TW End (min)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  placeholder="Any"
                  value={(point as RouteStop).timeWindowEndMin ?? ""}
                  onChange={(event) =>
                    onChange({
                      ...point,
                      timeWindowEndMin:
                        event.target.value === ""
                          ? null
                          : Math.max(0, Number(event.target.value)),
                    } as RouteStop)
                  }
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] text-slate-800"
                />
              </label>
            </div>
          ) : null}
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
          <h2
            id="route-modal-title"
            className="text-base font-bold text-slate-900"
          >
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
  const [incentivePolicy, setIncentivePolicy] = useState<VehicleIncentivePolicyConfig>(DEFAULT_VEHICLE_INCENTIVE_POLICY);
  const [motorcycleConfig, setMotorcycleConfig] = useState<MotorcycleOperationsConfig>(DEFAULT_MOTORCYCLE_CONFIG);
  const [vehicleAvailabilityKnown, setVehicleAvailabilityKnown] =
    useState(false);
  const [allParcels, setAllParcels] = useState<ParcelRecord[]>([]);
  const [deliveryRequests, setDeliveryRequests] = useState<IncomingTransportRequest[]>([]);
  const [selectedDeliveryRequestIds, setSelectedDeliveryRequestIds] = useState<string[]>([]);
  const [deliveryRequestQuery, setDeliveryRequestQuery] = useState("");
  const [showDeliveryRequestsDrawer, setShowDeliveryRequestsDrawer] = useState(false);
  const [lastSavedPlanMeta, setLastSavedPlanMeta] = useState<{ id: string; name: string; purpose: TransportPurpose } | null>(null);
  const urlRequestInitDone = useRef(false);
  const [locations, setLocations] = useState<LocationOption[]>(DEFAULT_HUBS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [parcelLoadError, setParcelLoadError] = useState("");
  const [saveWarning, setSaveWarning] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");
  const [activeTab, setActiveTab] = useState<"workspace" | "management">(
    "workspace",
  );

  const initialTrip = useMemo(
    () => createTripWorkspaceItem(1, "business_parcel"),
    [],
  );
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
    () =>
      trips.find((t) => t.tripId === activeTripId) || trips[0] || initialTrip,
    [trips, activeTripId, initialTrip],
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

  const todayScheduledPlans = useMemo(
    () =>
      plans
        .filter((plan) => {
          if (!plan.scheduled_at || !todayKey) return false;
          const scheduledAt = new Date(String(plan.scheduled_at));
          if (
            !Number.isFinite(scheduledAt.getTime()) ||
            operationDateKey(scheduledAt) !== todayKey
          )
            return false;
          return !/cancel/.test(String(plan.status || "").toLowerCase());
        })
        .sort(
          (a, b) =>
            new Date(String(a.scheduled_at)).getTime() -
            new Date(String(b.scheduled_at)).getTime(),
        ),
    [plans, todayKey],
  );

  const updateActiveTrip = useCallback(
    (updater: (prev: TripWorkspaceItem) => TripWorkspaceItem) => {
      setTrips((prevTrips) =>
        prevTrips.map((t) => (t.tripId === activeTrip.tripId ? updater(t) : t)),
      );
    },
    [activeTrip.tripId],
  );

  const setForm = useCallback(
    (next: RouteForm | ((prev: RouteForm) => RouteForm)) => {
      setRoutingRoads(false);
      updateActiveTrip((prev) => {
        const nextForm = typeof next === "function" ? next(prev.form) : next;
        const routePointCount = routePoints(nextForm).filter(validPoint).length;
        const routeSequence = (value: RouteForm) =>
          JSON.stringify(
            routePoints(value).map((point) => [point.lat, point.lng]),
          );
        const routeChanged =
          routeSequence(nextForm) !== routeSequence(prev.form);
        const hasNewOptimization =
          Boolean(nextForm.optimization?.optimizedAt) &&
          nextForm.optimization?.optimizedAt !==
            prev.form.optimization?.optimizedAt;
        const loadedAnotherPlan = Boolean(
          nextForm.id && nextForm.id !== prev.form.id,
        );
        const markedManualAdjust = Boolean(
          nextForm.manuallyAdjusted && !prev.form.manuallyAdjusted,
        );
        const shouldInvalidateRoute =
          routeChanged &&
          !hasNewOptimization &&
          !loadedAnotherPlan &&
          !markedManualAdjust;
        const stopIdSig = (stops: RouteStop[]) =>
          stops
            .map((s) => s.id)
            .sort()
            .join("|");
        const stopSetChanged =
          stopIdSig(nextForm.stops) !== stopIdSig(prev.form.stops);
        const safeForm = shouldInvalidateRoute
          ? {
              ...nextForm,
              optimization: null,
              manuallyAdjusted:
                Boolean(prev.form.optimization) ||
                Boolean(nextForm.manuallyAdjusted),
              polyline: [],
              ...(stopSetChanged ? { baselineStops: [] } : {}),
            }
          : markedManualAdjust
            ? { ...nextForm, polyline: [] }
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
    [setRoutingRoads, updateActiveTrip],
  );

  const setRoadError = useCallback(
    (msg: string) => updateActiveTrip((prev) => ({ ...prev, roadError: msg })),
    [updateActiveTrip],
  );

  const setFormError = useCallback(
    (msg: string) => updateActiveTrip((prev) => ({ ...prev, formError: msg })),
    [updateActiveTrip],
  );

  const setSelectedStopId = useCallback(
    (id: string | null) =>
      updateActiveTrip((prev) => ({ ...prev, selectedStopId: id })),
    [updateActiveTrip],
  );

  const [searchResults, setSearchResults] = useState<
    Record<string, SearchResult[]>
  >({});
  const [searchBusy, setSearchBusy] = useState<string | null>(null);
  const searchSequence = useRef<Record<string, number>>({});
  const [placingTarget, setPlacingTarget] = useState<string | null>(null);
  const [resolvingPinIds, setResolvingPinIds] = useState<string[]>([]);
  const [optimizing, setOptimizing] = useState(false);
  const [inspectorStepState, setInspectorStepState] = useState<{
    key: string;
    value: number | "all";
  }>({ key: "", value: "all" });
  const [saving, setSaving] = useState(false);
  const [inspectPlan, setInspectPlan] = useState<RoutePlan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoutePlan | null>(null);
  const [deletingPlan, setDeletingPlan] = useState(false);

  const [savedRouteQuery, setSavedRouteQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [routeTypeFilter, setRouteTypeFilter] = useState("all");
  const [purposeFilter, setPurposeFilter] = useState<"all" | TransportPurpose>(
    "all",
  );

  const [parcelQuery, setParcelQuery] = useState("");
  const [parcelStatusFilter, setParcelStatusFilter] = useState("all");

  const loadData = useCallback(async () => {
    try {
      const [planRows, vehicleRows, locationRows, parcelRows, transportRows] =
        await Promise.all([
          fetchJson("/api/route-plans?includeClosed=true", {
            cache: "no-store",
          }),
          fetchJson("/api/vehicles?include_assignments=true", {
            cache: "no-store",
          }).catch(() => null),
          fetchJson("/api/route-locations", { cache: "no-store" }).catch(
            () => [],
          ),
          fetchJson("/api/parcels?history=true", { cache: "no-store" }).catch(
            (error) => ({
              error:
                error instanceof Error
                  ? error.message
                  : "Unable to load Parcel Management data.",
            }),
          ),
          fetchJson("/api/transportation-requests", { cache: "no-store" }).catch(
            () => ({ requests: [] }),
          ) as Promise<{ requests?: IncomingTransportRequest[] }>,
        ]);
      setPlans(Array.isArray(planRows) ? planRows : []);
      setAllVehicles(Array.isArray(vehicleRows) ? vehicleRows : []);
      setVehicleAvailabilityKnown(
        Array.isArray(vehicleRows) &&
          vehicleRows.every(
            (vehicle: FleetVehicle) => vehicle.trip_data_available !== false,
          ),
      );
      setLocations(
        Array.isArray(locationRows) && locationRows.length
          ? locationRows
          : DEFAULT_HUBS,
      );
      setAllParcels(Array.isArray(parcelRows) ? parcelRows : []);
      setDeliveryRequests(
        Array.isArray(transportRows?.requests) ? transportRows.requests : [],
      );
      setParcelLoadError(
        Array.isArray(parcelRows)
          ? ""
          : String(
              parcelRows?.error || "Unable to load Parcel Management data.",
            ),
      );
      setLoadError("");
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Unable to load route planning data.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  const approvedDeliveryRequests = useMemo(
    () =>
      deliveryRequests.filter(
        (req) =>
          !req.trip_id &&
          (!req.delivery_submission_status || req.delivery_submission_status === "acknowledged") &&
          (req.status === "approved" ||
            (req.status === "scheduled" &&
              form.linkedTransportRequestIds.includes(req.id))),
      ),
    [deliveryRequests, form.linkedTransportRequestIds],
  );

  const filteredDeliveryRequests = useMemo(() => {
    const q = deliveryRequestQuery.trim().toLowerCase();
    return approvedDeliveryRequests.filter((req) => {
      if (!q) return true;
      return [
        req.request_reference,
        req.sc_request_number,
        req.requesting_department,
        req.requester_name,
        req.destination_branch,
        req.pickup_location_name,
        ...req.items.map((item) => item.item_name),
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [approvedDeliveryRequests, deliveryRequestQuery]);

  const matchRegisteredPoint = useCallback(
    (name: string, address: string, kind: LocationKind, fallbackHub = false): RoutePoint => {
      const needles = [name, address]
        .map((v) => String(v || "").trim().toLowerCase())
        .filter(Boolean);
      const matched = locations.find((loc) => {
        const lat = Number(loc.latitude);
        const lng = Number(loc.longitude);
        if (!isWithinMetroManila(lat, lng)) return false;
        const locName = String(loc.name || "").trim().toLowerCase();
        const locAddr = String(loc.address || "").trim().toLowerCase();
        return needles.some(
          (n) =>
            (locName && (locName === n || locName.includes(n) || n.includes(locName))) ||
            (locAddr && (locAddr === n || locAddr.includes(n) || n.includes(locAddr))),
        );
      });
      if (matched) {
        return pointFromLocation(matched, kind);
      }
      if (fallbackHub && needles.some((n) => /binondo|airship|main hub|supply chain warehouse/i.test(n))) {
        return {
          ...HUB_POINT,
          kind,
          name: name || HUB_POINT.name,
          address: address && !/^(n\/a|warehouse)$/i.test(address) ? address : HUB_POINT.address,
        };
      }
      return {
        locationId: `req-loc-${crypto.randomUUID().slice(0, 8)}`,
        kind,
        name: name || address || "Delivery location",
        address: address || name || "",
        lat: null,
        lng: null,
      };
    },
    [locations],
  );

  const geocodePointAsync = useCallback(async (queryText: string): Promise<LatLng | null> => {
    const clean = queryText.trim();
    if (clean.length < 3) return null;
    try {
      const params = new URLSearchParams({
        q: `${clean}, Metro Manila, Philippines`,
        format: "json",
        limit: "1",
        countrycodes: "ph",
        viewbox: `${METRO_MANILA_BOUNDS.minLng},${METRO_MANILA_BOUNDS.maxLat},${METRO_MANILA_BOUNDS.maxLng},${METRO_MANILA_BOUNDS.minLat}`,
        bounded: "1",
      });
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return null;
      const rows = (await res.json()) as SearchResult[];
      const first = Array.isArray(rows) ? rows[0] : null;
      if (!first) return null;
      const lat = Number(first.lat ?? first.properties?.lat ?? first.geometry?.coordinates?.[1]);
      const lng = Number(first.lon ?? first.properties?.lon ?? first.geometry?.coordinates?.[0]);
      return isWithinMetroManila(lat, lng) ? { lat, lng } : null;
    } catch {
      return null;
    }
  }, []);

  const applyDeliveryRequestsToForm = useCallback(
    (selectedRequests: IncomingTransportRequest[]) => {
      if (!selectedRequests.length) return;
      const allParcelOnly = selectedRequests.every((r) => r.request_type === "business_parcel");
      const nextPurpose: TransportPurpose = allParcelOnly ? "business_parcel" : "company_supply";

      const first = selectedRequests[0];
      const baseOriginPoint = matchRegisteredPoint(
        first.pickup_location_name,
        first.pickup_complete_address,
        nextPurpose === "company_supply" ? "warehouse" : "hub",
        true,
      );
      const originPoint =
        first.pickup_lat != null && first.pickup_lng != null && Number.isFinite(first.pickup_lat) && Number.isFinite(first.pickup_lng)
          ? {
              ...baseOriginPoint,
              locationId: first.pickup_location_id
                ? `branch-loc:${first.pickup_location_id}`
                : first.pickup_branch_id
                  ? `branch:${first.pickup_branch_id}`
                  : baseOriginPoint.locationId,
              lat: Number(first.pickup_lat),
              lng: Number(first.pickup_lng),
            }
          : baseOriginPoint;

      // Deduplicate stops across selected requests by branch + address while accumulating cargo weight/notes
      type DestCandidate = {
        key: string;
        name: string;
        address: string;
        weightKg: number;
        notes: string;
        refs: string[];
        lat: number | null;
        lng: number | null;
        branchId: string | null;
        locationId: string | null;
      };
      const destMap = new Map<string, DestCandidate>();
      for (const req of selectedRequests) {
        const stopEntries = req.delivery_destinations?.length
          ? req.delivery_destinations.map((d) => ({
              name: d.name,
              address: d.address,
              instructions: d.delivery_instructions || req.delivery_instructions,
              lat: d.latitude ?? null,
              lng: d.longitude ?? null,
              branchId: d.branch_id ?? null,
              locationId: d.location_id ?? null,
            }))
          : [
              {
                name: req.destination_branch,
                address: req.delivery_complete_address,
                instructions: req.delivery_instructions,
                lat: req.destination_lat ?? null,
                lng: req.destination_lng ?? null,
                branchId: req.destination_branch_id ?? null,
                locationId: req.destination_location_id ?? null,
              },
            ];
        const perStopWeight =
          stopEntries.length > 0 ? Number(req.estimated_total_weight_kg || 0) / stopEntries.length : 0;
        const reqItemsText = req.items
          .map((i) => `${i.item_name} x${i.quantity} ${i.unit_of_measurement}`)
          .join(", ");
        for (const entry of stopEntries) {
          const cleanName = String(entry.name || entry.address || "Destination").trim();
          const cleanAddr = String(entry.address || cleanName).trim();
          const key = `${cleanName.toLowerCase()}::${cleanAddr.toLowerCase()}`;
          const existing = destMap.get(key);
          const snippet = `${req.request_reference} (${req.requesting_department}): ${reqItemsText}`;
          if (existing) {
            existing.weightKg += perStopWeight;
            existing.refs.push(req.request_reference);
            existing.notes = `${existing.notes}; ${snippet}`;
            if (existing.lat == null && entry.lat != null) existing.lat = entry.lat;
            if (existing.lng == null && entry.lng != null) existing.lng = entry.lng;
          } else {
            destMap.set(key, {
              key,
              name: cleanName,
              address: cleanAddr,
              weightKg: perStopWeight,
              notes: entry.instructions ? `${snippet} · ${entry.instructions}` : snippet,
              refs: [req.request_reference],
              lat: entry.lat,
              lng: entry.lng,
              branchId: entry.branchId,
              locationId: entry.locationId,
            });
          }
        }
      }

      const destList = Array.from(destMap.values());
      const stopCandidates = destList.length > 1 ? destList.slice(0, -1) : [];
      const finalDestCandidate = destList[destList.length - 1];

      const stopKind: LocationKind = nextPurpose === "company_supply" ? "warehouse" : "delivery";
      const nextStops: RouteStop[] = stopCandidates.map((cand) => {
        const basePt = matchRegisteredPoint(cand.name, cand.address, stopKind, false);
        const pt =
          cand.lat != null && cand.lng != null && Number.isFinite(cand.lat) && Number.isFinite(cand.lng)
            ? {
                ...basePt,
                locationId: cand.locationId
                  ? `branch-loc:${cand.locationId}`
                  : cand.branchId
                    ? `branch:${cand.branchId}`
                    : basePt.locationId,
                lat: Number(cand.lat),
                lng: Number(cand.lng),
              }
            : basePt;
        return {
          ...pt,
          id: `stop-${crypto.randomUUID()}`,
          purpose: nextPurpose === "company_supply" ? "Department / branch supply delivery" : "Delivery",
          arrival: "",
          departure: "",
          durationMinutes: 12,
          instructions: cand.notes.slice(0, 240),
          parcelReference: cand.refs.join(", "),
          weightKg: cand.weightKg > 0 ? Number(cand.weightKg.toFixed(2)) : null,
        };
      });

      const baseDestPt = finalDestCandidate
        ? matchRegisteredPoint(finalDestCandidate.name, finalDestCandidate.address, stopKind, false)
        : blankPoint(stopKind);
      const nextDestination =
        finalDestCandidate && finalDestCandidate.lat != null && finalDestCandidate.lng != null && Number.isFinite(finalDestCandidate.lat) && Number.isFinite(finalDestCandidate.lng)
          ? {
              ...baseDestPt,
              locationId: finalDestCandidate.locationId
                ? `branch-loc:${finalDestCandidate.locationId}`
                : finalDestCandidate.branchId
                  ? `branch:${finalDestCandidate.branchId}`
                  : baseDestPt.locationId,
              lat: Number(finalDestCandidate.lat),
              lng: Number(finalDestCandidate.lng),
            }
          : baseDestPt;

      const priorityRank: Record<string, number> = { Urgent: 4, High: 3, Normal: 2, Low: 1 };
      const topPriority = selectedRequests
        .slice()
        .sort((a, b) => (priorityRank[b.request_priority] || 2) - (priorityRank[a.request_priority] || 2))[0]
        ?.request_priority || "Normal";

      const totalWeight = selectedRequests.reduce((s, r) => s + (Number(r.estimated_total_weight_kg) || 0), 0);
      const totalQty = selectedRequests.reduce(
        (s, r) => s + r.items.reduce((isum, i) => isum + (Number(i.quantity) || 0), 0),
        0,
      );
      const departments = [...new Set(selectedRequests.map((r) => r.requesting_department).filter(Boolean))];
      const categories = [...new Set(selectedRequests.flatMap((r) => r.items.map((i) => i.item_category)).filter(Boolean))];
      const manifestSummary = selectedRequests
        .map((r) => `${r.request_reference} [${r.requesting_department}]: ${r.items.map((i) => `${i.item_name} (${i.quantity} ${i.unit_of_measurement})`).join(", ")}`)
        .join(" | ")
        .slice(0, 500);

      const preferredTypeHint = selectedRequests.find((r) => r.preferred_vehicle_type)?.preferred_vehicle_type || "";
      let recommendedVehicle = nextPurpose === "company_supply" ? "Light Truck" : "Van";
      if (/heavy/i.test(preferredTypeHint) || totalWeight > 2200) recommendedVehicle = "Heavy Truck";
      else if (/medium|truck/i.test(preferredTypeHint) || totalWeight > 700) recommendedVehicle = "Light Truck";
      else if (/motor/i.test(preferredTypeHint) && totalWeight > 0 && totalWeight <= 25) recommendedVehicle = "Motorcycle";
      else if (/van/i.test(preferredTypeHint)) recommendedVehicle = "Van";

      const earliestDate = selectedRequests
        .map((r) => r.requested_delivery_date)
        .filter(Boolean)
        .sort()[0];
      const scheduledAtValue = earliestDate ? `${earliestDate.slice(0, 10)}T08:00` : dateInputValue();

      const requestIds = selectedRequests.map((r) => r.id);
      const routeTitle =
        selectedRequests.length === 1
          ? `${selectedRequests[0].request_reference} · ${selectedRequests[0].requesting_department} → ${selectedRequests[0].destination_branch}`
          : `Consolidated Delivery (${selectedRequests.length} reqs · ${departments.slice(0, 2).join(", ")})`;

      setForm((prev) => ({
        ...prev,
        id: null,
        name: routeTitle.slice(0, 120),
        purpose: nextPurpose,
        routeType: nextPurpose === "company_supply" ? "Warehouse-to-Warehouse" : "Hub-to-Hub",
        vehicleType: recommendedVehicle,
        linkedTransportRequestIds: requestIds,
        parcelIds: [],
        supplyManifest: manifestSummary,
        supplyCategory: categories[0] || "Operational Supplies",
        supplyUnits: totalQty ? `${totalQty} units` : "",
        origin: originPoint,
        destination: nextDestination,
        stops: nextStops,
        scheduledAt: scheduledAtValue,
        priority: topPriority.toLowerCase(),
        loadKg: totalWeight > 0 ? String(Number(totalWeight.toFixed(1))) : prev.loadKg,
        notes: manifestSummary,
        optimization: null,
        polyline: [],
      }));

      setSelectedDeliveryRequestIds(requestIds);
      setShowDeliveryRequestsDrawer(false);
      setFormError("");
      setLastSavedPlanMeta(null);

      // Asynchronously resolve Metro Manila coordinates for any location without registered coordinates
      const unresolvedTargets: Array<{ target: "origin" | "destination" | string; locationId: string; query: string }> = [];
      if (!validPoint(originPoint)) {
        unresolvedTargets.push({ target: "origin", locationId: originPoint.locationId, query: originPoint.address || originPoint.name });
      }
      if (!validPoint(nextDestination)) {
        unresolvedTargets.push({ target: "destination", locationId: nextDestination.locationId, query: nextDestination.address || nextDestination.name });
      }
      for (const s of nextStops) {
        if (!validPoint(s)) {
          unresolvedTargets.push({ target: s.id, locationId: s.locationId, query: s.address || s.name });
        }
      }

      if (unresolvedTargets.length > 0) {
        void (async () => {
          const resolved = await Promise.all(
            unresolvedTargets.map(async (item) => ({
              ...item,
              coords: await geocodePointAsync(item.query),
            })),
          );
          const anyMissing = resolved.some((item) => !item.coords);
          setForm((current) => {
            let updatedOrigin = current.origin;
            let updatedDest = current.destination;
            const updatedStops = current.stops.map((stop) => {
              const hit = resolved.find((r) => r.target === stop.id && r.coords);
              return hit?.coords ? { ...stop, lat: hit.coords.lat, lng: hit.coords.lng } : stop;
            });
            const originHit = resolved.find((r) => r.target === "origin" && r.coords);
            if (originHit?.coords && current.origin.locationId === originHit.locationId) {
              updatedOrigin = { ...current.origin, lat: originHit.coords.lat, lng: originHit.coords.lng };
            }
            const destHit = resolved.find((r) => r.target === "destination" && r.coords);
            if (destHit?.coords && current.destination.locationId === destHit.locationId) {
              updatedDest = { ...current.destination, lat: destHit.coords.lat, lng: destHit.coords.lng };
            }
            return {
              ...current,
              origin: updatedOrigin,
              destination: updatedDest,
              stops: updatedStops,
            };
          });
          if (anyMissing) {
            setNotice(
              `Loaded ${selectedRequests.length} request(s). Some locations could not be geocoded automatically—use search or pin on the Metro Manila map before optimizing.`,
            );
          }
        })();
      }
    },
    [geocodePointAsync, matchRegisteredPoint, setForm, setFormError],
  );

  const applySelectedParcelsToForm = useCallback(
    (selectedParcels: ParcelRecord[]) => {
      const eligibleParcels = selectedParcels.filter((p) => {
        const st = String(p.status ?? p.parcel_status ?? "").trim().toLowerCase();
        return !["delivered", "returned", "cancelled", "canceled", "completed", "closed"].includes(st);
      });
      if (!eligibleParcels.length) return;

      const parcelIds = eligibleParcels.map((p) => String(p.id));
      const originPoint: RoutePoint = {
        ...HUB_POINT,
      };
      const destinationPoint: RoutePoint = {
        ...HUB_POINT,
      };
      const hubPickupEvents: ParcelEvent[] = [];
      let hubPickupWeightKg = 0;
      const pickupStops: RouteStop[] = [];
      const deliveryStops: RouteStop[] = [];
      const geocodeTargets: Array<{ key: string; locationId: string; query: string }> = [];

      let totalWeightKg = 0;
      const seenPriorities: string[] = [];

      for (const parcel of eligibleParcels) {
        const pid = String(parcel.id);
        const tracking = String(parcel.tracking_number || parcel.trackingNumber || pid);
        const rawWeight = Number(parcel.weight_kg);
        const eventWeightKg =
          Number.isFinite(rawWeight) && rawWeight > 0
            ? Number(rawWeight.toFixed(2))
            : 0;
        if (eventWeightKg > 0) totalWeightKg += eventWeightKg;
        const pPriority = String(parcel.priority || "").trim();
        if (pPriority) seenPriorities.push(pPriority);

        const pickupPt = parcelLocation(parcel, "pickup");
        const isDistinctPickup =
          Boolean(pickupPt) &&
          !isHubPickupPoint(pickupPt) &&
          Boolean(pickupPt && validPoint(pickupPt));

        const pickupEvent: ParcelEvent = {
          parcelId: pid,
          trackingNumber: tracking,
          kind: "pickup",
          weightKg: eventWeightKg,
        };

        if (isDistinctPickup && pickupPt) {
          const pStopId = `stop-pickup-${pid}-${crypto.randomUUID().slice(0, 6)}`;
          const pLocId = pickupPt.locationId || `parcel-pickup-${pid}`;
          pickupStops.push({
            ...pickupPt,
            locationId: pLocId,
            id: pStopId,
            kind: "pickup",
            purpose: "Parcel pickup",
            arrival: "",
            departure: "",
            durationMinutes: 8,
            instructions: `Collect ${tracking}`,
            parcelReference: tracking,
            weightKg: eventWeightKg,
            parcelEvents: [pickupEvent],
          });
        } else {
          hubPickupEvents.push(pickupEvent);
          hubPickupWeightKg += eventWeightKg;
        }

        const rawDeliveryPt = parcelLocation(parcel, "delivery") || {
          ...blankPoint("delivery"),
          locationId: `parcel-delivery-${pid}`,
          name: String(parcel.recipient_name || parcel.recipientName || tracking),
          address: String(parcel.dropoff_location || parcel.delivery_address || parcel.destination || ""),
        };
        const deliveryMissingCoords = !validPoint(rawDeliveryPt);
        const fallbackDeliveryCoords = deliveryMissingCoords
          ? cityFallbackCoords(`${rawDeliveryPt.address} ${String(parcel.city || "")}`)
          : null;
        const deliveryPt: RoutePoint = fallbackDeliveryCoords
          ? { ...rawDeliveryPt, lat: fallbackDeliveryCoords.lat, lng: fallbackDeliveryCoords.lng }
          : rawDeliveryPt;
        const dStopId = `stop-delivery-${pid}-${crypto.randomUUID().slice(0, 6)}`;
        const dLocId = deliveryPt.locationId || `parcel-delivery-${pid}`;
        deliveryStops.push({
          ...deliveryPt,
          locationId: dLocId,
          id: dStopId,
          kind: "delivery",
          purpose: "Parcel delivery",
          arrival: "",
          departure: "",
          durationMinutes: 10,
          instructions: `Deliver ${tracking}${parcel.recipient_name ? ` to ${String(parcel.recipient_name)}` : ""}`,
          parcelReference: tracking,
          weightKg: eventWeightKg,
          parcelEvents: [
            {
              parcelId: pid,
              trackingNumber: tracking,
              kind: "delivery",
              weightKg: eventWeightKg,
            },
          ],
        });
        if (deliveryMissingCoords && (deliveryPt.address || deliveryPt.name)) {
          geocodeTargets.push({ key: dStopId, locationId: dLocId, query: deliveryPt.address || deliveryPt.name });
        }
      }

      const consolidatedHubPickupStop: RouteStop | null =
        hubPickupEvents.length > 0
          ? {
              ...HUB_POINT,
              id: `stop-pickup-hub-${crypto.randomUUID().slice(0, 6)}`,
              kind: "pickup",
              purpose: "Hub parcel pickup",
              arrival: "",
              departure: "",
              durationMinutes: Math.min(30, Math.max(8, hubPickupEvents.length)),
              instructions:
                hubPickupEvents.length === 1
                  ? `Collect ${hubPickupEvents[0].trackingNumber} at Hub`
                  : `Load ${hubPickupEvents.length} parcels at Hub`,
              parcelReference:
                hubPickupEvents.length === 1
                  ? hubPickupEvents[0].trackingNumber
                  : `${hubPickupEvents.length} hub parcels`,
              weightKg: Number(hubPickupWeightKg.toFixed(2)),
              parcelEvents: hubPickupEvents,
            }
          : null;

      const allStops: RouteStop[] = [
        ...(consolidatedHubPickupStop ? [consolidatedHubPickupStop] : []),
        ...pickupStops,
        ...deliveryStops,
      ];

      let recommendedVehicle = "Van";
      if (totalWeightKg > 2200) recommendedVehicle = "Heavy Truck";
      else if (totalWeightKg > 750) recommendedVehicle = "Light Truck";
      else if (totalWeightKg > 0 && totalWeightKg <= 25 && eligibleParcels.length <= 4) recommendedVehicle = "Motorcycle";

      const priorityRank: Record<string, number> = { urgent: 4, high: 3, normal: 2, low: 1 };
      const topPriority =
        seenPriorities.sort((a, b) => (priorityRank[b.toLowerCase()] || 2) - (priorityRank[a.toLowerCase()] || 2))[0]?.toLowerCase() ||
        "normal";

      const primaryDeliveryName = deliveryStops[0]?.name || destinationPoint.name;
      const routeLabel =
        eligibleParcels.length === 1
          ? `Parcel ${String(eligibleParcels[0].tracking_number || eligibleParcels[0].id)} → ${primaryDeliveryName.split(",")[0]}`
          : `Parcel Dispatch (${eligibleParcels.length} parcels · ${totalWeightKg.toFixed(1)} kg)`;

      setForm((prev) => ({
        ...prev,
        id: null,
        name: routeLabel.slice(0, 120),
        purpose: "business_parcel",
        routeType: pickupStops.length > 0 ? "House-to-House" : "Hub-to-House",
        vehicleType: recommendedVehicle,
        parcelIds,
        linkedTransportRequestIds: [],
        origin: originPoint,
        destination: destinationPoint,
        stops: allStops,
        priority: topPriority,
        loadKg: totalWeightKg > 0 ? String(Number(totalWeightKg.toFixed(1))) : prev.loadKg,
        optimization: null,
        polyline: [],
      }));
      setShowParcelsDrawer(false);
      setShowDeliveryRequestsDrawer(false);
      setFormError("");
      setLastSavedPlanMeta(null);

      if (geocodeTargets.length > 0) {
        void (async () => {
          const resolved = await Promise.all(
            geocodeTargets.map(async (item) => ({
              ...item,
              coords: await geocodePointAsync(item.query),
            })),
          );
          const anyMissing = resolved.some((r) => !r.coords);
          setForm((current) => {
            let nextDest = current.destination;
            const nextStops = current.stops.map((stop) => {
              const hit = resolved.find((r) => r.key === stop.id && r.coords);
              return hit?.coords ? { ...stop, lat: hit.coords.lat, lng: hit.coords.lng } : stop;
            });
            const destHit = resolved.find((r) => r.key === "destination" && r.coords);
            if (destHit?.coords && current.destination.locationId === destHit.locationId) {
              nextDest = { ...current.destination, lat: destHit.coords.lat, lng: destHit.coords.lng };
            }
            return { ...current, stops: nextStops, destination: nextDest };
          });
          if (anyMissing) {
            setNotice(
              `Loaded ${eligibleParcels.length} parcel(s). Some delivery addresses need search/pin confirmation on the Metro Manila map before optimizing.`,
            );
          }
        })();
      }
    },
    [geocodePointAsync, setForm, setFormError],
  );

  useEffect(() => {
    if (loading || urlRequestInitDone.current) return;
    urlRequestInitDone.current = true;
    const params = new URLSearchParams(window.location.search);
    const parcelsParam = params.get("parcels");
    const reqParam = params.get("requests");
    const purposeParam = params.get("purpose");
    if (parcelsParam && allParcels.length > 0) {
      const requestedParcelIds = parcelsParam.split(",").map((v) => v.trim()).filter(Boolean);
      const matchedParcels = allParcels.filter((p) => requestedParcelIds.includes(String(p.id)));
      const vehicleTypeParam = params.get("vehicleType");
      if (matchedParcels.length > 0) {
        // URL parameters initialize the interactive client workspace after its data loads.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        applySelectedParcelsToForm(matchedParcels);
        if (vehicleTypeParam && vehicleTypeParam.trim()) {
          setForm((prev) => ({ ...prev, vehicleType: vehicleTypeParam.trim() }));
        }
        setNotice(
          `Loaded ${matchedParcels.length} parcel shipment${matchedParcels.length === 1 ? "" : "s"}${vehicleTypeParam ? ` for ${vehicleTypeParam}` : " from Parcel Operations"} into ${activeTrip.label}. Review stops and click Optimize Route.`,
        );
        return;
      }
    }
    if (reqParam && deliveryRequests.length > 0) {
      const requestedIds = reqParam.split(",").map((v) => v.trim()).filter(Boolean);
      const matched = deliveryRequests.filter((r) => requestedIds.includes(r.id));
      if (matched.length > 0) {
        applyDeliveryRequestsToForm(matched);
        setNotice(
          `Loaded ${matched.length} delivery request${matched.length === 1 ? "" : "s"} from Supply Operations into ${activeTrip.label}. Review stops and click Optimize Route.`,
        );
        return;
      }
    }
    if (purposeParam === "company_supply" && form.purpose !== "company_supply") {
      setForm((prev) => ({
        ...prev,
        purpose: "company_supply",
        routeType: "Warehouse-to-Warehouse",
        vehicleType: prev.vehicleType === "Motorcycle" ? "Light Truck" : prev.vehicleType,
        parcelIds: [],
      }));
    } else if (purposeParam === "business_parcel" && form.purpose !== "business_parcel") {
      setForm((prev) => ({
        ...prev,
        purpose: "business_parcel",
        routeType: "Hub-to-House",
        vehicleType: "Van",
        linkedTransportRequestIds: [],
      }));
    }
  }, [activeTrip.label, allParcels, applyDeliveryRequestsToForm, applySelectedParcelsToForm, deliveryRequests, form.purpose, loading, setForm]);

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
    setSelectedDeliveryRequestIds([]);
    setShowDeliveryRequestsDrawer(false);
    setLastSavedPlanMeta(null);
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
          ? prev.routeType === "Hub-to-House" ||
            prev.routeType === "House-to-House"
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
    const normalizeVehicleTypeKey = (raw: string) => {
      const lower = raw.trim().toLowerCase();
      if (lower === "delivery van" || lower === "cargo van" || lower === "van") return "van";
      if (lower === "moto" || lower === "motorbike" || lower === "motorcycle") return "motorcycle";
      return lower;
    };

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
        efficiencySource: "fleet" | "preset" | "none";
        fleetEfficiencySum: number;
        fleetEfficiencyCount: number;
        summary: string;
      }
    >();

    for (const preset of VEHICLE_TYPE_PRESETS) {
      map.set(normalizeVehicleTypeKey(preset.value), {
        type: preset.value,
        label: preset.label,
        shortLabel: preset.shortLabel,
        registeredCount: 0,
        availableCount: 0,
        maxCapacityKg: preset.defaultCapacityKg,
        avgEfficiencyKmPerL: preset.defaultEfficiencyKmPerL,
        efficiencySource: "preset",
        fleetEfficiencySum: 0,
        fleetEfficiencyCount: 0,
        summary: preset.summary,
      });
    }

    for (const v of allVehicles) {
      const rawType = String(v.vehicle_type || v.name || "").trim();
      if (!rawType) continue;
      const key = normalizeVehicleTypeKey(rawType);
      const cap = Number(v.capacityKg ?? v.capacity_kg);
      const eff = Number(
        v.fuelEfficiencyKmPerL ?? v.fuel_efficiency_km_per_l ?? v.fuel_efficiency,
      );
      const hasEff = Number.isFinite(eff) && eff > 0;
      const existing = map.get(key);
      if (existing) {
        existing.registeredCount += 1;
        const availability = String(v.availability || v.status || "")
          .trim()
          .toLowerCase();
        if (availability === "available" && !v.active_trip)
          existing.availableCount += 1;
        if (Number.isFinite(cap) && cap > 0) {
          existing.maxCapacityKg =
            existing.maxCapacityKg == null
              ? cap
              : Math.max(existing.maxCapacityKg, cap);
        }
        if (hasEff) {
          existing.fleetEfficiencySum += eff;
          existing.fleetEfficiencyCount += 1;
          existing.avgEfficiencyKmPerL = Number(
            (existing.fleetEfficiencySum / existing.fleetEfficiencyCount).toFixed(1),
          );
          existing.efficiencySource = "fleet";
        }
      } else {
        map.set(key, {
          type: rawType,
          label: rawType,
          shortLabel: rawType.split(" ")[0] || rawType,
          registeredCount: 1,
          availableCount:
            String(v.availability || v.status || "")
              .trim()
              .toLowerCase() === "available" && !v.active_trip
              ? 1
              : 0,
          maxCapacityKg: Number.isFinite(cap) && cap > 0 ? cap : null,
          avgEfficiencyKmPerL: hasEff ? eff : null,
          efficiencySource: hasEff ? "fleet" : "none",
          fleetEfficiencySum: hasEff ? eff : 0,
          fleetEfficiencyCount: hasEff ? 1 : 0,
          summary: "Registered FTM vehicle specification",
        });
      }
    }

    return Array.from(map.values()).map(
      ({ fleetEfficiencySum: _s, fleetEfficiencyCount: _c, ...rest }) => rest,
    );
  }, [allVehicles]);

  const trackedVehicles = useMemo(() => {
    return allVehicles
      .map((v) => {
        const lat = Number(v.locationLat ?? v.location_lat);
        const lng = Number(v.locationLng ?? v.location_lng);
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          (lat === 0 && lng === 0) ||
          !isWithinMetroManila(lat, lng)
        ) {
          return null;
        }
        return {
          id: String(v.id),
          label: `${v.plate_number || v.name || v.id} (${v.vehicle_type || "Vehicle"})`,
          lat,
          lng,
        };
      })
      .filter((item): item is { id: string; label: string; lat: number; lng: number } => item !== null);
  }, [allVehicles]);

  const activeVehicleSpec = useMemo(() => {
    const found = vehicleTypeSpecs.find(
      (s) => s.type.toLowerCase() === form.vehicleType.toLowerCase(),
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

  useEffect(() => {
    let active = true;
    void fetchJson("/api/vrds/driver-incentives", { cache: "no-store" })
      .then((res) => {
        if (!active || !res?.policy) return;
        const normalized = normalizeVehicleIncentivePolicy(res.policy);
        setIncentivePolicy(normalized);
        setMotorcycleConfig(extractLegacyMotorcycleConfig(normalized));
      })
      .catch(() => {
        // Fallback to DEFAULT_VEHICLE_INCENTIVE_POLICY
      });
    return () => {
      active = false;
    };
  }, []);

  const parcelById = useMemo(() => {
    const m = new Map<string, ParcelRecord>();
    for (const p of allParcels) m.set(String(p.id), p);
    return m;
  }, [allParcels]);

  const isMotorcycleSelected = /motor|moto|scooter|bike/i.test(form.vehicleType);

  const motorcycleBarangaySummary = useMemo(() => {
    if (!isMotorcycleSelected || form.purpose !== "business_parcel") return null;
    const toMotoParcel = (p: ParcelRecord): MotorcycleParcelInput => ({
      id: String(p.id),
      tracking_number: p.tracking_number || p.trackingNumber || null,
      recipient_name: typeof p.recipient_name === "string" ? p.recipient_name : null,
      destination: p.destination ? String(p.destination) : null,
      destination_address:
        typeof p.destination_address === "string"
          ? p.destination_address
          : typeof p.delivery_address === "string"
            ? p.delivery_address
            : null,
      dropoff_address: typeof p.dropoff_location === "string" ? p.dropoff_location : null,
      address: typeof p.address === "string" ? p.address : null,
      city: typeof p.city === "string" ? p.city : null,
      dest_lat: p.dest_lat ?? p.lat ?? null,
      dest_lng: p.dest_lng ?? p.lng ?? null,
      weight_kg: p.weight_kg ?? null,
      status: p.status ? String(p.status) : null,
    });
    const pendingInputs = allParcels
      .filter((p) => {
        const s = String(p.status || "").toLowerCase();
        return !/deliver|complete|cancel|return|fail|reject/.test(s);
      })
      .map(toMotoParcel);
    const { clusters, oversizedParcels } = clusterParcelsByBarangay(
      pendingInputs,
      motorcycleConfig,
    );
    const selectedParcels = form.parcelIds
      .map((id) => parcelById.get(String(id)))
      .filter((p): p is ParcelRecord => Boolean(p))
      .map(toMotoParcel);
    const selectedAreas = Array.from(
      new Set(
        selectedParcels.map((p) => {
          const addr = String(
            p.destination_address || p.dropoff_address || p.address || p.destination || "",
          );
          return extractBarangayArea(addr, p.city ?? null).label;
        }),
      ),
    );
    const selectedOversized = selectedParcels.filter(
      (p) => !checkMotorcycleParcelSafety(p, motorcycleConfig).eligible,
    );
    return {
      clusters,
      oversizedCount: oversizedParcels.length,
      selectedAreas,
      selectedOversizedCount: selectedOversized.length,
      exceedsAreaLimit: selectedAreas.length > motorcycleConfig.maxAreasPerDriverPerDay,
    };
  }, [allParcels, form.parcelIds, form.purpose, isMotorcycleSelected, motorcycleConfig, parcelById]);

  const applyMotorcycleBarangayCluster = useCallback(
    (areaKey: string) => {
      if (!motorcycleBarangaySummary) return;
      const cluster = motorcycleBarangaySummary.clusters.find((c) => c.areaKey === areaKey);
      if (!cluster) return;
      const clusterParcelRecords = cluster.parcelIds
        .map((id) => parcelById.get(String(id)))
        .filter((p): p is ParcelRecord => Boolean(p));
      if (!clusterParcelRecords.length) return;

      const batches = splitClusterParcelsIntoBatches(
        cluster.parcels,
        motorcycleConfig.maxBatchWeightKg,
        motorcycleConfig,
      );
      if (batches.length <= 1) {
        applySelectedParcelsToForm(clusterParcelRecords);
        setForm((prev) => ({ ...prev, vehicleType: "Motorcycle" }));
        setNotice(
          `Loaded ${clusterParcelRecords.length} parcel(s) in ${cluster.label} (Batch 1 · ${cluster.totalWeightKg.toFixed(1)} kg). Click Optimize Route for OR-Tools sequencing.`,
        );
      } else {
        const firstBatchRecords = batches[0].parcelIds
          .map((id) => parcelById.get(String(id)))
          .filter((p): p is ParcelRecord => Boolean(p));
        applySelectedParcelsToForm(firstBatchRecords);
        setForm((prev) => ({
          ...prev,
          vehicleType: "Motorcycle",
          name: `${cluster.barangay} · Batch 1/${batches.length}`,
        }));
        setNotice(
          `${cluster.label} split into ${batches.length} motorcycle batches (${motorcycleConfig.maxBatchWeightKg} kg/batch). Loaded Batch 1 (${firstBatchRecords.length} parcels · ${batches[0].totalWeightKg.toFixed(1)} kg). Use + Trip or Motorcycle Dispatch to schedule remaining batches.`,
        );
      }
    },
    [applySelectedParcelsToForm, motorcycleBarangaySummary, motorcycleConfig, parcelById, setForm],
  );

  const cargoLoad = useMemo(
    () => cargoLoadForRoute(form, parcelById),
    [form, parcelById],
  );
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
      ratio:
        cap && cap > 0 ? Math.round((calculatedCargoKg / cap) * 100) : null,
      cap: cap && cap > 0 ? cap : null,
      loadKg: calculatedCargoKg,
    };
  }, [
    activeVehicleSpec.label,
    activeVehicleSpec.maxCapacityKg,
    cargoLoad.complete,
    calculatedCargoKg,
  ]);

  const boundaryIssues = useMemo(() => {
    const issues: string[] = [];
    const items = [
      { label: "Origin", point: form.origin },
      ...form.stops.map((stop, index) => ({
        label: `Stop #${index + 1}`,
        point: stop,
      })),
      { label: "Destination", point: form.destination },
    ];
    items.forEach(({ label, point }) => {
      if (!validPoint(point)) {
        issues.push(
          `${label} must have a name, address, and valid coordinates.`,
        );
      } else if (!isWithinMetroManila(point.lat, point.lng)) {
        issues.push(
          `${label} (${point.name || point.address}) is outside Metro Manila.`,
        );
      }
    });
    return issues;
  }, [form.origin, form.stops, form.destination]);

  const handleSearchAddress = useCallback(
    async (targetKey: string, queryText: string) => {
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
          { headers: { Accept: "application/json" } },
        );
        if (!response.ok) {
          if (searchSequence.current[targetKey] === seq) {
            setFormError(
              "Address search is temporarily unavailable. Try again or pin the location directly on the map.",
            );
          }
          return;
        }
        const data = (await response.json()) as SearchResult[];
        if (searchSequence.current[targetKey] === seq) {
          const results = Array.isArray(data) ? data : [];
          setSearchResults((prev) => ({
            ...prev,
            [targetKey]: results,
          }));
          if (results.length === 0) {
            setNotice(
              "No Metro Manila addresses matched that search. Try adding a city name or pin on the map.",
            );
          } else {
            setFormError("");
          }
        }
      } catch {
        if (searchSequence.current[targetKey] === seq) {
          setFormError(
            "Address search is temporarily unavailable. Try again or pin the location directly on the map.",
          );
        }
      } finally {
        if (searchSequence.current[targetKey] === seq) {
          setSearchBusy(null);
        }
      }
    },
    [],
  );

  const resolvePinnedAddress = useCallback(
    async (targetId: string, locationId: string, latlng: LatLng) => {
      setResolvingPinIds((current) => [...current, locationId]);
      try {
        const query = new URLSearchParams({
          lat: String(latlng.lat),
          lon: String(latlng.lng),
        });
        const result = await fetchJson(
          `/api/geocode/reverse?${query.toString()}`,
          { cache: "no-store" },
        );
        const address = addressFromReverseGeocode(result);
        if (!address)
          throw new Error("No mapped address was returned for that location.");

        setForm((current) => {
          const resolved = <T extends RoutePoint>(point: T): T =>
            point.locationId === locationId
              ? ({ ...point, name: address, address } as T)
              : point;
          if (targetId === "driverLocation") {
            return {
              ...current,
              driverLocation: current.driverLocation
                ? { ...current.driverLocation, label: address }
                : null,
            };
          }
          if (targetId === "origin")
            return { ...current, origin: resolved(current.origin) };
          if (targetId === "destination")
            return { ...current, destination: resolved(current.destination) };
          return {
            ...current,
            stops: current.stops.map((stop) =>
              stop.id === targetId ? resolved(stop) : stop,
            ),
          };
        });
        setFormError("");
      } catch {
        setForm((current) => {
          const unresolved = <T extends RoutePoint>(point: T): T =>
            point.locationId === locationId
              ? ({
                  ...point,
                  name: "Pinned location",
                  address:
                    "Address unavailable - search for an address or pin again",
                } as T)
              : point;
          if (targetId === "driverLocation") {
            return {
              ...current,
              driverLocation: current.driverLocation
                ? { ...current.driverLocation, label: "Pinned Driver GPS" }
                : null,
            };
          }
          if (targetId === "origin")
            return { ...current, origin: unresolved(current.origin) };
          if (targetId === "destination")
            return { ...current, destination: unresolved(current.destination) };
          return {
            ...current,
            stops: current.stops.map((stop) =>
              stop.id === targetId ? unresolved(stop) : stop,
            ),
          };
        });
        setFormError(
          "We couldn't resolve an address for the pinned location. Search for an address or try pinning it again.",
        );
      } finally {
        setResolvingPinIds((current) =>
          current.filter((id) => id !== locationId),
        );
      }
    },
    [setForm, setFormError],
  );

  const routeOrigin = form.origin;
  const routeStops = form.stops;
  const routeDestination = form.destination;
  const latestFormRef = useRef(form);
  useEffect(() => {
    latestFormRef.current = form;
  }, [form]);
  const routingLocations = useMemo(
    () => [routeOrigin, ...routeStops, routeDestination],
    [routeOrigin, routeStops, routeDestination],
  );

  const buildRouteCoordsSignature = (pts: LatLng[]) =>
    pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(";");

  useEffect(() => {
    const routeLocations = routingLocations;
    if (
      routeLocations.length < 2 ||
      routeLocations.some(
        (point) =>
          !validPoint(point) || !isWithinMetroManila(point.lat, point.lng),
      )
    ) {
      return;
    }
    const pts = routeLocations
      .map(toLatLng)
      .filter((pt): pt is LatLng => pt !== null);
    if (pts.length < 2) return;

    const signature = buildRouteCoordsSignature(pts);
    const currentForm = latestFormRef.current;
    if (
      currentForm.polyline.length >= 2 &&
      currentForm.optimization?.geometrySource === "osrm" &&
      currentForm.optimization?.geometrySignature === signature &&
      Array.isArray(currentForm.optimization?.legPolylines)
    ) {
      return;
    }

    let cancelled = false;
    const runOsrm = async () => {
      setRoutingRoads(true);
      setRoadError("");
      try {
        const coords = pts.map((p) => `${p.lng},${p.lat}`).join(";");
        const endpoints = [
          "https://router.project-osrm.org/route/v1/driving/",
          "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
        ];
        let routeObj: { distance?: number; duration?: number; geometry?: unknown; legs?: unknown } | null = null;
        let extracted: { polyline: LatLng[]; legPolylines: RouteLegGeometry[] } | null = null;
        let lastMessage = "OSRM did not return drivable road geometry for this stop sequence.";

        for (const endpoint of endpoints) {
          try {
            const url = new URL(`${endpoint}${coords}`);
            url.searchParams.set("overview", "full");
            url.searchParams.set("geometries", "geojson");
            url.searchParams.set("steps", "true");
            const res = await fetch(url.toString(), {
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(10_000),
            });
            if (!res.ok) {
              lastMessage = `OSRM routing returned ${res.status}`;
              continue;
            }
            const json = await res.json();
            if (json?.code !== "Ok") {
              lastMessage = json?.message || lastMessage;
              continue;
            }
            const candidate = json?.routes?.[0];
            const parsed = extractOsrmRouteGeometry(candidate);
            if (candidate && parsed && parsed.polyline.length >= 2) {
              routeObj = candidate;
              extracted = parsed;
              break;
            }
          } catch (fetchErr) {
            lastMessage = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
          }
        }

        if (cancelled) return;
        if (routeObj && extracted) {
          const line = extracted.polyline;
          const distKm =
            typeof routeObj.distance === "number"
              ? Number((routeObj.distance / 1000).toFixed(2))
              : undefined;
          const durMin =
            typeof routeObj.duration === "number"
              ? routeObj.duration / 60
              : undefined;
          if (
            typeof distKm !== "number" ||
            !Number.isFinite(distKm) ||
            distKm < 0 ||
            typeof durMin !== "number" ||
            !Number.isFinite(durMin) ||
            durMin < 0
          ) {
            throw new Error(
              "OSRM returned road geometry without valid distance and travel-time data.",
            );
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
              legPolylines: extracted.legPolylines,
              geometrySignature: signature,
            },
          }));
        } else {
          throw new Error(lastMessage);
        }
      } catch (err) {
        if (!cancelled) {
          setRoadError(
            err instanceof Error
              ? `OSRM road geometry unavailable: ${err.message}`
              : "OSRM road geometry unavailable.",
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
                  legPolylines: null,
                  geometrySignature: null,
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
    if (
      targetForm.stops.some(
        (stop) => typeof stop.id !== "string" || !stop.id.trim(),
      )
    ) {
      return {
        nextForm: targetForm,
        message:
          "Each pickup or delivery stop needs a valid ID. Remove and re-add the incomplete stop, then try again.",
        isError: true,
      };
    }

    const targetVehicleSpec = vehicleTypeSpecs.find(
      (spec) =>
        spec.type.toLowerCase() === targetForm.vehicleType.toLowerCase(),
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
      const invalidLabel =
        invalidLocation.name || invalidLocation.address || invalidLocation.kind || "location";
      return {
        nextForm: targetForm,
        message: `Origin, destination, and every stop need valid coordinates before optimizing (missing: ${invalidLabel}).`,
        isError: true,
      };
    }

    const outsideLocation = ptsList.find(
      (point) => !isWithinMetroManila(point.lat, point.lng),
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

    const hasValidDriverLoc =
      targetForm.driverLocation &&
      Number.isFinite(Number(targetForm.driverLocation.lat)) &&
      Number.isFinite(Number(targetForm.driverLocation.lng)) &&
      isWithinMetroManila(
        Number(targetForm.driverLocation.lat),
        Number(targetForm.driverLocation.lng),
      );

    if (targetForm.stops.length === 0 && !hasValidDriverLoc) {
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
          legPolylines: RouteLegGeometry[];
        } | null = null;

        for (const endpoint of endpoints) {
          try {
            const url = new URL(`${endpoint}${coordinates}`);
            url.searchParams.set("overview", "full");
            url.searchParams.set("geometries", "geojson");
            url.searchParams.set("steps", "true");
            const response = await fetch(url, {
              headers: { Accept: "application/json" },
              cache: "no-store",
              signal: AbortSignal.timeout(10_000),
            });
            if (!response.ok) continue;

            const payload = await response.json();
            const route = payload?.routes?.[0];
            if (
              payload?.code !== "Ok" ||
              typeof route?.distance !== "number" ||
              !Number.isFinite(route.distance) ||
              route.distance < 0 ||
              typeof route?.duration !== "number" ||
              !Number.isFinite(route.duration) ||
              route.duration < 0
            )
              continue;

            const extracted = extractOsrmRouteGeometry(route);
            if (!extracted) continue;

            const distanceKm = route.distance / 1000;
            const durationMinutes = route.duration / 60;
            const legPolylines: RouteLegGeometry[] =
              extracted.legPolylines.length > 0
                ? extracted.legPolylines
                : [
                    {
                      distanceKm: Number(distanceKm.toFixed(2)),
                      etaMinutes:
                        route.distance < 50
                          ? 0
                          : Math.max(1, Math.round(durationMinutes)),
                      polyline: extracted.polyline,
                    },
                  ];

            roadRoute = {
              distanceKm,
              durationMinutes,
              polyline: extracted.polyline,
              legPolylines,
            };
            break;
          } catch {
            // Try the next real OSRM road-routing endpoint.
          }
        }

        if (!roadRoute) {
          throw new Error(
            "Road-network routing is unavailable for this direct route. No distance, ETA, or route line was fabricated.",
          );
        }

        const directPts = [toLatLng(targetForm.origin), toLatLng(targetForm.destination)].filter(
          (pt): pt is LatLng => pt !== null,
        );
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
          legPolylines: roadRoute.legPolylines,
          geometrySignature: buildRouteCoordsSignature(directPts),
        };

        return {
          nextForm: {
            ...targetForm,
            polyline: roadRoute.polyline,
            optimization: nextOpt,
          },
          message:
            "Direct origin-to-destination road route calculated using OSRM.",
          isError: false,
        };
      } catch (error) {
        return {
          nextForm: targetForm,
          message:
            error instanceof Error
              ? error.message
              : "Road-network routing failed for this direct route.",
          isError: true,
        };
      }
    }

    try {
      const sameStopIdSet = (a: RouteStop[], b: RouteStop[]) => {
        if (a.length !== b.length) return false;
        const aIds = a.map((s) => s.id).sort();
        const bIds = b.map((s) => s.id).sort();
        return aIds.every((id, i) => id === bIds[i]);
      };
      const baselineStopsSnapshot =
        targetForm.baselineStops &&
        targetForm.baselineStops.length > 0 &&
        sameStopIdSet(targetForm.baselineStops, targetForm.stops)
          ? targetForm.baselineStops.map((s) => ({ ...s }))
          : targetForm.stops.map((s) => ({ ...s }));
      const validDriverLoc =
        targetForm.driverLocation &&
        Number.isFinite(Number(targetForm.driverLocation.lat)) &&
        Number.isFinite(Number(targetForm.driverLocation.lng)) &&
        isWithinMetroManila(
          Number(targetForm.driverLocation.lat),
          Number(targetForm.driverLocation.lng),
        )
          ? {
              lat: Number(targetForm.driverLocation.lat),
              lng: Number(targetForm.driverLocation.lng),
              label: targetForm.driverLocation.label || "Driver Location",
              ...(targetForm.driverLocation.vehicleId
                ? { vehicleId: targetForm.driverLocation.vehicleId }
                : {}),
            }
          : null;

      const payload = {
        origin: {
          lat: Number(targetForm.origin.lat),
          lng: Number(targetForm.origin.lng),
        },
        originLabel:
          targetForm.origin.name ||
          targetForm.origin.address ||
          "Pickup Point",
        destination: {
          lat: Number(targetForm.destination.lat),
          lng: Number(targetForm.destination.lng),
        },
        ...(validDriverLoc ? { driverLocation: validDriverLoc } : {}),
        stops: targetForm.stops.map((stop) => ({
          id: stop.id,
          name: stop.name || stop.address || stop.id,
          kind: stop.kind,
          lat: Number(stop.lat),
          lng: Number(stop.lng),
          serviceTimeMinutes: Number.isFinite(Number(stop.serviceTimeMinutes))
            ? Number(stop.serviceTimeMinutes)
            : 5,
          ...(stop.timeWindowStartMin != null
            ? { timeWindowStartMin: Number(stop.timeWindowStartMin) }
            : {}),
          ...(stop.timeWindowEndMin != null
            ? { timeWindowEndMin: Number(stop.timeWindowEndMin) }
            : {}),
          ...(Number.isFinite(Number(stop.weightKg)) &&
          Number(stop.weightKg) >= 0
            ? { weightKg: Number(stop.weightKg) }
            : {}),
          ...(stop.parcelEvents?.length
            ? {
                parcelEvents: stop.parcelEvents.map((event) => ({
                  parcelId: event.parcelId,
                  kind: event.kind,
                  ...(event.weightKg != null
                    ? { weightKg: event.weightKg }
                    : {}),
                })),
              }
            : {}),
        })),
        vehicleCount: 1,
        baselineStopIds: baselineStopsSnapshot.map((s) => s.id),
        cargoWeightKg: loadKg,
        vehicleCapacityKg: cap ?? undefined,
        ...(targetForm.maxRouteDurationMin
          ? { maxRouteDurationMin: Number(targetForm.maxRouteDurationMin) }
          : {}),
        fuelEfficiencyKmPerL:
          targetVehicleSpec.avgEfficiencyKmPerL ?? undefined,
        optimizationMode: targetForm.optimizationMode,
      };

      const result = await fetchJson("/api/optimize-route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!Array.isArray(result?.orderedStopIds)) {
        throw new Error(
          "The optimizer response is missing its ordered stop IDs.",
        );
      }
      const stopsById = new Map(
        targetForm.stops.map((stop) => [stop.id, stop]),
      );
      const optimizedStops: RouteStop[] = result.orderedStopIds.map(
        (id: unknown) => {
          if (typeof id !== "string") {
            throw new Error("The optimizer returned an invalid stop ID.");
          }
          const stop = stopsById.get(id);
          if (!stop)
            throw new Error(
              "The optimizer returned a stop that is not in this route.",
            );
          return stop;
        },
      );
      if (
        optimizedStops.length !== targetForm.stops.length ||
        new Set(result.orderedStopIds).size !== targetForm.stops.length
      ) {
        throw new Error(
          "The optimizer did not return every route stop exactly once.",
        );
      }
      const precedenceOk = preservesParcelEventOrder(
        targetForm.origin,
        optimizedStops,
        targetForm.destination,
        targetForm.parcelIds,
      );

      if (!precedenceOk) {
        return {
          nextForm: targetForm,
          message:
            "Optimizer returned a sequence that violates parcel pickup-before-delivery order. Kept existing sequence.",
          isError: true,
        };
      }

      const engineName = String(
        result?.engine || result?.optimizer || "OR-Tools",
      );
      const isDirectRoute =
        targetForm.stops.length === 0 && result?.directRoute === true;
      const fallbackUsed =
        !isDirectRoute &&
        (result?.engine !== "or-tools" ||
          Boolean(result?.fallback || result?.fallbackUsed));
      const fallbackReason = result?.fallbackReason || result?.reason || "";
      const optimizedDistanceKm = Number(result?.distanceMi) * 1.609344;
      const optimizedDurationMinutes = Number(result?.etaMinutes);
      const optimizedPolyline: LatLng[] = Array.isArray(result?.polyline)
        ? result.polyline.flatMap((point: unknown) => {
            if (!point || typeof point !== "object" || Array.isArray(point))
              return [];
            const coordinates = point as Record<string, unknown>;
            const lat = Number(coordinates.lat);
            const lng = Number(coordinates.lng);
            return Number.isFinite(lat) && Number.isFinite(lng)
              ? [{ lat, lng }]
              : [];
          })
        : [];
      const optimizedLegPolylines: RouteLegGeometry[] | null = Array.isArray(result?.legPolylines)
        ? result.legPolylines.map((leg: unknown) => {
            if (!leg || typeof leg !== "object" || Array.isArray(leg)) {
              return { distanceKm: null, etaMinutes: null, polyline: [] };
            }
            const l = leg as Record<string, unknown>;
            const pts: LatLng[] = Array.isArray(l.polyline)
              ? l.polyline.flatMap((point: unknown) => {
                  if (!point || typeof point !== "object" || Array.isArray(point))
                    return [];
                  const coordinates = point as Record<string, unknown>;
                  const lat = Number(coordinates.lat);
                  const lng = Number(coordinates.lng);
                  return Number.isFinite(lat) && Number.isFinite(lng)
                    ? [{ lat, lng }]
                    : [];
                })
              : [];
            return {
              distanceKm:
                typeof l.distanceKm === "number" && Number.isFinite(l.distanceKm)
                  ? l.distanceKm
                  : null,
              etaMinutes:
                typeof l.etaMinutes === "number" && Number.isFinite(l.etaMinutes)
                  ? l.etaMinutes
                  : null,
              polyline: pts.length >= 2 ? pts : [],
            };
          })
        : null;
      const optimizedWaypoints = [
        toLatLng(targetForm.origin),
        ...optimizedStops.map(toLatLng),
        toLatLng(targetForm.destination),
      ].filter((pt): pt is LatLng => pt !== null);
      if (
        !Number.isFinite(optimizedDistanceKm) ||
        !Number.isFinite(optimizedDurationMinutes)
      ) {
        throw new Error(
          "The optimizer returned incomplete road-network metrics.",
        );
      }

      const nextOpt: Optimization = {
        ...(targetForm.optimization || {}),
        ...result,
        engine: engineName,
        isOrToolsOptimized: Boolean(
          result?.isOrToolsOptimized ?? engineName === "or-tools",
        ),
        manuallyAdjusted: false,
        fallback: fallbackUsed,
        fallbackReason,
        distanceKm: optimizedDistanceKm,
        durationMinutes: optimizedDurationMinutes,
        distanceSavedKm: Number(result?.distanceSavedMi) * 1.609344,
        baselineDistanceKm: Number(result?.baselineDistanceMi) * 1.609344,
        baselineEtaMinutes: Number(result?.baselineEtaMinutes),
        etaImprovementMin: Number(result?.etaImprovementMin || 0),
        fuelEfficiencyKmPerL: result?.fuelEfficiencyKmPerL ?? targetVehicleSpec.avgEfficiencyKmPerL ?? null,
        baselineFuelLiters: result?.baselineFuelLiters ?? null,
        optimizedFuelLiters: result?.optimizedFuelLiters ?? null,
        fuelSavedLiters: result?.fuelSavedLiters ?? null,
        fuelSavingsPct: result?.fuelSavingsPct ?? null,
        fleetUtilizationPct: result?.fleetUtilizationPct ?? null,
        vehiclesUsed: result?.vehiclesUsed ?? 1,
        routes: Array.isArray(result?.routes) ? result.routes : null,
        solverMetadata: result?.solverMetadata || null,
        driverToPickup: result?.driverToPickup ?? null,
        totalWithApproachDistanceKm:
          result?.totalWithApproachDistanceMi != null
            ? Number(result.totalWithApproachDistanceMi) * 1.609344
            : null,
        totalWithApproachEtaMinutes:
          result?.totalWithApproachEtaMinutes != null
            ? Number(result.totalWithApproachEtaMinutes)
            : null,
        optimizedAt: new Date().toISOString(),
        optimizationMode: targetForm.optimizationMode,
        geometrySource: optimizedPolyline.length >= 2 ? "osrm" : null,
        legPolylines: optimizedPolyline.length >= 2 ? optimizedLegPolylines : null,
        geometrySignature:
          optimizedPolyline.length >= 2
            ? buildRouteCoordsSignature(optimizedWaypoints)
            : null,
      };

      return {
        nextForm: {
          ...targetForm,
          stops: optimizedStops,
          baselineStops: baselineStopsSnapshot,
          manuallyAdjusted: false,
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
          "Optimized road geometry is unavailable. The map shows stops only; no straight-line route is drawn.",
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
          const { nextForm, message, isError } = await optimizeTripForm(
            trip.form,
          );
          return {
            ...trip,
            form: nextForm,
            formError: isError ? message : "",
            roadError:
              nextForm.polyline.length > 1
                ? ""
                : "Road geometry unavailable. Stop markers are shown without a route line.",
          };
        }),
      );
      setTrips(updated);
      setNotice(
        `Completed optimization pass across ${updated.length} trip(s).`,
      );
    } finally {
      setOptimizingAll(false);
    }
  }

  async function handleSaveRoutePlan(event?: FormEvent) {
    if (event) event.preventDefault();
    if (saving || optimizing || optimizingAll) return;
    setFormError("");
    setSaveWarning("");

    if (
      routePoints(form).some((point) =>
        resolvingPinIds.includes(point.locationId),
      )
    ) {
      setFormError(
        "Please wait for the pinned location address to finish resolving before saving.",
      );
      return;
    }

    if (!validPoint(form.origin) || !validPoint(form.destination)) {
      setFormError(
        "Please provide valid origin and destination addresses. A pinned location must resolve to an address before saving.",
      );
      return;
    }

    if (boundaryIssues.length > 0) {
      setFormError(boundaryIssues.join(" "));
      return;
    }

    if (
      !preservesParcelEventOrder(
        form.origin,
        form.stops,
        form.destination,
        form.parcelIds,
      )
    ) {
      setFormError(
        "Parcel pickup stops must appear before their corresponding delivery stops.",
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

      const orderedDeliveryDestinations = [
        ...form.stops.map((s) => ({
          id: s.id,
          name: s.name,
          address: s.address,
          kind: s.kind,
          purpose: s.purpose,
          lat: Number(s.lat),
          lng: Number(s.lng),
          serviceTimeMinutes: s.serviceTimeMinutes ?? 5,
          timeWindowStartMin: s.timeWindowStartMin ?? null,
          timeWindowEndMin: s.timeWindowEndMin ?? null,
        })),
        {
          id: form.destination.locationId || "destination",
          name: form.destination.name,
          address: form.destination.address,
          kind: form.destination.kind,
          purpose: "Final Destination",
          lat: Number(form.destination.lat),
          lng: Number(form.destination.lng),
        },
      ];
      const baselineStopsToSave =
        form.baselineStops && form.baselineStops.length === form.stops.length
          ? form.baselineStops
          : form.stops;
      const isPureOrTools = Boolean(
        form.optimization?.engine === "or-tools" &&
        !form.manuallyAdjusted &&
        !form.optimization?.fallback,
      );
      const generatedByLabel = isPureOrTools
        ? "OR-Tools (VRPTW-PDPTW)"
        : form.optimization?.fallback
          ? "Heuristic Fallback (Not OR-Tools)"
          : form.manuallyAdjusted
            ? "Manual Adjustment"
            : "Manual";

      const payload: Record<string, unknown> = {
        name: generatedName,
        pickup_location: form.origin.address || form.origin.name,
        pickup_latitude: Number(form.origin.lat),
        pickup_longitude: Number(form.origin.lng),
        delivery_destinations: orderedDeliveryDestinations,
        distance_km: form.optimization?.distanceKm ?? null,
        optimized_distance_km: form.optimization?.distanceKm ?? null,
        estimated_duration_min: form.optimization?.durationMinutes ?? null,
        optimized_duration_min: form.optimization?.durationMinutes ?? null,
        baseline_distance_km:
          form.optimization?.baselineDistanceKm ??
          form.optimization?.osrmDistanceKm ??
          form.optimization?.distanceKm ??
          null,
        baseline_duration_min:
          form.optimization?.baselineEtaMinutes ??
          form.optimization?.osrmDurationMinutes ??
          form.optimization?.durationMinutes ??
          null,
        distance_saved_km: form.optimization?.distanceSavedKm ?? null,
        fuel_savings: form.optimization?.fuelSavingsPct ?? null,
        fuel_saved_liters: form.optimization?.fuelSavedLiters ?? null,
        eta_impact_min: form.optimization?.etaImprovementMin ?? null,
        generated_by: generatedByLabel,
        optimization_result: form.optimization
          ? {
              ...form.optimization,
              manuallyAdjusted: Boolean(form.manuallyAdjusted),
              isOrToolsOptimized: isPureOrTools,
            }
          : {
              engine: "manual",
              isOrToolsOptimized: false,
              manuallyAdjusted: Boolean(form.manuallyAdjusted),
            },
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
          max_route_duration_min: form.maxRouteDurationMin ?? null,
          vehicle_capacity_kg: capacityCheck.cap,
          cargo_weight_kg: capacityCheck.loadKg,
          supply_manifest: form.supplyManifest,
          supply_category: form.supplyCategory,
          supply_units: form.supplyUnits,
          linked_transport_request_ids: form.linkedTransportRequestIds,
          linked_transport_requests: deliveryRequests
            .filter((r) => form.linkedTransportRequestIds.includes(r.id))
            .map((r) => ({
              id: r.id,
              request_reference: r.request_reference,
              sc_request_number: r.sc_request_number || null,
              department: r.requesting_department,
              destination_branch: r.destination_branch,
              item_count: r.items.length,
              total_weight_kg: r.estimated_total_weight_kg,
            })),
          origin: form.origin,
          destination: form.destination,
          driver_location: form.driverLocation || null,
          stops: form.stops,
          included_parcel_ids: form.parcelIds,
          priority: form.priority,
          notes: form.notes,
          manually_adjusted: Boolean(form.manuallyAdjusted),
          route_updated_at: form.id ? new Date().toISOString() : undefined,
          optimization: form.optimization
            ? {
                ...form.optimization,
                manuallyAdjusted: Boolean(form.manuallyAdjusted),
                isOrToolsOptimized: isPureOrTools,
              }
            : null,
        },
        baseline_route: {
          stops: [form.origin, ...baselineStopsToSave, form.destination],
        },
        optimized_route: {
          stops: [form.origin, ...form.stops, form.destination],
        },
        stop_sequence: {
          baseline: [form.origin, ...baselineStopsToSave, form.destination],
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

      const linkWarning =
        typeof saved?.parcel_link_warning === "string"
          ? saved.parcel_link_warning
          : "";
      const setupSql =
        typeof saved?.parcel_setup_sql === "string"
          ? saved.parcel_setup_sql
          : "";
      const transportLinkWarning =
        typeof saved?.transport_request_link_warning === "string"
          ? saved.transport_request_link_warning
          : "";
      const combinedWarning = [
        linkWarning
          ? `${linkWarning}${setupSql ? ` Apply ${setupSql} to the configured FTM Supabase project.` : ""}`
          : "",
        transportLinkWarning,
      ]
        .filter(Boolean)
        .join(" ");
      setSaveWarning(combinedWarning);
      const wasUpdate = Boolean(form.id);
      const savedId = String(saved?.id || form.id || "");
      if (savedId) {
        setLastSavedPlanMeta({ id: savedId, name: generatedName, purpose: form.purpose });
      }
      setSelectedDeliveryRequestIds([]);
      setShowDeliveryRequestsDrawer(false);
      void loadData();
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
          : `Saved new route plan "${generatedName}". Planner fields and map have been reset.`,
      );
      await loadData();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Failed to save route plan.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeletePlan() {
    if (!deleteTarget) return;
    setDeletingPlan(true);
    try {
      await fetchJson(`/api/route-plans/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (form.id === String(deleteTarget.id)) {
        setForm((prev) => ({ ...prev, id: null }));
      }
      setNotice(
        `Deleted route plan "${deleteTarget.name || deleteTarget.id}".`,
      );
      setDeleteTarget(null);
      if (inspectPlan?.id === deleteTarget.id) setInspectPlan(null);
      await loadData();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Failed to delete route plan.",
      );
    } finally {
      setDeletingPlan(false);
    }
  }

  function handleLoadPlanIntoTrip(plan: RoutePlan) {
    const details = planDetails(plan);
    const purpose = inferPurposeFromPlan(plan);
    const originCandidate = (details.origin || plan.depot) as
      | Record<string, unknown>
      | undefined;
    const origin: RoutePoint =
      originCandidate && typeof originCandidate === "object"
        ? {
            ...HUB_POINT,
            ...originCandidate,
            address: String(
              originCandidate.address ||
                originCandidate.name ||
                plan.pickup_location ||
                "",
            ),
            name: String(
              originCandidate.name || plan.pickup_location || "Origin",
            ),
          }
        : {
            ...HUB_POINT,
            name: String(plan.pickup_location || HUB_POINT.name),
            address: String(plan.pickup_location || HUB_POINT.address),
            lat:
              plan.pickup_latitude == null
                ? HUB_POINT.lat
                : Number(plan.pickup_latitude),
            lng:
              plan.pickup_longitude == null
                ? HUB_POINT.lng
                : Number(plan.pickup_longitude),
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
            address: String(
              destinationCandidate.address || destinationCandidate.name || "",
            ),
            name: String(
              destinationCandidate.name ||
                destinationCandidate.address ||
                "Destination",
            ),
          }
        : (() => {
            const stop = plan.delivery_destinations?.[0] as
              | Record<string, unknown>
              | undefined;
            return stop
              ? ({
                  ...blankPoint(
                    purpose === "company_supply" ? "warehouse" : "hub",
                  ),
                  ...stop,
                  name: String(stop.name || stop.address || "Destination"),
                  address: String(stop.address || stop.name || ""),
                  lat: Number(stop.lat ?? stop.latitude),
                  lng: Number(stop.lng ?? stop.longitude),
                } as RoutePoint)
              : blankPoint(purpose === "company_supply" ? "warehouse" : "hub");
          })();
    const stops: RouteStop[] = Array.isArray(details.stops)
      ? details.stops
      : [];
    const savedGeometryIsRoadBased =
      details.optimization?.geometrySource === "osrm";
    const rawCoords = savedGeometryIsRoadBased
      ? (plan.route_geojson?.route_geometry?.coordinates ??
        plan.routeGeojson?.route_geometry?.coordinates)
      : null;
    const polyline: LatLng[] = Array.isArray(rawCoords)
      ? rawCoords
          .filter(
            (c: unknown): c is [number, number] =>
              Array.isArray(c) &&
              typeof c[0] === "number" &&
              typeof c[1] === "number",
          )
          .map(([lng, lat]) => ({ lat, lng }))
      : [];

    const nextForm: RouteForm = {
      id: String(plan.id || ""),
      name: String(plan.name || plan.route_name || ""),
      purpose,
      routeType: (details.route_type ||
        plan.route_type ||
        (purpose === "company_supply"
          ? "Warehouse-to-Warehouse"
          : "Hub-to-Hub")) as RouteType,
      vehicleType: String(
        details.vehicle_type ||
          plan.vehicle_type ||
          (purpose === "company_supply" ? "Light Truck" : "Van"),
      ),
      optimizationMode: String(
        details.optimization_mode ||
          details.optimizationMode ||
          details.optimization?.optimizationMode ||
          "fastest",
      ) as OptimizationMode,
      vehicleId: String(plan.vehicle_id || plan.vehicleId || ""),
      driverId: String(plan.driver_id || plan.driverId || ""),
      parcelIds: Array.isArray(details.included_parcel_ids)
        ? details.included_parcel_ids.map(String)
        : Array.isArray(plan.parcel_ids)
          ? plan.parcel_ids.map(String)
          : [],
      linkedTransportRequestIds: Array.isArray(details.linked_transport_request_ids)
        ? details.linked_transport_request_ids.map(String)
        : [],
      supplyManifest: String(details.supply_manifest || ""),
      supplyCategory: String(details.supply_category || "Operational Supplies"),
      supplyUnits: String(details.supply_units || ""),
      origin,
      destination,
      driverLocation:
        details.driver_location &&
        typeof details.driver_location === "object" &&
        Number.isFinite(Number(details.driver_location.lat)) &&
        Number.isFinite(Number(details.driver_location.lng))
          ? details.driver_location
          : null,
      stops,
      scheduledAt: plan.scheduled_at
        ? dateInputValue(new Date(String(plan.scheduled_at)))
        : dateInputValue(),
      expectedArrival: plan.expected_arrival
        ? dateInputValue(new Date(String(plan.expected_arrival)))
        : "",
      priority: String(details.priority || "normal"),
      loadKg:
        details.cargo_weight_kg != null ? String(details.cargo_weight_kg) : "",
      notes: String(details.notes || plan.notes || ""),
      status: mapRouteStatusToUi(plan),
      optimization:
        details.optimization?.costSource === "osrm"
          ? details.optimization
          : null,
      polyline,
    };

    updateActiveTrip((prev) => ({ ...prev, form: nextForm, roadError: "" }));
    setSelectedStopId(null);
    setInspectPlan(null);
    setActiveTab("workspace");
    setNotice(
      `Loaded "${nextForm.name || "Saved Route"}" into ${activeTrip.label}.`,
    );
  }

  const moveStop = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= form.stops.length) return;
    setForm((prev) => {
      const next = [...prev.stops];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return {
        ...prev,
        stops: next,
        manuallyAdjusted: Boolean(prev.optimization),
      };
    });
  };

  const routeLegSteps = useMemo(() => {
    const steps: Array<{
      key: string;
      kind: "approach" | "route";
      badge: string;
      fromLabel: string;
      toLabel: string;
      fromLatLng: LatLng | null;
      toLatLng: LatLng | null;
      distanceKm: number | null;
      etaMinutes: number | null;
      withinGeofence: boolean | null;
      polyline: LatLng[];
    }> = [];

    const approach = form.optimization?.driverToPickup;
    if (approach) {
      const approachRoadLine =
        approach.source === "osrm" &&
        Array.isArray(approach.polyline) &&
        approach.polyline.length >= 2
          ? approach.polyline
          : [];
      steps.push({
        key: "step-approach",
        kind: "approach",
        badge: "Driver → Pickup (First)",
        fromLabel: approach.from.label || "Driver Location",
        toLabel: approach.to.label || "Pickup Point",
        fromLatLng: { lat: Number(approach.from.lat), lng: Number(approach.from.lng) },
        toLatLng: { lat: Number(approach.to.lat), lng: Number(approach.to.lng) },
        distanceKm: Number(approach.distanceKm ?? 0),
        etaMinutes: Number(approach.etaMinutes ?? 0),
        withinGeofence: Boolean(approach.withinGeofence),
        polyline: approachRoadLine,
      });
    }

    const waypoints = [
      { label: `Origin: ${form.origin.name || form.origin.address || "Origin"}`, ll: toLatLng(form.origin) },
      ...form.stops.map((s, idx) => ({
        label: `Stop ${idx + 1}: ${s.name || s.address || s.purpose}`,
        ll: toLatLng(s),
      })),
      {
        label: `Destination: ${form.destination.name || form.destination.address || "Destination"}`,
        ll: toLatLng(form.destination),
      },
    ];

    const storedLegs = Array.isArray(form.optimization?.legPolylines)
      ? form.optimization.legPolylines
      : [];
    const fallbackSlicedLegs =
      form.optimization?.geometrySource === "osrm" && form.polyline.length >= 2
        ? sliceOsrmPolylineForLegs(
            form.polyline,
            waypoints.map((w) => w.ll),
          )
        : [];

    for (let i = 0; i < waypoints.length - 1; i += 1) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      if (!a.ll || !b.ll) continue;
      const legGeometry = storedLegs[i] ?? null;
      const isZeroDistanceSamePoint =
        Math.hypot(a.ll.lat - b.ll.lat, a.ll.lng - b.ll.lng) < 0.00015 &&
        (legGeometry?.distanceKm ?? 0) < 0.01;
      if (isZeroDistanceSamePoint) continue;

      const legPolyline =
        legGeometry?.polyline && legGeometry.polyline.length >= 2
          ? legGeometry.polyline
          : fallbackSlicedLegs[i] && fallbackSlicedLegs[i].length >= 2
            ? fallbackSlicedLegs[i]
            : [];
      steps.push({
        key: `step-leg-${i}`,
        kind: "route",
        badge: i === 0 ? "Pickup / First Route Leg" : `Route Leg ${i + 1}`,
        fromLabel: a.label,
        toLabel: b.label,
        fromLatLng: a.ll,
        toLatLng: b.ll,
        distanceKm: legGeometry?.distanceKm ?? null,
        etaMinutes: legGeometry?.etaMinutes ?? null,
        withinGeofence: null,
        polyline: legPolyline,
      });
    }

    return steps;
  }, [form.optimization, form.origin, form.stops, form.destination, form.polyline]);

  const inspectorStepResetKey = `${activeTrip.tripId}:${form.optimization?.optimizedAt || ""}`;
  const inspectorStepIndex =
    inspectorStepState.key === inspectorStepResetKey
      ? inspectorStepState.value
      : "all";
  const updateInspectorStep = (
    updater: number | "all" | ((prev: number | "all") => number | "all"),
  ) => {
    setInspectorStepState((prev) => {
      const current = prev.key === inspectorStepResetKey ? prev.value : "all";
      const next = typeof updater === "function" ? updater(current) : updater;
      return { key: inspectorStepResetKey, value: next };
    });
  };

  const activeStepIndex =
    inspectorStepIndex === "all"
      ? "all"
      : routeLegSteps.length > 0
        ? Math.min(inspectorStepIndex, routeLegSteps.length - 1)
        : 0;
  const focusedRouteStep =
    typeof activeStepIndex === "number" && form.optimization
      ? routeLegSteps[activeStepIndex] || null
      : null;

  const mapMarkers: LeafletMarker[] = useMemo(() => {
    if (mapScope === "active" && focusedRouteStep) {
      const focusedMarkers: LeafletMarker[] = [];
      if (focusedRouteStep.fromLatLng) {
        focusedMarkers.push({
          id: `${activeTrip.tripId}-focus-from`,
          position: focusedRouteStep.fromLatLng,
          label: focusedRouteStep.fromLabel,
          color: focusedRouteStep.kind === "approach" ? "#4f46e5" : "#2563eb",
          isVehicle: focusedRouteStep.kind === "approach",
        });
      }
      if (focusedRouteStep.toLatLng) {
        focusedMarkers.push({
          id: `${activeTrip.tripId}-focus-to`,
          position: focusedRouteStep.toLatLng,
          label: focusedRouteStep.toLabel,
          color: focusedRouteStep.kind === "approach" ? "#d97706" : "#dc2626",
        });
      }
      return focusedMarkers;
    }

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
          stop.kind === "pickup" ||
          stop.parcelEvents?.some((e) => e.kind === "pickup");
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

      const drvLatLng = f.driverLocation
        ? { lat: Number(f.driverLocation.lat), lng: Number(f.driverLocation.lng) }
        : f.optimization?.driverToPickup?.from
          ? {
              lat: Number(f.optimization.driverToPickup.from.lat),
              lng: Number(f.optimization.driverToPickup.from.lng),
            }
          : null;
      if (drvLatLng && Number.isFinite(drvLatLng.lat) && Number.isFinite(drvLatLng.lng)) {
        markers.push({
          id: `${trip.tripId}-driver`,
          position: drvLatLng,
          label: `${prefix}Driver GPS: ${f.driverLocation?.label || f.optimization?.driverToPickup?.from?.label || "Live Vehicle"}`,
          color: "#4f46e5",
          isVehicle: true,
        });
      }
    });

    return markers;
  }, [mapScope, trips, activeTrip, focusedRouteStep]);

  const activePolyline = useMemo(
    () => (form.polyline.length >= 2 ? form.polyline : []),
    [form.polyline],
  );

  const activeRouteFocusPoints = useMemo(() => {
    const waypoints = routePoints(form)
      .map(toLatLng)
      .filter((point): point is LatLng => point !== null);
    const approachPts = Array.isArray(form.optimization?.driverToPickup?.polyline)
      ? form.optimization.driverToPickup.polyline
      : [];
    const driverPt = form.driverLocation
      ? [{ lat: Number(form.driverLocation.lat), lng: Number(form.driverLocation.lng) }]
      : [];
    return waypoints.length >= 2
      ? [...driverPt, ...approachPts, ...activePolyline, ...waypoints]
      : [];
  }, [activePolyline, form]);

  const mapRoutePaths = useMemo(() => {
    if (mapScope !== "all" && focusedRouteStep) {
      if (focusedRouteStep.polyline.length >= 2) {
        return [
          {
            points: focusedRouteStep.polyline,
            color: focusedRouteStep.kind === "approach" ? "#4f46e5" : "#b80049",
            label: `${focusedRouteStep.fromLabel} → ${focusedRouteStep.toLabel}`,
            ...(focusedRouteStep.kind === "approach" ? { dashArray: "8, 6" } : {}),
          },
        ];
      }
      return [];
    }
    const approachLine =
      form.optimization?.driverToPickup?.source === "osrm" &&
      Array.isArray(form.optimization?.driverToPickup?.polyline) &&
      form.optimization.driverToPickup.polyline.length >= 2
        ? form.optimization.driverToPickup.polyline
        : [];
    if (mapScope !== "all") {
      if (approachLine.length < 2) return [];
      const activePaths: Array<{ points: LatLng[]; color: string; label?: string; dashArray?: string }> = [
        {
          points: approachLine,
          color: "#4f46e5",
          label: "Driver → Pickup (Calculated First)",
          dashArray: "8, 6",
        },
      ];
      if (activePolyline.length >= 2) {
        activePaths.push({
          points: activePolyline,
          color: "#b80049",
          label: "Calculated Route Plan",
        });
      }
      return activePaths;
    }
    const colors = ["#0284c7", "#059669", "#d97706", "#7c3aed", "#0f766e"];
    return trips.flatMap((trip, index) => {
      const points = trip.form.polyline.length >= 2 ? trip.form.polyline : [];
      const tripApproach =
        trip.form.optimization?.driverToPickup?.source === "osrm" &&
        Array.isArray(trip.form.optimization?.driverToPickup?.polyline) &&
        trip.form.optimization.driverToPickup.polyline.length >= 2
          ? [
              {
                points: trip.form.optimization.driverToPickup.polyline,
                color: "#4f46e5",
                label: `${trip.label} Driver → Pickup`,
                dashArray: "8, 6",
              },
            ]
          : [];
      return points.length >= 2
        ? [
            ...tripApproach,
            {
              points,
              color:
                trip.tripId === activeTrip.tripId
                  ? "#2563eb"
                  : colors[index % colors.length],
              label: trip.label,
            },
          ]
        : tripApproach;
    });
  }, [mapScope, trips, activeTrip.tripId, form.optimization, activePolyline, focusedRouteStep]);

  const allRouteFocusPoints = useMemo(() => {
    if (mapScope !== "all") return [];
    return trips.flatMap((trip) => {
      const waypoints = routePoints(trip.form)
        .map(toLatLng)
        .filter((point): point is LatLng => point !== null);
      if (waypoints.length < 2) return [];
      return [
        ...(trip.form.polyline.length >= 2 ? trip.form.polyline : []),
        ...waypoints,
      ];
    });
  }, [mapScope, trips]);

  const mapFocusPoints =
    mapScope === "all" ? allRouteFocusPoints : activeRouteFocusPoints;

  const tripFocusSignature = (trip: TripWorkspaceItem) => {
    const waypoints = routePoints(trip.form)
      .map((point) => `${point.locationId}:${point.lat},${point.lng}`)
      .join(";");
    const roadPath = trip.form.polyline
      .map((point) => `${point.lat},${point.lng}`)
      .join(";");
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
      if (
        statusFilter !== "all" &&
        uiStatus.toLowerCase() !== statusFilter.toLowerCase()
      ) {
        return false;
      }
      const pPurpose = inferPurposeFromPlan(plan);
      if (purposeFilter !== "all" && pPurpose !== purposeFilter) return false;
      const pType = String(
        plan.route_type || planDetails(plan).route_type || "",
      );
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
    ? (form.optimization?.distanceKm ??
      form.optimization?.osrmDistanceKm ??
      null)
    : null;
  const totalDurationMin = roadMetricsAvailable
    ? (form.optimization?.durationMinutes ??
      form.optimization?.osrmDurationMinutes ??
      null)
    : null;
  const estimatedFuelLiters =
    totalRoadKm != null &&
    activeVehicleSpec.avgEfficiencyKmPerL &&
    activeVehicleSpec.avgEfficiencyKmPerL > 0
      ? Number(totalRoadKm) / activeVehicleSpec.avgEfficiencyKmPerL
      : null;
  const scheduledDepartureMs = form.scheduledAt
    ? new Date(form.scheduledAt).getTime()
    : Number.NaN;
  const estimatedArrivalMs =
    scheduledDepartureMs + Number(totalDurationMin) * 60_000;
  const estimatedArrival =
    totalDurationMin != null && Number.isFinite(estimatedArrivalMs)
      ? formatDate(new Date(estimatedArrivalMs).toISOString())
      : "—";

  const formatStopEta = (offsetMinutes: number) => {
    if (!Number.isFinite(offsetMinutes)) return "—";
    if (Number.isFinite(scheduledDepartureMs)) {
      return new Date(scheduledDepartureMs + offsetMinutes * 60_000).toLocaleTimeString(
        "en-PH",
        { hour: "numeric", minute: "2-digit" },
      );
    }
    return `+${Math.round(offsetMinutes)} min`;
  };

  const stopScheduleById = useMemo(() => {
    const map = new Map<
      string,
      StopScheduleItem & { distanceFromPrevKm?: number; travelMinutesFromPrev?: number }
    >();
    const optRoutes = form.optimization?.routes;
    const storedLegs = Array.isArray(form.optimization?.legPolylines)
      ? form.optimization.legPolylines
      : [];
    if (Array.isArray(optRoutes)) {
      for (const route of optRoutes) {
        if (!Array.isArray(route?.stopSchedule)) continue;
        route.stopSchedule.forEach((item, idx) => {
          const fallbackLeg = storedLegs[idx];
          map.set(item.stopId, {
            ...item,
            distanceFromPrevKm:
              item.distanceFromPrevKm ?? fallbackLeg?.distanceKm ?? undefined,
            travelMinutesFromPrev:
              item.travelMinutesFromPrev ?? fallbackLeg?.etaMinutes ?? undefined,
          });
        });
      }
    }
    return map;
  }, [form.optimization]);

  const finalLegSummary = useMemo(() => {
    const firstRoute = Array.isArray(form.optimization?.routes)
      ? form.optimization.routes[0]
      : null;
    if (
      firstRoute &&
      (firstRoute.returnToDestinationKm != null ||
        firstRoute.returnToDestinationMin != null)
    ) {
      return {
        distanceKm: firstRoute.returnToDestinationKm ?? null,
        etaMin: firstRoute.returnToDestinationMin ?? null,
      };
    }
    const storedLegs = Array.isArray(form.optimization?.legPolylines)
      ? form.optimization.legPolylines
      : [];
    if (storedLegs.length > 0) {
      const last = storedLegs[storedLegs.length - 1];
      return {
        distanceKm: last?.distanceKm ?? null,
        etaMin: last?.etaMinutes ?? null,
      };
    }
    return null;
  }, [form.optimization]);

  const handleCopyRouteSummary = () => {
    const summaryText = [
      `${form.name || activeTrip.label} (${activeVehicleSpec.label})`,
      `Origin: ${form.origin.address || form.origin.name || "—"}`,
      ...form.stops.map(
        (s, i) => `Stop ${i + 1}: ${s.address || s.name || "—"}`,
      ),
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
                            item.tripId === trip.tripId
                              ? { ...item, selectedStopId: null }
                              : item,
                          ),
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
      {(loadError ||
        parcelLoadError ||
        saveWarning ||
        notice ||
        lastSavedPlanMeta ||
        formError ||
        roadError) && (
        <div className="z-30 space-y-1 border-b border-slate-200 bg-white/95 px-3 py-1.5 text-xs">
          {lastSavedPlanMeta && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-950">
              <span className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 size={14} className="text-rose-600" />
                Saved &ldquo;{lastSavedPlanMeta.name}&rdquo; — ready for Driver &amp; Vehicle Assignment.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={lastSavedPlanMeta.purpose === "business_parcel" ? "/vrds/parcels" : "/vrds/supply-operations"}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                >
                  {lastSavedPlanMeta.purpose === "business_parcel" ? "Parcel Operations" : "Supply Operations"}
                </a>
                <a
                  href={`/vrds/missions?tab=assignment&routePlanId=${encodeURIComponent(lastSavedPlanMeta.id)}`}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
                >
                  Proceed to Driver &amp; Vehicle Assignment
                  <ArrowRight size={12} />
                </a>
                <button
                  type="button"
                  onClick={() => setLastSavedPlanMeta(null)}
                  aria-label="Dismiss saved route prompt"
                  className="text-rose-700 hover:text-rose-900"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}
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
            <div
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900"
              role="status"
            >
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
                <h2 className="text-xs font-bold text-slate-900">
                  Today&apos;s route schedule
                </h2>
                <p className="text-[11px] text-slate-600">
                  {todayScheduledPlans.length} scheduled{" "}
                  {todayScheduledPlans.length === 1 ? "route" : "routes"} ·
                  review and operate each trip on time.
                </p>
              </div>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {todayScheduledPlans.map((plan) => {
                  const title = String(
                    plan.name || plan.route_name || "Scheduled route",
                  );
                  const purpose = inferPurposeFromPlan(plan);
                  const operationState = scheduledOperationLabel(
                    plan,
                    scheduleClock,
                  );
                  const done = operationState === "Completed";
                  const inProgress = operationState === "In progress";
                  return (
                    <li
                      key={String(plan.id || title)}
                      className="flex max-w-full items-center gap-2 rounded-lg border border-rose-100 bg-white px-2.5 py-1.5 shadow-sm"
                    >
                      <span className="shrink-0 text-[10px] font-bold text-slate-500">
                        {new Date(String(plan.scheduled_at)).toLocaleTimeString(
                          "en-PH",
                          {
                            timeZone: "Asia/Manila",
                            hour: "numeric",
                            minute: "2-digit",
                          },
                        )}
                      </span>
                      <PurposeBadge purpose={purpose} />
                      <span
                        className="max-w-[220px] truncate text-[11px] font-semibold text-slate-800"
                        title={title}
                      >
                        {title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${done ? "bg-emerald-50 text-emerald-700" : inProgress ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-800"}`}
                      >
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
              sidebarOpen
                ? "w-full sm:w-[410px]"
                : "w-0 overflow-hidden border-r-0"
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
              {/* Driver Live Location -> Pickup Point (Calculated First before Route Plan) */}
              <div className="mb-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-indigo-950">
                    Driver Current Location (Calculated First)
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPlacingTarget((prev) =>
                          prev === "driverLocation" ? null : "driverLocation",
                        )
                      }
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                        placingTarget === "driverLocation"
                          ? "bg-indigo-700 text-white"
                          : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-100"
                      }`}
                    >
                      {placingTarget === "driverLocation"
                        ? "Click map…"
                        : "Pin Driver GPS"}
                    </button>
                    {form.driverLocation && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            driverLocation: null,
                            optimization: prev.optimization
                              ? { ...prev.optimization, driverToPickup: null }
                              : null,
                          }))
                        }
                        className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-white"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <select
                    value={form.driverLocation?.vehicleId || ""}
                    onChange={(e) => {
                      const picked = trackedVehicles.find(
                        (v) => v.id === e.target.value,
                      );
                      setForm((prev) => ({
                        ...prev,
                        driverLocation: picked
                          ? {
                              lat: picked.lat,
                              lng: picked.lng,
                              label: picked.label,
                              vehicleId: picked.id,
                            }
                          : null,
                      }));
                    }}
                    className="w-full rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700"
                  >
                    <option value="">
                      {form.driverLocation && !form.driverLocation.vehicleId
                        ? `Pinned GPS: ${form.driverLocation.label}`
                        : trackedVehicles.length > 0
                          ? "Select tracked vehicle GPS (optional)"
                          : "No live vehicle GPS reported — use Pin Driver GPS"}
                    </option>
                    {trackedVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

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
                  <MapPin
                    size={16}
                    className="shrink-0 fill-rose-600 text-rose-600"
                  />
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
                    onChange={(next) =>
                      setForm((prev) => ({ ...prev, origin: next }))
                    }
                    onChooseLocation={(loc) =>
                      setForm((prev) => ({
                        ...prev,
                        origin: pointFromLocation(loc, prev.origin.kind),
                      }))
                    }
                    onSearch={() =>
                      void handleSearchAddress("origin", form.origin.address)
                    }
                    onChooseResult={(res) => {
                      const lat = Number(
                        res.lat ??
                          res.properties?.lat ??
                          res.geometry?.coordinates?.[1],
                      );
                      const lng = Number(
                        res.lon ??
                          res.properties?.lon ??
                          res.geometry?.coordinates?.[0],
                      );
                      if (!isWithinMetroManila(lat, lng)) {
                        setFormError(
                          "Choose an address whose coordinates are within Metro Manila.",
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
                            String(
                              res.display_name || res.name || "Origin",
                            ).split(",")[0],
                          address: String(
                            res.display_name || res.name || prev.origin.address,
                          ),
                          lat: Number.isFinite(lat) ? lat : null,
                          lng: Number.isFinite(lng) ? lng : null,
                        },
                      }));
                      setSearchResults((prev) => ({ ...prev, origin: [] }));
                    }}
                    onPlace={() =>
                      setPlacingTarget((prev) =>
                        prev === "origin" ? null : "origin",
                      )
                    }
                  />

                  {form.stops.map((stop, index) => (
                    <div
                      key={stop.id}
                      draggable
                      onDragStart={() => setDraggedStopIndex(index)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (
                          draggedStopIndex !== null &&
                          draggedStopIndex !== index
                        ) {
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
                              item.id === stop.id ? { ...item, ...next } : item,
                            ),
                          }))
                        }
                        onChooseLocation={(loc) =>
                          setForm((prev) => ({
                            ...prev,
                            stops: prev.stops.map((item) =>
                              item.id === stop.id
                                ? {
                                    ...item,
                                    ...pointFromLocation(loc, item.kind),
                                  }
                                : item,
                            ),
                          }))
                        }
                        onSearch={() =>
                          void handleSearchAddress(stop.id, stop.address)
                        }
                        onChooseResult={(res) => {
                          const lat = Number(
                            res.lat ??
                              res.properties?.lat ??
                              res.geometry?.coordinates?.[1],
                          );
                          const lng = Number(
                            res.lon ??
                              res.properties?.lon ??
                              res.geometry?.coordinates?.[0],
                          );
                          if (!isWithinMetroManila(lat, lng)) {
                            setFormError(
                              "Choose an address whose coordinates are within Metro Manila.",
                            );
                            setSearchResults((prev) => ({
                              ...prev,
                              [stop.id]: [],
                            }));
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
                                      String(
                                        res.display_name || res.name || "Stop",
                                      ).split(",")[0],
                                    address: String(
                                      res.display_name ||
                                        res.name ||
                                        item.address,
                                    ),
                                    lat: Number.isFinite(lat) ? lat : null,
                                    lng: Number.isFinite(lng) ? lng : null,
                                  }
                                : item,
                            ),
                          }));
                          setSearchResults((prev) => ({
                            ...prev,
                            [stop.id]: [],
                          }));
                        }}
                        onPlace={() =>
                          setPlacingTarget((prev) =>
                            prev === stop.id ? null : stop.id,
                          )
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
                      {form.optimization &&
                        !form.manuallyAdjusted &&
                        (() => {
                          const sched = stopScheduleById.get(stop.id);
                          if (!sched) return null;
                          return (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-1 text-[10px] text-slate-600">
                              <span className="rounded bg-blue-100 px-1.5 py-0.5 font-bold text-blue-800">
                                #{sched.sequence}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold capitalize text-slate-700">
                                {stop.kind}
                              </span>
                              {sched.distanceFromPrevKm != null && (
                                <span className="font-semibold text-slate-700">
                                  +{sched.distanceFromPrevKm.toFixed(2)} km
                                </span>
                              )}
                              {sched.travelMinutesFromPrev != null && (
                                <span>
                                  · {sched.travelMinutesFromPrev.toFixed(1)} min
                                </span>
                              )}
                              <span className="font-semibold text-emerald-700">
                                · ETA {formatStopEta(sched.arrivalMin)}
                              </span>
                            </div>
                          );
                        })()}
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
                    onChange={(next) =>
                      setForm((prev) => ({ ...prev, destination: next }))
                    }
                    onChooseLocation={(loc) =>
                      setForm((prev) => ({
                        ...prev,
                        destination: pointFromLocation(
                          loc,
                          prev.destination.kind,
                        ),
                      }))
                    }
                    onSearch={() =>
                      void handleSearchAddress(
                        "destination",
                        form.destination.address,
                      )
                    }
                    onChooseResult={(res) => {
                      const lat = Number(
                        res.lat ??
                          res.properties?.lat ??
                          res.geometry?.coordinates?.[1],
                      );
                      const lng = Number(
                        res.lon ??
                          res.properties?.lon ??
                          res.geometry?.coordinates?.[0],
                      );
                      if (!isWithinMetroManila(lat, lng)) {
                        setFormError(
                          "Choose an address whose coordinates are within Metro Manila.",
                        );
                        setSearchResults((prev) => ({
                          ...prev,
                          destination: [],
                        }));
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
                            String(
                              res.display_name || res.name || "Destination",
                            ).split(",")[0],
                          address: String(
                            res.display_name ||
                              res.name ||
                              prev.destination.address,
                          ),
                          lat: Number.isFinite(lat) ? lat : null,
                          lng: Number.isFinite(lng) ? lng : null,
                        },
                      }));
                      setSearchResults((prev) => ({
                        ...prev,
                        destination: [],
                      }));
                    }}
                    onPlace={() =>
                      setPlacingTarget((prev) =>
                        prev === "destination" ? null : "destination",
                      )
                    }
                  />
                  {form.optimization &&
                    !form.manuallyAdjusted &&
                    form.stops.length > 0 &&
                    finalLegSummary &&
                    (finalLegSummary.distanceKm != null ||
                      finalLegSummary.etaMin != null) && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-1 text-[10px] text-slate-600">
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-800">
                          Final leg
                        </span>
                        {finalLegSummary.distanceKm != null && (
                          <span className="font-semibold text-slate-700">
                            +{finalLegSummary.distanceKm.toFixed(2)} km
                          </span>
                        )}
                        {finalLegSummary.etaMin != null && (
                          <span>
                            · {finalLegSummary.etaMin.toFixed(1)} min
                          </span>
                        )}
                        {totalDurationMin != null && (
                          <span className="font-semibold text-emerald-700">
                            · ETA {formatStopEta(totalDurationMin)}
                          </span>
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* + Add destination & Route Details Action Row */}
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
                      setForm((prev) => ({
                        ...prev,
                        stops: [...prev.stops, s],
                        optimization: null,
                        polyline: [],
                        baselineStops: [],
                      }));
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
                  aria-expanded={showOptions}
                  aria-controls="route-details-panel"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100"
                >
                  <SlidersHorizontal size={12} />
                  Route details
                </button>
              </div>

              {/* Always-visible shared purpose and vehicle controls */}
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <label className="min-w-0 font-medium text-slate-600">
                    Purpose
                    <select
                      value={form.purpose}
                      onChange={(event) =>
                        handlePurposeChange(
                          event.target.value as TransportPurpose,
                        )
                      }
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
                      {!vehicleTypeSpecs.some(
                        (spec) => spec.type === form.vehicleType,
                      ) && (
                        <option value={form.vehicleType}>
                          {form.vehicleType}
                        </option>
                      )}
                      {vehicleTypeSpecs.map((spec) => (
                        <option key={spec.type} value={spec.type}>
                          {spec.label} ·{" "}
                          {vehicleAvailabilityKnown
                            ? `${spec.availableCount} available`
                            : "availability unavailable"}{" "}
                          ·{" "}
                          {spec.maxCapacityKg
                            ? `${spec.maxCapacityKg} kg`
                            : "capacity not set"}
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

                {(() => {
                  const wf = determineWorkflowForVehicle(form.vehicleType);
                  const isMc = wf === "motorcycle_last_mile";
                  return (
                    <div
                      className={`mt-2.5 rounded-lg border px-2.5 py-2 text-[10.5px] leading-snug ${
                        isMc
                          ? "border-rose-200 bg-rose-50/70 text-rose-900"
                          : "border-indigo-200 bg-indigo-50/70 text-indigo-900"
                      }`}
                    >
                      <p className="font-bold">
                        Workflow: {WORKFLOW_LABELS[wf]}
                      </p>
                      <p className="mt-0.5 opacity-85">
                        {isMc
                          ? "Concentrated 1–2 nearby barangays, batch weight safety & individual POD. "
                          : "Vehicle inspection, cargo verification, capacity fit & recipient acknowledgment. "}
                        Steps: {WORKFLOW_STEPS[wf].slice(0, 4).join(" → ")}…
                      </p>
                    </div>
                  );
                })()}

                <label className="mt-2.5 block font-medium text-slate-600">
                  Optimization mode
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
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="fastest">Fastest (Min Road Time)</option>
                    <option value="shortest">Shortest (Min Road Distance)</option>
                    <option value="fuel">Fuel-Efficient (Min Fuel)</option>
                    <option value="balanced">Balanced (Distance &amp; Time)</option>
                  </select>
                </label>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2">
                  {isMotorcycleSelected && motorcycleBarangaySummary ? (
                    <div className="mb-1 w-full rounded-lg border border-pink-200 bg-pink-50/70 px-2.5 py-1.5 text-[10px] text-pink-900">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold">
                          Motorcycle Focus: max {motorcycleConfig.maxAreasPerDriverPerDay} nearby barangays/day · {motorcycleConfig.maxBatchWeightKg} kg/batch
                        </span>
                        <a
                          href="/driver/performance"
                          className="font-bold underline hover:text-pink-700"
                        >
                          Rules &amp; Incentives
                        </a>
                      </div>
                      {motorcycleBarangaySummary.exceedsAreaLimit && (
                        <p className="mt-0.5 font-semibold text-amber-800">
                          Selected parcels span {motorcycleBarangaySummary.selectedAreas.length} areas ({motorcycleBarangaySummary.selectedAreas.slice(0, 3).join(", ")}). Focus on {motorcycleConfig.maxAreasPerDriverPerDay} nearby barangay(s) for efficiency.
                        </p>
                      )}
                      {motorcycleBarangaySummary.selectedOversizedCount > 0 && (
                        <p className="mt-0.5 font-semibold text-rose-700">
                          {motorcycleBarangaySummary.selectedOversizedCount} selected parcel(s) exceed motorcycle weight/dimension limits. Use a Van/Truck instead.
                        </p>
                      )}
                    </div>
                  ) : form.purpose === "business_parcel" ? (
                    (() => {
                      const cat = classifyVehicleCategory(form.vehicleType);
                      const rule = incentivePolicy.categories[cat];
                      return (
                        <div className="mb-1 flex w-full flex-wrap items-center justify-between gap-1 rounded-lg border border-indigo-200 bg-indigo-50/60 px-2.5 py-1.5 text-[10px] text-indigo-900">
                          <span>
                            <strong>{rule.label}:</strong>{" "}
                            {rule.coverageMode === "regional_bulk" ? "Regional / Bulk" : "Multi-district"} · Base ₱{rule.baseDailyCompensation} · Target {rule.dailyParcelTarget}p
                            {rule.routeDistanceBonusPerKm > 0 ? ` · +₱${rule.routeDistanceBonusPerKm}/km` : ""}
                          </span>
                          <a href="/driver/performance" className="font-bold underline hover:text-indigo-700">
                            Incentives
                          </a>
                        </div>
                      );
                    })()
                  ) : null}
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {form.linkedTransportRequestIds.length > 0 ? (
                      <>
                        <span className="text-[10px] font-bold uppercase tracking-wide text-rose-700">
                          Linked Requests:
                        </span>
                        {form.linkedTransportRequestIds.map((reqId) => {
                          const reqObj = deliveryRequests.find((r) => r.id === reqId);
                          return (
                            <span
                              key={reqId}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-800"
                            >
                              {reqObj?.request_reference || reqId}
                              {reqObj?.requesting_department ? ` (${reqObj.requesting_department})` : ""}
                            </span>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({ ...prev, linkedTransportRequestIds: [] }));
                            setSelectedDeliveryRequestIds([]);
                          }}
                          className="text-[10px] font-semibold text-slate-500 underline hover:text-rose-700"
                        >
                          Unlink
                        </button>
                      </>
                    ) : (
                      <span className="text-[10px] text-slate-500">
                        {approvedDeliveryRequests.length > 0
                          ? `${approvedDeliveryRequests.length} approved delivery request(s) ready from Supply Operations.`
                          : "No unscheduled approved requests waiting."}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowParcelsDrawer(false);
                      setShowDeliveryRequestsDrawer((v) => !v);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <Building2 size={12} />
                    Load Requests ({approvedDeliveryRequests.length})
                  </button>
                </div>
              </div>

              {/* Expandable Route Details (Route Name, Type, Schedule, Cargo, Supply) */}
              {showOptions && (
                <div
                  id="route-details-panel"
                  className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <label className="font-medium text-slate-600">
                      Route Name
                      <input
                        value={form.name}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, name: e.target.value }))
                        }
                        placeholder="e.g. North NCR Run"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                    </label>

                    <label className="font-medium text-slate-600">
                      Route type
                      <select
                        value={form.routeType}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            routeType: e.target.value as RouteType,
                          }))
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

                  <div className="grid grid-cols-2 gap-2">
                    <label className="font-medium text-slate-600">
                      Cargo Load (kg)
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={form.loadKg}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            loadKg: e.target.value,
                          }))
                        }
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
                          setForm((prev) => ({
                            ...prev,
                            scheduledAt: e.target.value,
                          }))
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
                          setForm((prev) => ({
                            ...prev,
                            supplyManifest: e.target.value,
                          }))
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
                        {capacityCheck.cap
                          ? ` / ${capacityCheck.cap} kg`
                          : " kg"}
                      </span>
                    </div>
                    {!capacityCheck.valid && (
                      <p className="mt-1 text-[10px] font-semibold text-rose-700">
                        {capacityCheck.error}
                      </p>
                    )}
                  </div>

                  <label className="block font-medium text-slate-600">
                    Max Route Duration (min, optional VRPTW bound)
                    <input
                      type="number"
                      min={15}
                      max={1440}
                      placeholder="No limit (e.g. 240)"
                      value={form.maxRouteDurationMin ?? ""}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          maxRouteDurationMin:
                            e.target.value === ""
                              ? null
                              : Math.max(15, Number(e.target.value)),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    />
                  </label>
                </div>
              )}

              {form.optimization && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] shadow-sm">
                  {routeLegSteps.length > 0 && (
                    <div className="mb-2.5 rounded-lg border border-indigo-200 bg-indigo-50/75 p-2">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-800">
                          {focusedRouteStep
                            ? `Step ${Number(activeStepIndex) + 1} of ${routeLegSteps.length} · ${focusedRouteStep.badge}`
                            : `All ${routeLegSteps.length} Steps Shown`}
                        </span>
                        <div className="flex items-center gap-1">
                          {focusedRouteStep?.withinGeofence != null && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                                focusedRouteStep.withinGeofence
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {focusedRouteStep.withinGeofence
                                ? "Within 2.0 km"
                                : "Outside 2.0 km"}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              updateInspectorStep((prev) =>
                                prev === "all" ? 0 : "all",
                              )
                            }
                            className="rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 hover:bg-indigo-100"
                          >
                            {activeStepIndex === "all" ? "1-by-1 View" : "Show All"}
                          </button>
                        </div>
                      </div>

                      {focusedRouteStep ? (
                        <>
                          <p className="mt-1 font-semibold text-slate-900">
                            {focusedRouteStep.fromLabel} →{" "}
                            {focusedRouteStep.toLabel}
                          </p>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-indigo-900">
                            <span>
                              {focusedRouteStep.distanceKm != null ? (
                                <>
                                  Road:{" "}
                                  <strong>
                                    {focusedRouteStep.distanceKm.toFixed(2)} km
                                  </strong>{" "}
                                  · {focusedRouteStep.etaMinutes} min
                                </>
                              ) : (
                                "Following route plan leg"
                              )}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={Number(activeStepIndex) <= 0}
                                onClick={() =>
                                  updateInspectorStep((prev) =>
                                    typeof prev === "number"
                                      ? Math.max(0, prev - 1)
                                      : 0,
                                  )
                                }
                                className="rounded border border-indigo-200 bg-white px-2 py-0.5 font-semibold text-indigo-800 disabled:opacity-40"
                              >
                                Prev
                              </button>
                              <button
                                type="button"
                                disabled={
                                  Number(activeStepIndex) >=
                                  routeLegSteps.length - 1
                                }
                                onClick={() =>
                                  updateInspectorStep((prev) =>
                                    typeof prev === "number"
                                      ? Math.min(
                                          routeLegSteps.length - 1,
                                          prev + 1,
                                        )
                                      : 0,
                                  )
                                }
                                className="rounded bg-indigo-600 px-2 py-0.5 font-semibold text-white disabled:opacity-40"
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        </>
                      ) : (
                        <p className="mt-1 text-[10px] text-slate-600">
                          Full route visible ({routeLegSteps.length} sequential legs).
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold text-slate-800">
                      Optimization Inspector
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {form.manuallyAdjusted ? (
                        <>
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Manually Adjusted
                          </span>
                          <button
                            type="button"
                            disabled={optimizing || optimizingAll}
                            onClick={() => void handleOptimizeActiveTrip()}
                            className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            Recalculate with OR-Tools
                          </button>
                        </>
                      ) : form.optimization.isOrToolsOptimized &&
                        !form.optimization.fallback ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Google OR-Tools
                          {form.optimization.solverMetadata?.status
                            ? ` · ${String(form.optimization.solverMetadata.status)}`
                            : ""}
                          {form.optimization.solverMetadata?.solveTimeMs != null
                            ? ` · ${Math.round(Number(form.optimization.solverMetadata.solveTimeMs))}ms`
                            : ""}
                        </span>
                      ) : form.optimization.fallback ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Fallback Heuristic (Not OR-Tools)
                        </span>
                      ) : (
                        <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {form.optimization.engine || "OSRM Direct"}
                        </span>
                      )}
                    </div>
                  </div>

                  {form.optimization.baselineDistanceKm != null && (
                    <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50 p-2 text-center">
                      <div>
                        <p className="text-[9px] font-semibold uppercase text-slate-400">
                          Baseline
                        </p>
                        <p className="font-bold text-slate-700">
                          {formatKm(form.optimization.baselineDistanceKm)}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {formatDuration(form.optimization.baselineEtaMinutes)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-semibold uppercase text-slate-400">
                          Optimized
                        </p>
                        <p className="font-bold text-emerald-700">
                          {formatKm(form.optimization.distanceKm)}
                        </p>
                        <p className="text-[10px] text-emerald-600">
                          {formatDuration(form.optimization.durationMinutes)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-semibold uppercase text-slate-400">
                          Saved
                        </p>
                        <p className="font-bold text-blue-700">
                          {Number(form.optimization.distanceSavedKm || 0) > 0.01
                            ? `-${Number(form.optimization.distanceSavedKm).toFixed(1)} km`
                            : "Already optimal"}
                        </p>
                        <p className="text-[10px] text-blue-600">
                          {Number(form.optimization.etaImprovementMin || 0) > 0
                            ? `-${Math.round(Number(form.optimization.etaImprovementMin))} min`
                            : "0 min"}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-100 bg-slate-50/70 px-2 py-1.5 text-[10px] text-slate-600">
                    <div>
                      {estimatedFuelLiters != null ? (
                        <>
                          Fuel:{" "}
                          <strong className="text-slate-800">
                            ~{estimatedFuelLiters.toFixed(1)} L
                          </strong>
                          {form.optimization.fuelEfficiencyKmPerL != null ||
                          activeVehicleSpec.avgEfficiencyKmPerL != null ? (
                            <span className="text-slate-500">
                              {" "}
                              @{" "}
                              {Number(
                                form.optimization.fuelEfficiencyKmPerL ??
                                  activeVehicleSpec.avgEfficiencyKmPerL,
                              ).toFixed(1)}{" "}
                              km/L
                            </span>
                          ) : null}
                          {Number(form.optimization.fuelSavedLiters || 0) > 0.01 && (
                            <strong className="ml-1 text-emerald-700">
                              (saved {Number(form.optimization.fuelSavedLiters).toFixed(2)} L ·{" "}
                              {Number(form.optimization.fuelSavingsPct || 0).toFixed(1)}%)
                            </strong>
                          )}
                        </>
                      ) : (
                        <span>No fuel efficiency data</span>
                      )}
                    </div>
                    <span className="font-semibold text-slate-700">
                      {form.optimization.fleetUtilizationPct != null
                        ? `${form.optimization.fleetUtilizationPct}% cap`
                        : `${form.optimization.vehiclesUsed || 1} veh`}
                    </span>
                  </div>

                  {form.optimization.fallback &&
                    form.optimization.fallbackReason && (
                      <p className="mt-1.5 text-[10px] leading-snug text-amber-700">
                        Fallback reason:{" "}
                        {String(form.optimization.fallbackReason)}
                      </p>
                    )}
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
                          : form.optimization?.engine ||
                            activeVehicleSpec.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-slate-900">
                      {form.name || `${activeTrip.label} · ${form.routeType}`}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {form.stops.length === 0
                        ? "Direct route"
                        : `${form.stops.length} stop${form.stops.length === 1 ? "" : "s"}`}{" "}
                      · ETA {estimatedArrival}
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
            aria-label={
              sidebarOpen
                ? "Collapse directions panel"
                : "Expand directions panel"
            }
            className="z-30 my-auto flex h-12 w-5 shrink-0 items-center justify-center rounded-r-lg border border-l-0 border-slate-300 bg-white text-slate-600 shadow hover:bg-slate-50"
          >
            {sidebarOpen ? (
              <ChevronLeft size={14} />
            ) : (
              <ChevronRight size={14} />
            )}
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
                    onClick={() => {
                      setShowDeliveryRequestsDrawer(false);
                      setShowParcelsDrawer((v) => !v);
                    }}
                    aria-expanded={showParcelsDrawer}
                    aria-label={`Parcel selection: ${form.parcelIds.length} selected, ${parcelLoadError ? "list unavailable" : `${allParcels.length} records loaded`}`}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-md hover:bg-slate-50"
                  >
                    <Package size={13} className="text-blue-600" />
                    <span>
                      {form.parcelIds.length} selected ·{" "}
                      {loading
                        ? "Loading"
                        : parcelLoadError
                          ? "unavailable"
                          : `${allParcels.length} records`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowParcelsDrawer(false);
                    setShowDeliveryRequestsDrawer((v) => !v);
                  }}
                  aria-expanded={showDeliveryRequestsDrawer}
                  className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-md ${
                    form.linkedTransportRequestIds.length > 0
                      ? "border-rose-300 bg-rose-50 text-rose-800"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Building2 size={13} className="text-rose-600" />
                  <span>
                    Delivery Requests ({approvedDeliveryRequests.length} ready)
                    {form.linkedTransportRequestIds.length > 0
                      ? ` · ${form.linkedTransportRequestIds.length} linked`
                      : ""}
                  </span>
                </button>

                {trips.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setMapScope((prev) =>
                        prev === "active" ? "all" : "active",
                      )
                    }
                    className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md hover:bg-slate-50"
                  >
                    <Layers size={13} className="text-slate-600" />
                    {mapScope === "all"
                      ? `All ${trips.length} trips`
                      : activeTrip.label}
                  </button>
                )}
              </div>

              <div className="pointer-events-auto hidden items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1 text-[11px] text-slate-600 shadow-sm md:flex">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-indigo-600" /> Driver GPS
                </span>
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

                {isMotorcycleSelected &&
                  motorcycleBarangaySummary &&
                  motorcycleBarangaySummary.clusters.length > 0 && (
                    <div className="mb-2.5 rounded-lg border border-pink-200 bg-pink-50/60 p-2 text-[10px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-pink-900">
                          Barangay Clusters (Max {motorcycleConfig.maxAreasPerDriverPerDay}/rider/day)
                        </span>
                        <span className="text-pink-700">
                          {motorcycleConfig.maxBatchWeightKg} kg/batch
                        </span>
                      </div>
                      <div className="mt-1.5 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                        {motorcycleBarangaySummary.clusters.slice(0, 12).map((cluster) => {
                          const batchesNeeded = Math.max(
                            1,
                            Math.ceil(cluster.totalWeightKg / motorcycleConfig.maxBatchWeightKg),
                          );
                          return (
                            <button
                              key={cluster.areaKey}
                              type="button"
                              onClick={() => applyMotorcycleBarangayCluster(cluster.areaKey)}
                              className="rounded-md border border-pink-200 bg-white px-2 py-1 text-left font-semibold text-slate-700 hover:border-pink-400 hover:bg-pink-50"
                            >
                              {cluster.barangay} · {cluster.parcelCount}p · {cluster.totalWeightKg.toFixed(1)}kg
                              {batchesNeeded > 1 ? ` (${batchesNeeded} batches)` : ""}
                            </button>
                          );
                        })}
                      </div>
                      {motorcycleBarangaySummary.oversizedCount > 0 && (
                        <p className="mt-1 text-[9px] font-semibold text-amber-800">
                          {motorcycleBarangaySummary.oversizedCount} heavy/oversized parcel(s) excluded from motorcycle clusters.
                        </p>
                      )}
                    </div>
                  )}

                {filteredParcels.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No matching parcels found.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredParcels.slice(0, 30).map((parcel) => {
                      const checked = form.parcelIds.includes(
                        String(parcel.id),
                      );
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
                              coordinates: form.polyline.map(({ lat, lng }) => [
                                lng,
                                lat,
                              ]),
                            },
                          },
                        });
                      const tracking =
                        parcel.tracking_number ||
                        parcel.trackingNumber ||
                        parcel.id;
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
                                const rawPickupPt = parcelLocation(
                                  parcel,
                                  "pickup",
                                );
                                const pickupPt: RoutePoint =
                                  rawPickupPt && validPoint(rawPickupPt)
                                    ? rawPickupPt
                                    : {
                                        ...HUB_POINT,
                                        locationId: `parcel:${parcel.id}:pickup`,
                                        kind: "pickup",
                                      };
                                const deliveryPt = parcelLocation(
                                  parcel,
                                  "delivery",
                                );
                                if (!deliveryPt || !validPoint(deliveryPt)) {
                                  setFormError(
                                    `Parcel ${String(
                                      tracking,
                                    )} needs a valid delivery location before it can be routed.`,
                                  );
                                  return;
                                }
                                const rawWeightKg = Number(parcel.weight_kg);
                                const weightKg =
                                  Number.isFinite(rawWeightKg) &&
                                  rawWeightKg > 0
                                    ? Number(rawWeightKg.toFixed(2))
                                    : 0;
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
                                  destination: validPoint(prev.destination)
                                    ? prev.destination
                                    : { ...HUB_POINT },
                                  parcelIds: [
                                    ...prev.parcelIds,
                                    String(parcel.id),
                                  ],
                                  stops: [...prev.stops, ...addedStops],
                                }));
                              } else {
                                const removedId = String(parcel.id);
                                setForm((prev) => ({
                                  ...prev,
                                  parcelIds: prev.parcelIds.filter(
                                    (id) => id !== removedId,
                                  ),
                                  stops: prev.stops.flatMap((s) => {
                                    if (!s.parcelEvents?.length) return [s];
                                    const remainingEvents = s.parcelEvents.filter(
                                      (ev) => ev.parcelId !== removedId,
                                    );
                                    if (remainingEvents.length === 0) return [];
                                    if (
                                      remainingEvents.length ===
                                      s.parcelEvents.length
                                    ) {
                                      return [s];
                                    }
                                    const remainingWeight = Number(
                                      remainingEvents
                                        .reduce(
                                          (sum, ev) =>
                                            sum + Number(ev.weightKg ?? 0),
                                          0,
                                        )
                                        .toFixed(2),
                                    );
                                    return [
                                      {
                                        ...s,
                                        weightKg: remainingWeight,
                                        parcelReference:
                                          remainingEvents.length === 1
                                            ? remainingEvents[0].trackingNumber
                                            : `${remainingEvents.length} hub parcels`,
                                        instructions:
                                          remainingEvents.length === 1
                                            ? `Collect ${remainingEvents[0].trackingNumber}`
                                            : `Load ${remainingEvents.length} parcels at Hub`,
                                        parcelEvents: remainingEvents,
                                      },
                                    ];
                                  }),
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
                              <StatusBadge
                                status={String(parcel.status || "booked")}
                              />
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

            {/* Floating Approved Delivery Requests Drawer (from Supply Operations) */}
            {showDeliveryRequestsDrawer && (
              <div className="absolute top-14 left-3 z-20 flex max-h-[70vh] w-[min(92vw,420px)] flex-col overflow-hidden rounded-xl border border-rose-200 bg-white shadow-2xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Approved Delivery Requests (Supply Operations)
                    </h3>
                    <p className="text-[10px] text-slate-500">
                      Select one or more department requests to consolidate into {activeTrip.label}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDeliveryRequestsDrawer(false)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="border-b border-slate-100 px-3.5 py-2">
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                    <Search size={13} className="text-slate-400" />
                    <input
                      value={deliveryRequestQuery}
                      onChange={(e) => setDeliveryRequestQuery(e.target.value)}
                      placeholder="Filter by reference, department, item…"
                      className="w-full bg-transparent text-xs text-slate-800 outline-none"
                    />
                  </div>
                </div>

                <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-3.5 py-1">
                  {filteredDeliveryRequests.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      <p className="font-semibold text-slate-700">No approved requests available</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Approve incoming department requests in Supply Operations first.
                      </p>
                      <a
                        href="/vrds/supply-operations"
                        className="mt-3 inline-flex items-center gap-1 font-semibold text-rose-700 hover:underline"
                      >
                        Go to Supply Operations <ArrowRight size={12} />
                      </a>
                    </div>
                  ) : (
                    filteredDeliveryRequests.map((req) => {
                      const checked = selectedDeliveryRequestIds.includes(req.id);
                      const qtyTotal = req.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
                      return (
                        <label
                          key={req.id}
                          className={`flex cursor-pointer items-start gap-2.5 py-2.5 text-xs transition hover:bg-rose-50/40 ${
                            checked ? "bg-rose-50/60" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedDeliveryRequestIds((prev) =>
                                prev.includes(req.id)
                                  ? prev.filter((id) => id !== req.id)
                                  : [...prev, req.id],
                              )
                            }
                            className="mt-0.5 rounded border-slate-300 text-rose-700 focus:ring-rose-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-mono text-[11px] font-bold text-rose-700">
                                {req.request_reference}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {req.request_priority}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-semibold text-slate-900">
                              {req.requesting_department} → {req.destination_branch}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {req.items.length} item(s) · {qtyTotal} qty
                              {req.estimated_total_weight_kg > 0 ? ` · ${req.estimated_total_weight_kg} kg` : ""}
                              {" · "}
                              {req.items.map((i) => i.item_name).slice(0, 2).join(", ")}
                            </p>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDeliveryRequestIds([]);
                      setForm((prev) => ({ ...prev, linkedTransportRequestIds: [] }));
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={selectedDeliveryRequestIds.length === 0}
                    onClick={() => {
                      const chosen = approvedDeliveryRequests.filter((r) =>
                        selectedDeliveryRequestIds.includes(r.id),
                      );
                      if (chosen.length) {
                        applyDeliveryRequestsToForm(chosen);
                        setNotice(
                          `Loaded ${chosen.length} approved delivery request(s) into ${activeTrip.label}.`,
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:bg-slate-300"
                  >
                    Apply to {activeTrip.label} ({selectedDeliveryRequestIds.length})
                  </button>
                </div>
              </div>
            )}

            <LeafletMap
              key={mapResetKey}
              className="ftm-route-map relative z-0 h-full w-full"
              markers={mapMarkers}
              paths={
                mapScope === "active" && !focusedRouteStep && activePolyline.length > 1
                  ? [activePolyline]
                  : []
              }
              coloredPaths={mapRoutePaths}
              onlyColoredPaths={Boolean(mapScope === "active" && focusedRouteStep)}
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
                  .flatMap((trip) =>
                    trip.form.stops.map((stop) => ({ trip, stop })),
                  )
                  .find(
                    ({ trip, stop }) =>
                      marker.id === `${trip.tripId}::${stop.id}`,
                  );
                if (!selection) return;
                setActiveTripId(selection.trip.tripId);
                setSidebarOpen(true);
                setTrips((current) =>
                  current.map((item) =>
                    item.tripId === selection.trip.tripId
                      ? { ...item, selectedStopId: selection.stop.id }
                      : item,
                  ),
                );
              }}
              onMapClick={(latlng: LatLng) => {
                if (!placingTarget) return;
                const inside = isWithinMetroManila(latlng.lat, latlng.lng);
                if (!inside) {
                  setFormError(
                    `Pinned point (${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(
                      4,
                    )}) is outside Metro Manila.`,
                  );
                  setPlacingTarget(null);
                  return;
                }
                const locationId = `pin:${Date.now()}-${Math.random().toString(36).slice(2)}`;
                const pendingLabel = "Resolving address";
                if (placingTarget === "driverLocation") {
                  setForm((prev) => ({
                    ...prev,
                    driverLocation: {
                      lat: latlng.lat,
                      lng: latlng.lng,
                      label: pendingLabel,
                    },
                  }));
                } else if (placingTarget === "origin") {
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
                        : s,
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
              {showMapLayers && (
                <div
                  role="menu"
                  aria-label="Map layers"
                  className="absolute bottom-full left-0 mb-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                >
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                    <span>Street map</span>
                    <Check size={14} className="text-emerald-600" />
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRefreshTilesKey((key) => key + 1);
                      setShowMapLayers(false);
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw size={13} /> Reload map tiles
                  </button>
                </div>
              )}
            </div>
          </main>
        </div>
      ) : (
        /* Saved Plans & History */
        <section className="ftm-saved-plans flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
          <div className="mx-auto w-full max-w-[1480px]">
            <header className="ftm-saved-header">
              <div className="flex min-w-0 items-start gap-3">
                <span className="ftm-saved-heading-icon">
                  <RouteIcon size={19} />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#a0144d]">
                    Route library
                  </p>
                  <h2 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    Saved Route Plans
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Review route details, load a plan into a trip, or remove an
                    outdated plan.
                  </p>
                </div>
              </div>
              <div className="ftm-saved-count">
                <strong>{filteredPlans.length}</strong>
                <span>
                  {filteredPlans.length === 1 ? "plan" : "plans"} shown
                </span>
                <span className="ftm-saved-count-total">of {plans.length}</span>
              </div>
            </header>

            <div
              className="ftm-saved-toolbar"
              role="search"
              aria-label="Filter saved route plans"
            >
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
                <select
                  value={purposeFilter}
                  onChange={(e) =>
                    setPurposeFilter(e.target.value as "all" | TransportPurpose)
                  }
                >
                  <option value="all">All purposes</option>
                  <option value="business_parcel">Business Parcel</option>
                  <option value="company_supply">Company Supply</option>
                </select>
              </label>
              <label className="ftm-saved-filter">
                <span>Status</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  {PLAN_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ftm-saved-filter">
                <span>Route type</span>
                <select
                  value={routeTypeFilter}
                  onChange={(e) => setRouteTypeFilter(e.target.value)}
                >
                  <option value="all">All route types</option>
                  {ROUTE_TYPES.map((rt) => (
                    <option key={rt.value} value={rt.value}>
                      {rt.value}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {filteredPlans.length === 0 ? (
              <div className="ftm-saved-empty">
                <span className="ftm-saved-empty-icon">
                  <RouteIcon size={20} />
                </span>
                <h3>
                  {plans.length
                    ? "No matching route plans"
                    : "No saved routes yet"}
                </h3>
                <p>
                  {plans.length
                    ? "Try changing your search or filters."
                    : "Create and save a route to keep it available here."}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab("workspace")}
                  className="ftm-saved-primary"
                >
                  Open route planner
                </button>
              </div>
            ) : (
              <div className="ftm-saved-list" aria-label="Saved route plans">
                {filteredPlans.map((plan) => {
                  const details = planDetails(plan);
                  const purpose = inferPurposeFromPlan(plan);
                  const originLabel = String(
                    details.origin?.name ||
                      details.origin?.address ||
                      "Origin not set",
                  );
                  const destLabel = String(
                    details.destination?.name ||
                      details.destination?.address ||
                      "Destination not set",
                  );
                  const stopCount = Array.isArray(details.stops)
                    ? details.stops.length
                    : 0;
                  const planTitle = String(
                    plan.name || plan.route_name || `Route ${plan.id}`,
                  );
                  const vehicleType = String(
                    details.vehicle_type ||
                      plan.vehicle_type ||
                      "Vehicle type not set",
                  );
                  const routeType = String(
                    details.route_type || plan.route_type || "Custom route",
                  );
                  return (
                    <article
                      key={String(plan.id)}
                      className="ftm-saved-route-card"
                    >
                      <div className="ftm-saved-route-content">
                        <div className="ftm-saved-route-title-row">
                          <h3 title={planTitle}>{planTitle}</h3>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <PurposeBadge purpose={purpose} />
                            <StatusBadge status={mapRouteStatusToUi(plan)} />
                          </div>
                        </div>
                        <div className="ftm-saved-route-path">
                          <div className="ftm-saved-endpoint">
                            <span className="ftm-saved-origin-dot" />
                            <span>
                              <small>Origin</small>
                              <strong title={originLabel}>{originLabel}</strong>
                            </span>
                          </div>
                          <span
                            className="ftm-saved-path-connector"
                            aria-hidden="true"
                          />
                          <div className="ftm-saved-endpoint">
                            <span className="ftm-saved-destination-dot" />
                            <span>
                              <small>Destination</small>
                              <strong title={destLabel}>{destLabel}</strong>
                            </span>
                          </div>
                        </div>
                        <div className="ftm-saved-route-meta">
                          <span>
                            <strong>{stopCount}</strong> intermediate{" "}
                            {stopCount === 1 ? "stop" : "stops"}
                          </span>
                          <span>{routeType}</span>
                          <span>{vehicleType}</span>
                          <span>{formatDate(plan.scheduled_at)}</span>
                        </div>
                      </div>
                      <div className="ftm-saved-route-actions">
                        <button
                          type="button"
                          onClick={() => setInspectPlan(plan)}
                          className="ftm-saved-secondary"
                        >
                          <Eye size={14} /> Details
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLoadPlanIntoTrip(plan)}
                          className="ftm-saved-primary"
                          aria-label={`Load ${planTitle} into ${activeTrip.label}`}
                        >
                          <span>Load into {activeTrip.label}</span>
                          <ChevronRight size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(plan)}
                          aria-label={`Delete plan ${planTitle}`}
                          title="Delete route plan"
                          className="ftm-saved-delete"
                        >
                          <Trash2 size={15} />
                        </button>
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
          title={String(
            inspectPlan.name || inspectPlan.route_name || "Route Plan Details",
          )}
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
                <strong>Intermediate Stops:</strong>{" "}
                {planDetails(inspectPlan).stops?.length ?? 0}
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
        <Modal
          title="Delete Saved Route Plan?"
          onClose={() => setDeleteTarget(null)}
        >
          <div className="space-y-4 text-xs text-slate-700">
            <p>
              Are you sure you want to delete{" "}
              <strong>
                {String(
                  deleteTarget.name ||
                    deleteTarget.route_name ||
                    deleteTarget.id,
                )}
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
