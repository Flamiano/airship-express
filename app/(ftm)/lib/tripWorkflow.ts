export type WorkflowStopRecord = Record<string, unknown> & {
  id?: string | number | null;
  sequence?: number;
  name?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  lat?: number | null;
  lng?: number | null;
  stop_type?: string | null;
  stop_role?: string | null;
  status?: string | null;
  parcel_ids?: string[] | null;
  parcelEvents?: Array<{ parcelId?: string; trackingNumber?: string; kind?: string }> | null;
  arrived_at?: string | null;
  completed_at?: string | null;
  failure_reason?: string | null;
  issue_type?: string | null;
  skip_reason?: string | null;
  proof_url?: string | null;
  signature_url?: string | null;
  receiver_name?: string | null;
  remarks?: string | null;
  scanned_barcodes?: string[] | null;
  return_state?: string | null;
  return_origin?: WorkflowReturnOrigin | null;
  return_info?: WorkflowReturnInfo | null;
  missing_parcel_ids?: string[] | null;
  returned_parcel_ids?: string[] | null;
  affected_parcel_ids?: string[] | null;
  pair_id?: string | null;
  pair_label?: string | null;
  linked_stop_sequence?: number | null;
  linked_stop_sequences?: number[] | null;
  linked_stop_name?: string | null;
  linked_stop_type?: string | null;
  linked_pickup_completed?: boolean;
  item_return_state?: "returning" | "returned" | null;
  display_status?: string | null;
  hidden_from_active_deliveries?: boolean;
  is_current?: boolean;
  event_at?: string | null;
};

export type WorkflowReturnOrigin = {
  sequence?: number | null;
  name?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  lat?: number | null;
  lng?: number | null;
};

export type WorkflowReturnInfo = {
  started_at?: string | null;
  confirmed_at?: string | null;
  receiver_name?: string | null;
  receiver_confirmed?: boolean;
  driver_confirmed?: boolean;
  proof_url?: string | null;
  signature_url?: string | null;
  scan_result?: string | null;
  scanned_barcodes?: string[] | null;
  scan_unavailable?: boolean;
  scan_fallback_reason?: string | null;
  delivery_issue_reason?: string | null;
  returned_parcel_ids?: string[] | null;
  missing_parcel_ids?: string[] | null;
  return_parcel_ids?: string[] | null;
  return_location?: WorkflowReturnOrigin | string | null;
  remarks?: string | null;
};

export type WorkflowReturnTask = {
  stop_sequence: number;
  pickup_sequence: number | null;
  pair_id: string | null;
  pair_label: string | null;
  return_state: string;
  status_label: string;
  return_destination: WorkflowReturnOrigin | null;
  original_pickup: {
    sequence: number;
    name: string | null;
    address: string | null;
    completed_at: string | null;
    proof_url: string | null;
  } | null;
  failed_dropoff: {
    sequence: number;
    name: string | null;
    address: string | null;
    issue_type: string | null;
    failure_reason: string | null;
    failed_at: string | null;
  };
  parcel_ids: string[];
  missing_parcel_ids: string[];
  return_instructions: string;
};

export type TripHistoryEntry = {
  id: string | null;
  status: string;
  message: string;
  stop_sequence: number | null;
  stop_type: string | null;
  issue_type: string | null;
  created_at: string | null;
};

export type TripOutcomeSummary = {
  cancellation_reason: string | null;
  cancelled_at: string | null;
  delivery_issue_reason: string | null;
  return_receiver_name: string | null;
  return_proof_url: string | null;
  return_scan_result: string | null;
  return_scanned_barcodes: string[];
  scan_fallback_reason: string | null;
  returned_at: string | null;
  missing_parcel_ids: string[];
  returned_parcel_ids: string[];
};

const STOP_META_RE = /\[stop_meta:(\{.*\})\]/i;

export function stripStopMeta(text: unknown): string {
  return String(text || "")
    .replace(/\s*\[stop_meta:\{.*\}\]/gi, "")
    .trim();
}

