"use client";

import React, { startTransition, useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bike,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Eye,
  LayoutGrid,
  List,
  MapPin,
  Package,
  QrCode,
  RefreshCw,
  Route,
  Search,
  Send,
  Sparkles,
  Truck,
  UserCheck,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import { SkeletonTable } from "../../../components/global/PageSkeleton";
import { fetchJson, getParcels, getTrips, updateParcelStatus } from "../../../lib/api";
import {
  DELIVERY_REQUEST_TYPE_LABELS,
  transportStatusBadgeClass,
  transportStatusLabel,
  type IncomingTransportRequest,
} from "../../../lib/incomingTransportTypes";
import { getParcelGroupKey } from "../../../lib/parcelGrouping";
import { refreshStoreFromBackend, useParcelStore } from "../../../lib/parcelStore";
import {
  HUB_ADDRESS,
  isOperationalTrip,
  Parcel,
  PARCEL_STATUS_LABEL,
} from "../../../lib/parcelTypes";
import {
  ALL_SERVICE_AREA_SENTINEL,
  inferCityFromCoordinates,
  PERSISTED_SERVICE_AREA_KEY,
  SERVICE_AREA_CITIES,
} from "../../../lib/serviceAreas";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";
import { useNow } from "../../../lib/useNow";
import {
  IncomingRequestDetailModal,
  type AssignableDriver,
  type AssignableRoutePlan,
  type AssignableVehicle,
} from "../incoming-requests/IncomingRequestDetailModal";
import VehicleAreaRulesPanel from "../../../components/vrds/VehicleAreaRulesPanel";
import ParcelReassignModal, { type ReassignDriverOption } from "../../../components/vrds/ParcelReassignModal";
import type { DriverDesignatedZone } from "../../../lib/autoParcelAssignment";
import { getCurrentRole } from "../../../lib/roleAccess";
import { determineWorkflowForCargo, WORKFLOW_SHORT_LABELS } from "../../../lib/transportationWorkflows";

const STATUS_FILTERS = [
  "All",
  "PICKED_UP",
  "BOOKED",
  "IN_TRANSIT",
  "DELAYED",
  "DELIVERED",
  "RETURNED",
  "CANCELLED",
] as const;

const SORT_OPTIONS = ["Newest", "Weight", "Destination"] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number];
type SortOption = (typeof SORT_OPTIONS)[number];
type ServiceAreaCity = (typeof SERVICE_AREA_CITIES)[number];
type WorkspaceTab = "shipments" | "requests" | "area_rules" | "bulk_trips";

type TripRecord = {
  id?: string | number | null;
  trip_id?: string | number | null;
  status?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
  startedAt?: string | null;
  started_at?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  bookingId?: string | number | null;
  booking_id?: string | number | null;
  routePlanId?: string | number | null;
  route_plan_id?: string | number | null;
  driverId?: string | number | null;
  driver_id?: string | number | null;
  driver?: string | number | null;
  driverName?: string | null;
  driver_name?: string | null;
  vehiclePlate?: string | null;
  vehicle_plate?: string | null;
  plate?: string | null;
  vehicle_id?: string | number | null;
  vehicleId?: string | number | null;
  courier?: string | null;
  courier_name?: string | null;
  courierName?: string | null;
  parcelCount?: number | string | null;
  parcel_count?: number | string | null;
};

type TransportationRequestsApiResponse = {
  requests?: IncomingTransportRequest[];
  canManage?: boolean;
  vehicles?: AssignableVehicle[];
  drivers?: AssignableDriver[];
  routePlans?: AssignableRoutePlan[];
};

type FreightLinkMeta = {
  id: string;
  freight_dispatch_id: string | null;
  freight_shipment_id: string;
  target_code: string | null;
  freight_external_reference: string | null;
  dispatch_sent_at: string | null;
  freight_reference: string | null;
  tracking_number: string;
  ftm_parcel_id: string;
  source_channel: string;
  freight_status: string;
  ftm_status: string;
  package_count: number;
  weight_kg: number;
  dimensions: string | null;
  delivery_priority: string;
  special_instructions: string | null;
  requested_delivery_date: string | null;
  ack_status: string;
  ack_at: string | null;
  ack_error: string | null;
  last_outbound_status: string | null;
  last_outbound_synced_at: string | null;
  last_outbound_error: string | null;
  outbound_retry_count: number;
  received_at: string;
  updated_at: string;
};

type FreightSyncLogView = {
  id: string;
  freight_shipment_id: string;
  ftm_parcel_id: string | null;
  direction: "inbound" | "outbound";
  event_key: string;
  event_type: string;
  target_status: string | null;
  endpoint_used: string | null;
  status: string;
  attempts: number;
  http_status: number | null;
  error_message: string | null;
  occurred_at: string;
  created_at: string;
};

type FreightSnapshotResponse = {
  configured?: boolean;
  primaryChannel?: "freight_http_api" | "freight_supabase" | "unconfigured";
  apiConfigured?: boolean;
  supabaseConfigured?: boolean;
  apiBaseUrl?: string | null;
  primaryEndpoint?: string | null;
  migrationPending?: boolean;
  webhookConfigured?: boolean;
  health?: {
    status: "healthy" | "degraded" | "unconfigured";
    channel: "shared_supabase" | "freight_http_api" | "unconfigured";
    checkedAt: string;
    latencyMs: number | null;
    pendingDispatches: number | null;
    error: string | null;
  } | null;
  verifiedCapabilities?: string[];
  documentedLimitations?: string[];
  summary?: {
    totalShipments: number;
    acknowledged: number;
    ackFailed: number;
    outboundSynced: number;
    pendingRetry: number;
  };
  shipments?: FreightLinkMeta[];
  logs?: FreightSyncLogView[];
  syncResult?: {
    skipped?: boolean;
    transportUsed?: string;
    apiPoll?: {
      endpoint: string | null;
      ok: boolean;
      httpStatus: number | null;
      error: string | null;
    } | null;
    ingested?: number;
    reconciled?: number;
    duplicates?: number;
    failed?: number;
  } | null;
  autoAssignment?: {
    assignedParcelCount?: number;
    assignedBatches?: Array<unknown>;
    solverEnginesUsed?: string[];
    unassigned?: Array<unknown>;
  } | null;
};

type ParcelAssignmentMeta = {
  parcelId: string;
  trackingNumber: string;
  assignmentStatus: "auto_assigned" | "assigned" | "unassigned";
  autoAssigned: boolean;
  solverEngine: string | null;
  driverId: string | null;
  driverName: string | null;
  vehicleId: string | null;
  vehiclePlate: string | null;
  vehicleType: string | null;
  vehicleCategory: string | null;
  designatedZones: DriverDesignatedZone[];
  bookingId: string | null;
  routePlanId: string | null;
  tripId: string | null;
  distanceSavedKm: number | null;
  fuelSavedLiters: number | null;
  unassignedReasonCode?: string | null;
  unassignedReason?: string | null;
  zoneOverrideReason?: string | null;
};

type AutoAssignmentSnapshot = {
  enabled: boolean;
  settings?: {
    maxDistanceKmFromZoneCentroid?: number;
    respectPriorityOrder?: boolean;
    autoSyncOnFreightImport?: boolean;
    dailyParcelTarget?: number;
    suggestedDailyParcelLimit?: number;
    maxVeryHighDailyParcels?: number;
    allowAutomaticReplenishment?: boolean;
  };
  driverProfiles: ReassignDriverOption[];
  parcelAssignments: Record<string, ParcelAssignmentMeta>;
  unassignedQueue: Array<{
    parcelId: string;
    trackingNumber: string;
    areaLabel: string;
    reasonCode: string;
    reason: string;
  }>;
  summary: {
    totalFreightParcels: number;
    autoAssignedCount: number;
    manualAssignedCount: number;
    unassignedQueueCount: number;
    configuredMotorcycleDrivers: number;
    availableMotorcycleDrivers: number;
  };
  lastRun?: {
    ranAt: string;
    triggeredBy: string;
    assignedBatchCount: number;
    assignedParcelCount: number;
    unassignedCount: number;
    solverEnginesUsed: string[];
  } | null;
};

const PRIORITY_BADGE: Record<string, string> = {
  Urgent: "border-rose-200 bg-rose-50 text-rose-700",
  High: "border-amber-200 bg-amber-50 text-amber-800",
  Normal: "border-sky-200 bg-sky-50 text-sky-700",
  Low: "border-slate-200 bg-slate-100 text-slate-600",
};

function isTripRecord(value: unknown): value is TripRecord {
  return typeof value === "object" && value !== null;
}

function normalizeCourier(value: unknown): "Airship Express" {
  void value;
  return "Airship Express";
}

function normalizeFreightParcelStatus(value: unknown): Parcel["status"] {
  const s = String(value || "picked_up").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (s === "delivered" || s === "completed") return "DELIVERED";
  if (s === "in_transit" || s === "out_for_delivery" || s === "delivering") return "IN_TRANSIT";
  if (s === "booked" || s === "assigned" || s === "scheduled" || s === "ready_for_dispatch") return "BOOKED";
  if (s === "delayed" || s === "exception" || s === "failed" || s === "delivery_failed") return "DELAYED";
  if (s === "returned" || s === "returning" || s === "rto") return "RETURNED";
  if (s === "cancelled" || s === "canceled") return "CANCELLED";
  return "PICKED_UP";
}

function normalizeFreightParcelRow(p: Record<string, unknown>): Parcel {
  const rawNotes = typeof p.notes === "string" ? p.notes : "";
  const priorityFromNotes = rawNotes.match(/\[Priority:\s*([^\]]+)\]/i)?.[1]?.trim();
  const scheduleFromNotes = rawNotes.match(/\[Schedule:\s*([^\]]+)\]/i)?.[1]?.trim();
  const parcelCountVal = Number(p.parcel_count ?? p.parcelCount ?? p.package_count ?? p.quantity ?? 1);
  const strOrUndef = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() || undefined : undefined);
  const numOrNull = (v: unknown) => {
    if (v === "" || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    id: String(p.id),
    trackingNumber: String(p.tracking_number || p.trackingNumber || p.id),
    senderName: String(p.customer_name || p.sender_name || p.senderName || "Customer"),
    senderPhone: String(p.customer_phone || p.customerPhone || p.sender_phone || p.senderPhone || ""),
    recipientName: String(p.recipient_name || p.recipientName || p.customer_name || "Customer"),
    recipientPhone: String(p.recipient_phone || p.recipientPhone || ""),
    pickupAddress: strOrUndef(p.pickup_address ?? p.pickupAddress ?? p.pickup_location ?? p.pickupLocation),
    pickupLat: numOrNull(p.pickup_lat ?? p.pickupLat ?? p.pickup_latitude ?? p.pickupLatitude),
    pickupLng: numOrNull(p.pickup_lng ?? p.pickupLng ?? p.pickup_longitude ?? p.pickupLongitude),
    destinationAddress: String(
      p.dropoff_location || p.dropoffLocation || p.destination || p.delivery_address || p.deliveryAddress || p.address || p.pickup_location || p.pickupLocation || ""
    ),
    bulk_qr_code: strOrUndef(p.bulk_qr_code ?? p.qr_code ?? p.bulk_qr ?? p.bulkQrCode ?? p.qrCode),
    bulkQrCode: strOrUndef(p.bulk_qr_code ?? p.qr_code ?? p.bulk_qr ?? p.bulkQrCode ?? p.qrCode),
    bulk_parcel_count: Number(p.bulk_parcel_count ?? p.bulkParcelCount ?? 0) || null,
    parcel_count: Number(p.parcel_count ?? p.parcelCount ?? 0) || null,
    package_count: Number(p.package_count ?? p.packageCount ?? 0) || null,
    quantity: Number(p.quantity ?? 0) || null,
    parcelCount: Number.isFinite(parcelCountVal) && parcelCountVal > 0 ? Math.trunc(parcelCountVal) : 1,
    priority: strOrUndef(p.priority) || priorityFromNotes || "Normal",
    requestedDeliveryDate: strOrUndef(p.requested_delivery_date ?? p.requestedDeliveryDate ?? p.delivery_schedule) || scheduleFromNotes || null,
    destLat: Number(p.dest_lat ?? p.destLat ?? p.dropoff_latitude ?? p.dropoffLatitude ?? p.latitude ?? p.lat ?? 0),
    destLng: Number(p.dest_lng ?? p.destLng ?? p.dropoff_longitude ?? p.dropoffLongitude ?? p.longitude ?? p.lng ?? 0),
    parcelType: (strOrUndef(p.parcel_type ?? p.parcelType) || "E-commerce Package") as Parcel["parcelType"],
    courier: "Airship Express",
    weightKg: Number(p.weight_kg ?? p.weightKg ?? p.weight ?? 0),
    notes: strOrUndef(p.notes),
    status: normalizeFreightParcelStatus(p.status || p.parcel_status),
    receivedAt: String(p.created_at || p.received_at || p.receivedAt || new Date().toISOString()),
    bookingId: strOrUndef(p.booking_id || p.bookingId),
    routePlanId: strOrUndef(p.route_plan_id || p.routePlanId),
    tripId: strOrUndef(p.trip_id || p.tripId),
  };
}

