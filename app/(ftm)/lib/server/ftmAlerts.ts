import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripStopMeta } from "../tripWorkflow";

type AlertRecord = Record<string, unknown> & { metadata?: Record<string, unknown> | null };
const SEVERITIES = new Set(["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"]);

function normalizeSeverity(value: unknown, fallback = "MEDIUM") {
  const normalized = String(value || "").trim().toUpperCase();
  return SEVERITIES.has(normalized) ? normalized : fallback;
}

function normalizeStatus(value: unknown) {
  return String(value || "ACTIVE").trim().toUpperCase();
}

function incidentToAlert(incident: AlertRecord) {
  const type = String(incident.incident_type || incident.type || "OTHER").toUpperCase();
  const severity = /SOS|EMERGENCY|ACCIDENT|THEFT/.test(type) ? "CRITICAL" : /BREAKDOWN|UNSAFE|SAFETY/.test(type) ? "HIGH" : /DELAY|ROUTE/.test(type) ? "MEDIUM" : "LOW";
  return {
    alert_type: type,
    category: "SAFETY",
    severity,
    title: incident.title || `${type.replace(/_/g, " ")} reported`,
    message: incident.description || incident.details || "Safety incident reported.",
    source_type: "INCIDENT_REPORT",
    source_id: String(incident.id),
    driver_id: incident.driver_id || null,
    vehicle_id: incident.vehicle_id || null,
    trip_id: incident.trip_id || null,
    booking_id: incident.booking_id || null,
    action_required: severity === "CRITICAL" || severity === "HIGH",
    metadata: {
      reason: incident.description || incident.details || null,
      photo_url: incident.photo_url || incident.evidence_url || null,
      reported_at: incident.reported_at || incident.created_at || null,
      reported_by: incident.reported_by || incident.created_by || null,
      location: incident.location || incident.address || null,
      latitude: incident.latitude ?? null,
      longitude: incident.longitude ?? null,
      injury_details: incident.injury_details || incident.injuries || null,
      damage_details: incident.damage_details || incident.damage_description || null,
      investigation_status: incident.investigation_status || incident.status || null,
      corrective_actions: incident.corrective_actions || null,
      resolution_details: incident.resolution_details || incident.resolution_notes || null,
    },
  };
}

function notificationToAlert(notification: AlertRecord) {
  const type = String(notification.notification_type || notification.type || "NOTIFICATION").toUpperCase();
  const text = `${notification.title || ""} ${notification.message || ""}`.toLowerCase();
  const severity = /emergency|sos|critical/.test(text) ? "CRITICAL" : /overdue|breakdown|failed/.test(text) ? "HIGH" : /warning|delay|maintenance/.test(text) ? "MEDIUM" : "INFO";
  return {
    alert_type: type,
    category: /MAINT|SERVICE/.test(type) || /maintenance|service/.test(text) ? "MAINTENANCE" : "OPERATIONS",
    severity,
    status: notification.is_read ? "ACKNOWLEDGED" : "ACTIVE",
    title: notification.title || "Operational notification",
    message: notification.message || "Notification requires review.",
    source_type: "NOTIFICATION",
    source_id: String(notification.id),
    driver_id: notification.user_id || null,
    action_required: severity !== "INFO",
    metadata: { reason: notification.message || notification.title || null, is_read: Boolean(notification.is_read), notification_type: type },
  };
}

function maintenanceToAlert(record: AlertRecord) {
  const status = String(record.status || "").toLowerCase();
  const dueDate = typeof record.due_date === "string" ? new Date(record.due_date) : null;
  const overdue = /overdue|past due|expired/.test(status) || Boolean(dueDate && dueDate < new Date());
  const reason = record.description || record.notes || `Maintenance is ${overdue ? "overdue" : "due"}.`;
  return {
    alert_type: overdue ? "MAINTENANCE_OVERDUE" : "MAINTENANCE_DUE",
    category: "MAINTENANCE",
    severity: overdue ? "HIGH" : "MEDIUM",
    title: record.title || record.maintenance_type || "Maintenance notification",
    message: reason,
    source_type: "MAINTENANCE_HISTORY",
    source_id: String(record.id),
    vehicle_id: record.vehicle_id || null,
    action_required: true,
    metadata: { reason, due_date: record.due_date || null, status: record.status || null, mileage: record.mileage || null },
  };
}