export function normalizeWorkflowStopStatus(status: unknown): string {
  const s = String(status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["completed", "complete", "delivered"].includes(s)) return "completed";
  if (["cancelled", "canceled"].includes(s)) return "cancelled";
  if (["return_in_progress", "returning"].includes(s)) return "return_in_progress";
  if (["returned", "returned_to_origin"].includes(s)) return "returned";
  if (["arrived", "at_stop", "at_pickup"].includes(s)) return "arrived";
  if (["in_progress", "active", "verifying"].includes(s)) return "in_progress";
  if (["failed", "issue", "undeliverable"].includes(s)) return "failed";
  if (s === "skipped") return "skipped";
  return "upcoming";
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((v) => String(v ?? "").trim()).filter(Boolean)));
}

export function parseTripStopEvents(events: Array<Record<string, unknown>> = []): {
  eventMetaBySeq: Map<number, Record<string, unknown>>;
  tripHistory: TripHistoryEntry[];
} {
  const map = new Map<number, Record<string, unknown>>();
  const tripHistory: TripHistoryEntry[] = [];

  for (const ev of events || []) {
    const remarks = String(ev?.remarks || "");
    const match = remarks.match(STOP_META_RE);
    let parsedMeta: Record<string, unknown> | null = null;
    if (match) {
      try {
        parsedMeta = JSON.parse(match[1]) as Record<string, unknown>;
      } catch {
        parsedMeta = null;
      }
    }
    const cleanText = stripStopMeta(remarks);

    if (cleanText || ev?.status) {
      tripHistory.push({
        id: ev?.id != null ? String(ev.id) : null,
        status: String(ev?.status || "Update"),
        message: cleanText || String(ev?.status || "Trip update"),
        stop_sequence: parsedMeta?.stop_sequence != null ? Number(parsedMeta.stop_sequence) : null,
        stop_type: parsedMeta?.stop_type != null ? String(parsedMeta.stop_type) : null,
        issue_type: parsedMeta?.issue_type != null ? String(parsedMeta.issue_type) : null,
        created_at: ev?.created_at != null ? String(ev.created_at) : null,
      });
    }

    if (!parsedMeta) continue;
    const seq = Number(parsedMeta.stop_sequence);
    if (!Number.isFinite(seq)) continue;
    const prev = map.get(seq) || {};
    const mergedAffected = asStringArray(parsedMeta.affected_parcel_ids);
    const prevAffected = asStringArray(prev.affected_parcel_ids);
    const mergedMissing = Array.from(new Set([
      ...asStringArray(prev.missing_parcel_ids),
      ...asStringArray(parsedMeta.missing_parcel_ids),
    ]));
    const mergedReturned = Array.from(new Set([
      ...asStringArray(prev.returned_parcel_ids),
      ...asStringArray(parsedMeta.returned_parcel_ids),
    ]));
    const mergedScans = Array.from(new Set([
      ...asStringArray(prev.scanned_barcodes),
      ...asStringArray(parsedMeta.scanned_barcodes),
    ]));

    map.set(seq, {
      ...prev,
      ...parsedMeta,
      affected_parcel_ids: mergedAffected.length > 0 ? mergedAffected : prevAffected,
      missing_parcel_ids: mergedMissing,
      returned_parcel_ids: mergedReturned,
      scanned_barcodes: mergedScans,
      return_info:
        parsedMeta.return_info && typeof parsedMeta.return_info === "object"
          ? {
              ...((prev.return_info as Record<string, unknown> | null) || {}),
              ...(parsedMeta.return_info as Record<string, unknown>),
            }
          : prev.return_info || null,
      event_status: ev?.status ?? prev.event_status ?? null,
      event_at: ev?.created_at ?? prev.event_at ?? null,
    });
  }

  return { eventMetaBySeq: map, tripHistory };
}