function formatRelative(iso: string, now: number) {
  if (!iso || !now) return "—";
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "—";
  const diffMs = Math.max(0, now - ts);
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function formatTripDateTime(trip: TripRecord) {
  const value = trip.createdAt || trip.created_at || trip.startedAt || trip.started_at || trip.updatedAt || trip.updated_at;
  if (!value) return "Schedule unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Schedule unavailable" : date.toLocaleString("en-PH");
}

function isVisibleTrip(trip: TripRecord) {
  return isOperationalTrip({
    id: trip.id == null ? null : String(trip.id),
    trip_id: trip.trip_id == null ? null : String(trip.trip_id),
    status: trip.status,
  });
}

function persistBulkServiceArea(value: string | null) {
  if (typeof window === "undefined") return;
  const nextValue = value && value !== "All Service Cities" ? value : ALL_SERVICE_AREA_SENTINEL;
  window.sessionStorage.setItem(PERSISTED_SERVICE_AREA_KEY, nextValue);
}

function normalizeLocationText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function getBulkParcelCount(parcel: Parcel) {
  const record = parcel as Parcel & Record<string, unknown>;
  const storedCount = Number(
    record.parcelCount ?? record.bulk_parcel_count ?? record.parcel_count ?? record.package_count ?? record.quantity ?? 0
  );
  return Number.isFinite(storedCount) && storedCount > 0 ? storedCount : 1;
}

function isParcelRouteEligible(parcel: Parcel) {
  if (parcel.routePlanId || parcel.bookingId || parcel.tripId) return false;
  return !["DELIVERED", "RETURNED", "CANCELLED", "IN_TRANSIT", "BOOKED"].includes(parcel.status);
}

function parcelStatusBadgeClass(status: Parcel["status"]) {
  switch (status) {
    case "DELIVERED":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "IN_TRANSIT":
      return "border-indigo-200 bg-indigo-50 text-indigo-700";
    case "BOOKED":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "DELAYED":
    case "CANCELLED":
      return "border-rose-200 bg-rose-50 text-rose-700";
    case "RETURNED":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "PICKED_UP":
    default:
      return "border-amber-200 bg-amber-50 text-amber-800";
  }
}

function getLocationParts(address: string, lat?: number | null, lng?: number | null) {
  const raw = (address || "").trim().replace(/\s+/g, " ");
  const normalized = normalizeLocationText(raw);
  const segments = raw ? raw.split(",").map((segment) => segment.trim()).filter(Boolean) : [];

  let city: ServiceAreaCity | undefined = inferCityFromCoordinates(lat, lng);

  if (!city) {
    const directCityMatch = SERVICE_AREA_CITIES.find((cityName) =>
      normalized.includes(normalizeLocationText(cityName))
    );
    if (directCityMatch) {
      city = directCityMatch;
    } else {
      const citySegment = segments.find((segment) =>
        SERVICE_AREA_CITIES.some((cityName) => normalizeLocationText(segment).includes(normalizeLocationText(cityName)))
      );
      if (citySegment) {
        city = SERVICE_AREA_CITIES.find((cityName) =>
          normalizeLocationText(citySegment).includes(normalizeLocationText(cityName))
        );
      }
      if (!city && normalized.includes("metro manila")) city = "Manila";
    }
  }

  if (!city && raw) {
    const lastSegment = segments[segments.length - 1];
    if (lastSegment && !/^(street|st|road|rd|ave|avenue|blvd|boulevard|drive|dr|lane|ln|highway|hwy)$/i.test(lastSegment)) {
      city =
        SERVICE_AREA_CITIES.find((serviceCity) =>
          normalizeLocationText(lastSegment).includes(normalizeLocationText(serviceCity))
        ) ?? "Manila";
    }
  }

  return { city: city ?? "Manila" };
}

function Metric({
  label,
  value,
  icon,
  tone,
  onClick,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  tone: "rose" | "amber" | "emerald" | "slate" | "sky";
  onClick?: () => void;
}) {
  const tones = {
    rose: "bg-rose-50 text-rose-700",
    amber: "bg-amber-50 text-amber-700",
    emerald: "bg-emerald-50 text-emerald-700",
    sky: "bg-sky-50 text-sky-700",
    slate: "bg-slate-100 text-slate-600",
  };
  const baseClass =
    "flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition";
  const body = (
    <>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-0.5 truncate text-xl font-bold tracking-tight text-slate-950 tabular-nums">{value}</p>
      </div>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={`${baseClass} w-full cursor-pointer hover:border-rose-300`}>
      {body}
    </button>
  ) : (
    <article className={baseClass}>{body}</article>
  );
}

export default function VrdsParcelsPage() {
  const now = useNow();
  const { parcels: storeParcels, bookings, drivers, ready: storeReady, error: parcelStoreError } = useParcelStore({ history: true, source: "freight" });
  const [freightParcels, setFreightParcels] = useState<Parcel[]>([]);
  const [freightParcelsLoaded, setFreightParcelsLoaded] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("shipments");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [activeParcel, setActiveParcel] = useState<Parcel | null>(null);
  const [activeTripParcels, setActiveTripParcels] = useState<{ trip: TripRecord; parcels: Parcel[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useAutoDismissNotice(toast, setToast, null);

  const [searchText, setSearchText] = useState("");
  const [filterStatus, setFilterStatus] = useState<StatusFilter>("All");
  const [selectedLocation, setSelectedLocation] = useState<string>("");
  const [sortBy, setSortBy] = useState<SortOption>("Newest");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [historyScope, setHistoryScope] = useState<"active" | "archived" | "all">("active");
  const [expandedBulkQr, setExpandedBulkQr] = useState<string | null>(null);
  const [trips, setTrips] = useState<TripRecord[]>([]);

  // Parcel Delivery Requests from /ftm/request-portal
  const [portalRequests, setPortalRequests] = useState<IncomingTransportRequest[]>([]);
  const [portalLoading, setPortalLoading] = useState(true);
  const [portalError, setPortalError] = useState("");
  const [canManageRequests, setCanManageRequests] = useState(false);
  const [assignableVehicles, setAssignableVehicles] = useState<AssignableVehicle[]>([]);
  const [assignableDrivers, setAssignableDrivers] = useState<AssignableDriver[]>([]);
  const [assignableRoutePlans, setAssignableRoutePlans] = useState<AssignableRoutePlan[]>([]);
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);
  const [activeRequestDetail, setActiveRequestDetail] = useState<IncomingTransportRequest | null>(null);
  const [reqSearch, setReqSearch] = useState("");
  const [reqStatusFilter, setReqStatusFilter] = useState("all");
  const [quickApprovingId, setQuickApprovingId] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  // Automatic Freight & Shipment Integration state
  const [freightSnapshot, setFreightSnapshot] = useState<FreightSnapshotResponse | null>(null);
  const [freightSyncing, setFreightSyncing] = useState(false);
  const [showFreightSyncModal, setShowFreightSyncModal] = useState(false);
  const [freightRetryingId, setFreightRetryingId] = useState<string | null>(null);

  // Automatic Parcel Assignment state
  const [userRole, setUserRole] = useState<string | null>(null);
  useEffect(() => {
    setUserRole(getCurrentRole());
  }, []);
  const canAutoAssign = userRole === "admin" || userRole === "dispatcher" || userRole === "fleet_manager";
  const [autoAssignSnapshot, setAutoAssignSnapshot] = useState<AutoAssignmentSnapshot | null>(null);
  const [autoAssignBusy, setAutoAssignBusy] = useState(false);
  const [assignmentFilter, setAssignmentFilter] = useState<"all" | "auto_assigned" | "assigned" | "unassigned">("all");
  const [reassignTargetParcel, setReassignTargetParcel] = useState<Parcel | null>(null);

  const freightLinksByParcelId = useMemo(() => {
    const map = new Map<string, FreightLinkMeta>();
    for (const item of freightSnapshot?.shipments || []) {
      if (item?.ftm_parcel_id) map.set(String(item.ftm_parcel_id), item);
    }
    return map;
  }, [freightSnapshot]);

  const isFreightParcel = useCallback(
    (parcel: Parcel) => String(parcel.id).startsWith("FRT-") || freightLinksByParcelId.has(String(parcel.id)),
    [freightLinksByParcelId]
  );

  const parcels = useMemo<Parcel[]>(() => {
    const storeById = new Map<string, Parcel>();
    for (const p of storeParcels) {
      if (isFreightParcel(p)) storeById.set(String(p.id), p);
    }
    const merged = new Map<string, Parcel>();
    for (const p of storeById.values()) merged.set(String(p.id), p);
    for (const p of freightParcels) {
      if (!isFreightParcel(p)) continue;
      const fromStore = storeById.get(String(p.id));
      merged.set(
        String(p.id),
        fromStore
          ? {
              ...p,
              bookingId: p.bookingId || fromStore.bookingId,
              routePlanId: p.routePlanId || fromStore.routePlanId,
              tripId: p.tripId || fromStore.tripId,
              status: p.status !== "PICKED_UP" ? p.status : fromStore.status,
            }
          : p
      );
    }
    return Array.from(merged.values());
  }, [freightParcels, isFreightParcel, storeParcels]);

  const ready = storeReady || freightParcelsLoaded;

  const refreshFreightParcels = useCallback(async () => {
    try {
      const rows = await getParcels({ history: true, source: "freight" });
      if (Array.isArray(rows)) {
        setFreightParcels(rows.map((row) => normalizeFreightParcelRow(row as Record<string, unknown>)));
        setFreightParcelsLoaded(true);
      }
    } catch {
      // Keep last known Freight parcels on transient error
    }
  }, []);

  const refreshAutoAssignment = useCallback(async () => {
    try {
      const snap = (await fetchJson("/api/vrds/auto-parcel-assignment", {
        cache: "no-store",
      })) as AutoAssignmentSnapshot;
      setAutoAssignSnapshot(snap);
    } catch {
      // Keep last known snapshot on transient error
    }
  }, []);

  const loadOperationalData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setPortalLoading(true);
    try {
      const [lightTrips, fullTrips, reqRes, freightRes, parcelRowsRes, autoAssignRes] = await Promise.allSettled([
        getTrips({ light: true }),
        getTrips(),
        fetchJson("/api/transportation-requests?includeResources=true", { cache: "no-store" }) as Promise<TransportationRequestsApiResponse>,
        fetchJson("/api/freight-integration/sync?autoSync=true", { cache: "no-store" }) as Promise<FreightSnapshotResponse>,
        getParcels({ history: true, source: "freight" }),
        fetchJson("/api/vrds/auto-parcel-assignment", { cache: "no-store" }) as Promise<AutoAssignmentSnapshot>,
      ]);

      const mergedTrips = new Map<string, TripRecord>();
      const tripRows: unknown[] = [
        ...(lightTrips.status === "fulfilled" && Array.isArray(lightTrips.value) ? lightTrips.value : []),
        ...(fullTrips.status === "fulfilled" && Array.isArray(fullTrips.value) ? fullTrips.value : []),
      ];
      for (const row of tripRows) {
        if (!isTripRecord(row)) continue;
        const id = String(row.id ?? row.trip_id ?? "");
        if (id) mergedTrips.set(id, { ...mergedTrips.get(id), ...row });
      }
      if (tripRows.length > 0) setTrips(Array.from(mergedTrips.values()));

      if (reqRes.status === "fulfilled") {
        const allReqs = Array.isArray(reqRes.value.requests) ? reqRes.value.requests : [];
        const parcelReqs = allReqs.filter((r) => r.request_type === "business_parcel");
        setPortalRequests(parcelReqs);
        setCanManageRequests(Boolean(reqRes.value.canManage));
        setAssignableVehicles(Array.isArray(reqRes.value.vehicles) ? reqRes.value.vehicles : []);
        setAssignableDrivers(Array.isArray(reqRes.value.drivers) ? reqRes.value.drivers : []);
        setAssignableRoutePlans(Array.isArray(reqRes.value.routePlans) ? reqRes.value.routePlans : []);
        setPortalError("");
      } else {
        setPortalError(reqRes.reason instanceof Error ? reqRes.reason.message : "Unable to load parcel delivery requests.");
      }

      if (parcelRowsRes.status === "fulfilled" && Array.isArray(parcelRowsRes.value)) {
        setFreightParcels(parcelRowsRes.value.map((row) => normalizeFreightParcelRow(row as Record<string, unknown>)));
        setFreightParcelsLoaded(true);
      }

      if (freightRes.status === "fulfilled") {
        setFreightSnapshot(freightRes.value);
        if ((freightRes.value.syncResult?.ingested || 0) > 0 || (freightRes.value.syncResult?.reconciled || 0) > 0) {
          void refreshFreightParcels();
          void refreshStoreFromBackend({ history: true, source: "freight" });
          void refreshAutoAssignment();
        }
      }
      if (autoAssignRes.status === "fulfilled") {
        setAutoAssignSnapshot(autoAssignRes.value);
      }
    } finally {
      setPortalLoading(false);
      setRefreshing(false);
    }
  }, [refreshAutoAssignment, refreshFreightParcels]);

  const handleToggleAutoAssign = useCallback(async () => {
    if (!canAutoAssign || autoAssignBusy) return;
    const nextEnabled = !(autoAssignSnapshot?.enabled);
    setAutoAssignBusy(true);
    try {
      const res = (await fetchJson("/api/vrds/auto-parcel-assignment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      })) as { snapshot?: AutoAssignmentSnapshot };
      if (res.snapshot) setAutoAssignSnapshot(res.snapshot);
      setToast(
        nextEnabled
          ? "Automatic Parcel Assignment enabled. Incoming Freight parcels will auto-assign to matching motorcycle riders."
          : "Automatic Parcel Assignment paused. New parcels remain in the Unassigned Queue."
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to update auto-assignment setting.");
    } finally {
      setAutoAssignBusy(false);
    }
  }, [autoAssignBusy, autoAssignSnapshot?.enabled, canAutoAssign]);

  const handleRunAutoAssignNow = useCallback(async () => {
    if (!canAutoAssign || autoAssignBusy) return;
    setAutoAssignBusy(true);
    try {
      const res = (await fetchJson("/api/vrds/auto-parcel-assignment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_auto_assign" }),
      })) as {
        assignedParcelCount?: number;
        assignedBatches?: Array<unknown>;
        unassigned?: Array<unknown>;
        solverEnginesUsed?: string[];
        errors?: string[];
        snapshot?: AutoAssignmentSnapshot;
      };
      if (res.snapshot) setAutoAssignSnapshot(res.snapshot);
      await Promise.all([
        refreshFreightParcels(),
        refreshStoreFromBackend({ history: true, source: "freight" }),
        loadOperationalData(true),
      ]);
      const count = res.assignedParcelCount || 0;
      const batches = res.assignedBatches?.length || 0;
      const remaining = res.unassigned?.length || 0;
      const engines = res.solverEnginesUsed?.length ? ` (${res.solverEnginesUsed.join(", ")})` : "";
      const errNote = res.errors?.length ? ` · ${res.errors.length} warning(s)` : "";
      setToast(
        count > 0
          ? `Auto-assigned ${count} parcel(s) across ${batches} rider batch(es)${engines}. ${remaining} left in Unassigned Queue${errNote}.`
          : `No new parcels auto-assigned. ${remaining} parcel(s) remain in Unassigned Queue for dispatcher review${errNote}.`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to run automatic parcel assignment.");
    } finally {
      setAutoAssignBusy(false);
    }
  }, [autoAssignBusy, canAutoAssign, loadOperationalData, refreshFreightParcels]);

  const triggerFreightSync = useCallback(async (retryFailed = false) => {
    setFreightSyncing(true);
    try {
      const res = (await fetchJson("/api/freight-integration/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retryFailed }),
      })) as FreightSnapshotResponse;
      setFreightSnapshot(res);
      await Promise.all([
        refreshFreightParcels(),
        refreshStoreFromBackend({ history: true, source: "freight" }),
        refreshAutoAssignment(),
      ]);
      const ingested = res.syncResult?.ingested || 0;
      const duplicates = res.syncResult?.duplicates || 0;
      const autoCount = res.autoAssignment?.assignedParcelCount || 0;
      setToast(
        ingested > 0
          ? `Received ${ingested} eligible shipment(s) from Freight & Shipment${autoCount > 0 ? ` · Auto-assigned ${autoCount} parcel(s)` : ""}.`
          : `Freight sync complete (${duplicates} already synced, 0 duplicates added).`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to synchronize Freight shipments.");
    } finally {
      setFreightSyncing(false);
    }
  }, [refreshAutoAssignment, refreshFreightParcels]);

  const retryFreightLogs = useCallback(async (logId?: string) => {
    setFreightRetryingId(logId || "all");
    try {
      const res = (await fetchJson("/api/freight-integration/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(logId ? { log_id: logId } : {}),
      })) as FreightSnapshotResponse & {
        retryResult?: { retried: number; succeeded: number; failed: number };
      };
      setFreightSnapshot(res);
      const succeeded = res.retryResult?.succeeded || 0;
      const failed = res.retryResult?.failed || 0;
      setToast(
        res.retryResult?.retried
          ? `Freight sync retry finished: ${succeeded} succeeded, ${failed} pending.`
          : "No pending Freight sync failures to retry.",
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Unable to retry Freight sync.");
    } finally {
      setFreightRetryingId(null);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadOperationalData(), 0);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadOperationalData(true);
        void refreshFreightParcels();
      }
    }, 10000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(intervalId);
    };
  }, [loadOperationalData, refreshFreightParcels]);

  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab === "requests" || tab === "area_rules" || tab === "bulk_trips" || tab === "shipments") {
      setActiveTab(tab);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    persistBulkServiceArea(selectedLocation || null);
    if (!selectedLocation) {
      const saved = window.sessionStorage.getItem(PERSISTED_SERVICE_AREA_KEY);
      if (saved && saved !== ALL_SERVICE_AREA_SENTINEL && SERVICE_AREA_CITIES.includes(saved as ServiceAreaCity)) {
        startTransition(() => setSelectedLocation(saved));
      }
    }
  }, [selectedLocation]);

  const activeTripIds = useMemo(
    () =>
      new Set(
        trips
          .filter((trip) => isVisibleTrip(trip))
          .map((trip) => String(trip.id ?? trip.trip_id ?? ""))
          .filter(Boolean)
      ),
    [trips]
  );

  const activeTripBookingIds = useMemo(
    () =>
      new Set(
        trips
          .filter((trip) => isVisibleTrip(trip))
          .map((trip) => String(trip.booking_id ?? trip.bookingId ?? ""))
          .filter(Boolean)
      ),
    [trips]
  );

  const activeBookingIds = useMemo(
    () =>
      new Set(
        bookings
          .filter((booking) => !/completed|cancelled|canceled|delivered|failed|closed|returned/i.test(String(booking.status ?? "")))
          .map((booking) => String(booking.id ?? ""))
          .filter(Boolean)
      ),
    [bookings]
  );

  const isParcelOnActiveTrip = useCallback(
    (parcel: Parcel) =>
      Boolean(
        (parcel.tripId && activeTripIds.has(String(parcel.tripId))) ||
          (parcel.bookingId &&
            (activeTripBookingIds.has(String(parcel.bookingId)) || activeBookingIds.has(String(parcel.bookingId))))
      ),
    [activeBookingIds, activeTripBookingIds, activeTripIds]
  );

  const activeParcels = useMemo<Parcel[]>(() => {
    return parcels.filter((parcel) => !["DELIVERED", "CANCELLED", "RETURNED"].includes(parcel.status));
  }, [parcels]);

  const archivedParcels = useMemo<Parcel[]>(
    () => parcels.filter((parcel) => ["DELIVERED", "CANCELLED", "RETURNED"].includes(parcel.status)),
    [parcels]
  );

  const readyToPlanParcels = useMemo(() => activeParcels.filter(isParcelRouteEligible), [activeParcels]);
  const plannedOrBookedParcels = useMemo(
    () => activeParcels.filter((p) => p.status === "BOOKED" || (Boolean(p.routePlanId) && p.status !== "IN_TRANSIT")),
    [activeParcels]
  );
  const inTransitOrDelayedParcels = useMemo(
    () => activeParcels.filter((p) => p.status === "IN_TRANSIT" || p.status === "DELAYED"),
    [activeParcels]
  );
  const completedOrCancelledParcels = useMemo(
    () => parcels.filter((p) => ["DELIVERED", "CANCELLED", "RETURNED"].includes(p.status)),
    [parcels]
  );

  const filteredParcels = useMemo<Parcel[]>(() => {
    const sourceParcels =
      historyScope === "all" ? parcels : historyScope === "archived" ? archivedParcels : activeParcels;
    const query = searchText.toLowerCase().trim();
    return sourceParcels
      .filter((p) => {
        if (!query) return true;
        return [
          p.trackingNumber,
          p.senderName,
          p.senderPhone,
          p.recipientName,
          p.recipientPhone,
          p.pickupAddress,
          p.destinationAddress,
          p.parcelType,
          p.priority,
          p.routePlanId,
          p.tripId,
        ].some((value) => String(value || "").toLowerCase().includes(query));
      })
      .filter((p) => (filterStatus === "All" ? true : p.status === filterStatus))
      .filter((p) => {
        if (!selectedLocation) return true;
        const location = getLocationParts(p.destinationAddress ?? "", p.destLat, p.destLng);
        return location.city === selectedLocation;
      })
      .filter((p) => {
        if (assignmentFilter === "all") return true;
        const meta = autoAssignSnapshot?.parcelAssignments?.[p.id];
        if (assignmentFilter === "auto_assigned") return meta?.assignmentStatus === "auto_assigned";
        if (assignmentFilter === "assigned") return meta?.assignmentStatus === "assigned" || meta?.assignmentStatus === "auto_assigned";
        if (assignmentFilter === "unassigned") return !meta || meta.assignmentStatus === "unassigned";
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "Weight") return b.weightKg - a.weightKg;
        if (sortBy === "Destination") return a.destinationAddress.localeCompare(b.destinationAddress);
        return (new Date(b.receivedAt).getTime() || 0) - (new Date(a.receivedAt).getTime() || 0);
      });
  }, [activeParcels, archivedParcels, assignmentFilter, autoAssignSnapshot, filterStatus, historyScope, parcels, searchText, selectedLocation, sortBy]);

  const filteredEligibleParcels = useMemo(() => filteredParcels.filter(isParcelRouteEligible), [filteredParcels]);
  const selectedParcelsList = useMemo(() => parcels.filter((p) => selected.has(p.id) && isParcelRouteEligible(p)), [parcels, selected]);

  const selectedParcelSummary = useMemo(() => {
    const totalUnits = selectedParcelsList.reduce((sum, p) => sum + getBulkParcelCount(p), 0);
    const totalWeight = selectedParcelsList.reduce((sum, p) => sum + (Number(p.weightKg) || 0), 0);
    const cities = new Set(selectedParcelsList.map((p) => getLocationParts(p.destinationAddress, p.destLat, p.destLng).city));
    return { totalUnits, totalWeight, cityCount: cities.size };
  }, [selectedParcelsList]);

  const toggleParcel = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllEligible = () => {
    if (filteredEligibleParcels.length === 0) return;
    const allChecked = filteredEligibleParcels.every((p) => selected.has(p.id));
    if (allChecked) {
      setSelected((prev) => {
        const next = new Set(prev);
        filteredEligibleParcels.forEach((p) => next.delete(p.id));
        return next;
      });
    } else {
      setSelected((prev) => {
        const next = new Set(prev);
        filteredEligibleParcels.forEach((p) => next.add(p.id));
        return next;
      });
    }
  };

  const bulkGroups = useMemo(() => {
    const groups = new Map<string, { parcels: Parcel[]; courier: string; city: string }>();
    filteredParcels.forEach((parcel) => {
      const groupKey = getParcelGroupKey(parcel);
      const existing = groups.get(groupKey.key) || { parcels: [], courier: groupKey.courier, city: groupKey.city };
      existing.parcels.push(parcel);
      groups.set(groupKey.key, existing);
    });
    return Array.from(groups.entries()).map(([key, group]) => ({
      qrCode: `BULK-${key.replace(/::/g, "-")}-${group.parcels.map((parcel) => parcel.id).join("-")}`,
      parcels: group.parcels,
      eligibleParcelIds: group.parcels.filter(isParcelRouteEligible).map((p) => p.id),
      courier: group.courier,
      city: group.city,
      parcelCount: group.parcels.reduce((total, parcel) => total + getBulkParcelCount(parcel), 0),
    }));
  }, [filteredParcels]);

  const courierTrips = useMemo(() => {
    const uniqueTrips = new Map<string, TripRecord>();
    trips.filter(isVisibleTrip).forEach((trip) => {
      const tripId = String(trip.id ?? trip.trip_id ?? "");
      const bookingId = String(trip.bookingId ?? trip.booking_id ?? "");
      const routePlanId = String(trip.routePlanId ?? trip.route_plan_id ?? "");
      const identity = routePlanId || bookingId || tripId;
      const existing = uniqueTrips.get(identity);
      uniqueTrips.set(identity, existing ? { ...existing, ...trip } : trip);
    });

    return Array.from(uniqueTrips.values()).map((trip) => {
      const tripId = String(trip.id ?? trip.trip_id ?? "");
      const bookingId = String(trip.bookingId ?? trip.booking_id ?? "");
      const routePlanId = String(trip.routePlanId ?? trip.route_plan_id ?? "");
      const booking = bookings.find((item) => String(item.id) === bookingId);
      const bookingParcelIds = new Set(Array.isArray(booking?.parcelIds) ? booking.parcelIds.map(String) : []);
      const tripParcels = parcels.filter(
        (parcel) =>
          (bookingParcelIds.size > 0 && bookingParcelIds.has(String(parcel.id))) ||
          (bookingId && String(parcel.bookingId ?? "") === bookingId) ||
          (tripId && String(parcel.tripId ?? "") === tripId) ||
          (routePlanId && String(parcel.routePlanId ?? "") === routePlanId)
      );
      const parcelCount =
        bookingParcelIds.size || Number(trip.parcelCount ?? trip.parcel_count ?? booking?.parcelCount ?? 0) || tripParcels.length;
      return { trip, parcels: tripParcels, courier: normalizeCourier(trip.courier), parcelCount };
    });
  }, [bookings, parcels, trips]);

  // Filtered Portal Parcel Requests
  const filteredPortalRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return portalRequests.filter((req) => {
      if (reqStatusFilter !== "all" && req.status !== reqStatusFilter) return false;
      if (!q) return true;
      return [
        req.request_reference,
        req.requesting_department,
        req.requester_name,
        req.pickup_location_name,
        req.destination_branch,
        req.recipient_name,
        ...req.items.map((i) => i.item_name),
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [portalRequests, reqSearch, reqStatusFilter]);

  const quickApprovePortalRequest = async (req: IncomingTransportRequest) => {
    if (quickApprovingId || !canManageRequests) return;
    setQuickApprovingId(req.id);
    try {
      const res = (await fetchJson(`/api/transportation-requests/${encodeURIComponent(req.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "approve", remarks: "Approved in Parcel Operations for route planning" }),
      })) as { request?: IncomingTransportRequest };
      if (res.request) {
        setPortalRequests((prev) => prev.map((row) => (row.id === req.id ? res.request! : row)));
      }
      setToast(`Approved ${req.request_reference}. Ready for Route Planning.`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "Unable to approve parcel delivery request.");
    } finally {
      setQuickApprovingId("");
    }
  };

  const pendingPortalRequestCount = portalRequests.filter((r) =>
    ["pending_review", "clarification_requested"].includes(r.status)
  ).length;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <GlobalNavbar />

      {toast && (
        <div role="status" className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900 shadow-xl">
          <Check className="h-4 w-4 text-emerald-600" />
          <span>{toast}</span>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-5 flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-end">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-rose-700">
              <Package className="h-4 w-4" />
              <span>VRDS Parcel Transportation Hub</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">Parcel Operations</h1>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
              Parcel Operations fetches parcels exclusively from the Freight &amp; Shipment project. Review synced Freight shipments, group eligible parcels into multi-stop routes, and dispatch through active trips.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <a href="/ftm/request-portal" className="rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200 hover:text-rose-700">
                1. Parcel Requests
              </a>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <span className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                2. Parcel Operations
              </span>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <a href="/vrds/route-planning?purpose=business_parcel" className="rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200 hover:text-rose-700">
                3. Route Planning
              </a>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <a href="/vrds/missions?tab=assignment" className="rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200 hover:text-rose-700">
                4. Driver &amp; Vehicle Assignment
              </a>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <a href="/vrds/missions" className="rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200 hover:text-rose-700">
                5. Active Trips
              </a>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <a href="/vrds/history" className="rounded-md bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200 hover:text-rose-700">
                6. Completed / Cancelled
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a href="/ftm/request-portal" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700">
              <Send className="h-4 w-4" /> Delivery Portal
            </a>
            <a href="/vrds/route-planning?purpose=business_parcel" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700">
              <Route className="h-4 w-4" /> Route Planning
            </a>
            <a href="/vrds/missions?tab=assignment" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700">
              <Truck className="h-4 w-4" /> Dispatch &amp; Assignment
            </a>
            <a href="/vrds/branches" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-300 hover:text-rose-700">
              <Building2 className="h-4 w-4" /> Branches
            </a>
            <a href="/driver/performance" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100">
              Driver Performance
            </a>
            <button
              type="button"
              onClick={() => {
                void loadOperationalData(true);
                void refreshFreightParcels();
              }}
              disabled={refreshing}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => void triggerFreightSync(false)}
              disabled={freightSyncing}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${freightSyncing ? "animate-spin" : ""}`} />
              {freightSyncing ? "Syncing Freight…" : "Sync Freight"}
            </button>
          </div>
        </header>

        {parcelStoreError && (
          <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{parcelStoreError}</span>
            <button type="button" onClick={() => void refreshFreightParcels()} className="ml-auto shrink-0 font-semibold underline">
              Retry
            </button>
          </div>
        )}

        <section aria-label="Parcel operations summary" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-6">
          <Metric label="Active shipments" value={!ready ? "—" : activeParcels.length} icon={<Package className="h-5 w-5" />} tone="slate" />
          <Metric
            label="Ready to route"
            value={!ready ? "—" : readyToPlanParcels.length}
            icon={<Route className="h-5 w-5" />}
            tone="rose"
            onClick={() => {
              setActiveTab("shipments");
              setHistoryScope("active");
              setFilterStatus("PICKED_UP");
            }}
          />
          <Metric
            label="Planned / Assigned"
            value={!ready ? "—" : plannedOrBookedParcels.length}
            icon={<ClipboardList className="h-5 w-5" />}
            tone="sky"
            onClick={() => {
              setActiveTab("shipments");
              setHistoryScope("active");
              setFilterStatus("BOOKED");
            }}
          />
          <Metric
            label="In transit / Delayed"
            value={!ready ? "—" : inTransitOrDelayedParcels.length}
            icon={<Truck className="h-5 w-5" />}
            tone="amber"
            onClick={() => {
              setActiveTab("shipments");
              setHistoryScope("active");
              setFilterStatus("IN_TRANSIT");
            }}
          />
          <Metric
            label="Completed / Closed"
            value={!ready ? "—" : completedOrCancelledParcels.length}
            icon={<CheckCircle2 className="h-5 w-5" />}
            tone="emerald"
            onClick={() => {
              setActiveTab("shipments");
              setHistoryScope("archived");
              setFilterStatus("All");
            }}
          />
          <Metric
            label="Portal requests"
            value={portalLoading ? "—" : portalRequests.length}
            icon={<Building2 className="h-5 w-5" />}
            tone={pendingPortalRequestCount > 0 ? "amber" : "slate"}
            onClick={() => setActiveTab("requests")}
          />
        </section>

        <nav aria-label="Parcel Operations views" className="mb-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("shipments")}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === "shipments"
                ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-200 hover:text-rose-700"
            }`}
          >
            <Package className="h-4 w-4" />
            Parcel Shipments
            <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${activeTab === "shipments" ? "bg-rose-800 text-white" : "bg-slate-100 text-slate-600"}`}>
              {!ready ? "…" : filteredParcels.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === "requests"
                ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-200 hover:text-rose-700"
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            Parcel Delivery Requests
            <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${activeTab === "requests" ? "bg-rose-800 text-white" : pendingPortalRequestCount > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
              {portalLoading ? "…" : portalRequests.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("area_rules")}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === "area_rules"
                ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-200 hover:text-rose-700"
            }`}
          >
            <MapPin className="h-4 w-4" />
            Vehicle &amp; Barangay Rules
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("bulk_trips")}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === "bulk_trips"
                ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-rose-200 hover:text-rose-700"
            }`}
          >
            <QrCode className="h-4 w-4" />
            Bulk QR &amp; Active Trips
            <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${activeTab === "bulk_trips" ? "bg-rose-800 text-white" : "bg-slate-100 text-slate-600"}`}>
              {bulkGroups.length}
            </span>
          </button>
        </nav>

        {activeTab === "shipments" && (
          <>
            {freightSnapshot && (
              <section
                aria-label="Freight and Shipment automatic integration"
                className="mb-4 flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs sm:flex-row sm:items-center"
              >
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                      freightSnapshot.health?.status === "healthy"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : freightSnapshot.health?.status === "degraded"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : freightSnapshot.configured
                            ? "border-sky-200 bg-sky-50 text-sky-700"
                            : "border-slate-200 bg-slate-100 text-slate-600"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        freightSnapshot.health?.status === "healthy"
                          ? "bg-emerald-500"
                          : freightSnapshot.health?.status === "degraded"
                            ? "bg-amber-500"
                            : freightSnapshot.configured
                              ? "bg-sky-500"
                              : "bg-slate-400"
                      }`}
                    />
                    {freightSnapshot.primaryChannel === "freight_supabase"
                      ? `Freight Supabase: ${
                          freightSnapshot.health?.status === "healthy"
                            ? `Healthy${freightSnapshot.health.latencyMs != null ? ` (${freightSnapshot.health.latencyMs}ms)` : ""}`
                            : freightSnapshot.health?.status === "degraded"
                              ? "Degraded"
                              : "Connected"
                        }`
                      : freightSnapshot.primaryChannel === "freight_http_api"
                        ? `Freight HTTP API: ${freightSnapshot.health?.status || "Connected"}`
                        : "Freight Integration: Not Configured"}
                  </span>
                  {typeof freightSnapshot.health?.pendingDispatches === "number" &&
                    freightSnapshot.health.pendingDispatches > 0 && (
                      <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                        {freightSnapshot.health.pendingDispatches} queued in Freight
                      </span>
                    )}
                  <span className="font-semibold text-slate-800">
                    {freightSnapshot.summary?.totalShipments || 0} Freight shipment(s) received
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-600">
                    {freightSnapshot.summary?.outboundSynced || 0} outbound status sync(s)
                  </span>
                  {(freightSnapshot.summary?.pendingRetry || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                      <CircleAlert className="h-3 w-3" />
                      {freightSnapshot.summary?.pendingRetry} pending retry
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={freightSyncing}
                    onClick={() => void triggerFreightSync(false)}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${freightSyncing ? "animate-spin" : ""}`} />
                    {freightSyncing ? "Syncing Freight…" : "Sync Freight"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFreightSyncModal(true)}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Sync Logs
                    {(freightSnapshot.logs?.length || 0) > 0 && (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        {freightSnapshot.logs?.length}
                      </span>
                    )}
                  </button>
                </div>
              </section>
            )}

            <section
              aria-label="Automatic Parcel Assignment controls"
              className="mb-5 flex flex-col gap-3 rounded-xl border border-rose-200 bg-gradient-to-r from-rose-50/80 via-white to-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-950">
                    <Sparkles className="h-4 w-4 text-rose-700" />
                    Automatic Parcel Assignment
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${
                      autoAssignSnapshot?.enabled
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : "bg-slate-100 text-slate-600 ring-slate-200"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        autoAssignSnapshot?.enabled ? "bg-emerald-500" : "bg-slate-400"
                      }`}
                    />
                    {autoAssignSnapshot?.enabled ? "Auto-Assign ON" : "Auto-Assign OFF"}
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                    <Bike className="mr-1 inline h-3 w-3 text-rose-600" />
                    {autoAssignSnapshot?.summary.configuredMotorcycleDrivers ?? 0} rider zone(s) ·{" "}
                    {autoAssignSnapshot?.summary.availableMotorcycleDrivers ?? 0} available
                  </span>
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800 ring-1 ring-rose-200">
                    Target: {autoAssignSnapshot?.settings?.dailyParcelTarget ?? 80}/day · Limit: {autoAssignSnapshot?.settings?.suggestedDailyParcelLimit ?? 100}
                    {autoAssignSnapshot?.settings?.allowAutomaticReplenishment !== false ? " · Auto-replenish ON" : ""}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span>
                    <strong className="text-emerald-700">{autoAssignSnapshot?.summary.autoAssignedCount ?? 0}</strong> auto-assigned
                  </span>
                  <span>·</span>
                  <span>
                    <strong className="text-sky-700">{autoAssignSnapshot?.summary.manualAssignedCount ?? 0}</strong> assigned
                  </span>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setAssignmentFilter("unassigned")}
                    className="font-semibold text-amber-800 hover:underline"
                  >
                    <strong>{autoAssignSnapshot?.summary.unassignedQueueCount ?? 0}</strong> in Unassigned Queue
                  </button>
                  {autoAssignSnapshot?.lastRun && (
                    <>
                      <span>·</span>
                      <span className="text-slate-500">
                        Last run: {autoAssignSnapshot.lastRun.assignedParcelCount} assigned
                        {autoAssignSnapshot.lastRun.solverEnginesUsed?.length
                          ? ` (${autoAssignSnapshot.lastRun.solverEnginesUsed.join(", ")})`
                          : ""}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canAutoAssign && (
                  <>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(autoAssignSnapshot?.enabled)}
                      disabled={autoAssignBusy}
                      onClick={() => void handleToggleAutoAssign()}
                      className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-bold transition disabled:opacity-50 ${
                        autoAssignSnapshot?.enabled
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`relative inline-flex h-4 w-7 items-center rounded-full transition ${
                          autoAssignSnapshot?.enabled ? "bg-emerald-600" : "bg-slate-300"
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
                            autoAssignSnapshot?.enabled ? "translate-x-3.5" : "translate-x-0.5"
                          }`}
                        />
                      </span>
                      {autoAssignSnapshot?.enabled ? "ON" : "OFF"}
                    </button>
                    <button
                      type="button"
                      disabled={autoAssignBusy}
                      onClick={() => void handleRunAutoAssignNow()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-800 disabled:opacity-50"
                    >
                      <Sparkles className={`h-3.5 w-3.5 ${autoAssignBusy ? "animate-pulse" : ""}`} />
                      {autoAssignBusy ? "Running OR-Tools…" : "Run Auto-Assign Now"}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab("area_rules")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Bike className="h-3.5 w-3.5" />
                  Configure Rider Zones
                </button>
              </div>
            </section>

            {selectedParcelsList.length > 0 && (
              <section aria-label="Selected parcels for route planning" className="mb-5 flex flex-col justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/90 p-4 shadow-sm sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-rose-950">
                    {selectedParcelsList.length} parcel shipment{selectedParcelsList.length === 1 ? "" : "s"} selected for Route Planning
                  </p>
                  <p className="mt-0.5 text-xs text-rose-800">
                    {selectedParcelSummary.totalUnits} package(s) · {selectedParcelSummary.totalWeight.toFixed(1)} kg total · {selectedParcelSummary.cityCount} destination cit{selectedParcelSummary.cityCount === 1 ? "y" : "ies"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="inline-flex min-h-9 items-center rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Clear selection
                  </button>
                  <a
                    href={`/vrds/route-planning?parcels=${encodeURIComponent(selectedParcelsList.map((p) => p.id).join(","))}&purpose=business_parcel`}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-rose-800"
                  >
                    <Route className="h-4 w-4" />
                    Plan Route for Selected ({selectedParcelsList.length})
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </section>
            )}

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-base font-bold text-slate-950">Parcel Shipments Queue</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Select one or more un-routed parcels to organize stops and optimize delivery routes in Route Planning.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
                      {(["active", "archived", "all"] as const).map((scope) => (
                        <button
                          key={scope}
                          type="button"
                          onClick={() => {
                            setHistoryScope(scope);
                            setFilterStatus("All");
                          }}
                          className={`rounded-md px-2.5 py-1 transition ${
                            historyScope === scope ? "bg-slate-900 text-white" : "text-slate-600 hover:text-rose-700"
                          }`}
                        >
                          {scope === "active" ? "Active" : scope === "archived" ? "Archived" : "All"}
                        </button>
                      ))}
                    </div>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                      <button
                        type="button"
                        onClick={() => setViewMode("table")}
                        aria-label="Table view"
                        className={`rounded-md p-1.5 ${viewMode === "table" ? "bg-white text-rose-700 shadow-xs" : "text-slate-500"}`}
                      >
                        <List className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("grid")}
                        aria-label="Grid cards view"
                        className={`rounded-md p-1.5 ${viewMode === "grid" ? "bg-white text-rose-700 shadow-xs" : "text-slate-500"}`}
                      >
                        <LayoutGrid className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="relative sm:col-span-2 lg:col-span-2">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Search tracking #, sender, recipient, phone, address…"
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                    />
                  </label>
                  <select
                    aria-label="Filter by status"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value as StatusFilter)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                  >
                    {STATUS_FILTERS.map((st) => (
                      <option key={st} value={st}>
                        {st === "All" ? "All statuses" : PARCEL_STATUS_LABEL[st]}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by coverage city"
                    value={selectedLocation}
                    onChange={(e) => setSelectedLocation(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                  >
                    <option value="">All coverage cities</option>
                    {SERVICE_AREA_CITIES.map((city) => (
                      <option key={city} value={city}>{city}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Sort parcels"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>Sort: {opt}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                  <span className="mr-1 text-slate-400">Assignment:</span>
                  {(
                    [
                      { key: "all", label: "All" },
                      { key: "auto_assigned", label: `Auto-Assigned (${autoAssignSnapshot?.summary.autoAssignedCount ?? 0})` },
                      { key: "assigned", label: `Assigned (${(autoAssignSnapshot?.summary.autoAssignedCount ?? 0) + (autoAssignSnapshot?.summary.manualAssignedCount ?? 0)})` },
                      { key: "unassigned", label: `Unassigned Queue (${autoAssignSnapshot?.summary.unassignedQueueCount ?? 0})` },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setAssignmentFilter(pill.key)}
                      className={`rounded-full border px-2.5 py-1 transition ${
                        assignmentFilter === pill.key
                          ? pill.key === "unassigned"
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : "border-rose-300 bg-rose-50 text-rose-800"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {!ready ? (
                <div className="p-5">
                  <SkeletonTable rows={6} />
                </div>
              ) : filteredParcels.length === 0 ? (
                <div className="px-5 py-14 text-center">
                  <Package className="mx-auto h-10 w-10 text-slate-300" />
                  <h3 className="mt-3 text-base font-semibold text-slate-900">No Freight parcel shipments found</h3>
                  <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                    Parcel Operations displays only parcels synced from the Freight &amp; Shipment project. Try adjusting your filters or run a Freight sync.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchText("");
                        setFilterStatus("All");
                        setSelectedLocation("");
                        setHistoryScope("active");
                      }}
                      className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Reset Filters
                    </button>
                    <button
                      type="button"
                      onClick={() => void triggerFreightSync(false)}
                      disabled={freightSyncing}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${freightSyncing ? "animate-spin" : ""}`} />
                      {freightSyncing ? "Syncing…" : "Sync Freight Now"}
                    </button>
                  </div>
                </div>
              ) : viewMode === "table" ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="w-10 px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label="Select all eligible parcels"
                            disabled={filteredEligibleParcels.length === 0}
                            checked={filteredEligibleParcels.length > 0 && filteredEligibleParcels.every((p) => selected.has(p.id))}
                            onChange={toggleSelectAllEligible}
                            className="h-4 w-4 rounded border-slate-300 text-rose-700 focus:ring-rose-500 disabled:opacity-40"
                          />
                        </th>
                        <th className="px-4 py-3">Tracking &amp; Courier</th>
                        <th className="px-4 py-3">Pickup → Delivery Address</th>
                        <th className="px-4 py-3">Recipient &amp; Contact</th>
                        <th className="px-4 py-3">Package &amp; Count</th>
                        <th className="px-4 py-3">Priority &amp; Schedule</th>
                        <th className="px-4 py-3">Driver &amp; Motorcycle Zone</th>
                        <th className="px-4 py-3">Status &amp; Trip</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredParcels.map((parcel) => {
                        const eligible = isParcelRouteEligible(parcel);
                        const checked = selected.has(parcel.id);
                        const count = getBulkParcelCount(parcel);
                        const priorityLabel = parcel.priority || "Normal";
                        const assignMeta = autoAssignSnapshot?.parcelAssignments?.[parcel.id];
                        const isTerminal = ["DELIVERED", "CANCELLED", "RETURNED"].includes(parcel.status);
                        return (
                          <tr key={parcel.id} className={`align-top transition ${checked ? "bg-rose-50/40" : "hover:bg-slate-50/70"}`}>
                            <td className="px-3 py-3.5 text-center">
                              <input
                                type="checkbox"
                                aria-label={`Select ${parcel.trackingNumber} for route planning`}
                                disabled={!eligible}
                                checked={checked}
                                onChange={() => toggleParcel(parcel.id)}
                                className="h-4 w-4 rounded border-slate-300 text-rose-700 focus:ring-rose-500 disabled:opacity-35"
                              />
                            </td>
                            <td className="max-w-[220px] px-4 py-3.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setActiveParcel(parcel)}
                                  className="font-mono text-xs font-bold text-rose-700 hover:underline"
                                >
                                  {parcel.trackingNumber}
                                </button>
                                {(freightLinksByParcelId.has(parcel.id) || parcel.id.startsWith("FRT-")) && (
                                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                                    Freight
                                  </span>
                                )}
                                {(() => {
                                  const wf = determineWorkflowForCargo({ weightKg: parcel.weightKg });
                                  return (
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 ${
                                        wf === "motorcycle_last_mile"
                                          ? "bg-rose-50 text-rose-700 ring-rose-200"
                                          : "bg-indigo-50 text-indigo-700 ring-indigo-200"
                                      }`}
                                    >
                                      {WORKFLOW_SHORT_LABELS[wf]}
                                    </span>
                                  );
                                })()}
                              </div>
                              <p className="mt-0.5 text-[11px] font-semibold text-slate-800">{parcel.courier || "Airship Express"}</p>
                              <p className="truncate text-[11px] text-slate-500">
                                From: {parcel.senderName || "—"}
                                {parcel.senderPhone ? ` · ${parcel.senderPhone}` : ""}
                              </p>
                            </td>
                            <td className="max-w-[290px] px-4 py-3.5">
                              <p className="line-clamp-1 font-medium text-slate-700">
                                {parcel.pickupAddress || HUB_ADDRESS}
                              </p>
                              <p className="mt-0.5 flex items-start gap-1 text-slate-900">
                                <ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-rose-500" />
                                <span className="line-clamp-2 font-semibold">{parcel.destinationAddress || "—"}</span>
                              </p>
                            </td>
                            <td className="max-w-[200px] px-4 py-3.5">
                              <p className="truncate font-semibold text-slate-900">{parcel.recipientName || "—"}</p>
                              <p className="mt-0.5 text-[11px] text-slate-500">{parcel.recipientPhone || "No phone"}</p>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5">
                              <p className="font-semibold text-slate-900">
                                {count} pkg{count === 1 ? "" : "s"} · {parcel.weightKg ? `${parcel.weightKg} kg` : "—"}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">{parcel.parcelType}</p>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5">
                              <p className="font-medium text-slate-800">
                                {parcel.requestedDeliveryDate ? formatShortDate(parcel.requestedDeliveryDate) : formatRelative(parcel.receivedAt, now)}
                              </p>
                              <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${PRIORITY_BADGE[priorityLabel] || PRIORITY_BADGE.Normal}`}>
                                {priorityLabel}
                              </span>
                            </td>
                            <td className="max-w-[230px] px-4 py-3.5">
                              {assignMeta?.assignmentStatus === "auto_assigned" ? (
                                <div className="space-y-1">
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                    <Sparkles className="h-3 w-3" />
                                    Auto-Assigned{assignMeta.solverEngine === "or-tools" ? " · OR-Tools" : assignMeta.solverEngine === "heuristic-fallback" ? " · Fallback" : ""}
                                  </span>
                                  <p className="text-[11px] font-bold text-slate-900">
                                    {assignMeta.driverName || "Assigned Rider"}
                                  </p>
                                  {assignMeta.vehiclePlate && (
                                    <p className="flex items-center gap-1 font-mono text-[10px] text-slate-600">
                                      <Bike className="h-3 w-3 text-rose-600" />
                                      {assignMeta.vehiclePlate} ({assignMeta.vehicleType || "Motorcycle"})
                                    </p>
                                  )}
                                  {assignMeta.designatedZones?.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {assignMeta.designatedZones.map((z) => (
                                        <span key={z.areaKey} className="rounded bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 ring-1 ring-rose-100">
                                          {z.barangay}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : assignMeta?.assignmentStatus === "assigned" ? (
                                <div className="space-y-1">
                                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                                    <UserCheck className="h-3 w-3" />
                                    Assigned
                                  </span>
                                  <p className="text-[11px] font-bold text-slate-900">
                                    {assignMeta.driverName || "Assigned Driver"}
                                  </p>
                                  {assignMeta.vehiclePlate && (
                                    <p className="font-mono text-[10px] text-slate-600">
                                      {assignMeta.vehiclePlate} · {assignMeta.vehicleType || "Vehicle"}
                                    </p>
                                  )}
                                  {assignMeta.designatedZones?.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {assignMeta.designatedZones.map((z) => (
                                        <span key={z.areaKey} className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
                                          {z.barangay}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <span
                                    title={assignMeta?.unassignedReason || "Unassigned — awaiting dispatcher review or auto-assignment."}
                                    className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                                  >
                                    Unassigned Queue
                                  </span>
                                  {assignMeta?.unassignedReason && (
                                    <p className="line-clamp-2 text-[10px] leading-snug text-amber-900/80">
                                      {assignMeta.unassignedReason}
                                    </p>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3.5">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${parcelStatusBadgeClass(parcel.status)}`}>
                                {PARCEL_STATUS_LABEL[parcel.status] || parcel.status}
                              </span>
                              {parcel.routePlanId && <p className="mt-1 font-mono text-[10px] text-slate-500">Plan: {parcel.routePlanId}</p>}
                              {parcel.tripId && <p className="font-mono text-[10px] text-sky-700">Trip: {parcel.tripId}</p>}
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setActiveParcel(parcel)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
                                >
                                  <Eye className="h-3.5 w-3.5" /> Details
                                </button>
                                {canAutoAssign && !isTerminal && parcel.status !== "IN_TRANSIT" && (
                                  <button
                                    type="button"
                                    onClick={() => setReassignTargetParcel(parcel)}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    <UserCheck className="h-3.5 w-3.5" />
                                    {assignMeta?.driverId ? "Reassign" : "Assign Rider"}
                                  </button>
                                )}
                                {eligible && (
                                  <a
                                    href={`/vrds/route-planning?parcels=${encodeURIComponent(parcel.id)}&purpose=business_parcel`}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-2.5 font-semibold text-white hover:bg-rose-800"
                                  >
                                    <Route className="h-3.5 w-3.5" /> Plan Route
                                  </a>
                                )}
                                {parcel.routePlanId && !parcel.tripId && (
                                  <a
                                    href={`/vrds/missions?tab=assignment&routePlanId=${encodeURIComponent(parcel.routePlanId)}`}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    <Truck className="h-3.5 w-3.5" /> Assign
                                  </a>
                                )}
                                {parcel.tripId && (
                                  <a
                                    href={`/vrds/missions?trip=${encodeURIComponent(parcel.tripId)}`}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 font-semibold text-sky-700 hover:bg-sky-100"
                                  >
                                    Track Trip
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {filteredParcels.map((parcel) => (
                    <ParcelCard
                      key={parcel.id}
                      parcel={parcel}
                      now={now}
                      eligible={isParcelRouteEligible(parcel)}
                      isSelected={selected.has(parcel.id)}
                      isFreightOrigin={freightLinksByParcelId.has(parcel.id) || parcel.id.startsWith("FRT-")}
                      assignmentMeta={autoAssignSnapshot?.parcelAssignments?.[parcel.id] || null}
                      onToggle={() => toggleParcel(parcel.id)}
                      onOpenDetail={() => setActiveParcel(parcel)}
                      onReassign={
                        canAutoAssign && !["DELIVERED", "CANCELLED", "RETURNED", "IN_TRANSIT"].includes(parcel.status)
                          ? () => setReassignTargetParcel(parcel)
                          : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === "requests" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            {selectedRequestIds.length > 0 && (
              <div className="flex flex-col justify-between gap-3 border-b border-rose-200 bg-rose-50 px-4 py-3 sm:flex-row sm:items-center">
                <span className="text-xs font-bold text-rose-900">
                  {selectedRequestIds.length} approved parcel delivery request(s) selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRequestIds([])}
                    className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Clear
                  </button>
                  <a
                    href={`/vrds/route-planning?requests=${encodeURIComponent(selectedRequestIds.join(","))}&purpose=business_parcel`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <Route className="h-3.5 w-3.5" />
                    Plan Route for Selected ({selectedRequestIds.length})
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-950">Portal Parcel Delivery Requests</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Business parcel requests submitted through the Delivery Request Portal. Approve requests and send them directly to Route Planning.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={reqSearch}
                    onChange={(e) => setReqSearch(e.target.value)}
                    placeholder="Search ref, department, recipient…"
                    className="h-9 rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs outline-none focus:border-rose-400"
                  />
                </label>
                <select
                  aria-label="Filter portal parcel requests by status"
                  value={reqStatusFilter}
                  onChange={(e) => setReqStatusFilter(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-400"
                >
                  <option value="all">All statuses</option>
                  <option value="pending_review">Pending Review</option>
                  <option value="approved">Approved</option>
                  <option value="scheduled">Scheduled (Planned)</option>
                  <option value="assigned">Assigned</option>
                  <option value="in_transit">In Transit</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </div>

            {portalError ? (
              <div role="alert" className="p-5 text-xs text-rose-800">{portalError}</div>
            ) : portalLoading ? (
              <div className="p-5">
                <SkeletonTable rows={4} />
              </div>
            ) : filteredPortalRequests.length === 0 ? (
              <div className="px-5 py-14 text-center">
                <ClipboardList className="mx-auto h-9 w-9 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">No parcel delivery requests found</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Business parcel requests submitted from the Delivery Request Portal will appear here automatically.
                </p>
                <a href="/ftm/request-portal" className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800">
                  Open Delivery Portal <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">Plan</th>
                      <th className="px-4 py-3">Request Ref</th>
                      <th className="px-4 py-3">Department &amp; Sender</th>
                      <th className="px-4 py-3">Pickup → Destination</th>
                      <th className="px-4 py-3">Recipient &amp; Cargo</th>
                      <th className="px-4 py-3">Schedule &amp; Priority</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPortalRequests.map((req) => {
                      const eligible = !req.trip_id && ["approved", "scheduled"].includes(req.status);
                      const checked = selectedRequestIds.includes(req.id);
                      return (
                        <tr key={req.id} className="align-top hover:bg-slate-50/70">
                          <td className="px-3 py-3.5 text-center">
                            <input
                              type="checkbox"
                              disabled={!eligible}
                              checked={checked}
                              onChange={() =>
                                setSelectedRequestIds((prev) =>
                                  prev.includes(req.id) ? prev.filter((id) => id !== req.id) : [...prev, req.id]
                                )
                              }
                              className="h-4 w-4 rounded border-slate-300 text-rose-700 disabled:opacity-35"
                            />
                          </td>
                          <td className="px-4 py-3.5">
                            <button type="button" onClick={() => setActiveRequestDetail(req)} className="font-mono font-bold text-rose-700 hover:underline">
                              {req.request_reference}
                            </button>
                            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                              {req.request_type ? DELIVERY_REQUEST_TYPE_LABELS[req.request_type] : "Parcel"}
                            </p>
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-slate-900">{req.requesting_department}</p>
                            <p className="text-[11px] text-slate-500">{req.requester_name} · {req.requester_contact_number}</p>
                          </td>
                          <td className="max-w-[260px] px-4 py-3.5">
                            <p className="truncate font-medium text-slate-700">{req.pickup_location_name}</p>
                            <p className="mt-0.5 flex items-center gap-1 text-slate-900">
                              <ArrowRight className="h-3 w-3 shrink-0 text-rose-500" />
                              <span className="truncate font-semibold">{req.destination_branch}</span>
                            </p>
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-slate-900">{req.recipient_name}</p>
                            <p className="text-[11px] text-slate-500">
                              {req.total_items_packages} pkg(s){req.estimated_total_weight_kg > 0 ? ` · ${req.estimated_total_weight_kg} kg` : ""}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <p className="font-medium text-slate-800">{formatShortDate(req.requested_delivery_date)}</p>
                            <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${PRIORITY_BADGE[req.request_priority] || PRIORITY_BADGE.Normal}`}>
                              {req.request_priority}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${transportStatusBadgeClass(req.status)}`}>
                              {transportStatusLabel(req.status)}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setActiveRequestDetail(req)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
                              >
                                <Eye className="h-3.5 w-3.5" /> Review
                              </button>
                              {canManageRequests && req.status === "pending_review" && (
                                <button
                                  type="button"
                                  disabled={quickApprovingId === req.id}
                                  onClick={() => void quickApprovePortalRequest(req)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  <Check className="h-3.5 w-3.5" /> Approve
                                </button>
                              )}
                              {eligible && req.status === "approved" && (
                                <a
                                  href={`/vrds/route-planning?requests=${encodeURIComponent(req.id)}&purpose=business_parcel`}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-2.5 font-semibold text-white hover:bg-rose-800"
                                >
                                  <Route className="h-3.5 w-3.5" /> Plan Route
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === "area_rules" && (
          <VehicleAreaRulesPanel context="parcel" onAssigned={() => void loadOperationalData(true)} />
        )}

        {activeTab === "bulk_trips" && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-950">Grouped Bulk QR Bundles</h2>
                  <p className="text-xs text-slate-500">Group parcels by courier and city, inspect bundle QR codes, and route eligible parcels together.</p>
                </div>
                <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">{bulkGroups.length} bundle(s)</span>
              </div>
              {bulkGroups.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">No parcel bundles match the current filters.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {bulkGroups.map(({ qrCode, parcels: groupParcels, eligibleParcelIds, parcelCount, courier, city }) => {
                    const expanded = expandedBulkQr === qrCode;
                    return (
                      <article key={qrCode} className="rounded-2xl border border-rose-100 bg-rose-50/30 p-4 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">{city}</span>
                          <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">{parcelCount} pcs</span>
                        </div>
                        <div className="mt-3 flex items-center justify-center rounded-xl border border-rose-100 bg-white p-3">
                          <QRCodeSVG value={qrCode} size={88} level="M" includeMargin bgColor="#ffffff" fgColor="#111827" />
                        </div>
                        <p className="mt-3 text-xs font-bold text-slate-900">{courier} · {groupParcels.length} parcel record(s)</p>
                        <div className="mt-3 flex flex-col gap-1.5">
                          {eligibleParcelIds.length > 0 && (
                            <a
                              href={`/vrds/route-planning?parcels=${encodeURIComponent(eligibleParcelIds.join(","))}&purpose=business_parcel`}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-800"
                            >
                              <Route className="h-3.5 w-3.5" /> Plan Route ({eligibleParcelIds.length} ready)
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setExpandedBulkQr(expanded ? null : qrCode)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {expanded ? "Hide parcels" : "View parcels"}
                          </button>
                        </div>
                        {expanded && (
                          <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-rose-100 bg-white p-2">
                            {groupParcels.map((parcel) => (
                              <button
                                key={parcel.id}
                                type="button"
                                onClick={() => setActiveParcel(parcel)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-left text-xs hover:bg-rose-50"
                              >
                                <span className="truncate font-mono font-semibold text-slate-900">{parcel.trackingNumber}</span>
                                <span className="shrink-0 text-slate-500">{parcel.recipientName}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-950">Active Parcel Dispatch Trips</h2>
                  <p className="text-xs text-slate-500">Live trips synchronized with Active Trips &amp; Dispatch Assignment.</p>
                </div>
                <a href="/vrds/missions" className="text-xs font-bold text-rose-700 hover:underline">Open Active Trips →</a>
              </div>
              {courierTrips.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No active parcel dispatch trips right now.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {courierTrips.map(({ trip, parcels: tripParcels, courier, parcelCount }) => {
                    const driverId = trip.driverId ?? trip.driver_id ?? trip.driver;
                    const assignedDriver = drivers.find((item) => String(item.id) === String(driverId));
                    const driver = trip.driverName || trip.driver_name || assignedDriver?.name || (driverId ? `Driver ${driverId}` : "Unassigned");
                    const vehicle = trip.vehiclePlate || trip.vehicle_plate || trip.plate || trip.vehicle_id || trip.vehicleId || "Unassigned";
                    return (
                      <article key={String(trip.id ?? trip.trip_id)} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
                          <div>
                            <p className="text-xs font-bold text-slate-900">{courier} Trip</p>
                            <p className="font-mono text-[11px] text-rose-700">{String(trip.id ?? trip.trip_id)}</p>
                          </div>
                          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                            {String(trip.status || "Scheduled").replace(/[_-]+/g, " ")}
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div><span className="text-slate-500">Parcels:</span> <b>{parcelCount}</b></div>
                          <div><span className="text-slate-500">Driver:</span> <b>{driver}</b></div>
                          <div><span className="text-slate-500">Vehicle:</span> <b>{vehicle}</b></div>
                          <div><span className="text-slate-500">Scheduled:</span> <b>{formatTripDateTime(trip)}</b></div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={tripParcels.length === 0}
                            onClick={() => setActiveTripParcels({ trip, parcels: tripParcels })}
                            className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            View {tripParcels.length} Parcel(s)
                          </button>
                          <a
                            href={`/vrds/missions?trip=${encodeURIComponent(String(trip.id ?? trip.trip_id ?? ""))}`}
                            className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                          >
                            Track Trip
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <GlobalFooter />

      {activeParcel && (
        <ParcelDetailsModal
          parcel={activeParcel}
          freightMeta={freightLinksByParcelId.get(activeParcel.id) || null}
          onClose={() => setActiveParcel(null)}
          onUpdated={(status) => {
            void refreshFreightParcels();
            setToast(`Parcel status updated to ${PARCEL_STATUS_LABEL[status] || status}.`);
          }}
        />
      )}

      {showFreightSyncModal && freightSnapshot && (
        <FreightSyncModal
          snapshot={freightSnapshot}
          syncing={freightSyncing}
          retryingId={freightRetryingId}
          onSyncNow={() => void triggerFreightSync(true)}
          onRetryLog={(logId) => void retryFreightLogs(logId)}
          onClose={() => setShowFreightSyncModal(false)}
        />
      )}

      {activeTripParcels && (
        <TripParcelsModal
          trip={activeTripParcels.trip}
          parcels={activeTripParcels.parcels}
          onClose={() => setActiveTripParcels(null)}
          onOpenParcel={setActiveParcel}
        />
      )}

      {reassignTargetParcel && (
        <ParcelReassignModal
          parcel={reassignTargetParcel}
          currentDriverId={autoAssignSnapshot?.parcelAssignments?.[reassignTargetParcel.id]?.driverId || null}
          drivers={autoAssignSnapshot?.driverProfiles || []}
          maxDistanceKm={autoAssignSnapshot?.settings?.maxDistanceKmFromZoneCentroid ?? 3.5}
          onClose={() => setReassignTargetParcel(null)}
          onReassigned={(msg) => {
            setToast(msg);
            void Promise.all([
              refreshFreightParcels(),
              refreshStoreFromBackend({ history: true, source: "freight" }),
              loadOperationalData(true),
            ]);
          }}
        />
      )}

      <IncomingRequestDetailModal
        request={activeRequestDetail}
        canManage={canManageRequests}
        vehicles={assignableVehicles}
        drivers={assignableDrivers}
        routePlans={assignableRoutePlans}
        onClose={() => setActiveRequestDetail(null)}
        onUpdated={(updated) => {
          setPortalRequests((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
          setActiveRequestDetail(updated);
        }}
      />
    </div>
  );
}

function ParcelCard({
  parcel,
  now,
  eligible,
  isSelected,
  isFreightOrigin = false,
  assignmentMeta = null,
  onToggle,
  onOpenDetail,
  onReassign,
}: {
  parcel: Parcel;
  now: number;
  eligible: boolean;
  isSelected: boolean;
  isFreightOrigin?: boolean;
  assignmentMeta?: ParcelAssignmentMeta | null;
  onToggle: () => void;
  onOpenDetail: () => void;
  onReassign?: () => void;
}) {
  const count = getBulkParcelCount(parcel);
  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
        isSelected ? "border-rose-500 bg-rose-50/50 ring-1 ring-rose-200" : "border-slate-200 bg-white hover:border-rose-300"
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            {eligible && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={onToggle}
                aria-label={`Select ${parcel.trackingNumber}`}
                className="h-4 w-4 rounded border-slate-300 text-rose-700 focus:ring-rose-500"
              />
            )}
            <span className="font-mono text-xs font-bold text-rose-700">{parcel.trackingNumber}</span>
            {isFreightOrigin && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                Freight
              </span>
            )}
          </div>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${parcelStatusBadgeClass(parcel.status)}`}>
            {PARCEL_STATUS_LABEL[parcel.status] || parcel.status}
          </span>
        </div>

        <p className="mt-2 text-xs font-semibold text-slate-800">{parcel.courier || "Airship Express"}</p>
        <div className="mt-2 space-y-1 text-[11px] text-slate-600">
          <p className="flex items-start gap-1">
            <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
            <span className="line-clamp-1">Pickup: {parcel.pickupAddress || HUB_ADDRESS}</span>
          </p>
          <p className="flex items-start gap-1 text-slate-900">
            <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-rose-500" />
            <span className="line-clamp-2 font-medium">{parcel.destinationAddress}</span>
          </p>
          <p>
            To: <b>{parcel.recipientName}</b>
            {parcel.recipientPhone ? ` (${parcel.recipientPhone})` : ""}
          </p>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-2 text-[10px]">
          <div>
            <span className="block text-slate-400">Count</span>
            <span className="font-bold text-slate-800">{count} pkg</span>
          </div>
          <div>
            <span className="block text-slate-400">Weight</span>
            <span className="font-bold text-slate-800">{parcel.weightKg ? `${parcel.weightKg} kg` : "—"}</span>
          </div>
          <div>
            <span className="block text-slate-400">Priority</span>
            <span className="font-bold text-slate-800">{parcel.priority || "Normal"}</span>
          </div>
        </div>

        <div className="mt-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-[10px]">
          {assignmentMeta?.assignmentStatus === "auto_assigned" ? (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-bold text-emerald-700">
                Auto-Assigned · {assignmentMeta.driverName || "Rider"}
              </span>
              {assignmentMeta.vehiclePlate && (
                <span className="font-mono text-slate-600">{assignmentMeta.vehiclePlate}</span>
              )}
            </div>
          ) : assignmentMeta?.assignmentStatus === "assigned" ? (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-bold text-sky-700">
                {assignmentMeta.driverName || "Assigned"}
              </span>
              {assignmentMeta.vehiclePlate && (
                <span className="font-mono text-slate-600">{assignmentMeta.vehiclePlate}</span>
              )}
            </div>
          ) : (
            <p className="line-clamp-1 font-medium text-amber-800">
              Unassigned Queue{assignmentMeta?.unassignedReason ? ` · ${assignmentMeta.unassignedReason}` : ""}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px]">
        <span className="flex items-center gap-1 text-slate-400">
          <CalendarClock className="h-3 w-3" />
          {parcel.requestedDeliveryDate ? formatShortDate(parcel.requestedDeliveryDate) : formatRelative(parcel.receivedAt, now)}
        </span>
        <div className="flex items-center gap-2">
          {onReassign && (
            <button type="button" onClick={onReassign} className="font-semibold text-rose-700 hover:underline">
              {assignmentMeta?.driverId ? "Reassign" : "Assign"}
            </button>
          )}
          <button type="button" onClick={onOpenDetail} className="font-semibold text-slate-700 hover:text-rose-700">
            Details
          </button>
          {eligible && (
            <a
              href={`/vrds/route-planning?parcels=${encodeURIComponent(parcel.id)}&purpose=business_parcel`}
              className="font-bold text-rose-700 hover:underline"
            >
              Plan Route →
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

function TripParcelsModal({
  trip,
  parcels,
  onClose,
  onOpenParcel,
}: {
  trip: TripRecord;
  parcels: Parcel[];
  onClose: () => void;
  onOpenParcel: (parcel: Parcel) => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" className="w-full max-w-2xl rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-rose-700">Trip Parcels</p>
            <h3 className="mt-1 font-mono text-lg font-bold text-slate-900">{String(trip.id ?? trip.trip_id ?? "Unassigned")}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{parcels.length} parcel(s) linked to this trip</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 max-h-[60vh] space-y-2 overflow-y-auto">
          {parcels.map((parcel) => (
            <button
              key={parcel.id}
              type="button"
              onClick={() => onOpenParcel(parcel)}
              className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left hover:border-rose-300 hover:bg-rose-50/40"
            >
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-bold text-slate-900">{parcel.trackingNumber}</p>
                <p className="truncate text-xs text-slate-500">{parcel.recipientName || "Recipient"} · {parcel.destinationAddress || "—"}</p>
              </div>
              <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${parcelStatusBadgeClass(parcel.status)}`}>
                {PARCEL_STATUS_LABEL[parcel.status] || parcel.status}
              </span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function ParcelDetailsModal({
  parcel,
  freightMeta = null,
  onClose,
  onUpdated,
}: {
  parcel: Parcel;
  freightMeta?: FreightLinkMeta | null;
  onClose: () => void;
  onUpdated: (status: Parcel["status"]) => void;
}) {
  const [status, setStatus] = useState<Parcel["status"]>(parcel.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eligible = isParcelRouteEligible(parcel);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                {parcel.courier || "Airship Express"}
              </span>
              {(freightMeta || parcel.id.startsWith("FRT-")) && (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                  Freight Integration
                </span>
              )}
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${parcelStatusBadgeClass(parcel.status)}`}>
                {PARCEL_STATUS_LABEL[parcel.status] || parcel.status}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                Priority: {parcel.priority || "Normal"}
              </span>
            </div>
            <h3 className="mt-2 font-mono text-xl font-bold text-slate-900">{parcel.trackingNumber}</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Close parcel details" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          {freightMeta && (
            <div className="space-y-1.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-indigo-950">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                  Preserved Freight &amp; Shipment Reference
                </p>
                <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                  Ack: {freightMeta.ack_status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] text-indigo-600">Freight Reference</span>
                  <p className="font-mono font-bold">{freightMeta.freight_reference || freightMeta.tracking_number}</p>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-600">Shipment ID</span>
                  <p className="truncate font-mono text-[11px] font-semibold">{freightMeta.freight_shipment_id}</p>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-600">Dispatch ID</span>
                  <p className="truncate font-mono text-[11px] font-semibold">{freightMeta.freight_dispatch_id || "Direct shipment"}</p>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-600">Target / Ext. Ref</span>
                  <p className="truncate font-mono text-[11px] font-semibold">
                    {freightMeta.target_code || "FLEET"} · {freightMeta.freight_external_reference || freightMeta.ftm_parcel_id}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-600">Dimensions</span>
                  <p className="font-semibold">{freightMeta.dimensions || "Standard"}</p>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-600">Packages</span>
                  <p className="font-semibold">{freightMeta.package_count} pkg(s)</p>
                </div>
              </div>
              {freightMeta.special_instructions && (
                <p className="text-[11px]">
                  <b>Instructions:</b> {freightMeta.special_instructions}
                </p>
              )}
              {freightMeta.last_outbound_status && (
                <p className="text-[11px] text-indigo-700">
                  <b>Last Freight Push:</b> {freightMeta.last_outbound_status}
                  {freightMeta.last_outbound_error ? ` (Retry needed: ${freightMeta.last_outbound_error})` : ""}
                </p>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-400">Sender / Business</p>
              <p className="font-semibold text-slate-900">{parcel.senderName || "—"}</p>
              <p className="text-slate-500">{parcel.senderPhone || "No contact recorded"}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-400">Recipient</p>
              <p className="font-semibold text-slate-900">{parcel.recipientName || "—"}</p>
              <p className="text-slate-500">{parcel.recipientPhone || "No contact recorded"}</p>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-3.5">
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-400">Pickup Address</p>
              <p className="mt-0.5 font-medium text-slate-800">{parcel.pickupAddress || HUB_ADDRESS}</p>
            </div>
            <div className="border-t border-slate-100 pt-2">
              <p className="text-[10px] font-bold uppercase text-rose-700">Delivery Address</p>
              <p className="mt-0.5 font-semibold text-slate-900">{parcel.destinationAddress || "—"}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2">
              <div>
                <p className="text-[10px] text-slate-400">Category</p>
                <p className="font-semibold text-slate-800">{parcel.parcelType}</p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Parcel Count</p>
                <p className="font-semibold text-slate-800">{getBulkParcelCount(parcel)} pkg(s)</p>
              </div>
              <div>
                <p className="text-[10px] text-slate-400">Weight</p>
                <p className="font-semibold text-slate-800">{parcel.weightKg} kg</p>
              </div>
            </div>
            {parcel.requestedDeliveryDate && (
              <div className="border-t border-slate-100 pt-2">
                <p className="text-[10px] text-slate-400">Requested Delivery Schedule</p>
                <p className="font-semibold text-slate-800">{formatShortDate(parcel.requestedDeliveryDate)}</p>
              </div>
            )}
          </div>

          {parcel.notes && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <span className="font-bold">Handling Instructions:</span> {parcel.notes}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-100 bg-rose-50/50 p-3">
            <div>
              <p className="font-bold text-rose-900">Dispatch Progression</p>
              <p className="text-[11px] text-slate-600">
                {parcel.tripId
                  ? `Linked to active trip ${parcel.tripId}.`
                  : parcel.routePlanId
                    ? `Planned on route ${parcel.routePlanId}. Ready for driver & vehicle assignment.`
                    : "Ready for Route Planning."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {eligible && (
                <a href={`/vrds/route-planning?parcels=${encodeURIComponent(parcel.id)}&purpose=business_parcel`} className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800">
                  Plan Route →
                </a>
              )}
              {parcel.routePlanId && !parcel.tripId && (
                <a href={`/vrds/missions?tab=assignment&routePlanId=${encodeURIComponent(parcel.routePlanId)}`} className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800">
                  Assign Driver &amp; Vehicle →
                </a>
              )}
              {parcel.tripId && (
                <a href={`/vrds/missions?trip=${encodeURIComponent(parcel.tripId)}`} className="rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white hover:bg-sky-800">
                  Track Active Trip →
                </a>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <label htmlFor="parcel-status" className="block text-[10px] font-bold uppercase text-rose-700">
              Update Parcel Status
            </label>
            <select
              id="parcel-status"
              value={status}
              disabled={saving}
              onChange={(event) => setStatus(event.target.value as Parcel["status"])}
              className="mt-1.5 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-rose-400"
            >
              {STATUS_FILTERS.filter((option): option is Parcel["status"] => option !== "All").map((option) => (
                <option key={option} value={option}>
                  {PARCEL_STATUS_LABEL[option] || option}
                </option>
              ))}
            </select>
            {error && <p className="mt-2 text-xs font-semibold text-rose-600">{error}</p>}
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            Close
          </button>
          <button
            type="button"
            disabled={saving || status === parcel.status}
            onClick={async () => {
              setError(null);
              setSaving(true);
              try {
                await updateParcelStatus(parcel.id, status);
                await refreshStoreFromBackend({ history: true, source: "freight" });
                onUpdated(status);
                onClose();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Unable to update parcel status.");
              } finally {
                setSaving(false);
              }
            }}
            className="rounded-lg bg-rose-700 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save Status"}
          </button>
        </div>
      </div>
    </div>
  );
}

function FreightSyncModal({
  snapshot,
  syncing,
  retryingId,
  onSyncNow,
  onRetryLog,
  onClose,
}: {
  snapshot: FreightSnapshotResponse;
  syncing: boolean;
  retryingId: string | null;
  onSyncNow: () => void;
  onRetryLog: (logId?: string) => void;
  onClose: () => void;
}) {
  const logs = snapshot.logs || [];
  const pendingCount = snapshot.summary?.pendingRetry || 0;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-rose-700">Two-Way Integration</p>
            <h3 className="mt-1 text-lg font-bold text-slate-950">Freight &amp; Shipment Sync Logs</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Automatic shipment reception into Parcel Operations and outbound lifecycle status push to Freight &amp; Shipment.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Freight sync logs" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-slate-900">
              Active Primary Channel:{" "}
              <span className="text-rose-700">
                {snapshot.primaryChannel === "freight_http_api"
                  ? "Remote Freight HTTP API"
                  : snapshot.primaryChannel === "freight_supabase"
                    ? "Shared Freight Supabase Project"
                    : "Unconfigured"}
              </span>
            </p>
            {snapshot.health && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  snapshot.health.status === "healthy"
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {snapshot.health.status}
                {snapshot.health.latencyMs != null ? ` · ${snapshot.health.latencyMs}ms` : ""}
                {typeof snapshot.health.pendingDispatches === "number"
                  ? ` · ${snapshot.health.pendingDispatches} pending`
                  : ""}
              </span>
            )}
          </div>
          {snapshot.primaryEndpoint && (
            <p className="truncate font-mono text-[11px] text-slate-600">{snapshot.primaryEndpoint}</p>
          )}
          {snapshot.health?.error && (
            <p className="text-[11px] font-medium text-amber-800">Health warning: {snapshot.health.error}</p>
          )}
          {snapshot.verifiedCapabilities && snapshot.verifiedCapabilities.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {snapshot.verifiedCapabilities.map((cap) => (
                <span key={cap} className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                  {cap}
                </span>
              ))}
            </div>
          )}
        </div>

        {snapshot.migrationPending && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <b>Heads up:</b> Freight parcels are live in <code>public.parcels</code>, while sync audit tables are using local fallback storage until{" "}
            <code>app/(ftm)/supabase/migrations/20261218_freight_shipment_integration.sql</code> is applied.
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              Received: {snapshot.summary?.totalShipments || 0}
            </span>
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
              Dispatches Acked: {snapshot.summary?.acknowledged || 0}
            </span>
            <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
              Outbound Synced: {snapshot.summary?.outboundSynced || 0}
            </span>
          </div>
          <div className="flex gap-2">
            {pendingCount > 0 && (
              <button
                type="button"
                disabled={retryingId !== null}
                onClick={() => onRetryLog(undefined)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${retryingId === "all" ? "animate-spin" : ""}`} />
                Retry All Failed ({pendingCount})
              </button>
            )}
            <button
              type="button"
              disabled={syncing}
              onClick={onSyncNow}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Pulling Shipments…" : "Sync Eligible Shipments"}
            </button>
          </div>
        </div>

        <div className="mt-4 max-h-[52vh] space-y-2 overflow-y-auto">
          {logs.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No Freight synchronization events recorded yet. Click Sync Eligible Shipments to pull ready shipments.
            </p>
          ) : (
            logs.map((log) => {
              const failed = log.status === "pending_retry" || log.status === "failed";
              return (
                <div key={log.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          log.direction === "inbound"
                            ? "bg-sky-100 text-sky-700"
                            : "bg-indigo-100 text-indigo-700"
                        }`}
                      >
                        {log.direction}
                      </span>
                      <span className="font-mono font-bold text-slate-900">{log.target_status || log.event_type}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {log.ftm_parcel_id || log.freight_shipment_id}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          failed
                            ? "bg-rose-100 text-rose-700"
                            : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        {log.status} ({log.attempts}x)
                      </span>
                      {failed && (
                        <button
                          type="button"
                          disabled={retryingId !== null}
                          onClick={() => onRetryLog(log.id)}
                          className="rounded-md bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                        >
                          {retryingId === log.id ? "Retrying…" : "Retry"}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Endpoint: <code>{log.endpoint_used || "—"}</code> · {formatTripDateTime({ created_at: log.created_at })}
                  </p>
                  {log.error_message && (
                    <p className="mt-1 rounded bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700">
                      {log.error_message}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