function tripEventToAlert(ev: AlertRecord, tripById: Map<string, AlertRecord>) {
  const rawStatus = String(ev.status || "").trim();
  if (!/cancel|fail|missing|return/i.test(rawStatus)) return null;
  const tripId = String(ev.trip_id || "");
  const trip = tripById.get(tripId) || {};
  const cleanMsg = stripStopMeta(ev.remarks) || `Trip ${tripId}: ${rawStatus}`;
  const isResolved = /return confirmed|pickup cancelled|auto-cancelled/i.test(rawStatus);
  const severity = /missing|cancelled/i.test(rawStatus) ? "HIGH" : /failed|return in progress/i.test(rawStatus) ? "MEDIUM" : "INFO";
  return {
    alert_type: `TRIP_EVENT_${rawStatus.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`,
    category: "OPERATIONS",
    severity,
    status: isResolved ? "RESOLVED" : "ACTIVE",
    title: rawStatus,
    message: cleanMsg,
    source_type: "TRIP_EXCEPTION_EVENT",
    source_id: String(ev.id || `${tripId}:${rawStatus}:${ev.created_at || ""}`),
    driver_id: trip.driver_id || null,
    vehicle_id: trip.vehicle_id || null,
    trip_id: tripId || null,
    booking_id: trip.booking_id || null,
    action_required: !isResolved,
    action_url: isResolved ? "/vrds/history" : "/vrds/missions",
    metadata: {
      reason: cleanMsg,
      status: rawStatus,
      reported_at: ev.created_at || null,
    },
  };
}

function tripToAlert(trip: AlertRecord) {
  const status = String(trip.status || "UNKNOWN").trim().toUpperCase();
  const isClosedReturnedOrMissing = status === "DELAYED" && Number(trip.progress || 0) >= 100;
  const needsAction = !isClosedReturnedOrMissing && /DELAY|LATE|CANCEL|REJECT|UNAVAILABLE|FAILED/.test(status);
  return {
    alert_type: `TRIP_${status}`,
    category: "OPERATIONS",
    severity: needsAction ? (/CANCEL|FAILED|UNAVAILABLE/.test(status) ? "HIGH" : "MEDIUM") : "INFO",
    status: status === "COMPLETED" || status === "CANCELLED" || isClosedReturnedOrMissing ? "RESOLVED" : "ACTIVE",
    title: isClosedReturnedOrMissing
      ? "Trip closed (Returned / Exception archived)"
      : `Trip ${status.replace(/_/g, " ").toLowerCase()}`,
    message: `Trip ${trip.id} is ${String(trip.status || "unknown").toLowerCase()}.`,
    source_type: "TRIP_STATUS",
    source_id: `${trip.id}:${status}`,
    driver_id: trip.driver_id || null,
    vehicle_id: trip.vehicle_id || null,
    trip_id: trip.id || null,
    booking_id: trip.booking_id || null,
    action_required: needsAction,
    action_url: status === "CANCELLED" || isClosedReturnedOrMissing ? "/vrds/history" : "/vrds/missions",
    metadata: { reason: `Trip status changed to ${String(trip.status || "unknown").toLowerCase()}.`, status, progress: trip.progress ?? null, updated_at: trip.updated_at || null },
  };
}

function vehicleToAlert(vehicle: AlertRecord) {
  const status = String(vehicle.status || vehicle.availability || "").trim().toUpperCase();
  if (!/MAINTENANCE|UNAVAILABLE|OUT_OF_SERVICE|BREAKDOWN|OFFLINE/.test(status)) return null;
  const currentStatus = String(vehicle.status || vehicle.availability).toLowerCase();
  return {
    alert_type: `VEHICLE_${status}`,
    category: "FLEET",
    severity: /BREAKDOWN|OUT_OF_SERVICE|UNAVAILABLE/.test(status) ? "HIGH" : "MEDIUM",
    title: `Vehicle ${status.replace(/_/g, " ").toLowerCase()}`,
    message: `Vehicle ${vehicle.plate_number || vehicle.id} is ${currentStatus}.`,
    source_type: "VEHICLE_STATUS",
    source_id: `${vehicle.id}:${status}`,
    vehicle_id: vehicle.id || null,
    action_required: true,
    action_url: "/fvm",
    metadata: { reason: `Vehicle status is ${currentStatus}.`, status, plate_number: vehicle.plate_number || null },
  };
}