function inferStopType(stop: WorkflowStopRecord, index: number, total: number): "pickup" | "dropoff" {
  const explicit = String(stop.stop_type || stop.stop_role || stop.kind || stop.purpose || "")
    .trim()
    .toLowerCase();
  if (explicit === "pickup" || /pickup|warehouse|origin|collection/.test(explicit)) return "pickup";
  if (explicit === "dropoff" || /drop|deliver|destination|branch/.test(explicit)) return "dropoff";
  if (Array.isArray(stop.parcelEvents) && stop.parcelEvents.length > 0) {
    if (stop.parcelEvents.some((ev) => String(ev?.kind || "").toLowerCase() === "pickup")) return "pickup";
    if (stop.parcelEvents.some((ev) => String(ev?.kind || "").toLowerCase() === "delivery")) return "dropoff";
  }
  return index === 0 && total > 1 ? "pickup" : "dropoff";
}

export function deriveTripWorkflowState(
  trip: Record<string, unknown> = {},
  rawStops: WorkflowStopRecord[] = [],
  events: Array<Record<string, unknown>> = [],
) {
  const { eventMetaBySeq, tripHistory } = parseTripStopEvents(events);
  const sortedRaw = [...(rawStops || [])].sort(
    (a, b) => Number(a.sequence || 0) - Number(b.sequence || 0)
  );
  const explicitPickupStatus = String(trip.pickup_status || "").trim().toLowerCase();
  const tripPickupConfirmed =
    explicitPickupStatus === "confirmed" ||
    (explicitPickupStatus !== "pending" &&
      ["Pickup Confirmed", "In Transit", "Completed", "Delivered"].includes(String(trip.status || "")));
  const tripCompleted = ["Completed", "Delivered"].includes(String(trip.status || ""));

  const mergedStops: WorkflowStopRecord[] = sortedRaw.map((raw, idx) => {
    const seq = Number(raw.sequence || idx + 1);
    const meta = eventMetaBySeq.get(seq) || {};
    const stopType = inferStopType(raw, idx, sortedRaw.length);

    let status = normalizeWorkflowStopStatus(meta.status ?? raw.status);
    // Recover semantic state from [stop_meta] if Postgres trip_stops fell back to 'failed'
    if (meta.status != null && String(raw.status || "").toLowerCase() === "failed") {
      status = normalizeWorkflowStopStatus(meta.status);
    } else if (status === "upcoming" && tripCompleted) {
      status = "completed";
    } else if (status === "upcoming" && stopType === "pickup" && idx === 0 && tripPickupConfirmed) {
      status = "completed";
    }

    const parcelIds = Array.from(
      new Set([
        ...asStringArray(raw.parcel_ids),
        ...(Array.isArray(raw.parcelEvents)
          ? raw.parcelEvents.map((ev) => String(ev?.parcelId || "").trim()).filter(Boolean)
          : []),
        ...asStringArray(meta.affected_parcel_ids),
      ])
    );

    return {
      ...raw,
      sequence: seq,
      stop_type: stopType,
      status,
      parcel_ids: parcelIds,
      arrived_at: (meta.arrived_at as string | null) ?? raw.arrived_at ?? null,
      completed_at: (meta.completed_at as string | null) ?? raw.completed_at ?? null,
      failure_reason: (meta.failure_reason as string | null) ?? raw.failure_reason ?? null,
      issue_type: (meta.issue_type as string | null) ?? raw.issue_type ?? null,
      skip_reason: (meta.skip_reason as string | null) ?? raw.skip_reason ?? null,
      proof_url: (meta.proof_url as string | null) ?? raw.proof_url ?? null,
      signature_url: (meta.signature_url as string | null) ?? raw.signature_url ?? null,
      receiver_name: (meta.receiver_name as string | null) ?? raw.receiver_name ?? null,
      remarks: stripStopMeta(meta.remarks ?? raw.remarks) || null,
      scanned_barcodes: asStringArray(meta.scanned_barcodes).length
        ? asStringArray(meta.scanned_barcodes)
        : asStringArray(raw.scanned_barcodes),
      return_state: (meta.return_state as string | null) ?? raw.return_state ?? null,
      return_info: (meta.return_info as WorkflowReturnInfo | null) ?? raw.return_info ?? null,
      missing_parcel_ids: asStringArray(meta.missing_parcel_ids).length
        ? asStringArray(meta.missing_parcel_ids)
        : asStringArray(raw.missing_parcel_ids),
      returned_parcel_ids: asStringArray(meta.returned_parcel_ids).length
        ? asStringArray(meta.returned_parcel_ids)
        : asStringArray(raw.returned_parcel_ids),
      affected_parcel_ids: asStringArray(meta.affected_parcel_ids).length
        ? asStringArray(meta.affected_parcel_ids)
        : asStringArray(raw.affected_parcel_ids),
      return_origin:
        (meta.return_location as WorkflowReturnOrigin | null) ?? raw.return_origin ?? null,
      event_at: (meta.event_at as string | null) ?? null,
    };
  });

  // Pair pickup stops with drop-off stops
  const pickupStops = mergedStops.filter((s) => s.stop_type === "pickup");
  const pickupByParcel = new Map<string, WorkflowStopRecord>();
  for (const p of pickupStops) {
    for (const pid of p.parcel_ids || []) pickupByParcel.set(String(pid), p);
  }
  const dropoffsByPickupSeq = new Map<number, WorkflowStopRecord[]>();
  const pickupByDropoffSeq = new Map<number, WorkflowStopRecord>();

  for (const s of mergedStops) {
    if (s.stop_type === "pickup") continue;
    let linkedPickup: WorkflowStopRecord | null = null;
    if (s.linked_stop_sequence != null) {
      linkedPickup = pickupStops.find((p) => Number(p.sequence) === Number(s.linked_stop_sequence)) || null;
    }
    if (!linkedPickup && (s.parcel_ids || []).length > 0) {
      for (const pid of s.parcel_ids || []) {
        const hit = pickupByParcel.get(String(pid));
        if (hit) {
          linkedPickup = hit;
          break;
        }
      }
    }
    if (!linkedPickup && pickupStops.length > 0) linkedPickup = pickupStops[0];
    if (linkedPickup?.sequence != null) {
      pickupByDropoffSeq.set(Number(s.sequence), linkedPickup);
      const list = dropoffsByPickupSeq.get(Number(linkedPickup.sequence)) || [];
      list.push(s);
      dropoffsByPickupSeq.set(Number(linkedPickup.sequence), list);
    }
  }

  const pairedStops: WorkflowStopRecord[] = mergedStops.map((s) => {
    const seq = Number(s.sequence);
    if (s.stop_type === "pickup") {
      const linkedDrops = dropoffsByPickupSeq.get(seq) || [];
      const primaryDrop = linkedDrops[0] || null;
      return {
        ...s,
        pair_id: s.pair_id || `pair-${seq}`,
        pair_label: s.pair_label || `Task ${seq}`,
        linked_stop_sequence: primaryDrop?.sequence ?? null,
        linked_stop_sequences: linkedDrops.map((d) => Number(d.sequence)),
        linked_stop_name: primaryDrop?.name ?? null,
        linked_stop_type: primaryDrop ? "dropoff" : null,
        linked_pickup_completed: s.status === "completed",
      };
    }
    const linkedPickup = pickupByDropoffSeq.get(seq) || pickupStops[0] || null;
    const originFallback: WorkflowReturnOrigin | null = linkedPickup
      ? {
          sequence: Number(linkedPickup.sequence),
          name: linkedPickup.name ?? null,
          address: linkedPickup.address ?? null,
          latitude: linkedPickup.latitude ?? linkedPickup.lat ?? null,
          longitude: linkedPickup.longitude ?? linkedPickup.lng ?? null,
        }
      : null;

    return {
      ...s,
      pair_id: s.pair_id || (linkedPickup ? `pair-${linkedPickup.sequence}` : "pair-1"),
      pair_label: s.pair_label || (linkedPickup ? `Task ${linkedPickup.sequence}` : "Task 1"),
      linked_stop_sequence: linkedPickup ? Number(linkedPickup.sequence) : null,
      linked_stop_sequences: linkedPickup ? [Number(linkedPickup.sequence)] : [],
      linked_stop_name: linkedPickup?.name ?? null,
      linked_stop_type: linkedPickup ? "pickup" : null,
      linked_pickup_completed: linkedPickup ? linkedPickup.status === "completed" : tripPickupConfirmed,
      return_origin: s.return_origin || originFallback,
    };
  });

  const pairedBySeq = new Map<number, WorkflowStopRecord>(pairedStops.map((s) => [Number(s.sequence), s]));
  const annotatedStops: WorkflowStopRecord[] = pairedStops.map((s) => {
    if (s.stop_type === "pickup") {
      const linkedDrops = (s.linked_stop_sequences || [])
        .map((seq) => pairedBySeq.get(Number(seq)))
        .filter((d): d is WorkflowStopRecord => Boolean(d));
      const anyReturning = linkedDrops.some(
        (d) =>
          d.return_state === "pending_return" ||
          d.return_state === "return_in_progress" ||
          d.status === "return_in_progress"
      );
      const allReturned =
        linkedDrops.length > 0 &&
        linkedDrops.every((d) => d.status === "returned" || d.return_state === "returned");

      return {
        ...s,
        item_return_state: anyReturning ? "returning" : allReturned ? "returned" : null,
        display_status: anyReturning ? "Returning" : allReturned ? "Returned to Origin" : null,
        hidden_from_active_deliveries:
          s.status === "cancelled" || (s.stop_type === "pickup" && s.status === "failed"),
      };
    }

    const isArchivedDrop =
      s.status === "cancelled" ||
      s.status === "return_in_progress" ||
      s.status === "returned" ||
      s.return_state === "pending_return" ||
      s.return_state === "return_in_progress" ||
      s.return_state === "missing_reported" ||
      (s.status === "failed" && !s.linked_pickup_completed);

    return {
      ...s,
      item_return_state: null,
      display_status: null,
      hidden_from_active_deliveries: isArchivedDrop,
    };
  });

  const annotatedPickupStops = annotatedStops.filter((s) => s.stop_type === "pickup");
  const anyPickupCompleted =
    annotatedPickupStops.length > 0
      ? annotatedPickupStops.some((s) => s.status === "completed")
      : tripPickupConfirmed;
  const allFailedBeforePickup =
    !anyPickupCompleted &&
    annotatedStops.length > 0 &&
    annotatedStops.every((s) => s.status === "cancelled" || s.status === "failed");

  const isAllCancelled =
    String(trip.status || "").trim().toLowerCase() === "cancelled" ||
    String(trip.status || "").trim().toLowerCase() === "canceled" ||
    (annotatedStops.length > 0 && annotatedStops.every((s) => s.status === "cancelled")) ||
    allFailedBeforePickup;

  const firstActiveIdx = isAllCancelled
    ? -1
    : annotatedStops.findIndex(
        (s) =>
          ["arrived", "in_progress", "upcoming", "return_in_progress"].includes(String(s.status || "")) ||
          (s.status === "failed" && s.return_state === "pending_return")
      );

  const enrichedStops = annotatedStops.map((s, idx) => ({
    ...s,
    is_current: idx === firstActiveIdx,
  }));

  const activeStops = enrichedStops.filter(
    (s) =>
      !s.hidden_from_active_deliveries &&
      !["cancelled", "returned"].includes(String(s.status || "").toLowerCase()) &&
      !["pending_return", "return_in_progress", "missing_reported"].includes(
        String(s.return_state || "").toLowerCase()
      )
  );

  const activeReturnTasks: WorkflowReturnTask[] = enrichedStops
    .filter(
      (s) =>
        s.return_state === "pending_return" ||
        s.return_state === "return_in_progress" ||
        s.status === "return_in_progress"
    )
    .map((s) => {
      const linkedPickup =
        (s.linked_stop_sequence != null
          ? enrichedStops.find((p) => Number(p.sequence) === Number(s.linked_stop_sequence))
          : null) || enrichedStops.find((p) => p.stop_type === "pickup");
      const missingIds = asStringArray(s.missing_parcel_ids);
      const missingSet = new Set(missingIds);
      const returnableParcelIds = (s.parcel_ids || []).filter((id) => !missingSet.has(String(id)));
      return {
        stop_sequence: Number(s.sequence),
        pickup_sequence: linkedPickup?.sequence != null ? Number(linkedPickup.sequence) : null,
        pair_id: s.pair_id || null,
        pair_label: s.pair_label || null,
        return_state: s.status === "return_in_progress" ? "return_in_progress" : String(s.return_state || "pending_return"),
        status_label: "Returning",
        return_destination: s.return_origin || null,
        original_pickup: linkedPickup
          ? {
              sequence: Number(linkedPickup.sequence),
              name: linkedPickup.name ?? null,
              address: linkedPickup.address ?? null,
              completed_at: linkedPickup.completed_at ?? null,
              proof_url: linkedPickup.proof_url ?? null,
            }
          : null,
        failed_dropoff: {
          sequence: Number(s.sequence),
          name: s.name ?? null,
          address: s.address ?? null,
          issue_type: s.issue_type ?? null,
          failure_reason: s.failure_reason ?? null,
          failed_at: (s.event_at as string | null) ?? null,
        },
        parcel_ids: returnableParcelIds,
        missing_parcel_ids: missingIds,
        return_instructions:
          "Navigate to return destination, scan returned item barcode/QR when available, capture handover photo, and confirm receiving person.",
      };
    });

  const archivedStops = enrichedStops.filter(
    (s) =>
      s.status === "cancelled" ||
      s.status === "returned" ||
      s.return_state === "missing_reported" ||
      (Boolean(s.hidden_from_active_deliveries) && s.status === "failed")
  );

  const hasActiveReturns = activeReturnTasks.length > 0;
  const hasActiveStops =
    !isAllCancelled &&
    enrichedStops.some((s) => ["upcoming", "arrived", "in_progress"].includes(String(s.status || "")));
  const isReturnedClosed =
    !hasActiveReturns &&
    !hasActiveStops &&
    enrichedStops.some((s) => s.status === "returned" || s.return_state === "returned");
  const isMissingClosed =
    !hasActiveReturns &&
    !hasActiveStops &&
    !enrichedStops.some((s) => s.status === "returned" || s.return_state === "returned") &&
    enrichedStops.some((s) => s.return_state === "missing_reported");

  const displayStatus = isAllCancelled
    ? "Cancelled"
    : hasActiveReturns
      ? "Returning"
      : isReturnedClosed
        ? "Returned to Origin"
        : isMissingClosed
          ? "Missing Parcel Reported"
          : String(trip.status || "Assigned");

  const isClosedTripStatus = ["Completed", "Delivered", "Cancelled", "Rejected"].includes(
    String(trip.status || "")
  );
  const isActiveTrip = Boolean(
    !isClosedTripStatus &&
      !isAllCancelled &&
      !isReturnedClosed &&
      !isMissingClosed &&
      (hasActiveReturns ||
        hasActiveStops ||
        ["Assigned", "Accepted", "Pickup Assigned", "Pickup Confirmed", "In Transit"].includes(
          String(trip.status || "")
        ) ||
        (String(trip.status || "") === "Delayed" && Number(trip.progress || 0) < 100))
  );

  const cancelledStop =
    enrichedStops.find((s) => s.status === "cancelled") ||
    (allFailedBeforePickup ? enrichedStops.find((s) => Boolean(s.failure_reason)) : undefined);
  const failedOrReturnedStop = enrichedStops.find(
    (s) =>
      s.status === "returned" ||
      s.return_state === "pending_return" ||
      s.return_state === "return_in_progress" ||
      s.return_state === "missing_reported" ||
      Boolean(s.failure_reason)
  );
  const returnConfirmedStop = enrichedStops.find(
    (s) => Boolean(s.return_info?.confirmed_at) || s.status === "returned"
  );

  const outcomeSummary: TripOutcomeSummary = {
    cancellation_reason: cancelledStop?.failure_reason || (isAllCancelled ? stripStopMeta(trip.delay_reason) || null : null),
    cancelled_at: cancelledStop?.completed_at || (cancelledStop?.event_at as string | null) || null,
    delivery_issue_reason: failedOrReturnedStop?.failure_reason || stripStopMeta(trip.delay_reason) || null,
    return_receiver_name:
      returnConfirmedStop?.return_info?.receiver_name || returnConfirmedStop?.receiver_name || null,
    return_proof_url:
      returnConfirmedStop?.return_info?.proof_url || returnConfirmedStop?.proof_url || null,
    return_scan_result: returnConfirmedStop?.return_info?.scan_result || null,
    return_scanned_barcodes: asStringArray(
      returnConfirmedStop?.return_info?.scanned_barcodes || returnConfirmedStop?.scanned_barcodes
    ),
    scan_fallback_reason: returnConfirmedStop?.return_info?.scan_fallback_reason || null,
    returned_at:
      returnConfirmedStop?.return_info?.confirmed_at || returnConfirmedStop?.completed_at || null,
    missing_parcel_ids: Array.from(
      new Set(enrichedStops.flatMap((s) => asStringArray(s.missing_parcel_ids)))
    ),
    returned_parcel_ids: Array.from(
      new Set(enrichedStops.flatMap((s) => asStringArray(s.returned_parcel_ids)))
    ),
  };

  const currentStop = firstActiveIdx >= 0 ? enrichedStops[firstActiveIdx] : null;
  return {
    stops: enrichedStops,
    active_stops: activeStops,
    active_return_tasks: activeReturnTasks,
    archived_stops: archivedStops,
    trip_history: tripHistory,
    outcome_summary: outcomeSummary,
    display_status: displayStatus,
    is_active_trip: isActiveTrip,
    has_active_returns: hasActiveReturns,
    current_stop: currentStop,
  };
}

