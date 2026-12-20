import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeMatchingParcelSuggestions } from "../routeParcelSuggestions";

const EXTRA_STATUSES = ["picked_up", "delayed", "returned", "cancelled"];
export const FTM_PARCELS_SCHEMA_SETUP = "supabase/migrations/20261009_create_ftm_parcels.sql";

export function normalizeParcelStatus(status: unknown) {
  if (status == null) return null;
  const raw = String(status).trim();
  if (!raw) return null;
  const aliases: Record<string, string> = {
    booked: "booked",
    assigned: "booked",
    ready_for_booking: "picked_up",
    ready: "picked_up",
    pending: "picked_up",
    received: "picked_up",
    picked_up: "picked_up",
    delayed: "delayed",
    late: "delayed",
    exception: "delayed",
    returned: "returned",
    return_to_origin: "returned",
    returned_to_origin: "returned",
    rts: "returned",
    cancelled: "cancelled",
    canceled: "cancelled",
  };
  return aliases[raw.toLowerCase()] || raw.toLowerCase();
}

export async function getAllowedParcelStatuses(supabase: SupabaseClient) {
  try {
    const { data, error } = await supabase.from("parcels").select("status").limit(1000);
    if (error || !Array.isArray(data)) return [...EXTRA_STATUSES];
    const statuses = new Set(EXTRA_STATUSES);
    data.forEach((row) => row?.status && statuses.add(String(row.status)));
    return [...statuses];
  } catch {
    return [...EXTRA_STATUSES];
  }
}

export function normalizeCourierName(value: unknown) {
  void value;
  return "Airship Express";
}

export function isParcelAvailableForRoutePlanning(parcel: Record<string, unknown>) {
  if (!parcel || typeof parcel !== "object") return false;
  const status = normalizeParcelStatus(parcel.status ?? parcel.parcel_status);
  if (["delivered", "returned", "cancelled", "completed", "closed", "booked", "in_transit", "out_for_pickup", "assigned_to_route"].includes(String(status))) return false;
  return !(
    parcel.route_plan_id != null || parcel.routePlanId != null || parcel.route_id != null || parcel.routeId != null ||
    parcel.trip_id != null || parcel.tripId != null || parcel.booking_id != null || parcel.bookingId != null
  );
}

export async function validateRouteParcelSelection(
  routePlanClient: SupabaseClient,
  parcelClient: SupabaseClient,
  parcelIds: string[],
  currentRoutePlanId: string | null = null,
) {
  const ids = Array.from(new Set(parcelIds.map(String).filter(Boolean)));
  if (!ids.length) return { valid: true as const };

  const { data: parcels, error: parcelError } = await parcelClient
    .from("parcels")
    .select("*")
    .in("id", ids);
  if (parcelError) return { valid: false as const, error: `Unable to verify selected parcels: ${parcelError.message}` };

  const parcelById = new Map((parcels || []).map((parcel) => [String(parcel.id), parcel]));
  for (const id of ids) {
    const parcel = parcelById.get(id);
    if (!parcel) return { valid: false as const, error: `Parcel ${id} no longer exists in Parcel Management.` };

    const status = String(normalizeParcelStatus(parcel.status ?? parcel.parcel_status) || "").trim().toLowerCase();
    const linkedRouteId = String(parcel.route_plan_id || parcel.routePlanId || parcel.route_id || parcel.routeId || "");
    const alreadyLinkedToCurrentRoute = Boolean(currentRoutePlanId && linkedRouteId === currentRoutePlanId);
    if (["delivered", "returned", "cancelled", "canceled", "completed", "closed"].includes(status)) {
      return { valid: false as const, error: `Parcel ${parcel.tracking_number || id} is ${status} and cannot be added to a route.` };
    }
      // A booked parcel is eligible for its first route. Other active statuses
      // mean another workflow has already claimed it.
      if (!alreadyLinkedToCurrentRoute && ["in_transit", "out_for_pickup", "assigned_to_route"].includes(status)) {
      return { valid: false as const, error: `Parcel ${parcel.tracking_number || id} is ${status.replace(/_/g, " ")} and cannot be added to another route.` };
    }
    if (!alreadyLinkedToCurrentRoute && (parcel.booking_id || parcel.bookingId || parcel.trip_id || parcel.tripId)) {
      return { valid: false as const, error: `Parcel ${parcel.tracking_number || id} is already linked to a booking or trip.` };
    }
    if (linkedRouteId && linkedRouteId !== currentRoutePlanId) {
      return { valid: false as const, error: `Parcel ${parcel.tracking_number || id} is already linked to another route.` };
    }
  }

  const { data: plans, error: planError } = await routePlanClient
    .from("route_plans")
    .select("id,status,route_details");
  if (planError) return { valid: false as const, error: `Unable to check existing route parcel links: ${planError.message}` };

  const terminalStatuses = new Set(["completed", "completed_with_remaining", "failed", "cancelled", "canceled", "closed"]);
  const selectedIds = new Set(ids);
  for (const plan of plans || []) {
    if (String(plan.id) === currentRoutePlanId || terminalStatuses.has(String(plan.status || "").toLowerCase())) continue;
    const details = plan.route_details || {};
    const linkedIds = details.included_parcel_ids ?? details.parcel_ids ?? [];
    if (Array.isArray(linkedIds)) {
      const conflict = linkedIds.map(String).find((id: string) => selectedIds.has(id));
      if (conflict) {
        const parcel = parcelById.get(conflict);
        return { valid: false as const, error: `Parcel ${parcel?.tracking_number || conflict} is already included in another active route.` };
      }
    }
  }

  return { valid: true as const };
}