function isMissingAlertsTable(error: { message?: string } | null) {
  return Boolean(error && /schema cache|relation .*alerts|table .*alerts/i.test(error.message || ""));
}

async function syncSourceAlerts(supabase: SupabaseClient) {
  const results = await Promise.all([
    supabase.from("incident_reports").select("*").order("created_at", { ascending: false }).limit(200),
    supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(200),
    supabase.from("maintenance_history").select("*").order("created_at", { ascending: false }).limit(200),
    supabase.from("trips").select("id, booking_id, vehicle_id, driver_id, status, progress, updated_at").order("updated_at", { ascending: false }).limit(200),
    supabase.from("vehicles").select("id, plate_number, status, availability, updated_at").order("updated_at", { ascending: false }).limit(200),
    supabase.from("trip_events").select("id, trip_id, status, remarks, created_at").order("created_at", { ascending: false }).limit(200),
  ]);
  const sources: AlertRecord[] = [];
  if (!results[0].error) sources.push(...(results[0].data || []).map(incidentToAlert));
  if (!results[1].error) sources.push(...(results[1].data || []).map(notificationToAlert));
  if (!results[2].error) sources.push(...(results[2].data || []).map(maintenanceToAlert));
  const tripMap = new Map(((results[3].data || []) as AlertRecord[]).map((t) => [String(t.id), t]));
  if (!results[3].error) sources.push(...(results[3].data || []).map(tripToAlert));
  if (!results[4].error) {
    const vehicleAlerts = (results[4].data || [])
      .map(vehicleToAlert)
      .filter((alert): alert is NonNullable<ReturnType<typeof vehicleToAlert>> => alert !== null);
    sources.push(...vehicleAlerts);
  }
  if (!results[5].error) {
    const evAlerts = ((results[5].data || []) as AlertRecord[])
      .map((ev) => tripEventToAlert(ev, tripMap))
      .filter((a): a is NonNullable<ReturnType<typeof tripEventToAlert>> => a !== null);
    sources.push(...evAlerts);
  }
  const valid = sources.filter((source): source is AlertRecord => source !== null);
  if (!valid.length) return [];
  const { error } = await supabase.from("alerts").upsert(valid, { onConflict: "source_type,source_id", ignoreDuplicates: false });
  if (error && !isMissingAlertsTable(error)) throw error;
  if (error) console.warn("Alerts migration is not applied; serving source events until public.alerts exists.");
  return valid;
}

function fallbackAlert(source: AlertRecord): AlertRecord {
  return {
    ...source,
    id: `${source.source_type}:${source.source_id}`,
    status: source.status || "ACTIVE",
    created_at: source.metadata?.reported_at || source.metadata?.updated_at || new Date().toISOString(),
    updated_at: source.metadata?.updated_at || null,
  };
}

export async function listAlerts(
  supabase: SupabaseClient,
  filter: { status?: string | null; category?: string | null; severity?: string | null; userId: string; role: string; limit?: string | null; offset?: string | null },
) {
  const sourceAlerts = await syncSourceAlerts(supabase);
  const limit = Math.min(Number(filter.limit) || 100, 200);
  const offset = Number(filter.offset) || 0;
  let query = supabase.from("alerts").select("*").order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  if (filter.status) query = query.eq("status", normalizeStatus(filter.status));
  if (filter.category) query = query.eq("category", String(filter.category).toUpperCase());
  if (filter.severity) query = query.eq("severity", normalizeSeverity(filter.severity));
  if (filter.role === "driver") query = query.eq("driver_id", filter.userId);
  const { data, error } = await query;
  if (error && !isMissingAlertsTable(error)) throw error;
  if (!error) return data || [];
  return sourceAlerts.map(fallbackAlert)
    .filter((alert) => filter.role !== "driver" || alert.driver_id === filter.userId)
    .filter((alert) => !filter.status || alert.status === normalizeStatus(filter.status))
    .filter((alert) => !filter.category || alert.category === String(filter.category).toUpperCase())
    .filter((alert) => !filter.severity || alert.severity === normalizeSeverity(filter.severity))
    .slice(offset, offset + limit);
}