export function getTripDisplayStatus(trip: Record<string, unknown> | null | undefined): string {
  if (!trip) return "Unknown";
  return String(trip.display_status || trip.status || "Assigned");
}

export function isTripReturningWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  if (trip.has_active_returns === true) return true;
  if (Array.isArray(trip.active_return_tasks) && trip.active_return_tasks.length > 0) return true;
  return /returning/i.test(getTripDisplayStatus(trip)) && !/returned to origin/i.test(getTripDisplayStatus(trip));
}

export function isTripReturnedWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  return /^returned(\s+to\s+origin)?$/i.test(getTripDisplayStatus(trip).trim());
}

export function isTripCancelledWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  return /cancelled|canceled|rejected|failed/i.test(getTripDisplayStatus(trip));
}

export function isTripMissingWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  return /missing parcel/i.test(getTripDisplayStatus(trip));
}

export function isTripCompletedWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  return /^(completed|delivered|finished)$/i.test(getTripDisplayStatus(trip).trim());
}

export function isTripActiveWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  if (typeof trip.is_active_trip === "boolean") return trip.is_active_trip;
  if (isTripReturningWorkflow(trip)) return true;
  if (
    isTripCompletedWorkflow(trip) ||
    isTripCancelledWorkflow(trip) ||
    isTripReturnedWorkflow(trip) ||
    isTripMissingWorkflow(trip)
  ) {
    return false;
  }
  if (String(trip.status || "").trim() === "Delayed" && Number(trip.progress || 0) >= 100) {
    return false;
  }
  return true;
}

export function isTripClosedHistoryWorkflow(trip: Record<string, unknown> | null | undefined): boolean {
  if (!trip) return false;
  return !isTripActiveWorkflow(trip);
}

export function tripStatusBadgeClass(statusValue: unknown): string {
  const s = String(statusValue || "").trim().toLowerCase();
  if (s === "returning") return "border-amber-200 bg-amber-50 text-amber-800";
  if (s === "returned to origin" || s === "returned") return "border-sky-200 bg-sky-50 text-sky-800";
  if (s.includes("missing")) return "border-rose-200 bg-rose-50 text-rose-700";
  if (/completed|delivered|finished/.test(s)) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (/cancelled|canceled|rejected|failed/.test(s)) return "border-rose-200 bg-rose-50 text-rose-700";
  if (/delayed|late|issue/.test(s)) return "border-amber-200 bg-amber-50 text-amber-800";
  if (/in transit|in_transit|pickup confirmed|active/.test(s)) return "border-pink-200 bg-pink-50 text-[#a30040]";
  return "border-slate-200 bg-slate-50 text-slate-700";
}