export async function syncRouteParcelLinks(parcelClient: SupabaseClient, routePlanId: string, parcelIds: string[]) {
  const ids = Array.from(new Set(parcelIds.map(String).filter(Boolean)));
  const { data: linkedRows, error: linkedError } = await parcelClient
    .from("parcels")
    .select("id")
    .eq("route_plan_id", routePlanId);
  if (linkedError) return { error: `Route was saved, but parcel relationships could not be loaded: ${linkedError.message}` };

  const selected = new Set(ids);
  const obsoleteIds = (linkedRows || []).map((row) => String(row.id)).filter((id) => !selected.has(id));
  if (obsoleteIds.length) {
    const { error } = await parcelClient.from("parcels").update({ route_plan_id: null }).in("id", obsoleteIds).eq("route_plan_id", routePlanId);
    if (error) return { error: `Route was saved, but removed parcel links could not be cleared: ${error.message}` };
  }

  for (const id of ids) {
    const { data, error } = await parcelClient
      .from("parcels")
      .update({ route_plan_id: routePlanId })
      .eq("id", id)
      .is("route_plan_id", null)
      .select("id")
      .maybeSingle();
    if (error) return { error: `Route was saved, but parcel ${id} could not be linked: ${error.message}` };
    if (data) continue;

    const { data: current, error: lookupError } = await parcelClient.from("parcels").select("route_plan_id").eq("id", id).maybeSingle();
    if (lookupError) return { error: `Route was saved, but parcel ${id} could not be verified: ${lookupError.message}` };
    if (String(current?.route_plan_id || "") !== routePlanId) {
      return { error: `Route was saved, but parcel ${id} was claimed by another route before its link could be saved.` };
    }
  }
  return { error: null };
}

export async function validateRouteParcelSuggestions(
  routePlanClient: SupabaseClient,
  parcelClient: SupabaseClient,
  suggestedIds: string[],
  assignedIds: string[],
  currentRoutePlanId: string | null,
  routePoints: Array<Record<string, unknown>>,
  routePolyline: Array<Record<string, unknown>>,
  distanceThresholdKm: number,
) {
  const requestedIds = Array.from(new Set(suggestedIds.map(String).filter(Boolean)))
    .filter((id) => !assignedIds.map(String).includes(id));
  if (!requestedIds.length) return { suggestions: [] as ReturnType<typeof computeMatchingParcelSuggestions>, error: null };

  const [{ data: parcels, error: parcelError }, { data: plans, error: planError }] = await Promise.all([
    parcelClient.from("parcels").select("*").in("id", requestedIds),
    routePlanClient.from("route_plans").select("id,status,route_details"),
  ]);
  if (parcelError) return { suggestions: [], error: `Unable to verify suggested parcels: ${parcelError.message}` };
  if (planError) return { suggestions: [], error: `Unable to check suggested parcel assignments: ${planError.message}` };

  const terminalStatuses = new Set(["completed", "completed_with_remaining", "failed", "cancelled", "canceled", "closed"]);
  const assignedInOtherPlans = new Set<string>();
  for (const plan of plans || []) {
    if (String(plan.id) === currentRoutePlanId || terminalStatuses.has(String(plan.status || "").toLowerCase())) continue;
    const ids = plan.route_details?.included_parcel_ids ?? plan.route_details?.parcel_ids ?? [];
    if (Array.isArray(ids)) ids.forEach((id: unknown) => assignedInOtherPlans.add(String(id)));
  }
  const requested = new Set(requestedIds);
  const eligibleParcels = (parcels || []).filter((parcel) => requested.has(String(parcel.id))
    && isParcelAvailableForRoutePlanning(parcel)
    && !assignedInOtherPlans.has(String(parcel.id)));
  const suggestions = computeMatchingParcelSuggestions(eligibleParcels, routePoints, routePolyline, {
    distanceThresholdKm,
    excludedParcelIds: assignedIds,
  });
  return { suggestions, error: null };
}