export async function transitionAlert(supabase: SupabaseClient, id: string, status: string, actorId: string) {
  const nextStatus = normalizeStatus(status);
  const syntheticPrefix = "NOTIFICATION:";
  if (id.startsWith(syntheticPrefix)) {
    const notificationId = id.slice(syntheticPrefix.length);
    if (!notificationId) throw new Error("Notification ID is missing.");
    const { data: notification, error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", notificationId)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!notification) throw new Error("Notification not found.");
    return {
      ...fallbackAlert(notificationToAlert(notification as AlertRecord)),
      id,
      status: nextStatus,
      updated_at: new Date().toISOString(),
      acknowledged_by: actorId,
    };
  }
  const { data: current, error: readError } = await supabase.from("alerts").select("*").eq("id", id).maybeSingle();
  if (readError || !current) throw readError || new Error("Alert not found");
  const now = new Date().toISOString();
  const patch: AlertRecord = { status: nextStatus, updated_at: now };
  if (nextStatus === "ACKNOWLEDGED") Object.assign(patch, { acknowledged_at: now, acknowledged_by: actorId });
  if (nextStatus === "RESOLVED" || nextStatus === "DISMISSED") Object.assign(patch, { resolved_at: now, resolved_by: actorId });
  const { data, error } = await supabase.from("alerts").update(patch).eq("id", id).select("*").single();
  if (error) throw error;
  const { error: historyError } = await supabase.from("alert_history").insert({
    alert_id: id,
    actor_id: actorId,
    action: nextStatus,
    previous_status: current.status,
    new_status: nextStatus,
    description: `Alert status changed from ${current.status} to ${nextStatus}.`,
  });
  if (historyError) console.warn("Alert history insert failed:", historyError.message);
  return data;
}

export async function listAlertHistory(supabase: SupabaseClient, userId: string, role: string, limitValue?: string | null, offsetValue?: string | null) {
  const limit = Math.min(Number(limitValue) || 100, 200);
  const offset = Number(offsetValue) || 0;
  const { data, error } = await supabase.from("alert_history").select("*, alerts(title,category,severity,source_type,source_id,driver_id)")
    .order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  if (error) {
    if (isMissingAlertsTable(error) || /relation .*alert_history|table .*alert_history/i.test(error.message)) return [];
    throw error;
  }
  if (role !== "driver") return data || [];
  return (data || []).filter((entry) => entry.alerts?.driver_id === userId);
}

type SystemActivity = {
  id: string;
  timestamp: string | null;
  category: string;
  action: string;
  description: string;
  module: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  related_id: string | null;
  previous_value: string | null;
  new_value: string | null;
  href: string | null;
};

export async function listSystemHistory(supabase: SupabaseClient, userId: string, role: string) {
  const isDriver = role === "driver";
  const [alertResult, tripEventResult, supplyEventResult, roleAuditResult, maintenanceAuditResult, costAuditResult, tripsResult, supplyItemsResult] = await Promise.all([
    supabase.from("alert_history").select("*, alerts(title,category,severity,source_type,source_id,driver_id,vehicle_id,trip_id,booking_id)").order("created_at", { ascending: false }).limit(500),
    supabase.from("trip_events").select("*").order("created_at", { ascending: false }).limit(500),
    supabase.from("trip_supply_item_events").select("*").order("created_at", { ascending: false }).limit(500),
    role === "admin"
      ? supabase.from("role_change_audit").select("*").order("created_at", { ascending: false }).limit(300)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("maintenance_automation_audit").select("*").limit(500),
    supabase.from("maintenance_cost_audit").select("*").limit(300),
    supabase.from("trips").select("id,driver_id,booking_id,route_plan_id,vehicle_id").limit(2000),
    supabase.from("trip_supply_items").select("id,item_name,trip_id").limit(2000),
  ]);

  const tripRows = tripsResult.error ? [] : (tripsResult.data || []) as AlertRecord[];
  const driverVehicleIds = new Set(tripRows.filter((trip) => String(trip.driver_id || "") === userId).map((trip) => String(trip.vehicle_id || "")).filter(Boolean));
  const tripById = new Map(tripRows.map((trip) => [String(trip.id), trip]));
  const supplyItems = supplyItemsResult.error ? [] : (supplyItemsResult.data || []) as AlertRecord[];
  const supplyItemById = new Map(supplyItems.map((item) => [String(item.id), item]));
  const activities: SystemActivity[] = [];
  const unavailableSources: string[] = [];
  const noteUnavailable = (label: string, error: { message?: string } | null) => {
    if (error) unavailableSources.push(label);
  };

  noteUnavailable("Alert lifecycle", alertResult.error);
  noteUnavailable("Trip events", tripEventResult.error);
  noteUnavailable("Supply trip events", supplyEventResult.error);
  noteUnavailable("Maintenance audit", maintenanceAuditResult.error);
  noteUnavailable("Maintenance cost audit", costAuditResult.error);
  if (role === "admin" && roleAuditResult.error) noteUnavailable("Role changes", roleAuditResult.error);

  for (const entry of (alertResult.data || []) as AlertRecord[]) {
    const alert = entry.alerts && typeof entry.alerts === "object" ? entry.alerts as AlertRecord : {};
    if (isDriver && String(alert.driver_id || "") !== userId) continue;
    const previous = entry.previous_status == null ? null : String(entry.previous_status);
    const next = entry.new_status == null ? null : String(entry.new_status);
    activities.push({
      id: `alert:${String(entry.id)}`,
      timestamp: entry.created_at ? String(entry.created_at) : null,
      category: String(alert.category || "Notifications"),
      action: String(entry.action || "Alert update"),
      description: String(entry.description || `${entry.action || "Alert updated"}: ${alert.title || "Operational alert"}`),
      module: "Alerts",
      actor_id: entry.actor_id ? String(entry.actor_id) : null,
      actor_name: null,
      actor_role: null,
      related_id: entry.alert_id ? String(entry.alert_id) : null,
      previous_value: previous,
      new_value: next,
      href: alert.source_type === "INCIDENT_REPORT" ? "/driver/safety" : alert.category === "MAINTENANCE" ? "/fvm/maintenance" : alert.vehicle_id ? `/fvm/inventory?vehicle=${encodeURIComponent(String(alert.vehicle_id))}` : alert.booking_id ? "/vrds/missions?tab=assignment" : alert.trip_id ? "/vrds/missions" : "/alerts",
    });
  }

  for (const entry of (tripEventResult.data || []) as AlertRecord[]) {
    const tripId = String(entry.trip_id || "");
    const trip = tripById.get(tripId);
    if (isDriver && (!trip || String(trip.driver_id || "") !== userId)) continue;
    const cleanDesc = stripStopMeta(entry.remarks) || `Trip ${tripId} status recorded as ${String(entry.status || "updated").replace(/_/g, " ")}.`;
    activities.push({
      id: `trip:${String(entry.id)}`,
      timestamp: entry.created_at ? String(entry.created_at) : null,
      category: "Transport",
      action: String(entry.status || "Trip update"),
      description: cleanDesc,
      module: "Trips",
      actor_id: entry.created_by ? String(entry.created_by) : null,
      actor_name: null,
      actor_role: null,
      related_id: tripId || null,
      previous_value: null,
      new_value: String(entry.status || "") || null,
      href: /cancel|return confirming|return confirmed/i.test(String(entry.status || "")) ? "/vrds/history" : "/vrds/missions",
    });
  }

  for (const entry of (supplyEventResult.data || []) as AlertRecord[]) {
    const tripId = String(entry.trip_id || "");
    const trip = tripById.get(tripId);
    if (isDriver && (!trip || String(trip.driver_id || "") !== userId)) continue;
    const item = supplyItemById.get(String(entry.supply_item_id || ""));
    activities.push({
      id: `supply:${String(entry.id)}`,
      timestamp: entry.created_at ? String(entry.created_at) : null,
      category: "Supply delivery",
      action: String(entry.status || "Supply update"),
      description: `${item?.item_name || "Supply item"}${entry.remarks ? `  -  ${String(entry.remarks)}` : ` marked ${String(entry.status || "updated").replace(/_/g, " ")}.`}`,
      module: "Supply Operations",
      actor_id: entry.created_by ? String(entry.created_by) : null,
      actor_name: null,
      actor_role: null,
      related_id: tripId || String(entry.supply_item_id || "") || null,
      previous_value: null,
      new_value: String(entry.status || "") || null,
      href: "/vrds/supply-operations",
    });
  }

  for (const entry of (roleAuditResult.data || []) as AlertRecord[]) {
    activities.push({
      id: `role:${String(entry.id)}`,
      timestamp: entry.created_at ? String(entry.created_at) : null,
      category: "Access control",
      action: "Role changed",
      description: `User ${String(entry.target_user || "not recorded")} changed role from ${String(entry.old_role || "not recorded")} to ${String(entry.new_role || "not recorded")}.`,
      module: "User accounts",
      actor_id: entry.changed_by ? String(entry.changed_by) : null,
      actor_name: null,
      actor_role: null,
      related_id: entry.target_user ? String(entry.target_user) : null,
      previous_value: entry.old_role ? String(entry.old_role) : null,
      new_value: entry.new_role ? String(entry.new_role) : null,
      href: "/users",
    });
  }

  for (const entry of (maintenanceAuditResult.data || []) as AlertRecord[]) {
    if (isDriver && !driverVehicleIds.has(String(entry.vehicle_id || ""))) continue;
    const details = entry.details && typeof entry.details === "object" ? entry.details as AlertRecord : {};
    activities.push({
      id: `maintenance:${String(entry.id || entry.event_key)}`,
      timestamp: String(entry.calculated_at || entry.created_at || entry.updated_at || "") || null,
      category: "Maintenance",
      action: String(entry.source || "Maintenance evaluation").replace(/_/g, " "),
      description: `${String(details.maintenance_type || "Vehicle maintenance")}  -  ${String(details.work_performed || entry.attention_status || "Maintenance status evaluated")}`,
      module: "Fleet maintenance",
      actor_id: entry.actor_id ? String(entry.actor_id) : null,
      actor_name: null,
      actor_role: null,
      related_id: String(details.maintenance_record_id || entry.source_id || "") || null,
      previous_value: details.previous_status ? String(details.previous_status) : null,
      new_value: details.current_status ? String(details.current_status) : entry.attention_status ? String(entry.attention_status) : null,
      href: entry.vehicle_id ? `/fvm/inventory?vehicle=${encodeURIComponent(String(entry.vehicle_id))}` : "/fvm/maintenance",
    });
  }

  for (const entry of (costAuditResult.data || []) as AlertRecord[]) {
    if (isDriver) continue;
    activities.push({
      id: `maintenance-cost:${String(entry.id)}`,
      timestamp: String(entry.changed_at || entry.created_at || "") || null,
      category: "Maintenance cost",
      action: String(entry.action || "Cost updated"),
      description: String(entry.description || `Maintenance cost review ${entry.new_status ? `changed to ${entry.new_status}` : "updated"}.`),
      module: "Fleet maintenance",
      actor_id: entry.actor_id ? String(entry.actor_id) : null,
      actor_name: null,
      actor_role: null,
      related_id: entry.maintenance_record_id ? String(entry.maintenance_record_id) : null,
      previous_value: entry.previous_status ? String(entry.previous_status) : null,
      new_value: entry.new_status ? String(entry.new_status) : null,
      href: "/fvm/maintenance",
    });
  }

  const actorIds = [...new Set(activities.map((activity) => activity.actor_id).filter((id): id is string => Boolean(id)))];
  if (actorIds.length) {
    const { data: users, error } = await supabase.from("users").select("id,full_name,email,role").in("id", actorIds);
    if (!error) {
      const userById = new Map((users || []).map((user) => [String(user.id), user]));
      activities.forEach((activity) => {
        const actor = activity.actor_id ? userById.get(activity.actor_id) : null;
        activity.actor_name = actor?.full_name || actor?.email || null;
        activity.actor_role = actor?.role ? String(actor.role) : null;
      });
    } else noteUnavailable("Activity users", error);
  }

  activities.sort((a, b) => (Date.parse(b.timestamp || "") || 0) - (Date.parse(a.timestamp || "") || 0));
  return { activities, unavailable_sources: [...new Set(unavailableSources)] };
}