export function normalizeParcelResponse(parcel: Record<string, unknown>) {
  return {
    id: parcel.id ?? null,
    tracking_number: parcel.tracking_number ?? parcel.trackingNumber ?? null,
    courier: normalizeCourierName(parcel.courier),
    courier_id: parcel.courier_id ?? parcel.courierId ?? null,
    sender_name: parcel.sender_name ?? parcel.senderName ?? null,
    sender_phone: parcel.sender_phone ?? parcel.senderPhone ?? null,
    customer_name: parcel.customer_name ?? parcel.customerName ?? null,
    customer_phone: parcel.customer_phone ?? parcel.customerPhone ?? null,
    recipient_name: parcel.recipient_name ?? parcel.recipientName ?? null,
    recipient_phone: parcel.recipient_phone ?? parcel.recipientPhone ?? null,
    pickup_address: parcel.pickup_address ?? parcel.pickupAddress ?? parcel.current_parcels_location ?? null,
    pickup_location: parcel.pickup_location ?? parcel.pickupLocation ?? parcel.pickup_address ?? parcel.current_parcels_location ?? null,
    pickup_lat: parcel.pickup_lat ?? parcel.pickupLat ?? parcel.pickup_latitude ?? parcel.pickupLatitude ?? null,
    pickup_lng: parcel.pickup_lng ?? parcel.pickupLng ?? parcel.pickup_longitude ?? parcel.pickupLongitude ?? null,
    pickup_latitude: parcel.pickup_latitude ?? parcel.pickupLatitude ?? parcel.pickup_lat ?? parcel.pickupLat ?? null,
    pickup_longitude: parcel.pickup_longitude ?? parcel.pickupLongitude ?? parcel.pickup_lng ?? parcel.pickupLng ?? null,
    dropoff_location: parcel.dropoff_location ?? parcel.destination ?? parcel.dropoffLocation ?? parcel.delivery_address ?? parcel.deliveryAddress ?? parcel.address ?? "",
    delivery_address: parcel.delivery_address ?? parcel.deliveryAddress ?? parcel.dropoff_location ?? parcel.destination ?? "",
    destination: parcel.destination ?? parcel.dropoff_location ?? parcel.delivery_address ?? "",
    dest_lat: parcel.dest_lat ?? parcel.destLat ?? parcel.dropoff_latitude ?? parcel.dropoffLatitude ?? parcel.latitude ?? parcel.lat ?? null,
    dest_lng: parcel.dest_lng ?? parcel.destLng ?? parcel.dropoff_longitude ?? parcel.dropoffLongitude ?? parcel.longitude ?? parcel.lng ?? null,
    dropoff_latitude: parcel.dropoff_latitude ?? parcel.dropoffLatitude ?? parcel.dest_lat ?? parcel.destLat ?? null,
    dropoff_longitude: parcel.dropoff_longitude ?? parcel.dropoffLongitude ?? parcel.dest_lng ?? parcel.destLng ?? null,
    parcel_type: parcel.parcel_type ?? parcel.parcelType ?? null,
    weight_kg: parcel.weight_kg ?? parcel.weightKg ?? null,
    parcel_count: parcel.parcel_count ?? parcel.parcelCount ?? null,
    bulk_parcel_count: parcel.bulk_parcel_count ?? parcel.bulkParcelCount ?? null,
    package_count: parcel.package_count ?? parcel.packageCount ?? null,
    quantity: parcel.quantity ?? null,
    priority: parcel.priority ?? null,
    requested_delivery_date: parcel.requested_delivery_date ?? parcel.requestedDeliveryDate ?? null,
    delivery_schedule: parcel.delivery_schedule ?? parcel.deliverySchedule ?? null,
    notes: parcel.notes ?? null,
    status: parcel.status ?? parcel.parcel_status ?? "picked_up",
    bulk_qr_code: parcel.bulk_qr_code ?? parcel.qr_code ?? parcel.bulk_qr ?? parcel.bulkQrCode ?? parcel.qrCode ?? null,
    qr_code: parcel.qr_code ?? parcel.bulk_qr_code ?? null,
    route_plan_id: parcel.route_plan_id ?? parcel.routePlanId ?? parcel.route_id ?? parcel.routeId ?? null,
    booking_id: parcel.booking_id ?? parcel.bookingId ?? null,
    trip_id: parcel.trip_id ?? parcel.tripId ?? null,
    created_at: parcel.created_at ?? parcel.createdAt ?? null,
    received_at: parcel.received_at ?? parcel.receivedAt ?? parcel.created_at ?? null,
    collected_at: parcel.collected_at ?? parcel.collectedAt ?? null,
    updated_at: parcel.updated_at ?? parcel.updatedAt ?? null,
  };
}

export { isParcelPickupOnRoute } from "../routeParcelEligibility";

export function isParcelTableError(error: unknown) {
  return /Could not find the table|public\.parcels|Could not query the database for the schema cache/i.test(String((error as { message?: string })?.message || error || ""));
}
