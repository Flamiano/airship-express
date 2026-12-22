import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";
import { parseSecurityPolicy } from "../../lib/securityPolicy";
import { deliverySlotLabels, normalizeDeliverySchedule } from "../../lib/deliverySchedule";

export const dynamic = "force-dynamic";

const GENERAL_FIELDS = new Set([
  "systemName", "language", "timezone", "dateFormat", "timeFormat",
  "currency", "distanceUnit", "weightUnit", "volumeUnit", "landingPage",
]);
const ORGANIZATION_FIELDS = new Set(["companyName", "companyAddress", "contactEmail", "contactPhone", "description"]);

function validateConfig(value: unknown, allowedFields: Set<string>): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0 || entries.some(([key, item]) => !allowedFields.has(key) || typeof item !== "string" || item.length > 500)) return null;
  const config = Object.fromEntries(entries.map(([key, item]) => [key, String(item).trim()]));
  if (config.systemName !== undefined && !config.systemName) return null;
  if (config.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.contactEmail)) return null;
  if (config.currency && !["PHP", "USD", "EUR", "JPY"].includes(config.currency)) return null;
  if (config.distanceUnit && !["km", "mi"].includes(config.distanceUnit)) return null;
  if (config.weightUnit && !["kg", "lb"].includes(config.weightUnit)) return null;
  if (config.volumeUnit && !["L", "gal"].includes(config.volumeUnit)) return null;
  if (config.timeFormat && !["12-hour", "24-hour"].includes(config.timeFormat)) return null;
  if (config.dateFormat && !["MM/DD/YYYY", "DD/MM/YYYY", "YYYY-MM-DD"].includes(config.dateFormat)) return null;
  if (config.language && config.language !== "English") return null;
  if (config.timezone && !["Asia/Manila", "UTC"].includes(config.timezone)) return null;
  if (config.landingPage && !["Role dashboard", "Operations center"].includes(config.landingPage)) return null;
  if (config.companyName !== undefined && !config.companyName.trim()) return null;
  return config;
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;

  const supabase = auth.context.serviceClient;
  const [{ data: settings, error: settingsError }, auditResult, roleAuditResult] = await Promise.all([
    supabase.from("ftm_system_settings").select("category, config, updated_at, updated_by").order("category"),
    auth.context.user.role === "admin"
      ? supabase.from("ftm_system_settings_audit").select("id, category, action, actor_id, created_at").order("created_at", { ascending: false }).limit(100)
      : Promise.resolve({ data: [], error: null }),
    auth.context.user.role === "admin"
      ? supabase.from("role_change_audit").select("id, changed_by, target_user, old_role, new_role, created_at").order("created_at", { ascending: false }).limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const error = settingsError || auditResult.error || roleAuditResult.error;
  if (error) {
    const missing = /ftm_system_settings/i.test(error.message) && /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: missing ? "System Settings database migration is required." : "Unable to load system settings.", details: error.message }, { status: missing ? 503 : 500 });
  }
  const roleAudit = (roleAuditResult.data || []).map((entry) => ({
    id: `role-${entry.id}`,
    category: "roles",
    action: `Role changed · ${entry.old_role || "unassigned"} → ${entry.new_role} · user ${entry.target_user}`,
    actor_id: entry.changed_by,
    created_at: entry.created_at,
  }));
  return NextResponse.json({ settings: settings || [], audit: [...(auditResult.data || []), ...roleAudit].sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()).slice(0, 100) });
}

export async function PATCH(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  let body: { category?: unknown; config?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (body.category !== "general" && body.category !== "organization" && body.category !== "security" && body.category !== "transportation") return NextResponse.json({ error: "Unsupported settings category." }, { status: 400 });
  const category = body.category;
  let config: Record<string, unknown> | null;
  if (category === "security") {
    const input = body.config;
    if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Invalid security policy." }, { status: 400 });
    const parsed = parseSecurityPolicy(input as Record<string, unknown>);
    if (!Object.keys(parsed).length || Object.keys(parsed).length !== Object.keys(input).length) return NextResponse.json({ error: "Unsupported security policy value." }, { status: 400 });
    const { data: existing, error } = await auth.context.serviceClient.from("ftm_system_settings").select("config").eq("category", "security").maybeSingle();
    if (error) return NextResponse.json({ error: "Unable to load the saved security policy." }, { status: 503 });
    config = { ...existing?.config, ...Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value)])) };
  } else if (category === "transportation") {
    const input = body.config;
    if (!input || typeof input !== "object" || Array.isArray(input)) return NextResponse.json({ error: "Invalid delivery schedule." }, { status: 400 });
    const raw = input as Record<string, unknown>;
    const validDates = (dates: unknown) => Array.isArray(dates) && dates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(String(date)));
    const validHolidays = Array.isArray(raw.holidays) && raw.holidays.every((item) => item && typeof item === "object" && /^\d{4}-\d{2}-\d{2}$/.test(String((item as Record<string, unknown>).date || "")) && String((item as Record<string, unknown>).label || "").trim().length <= 80);
    if (!Array.isArray(raw.operatingDays) || raw.operatingDays.length === 0 || raw.operatingDays.some((day) => !Number.isInteger(day) || Number(day) < 0 || Number(day) > 6)
      || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.startTime)) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.endTime))
      || ![30, 60, 90, 120, 180, 240].includes(Number(raw.slotDurationMinutes)) || !Number.isInteger(raw.capacityPerSlot) || Number(raw.capacityPerSlot) < 1 || Number(raw.capacityPerSlot) > 100
      || !validDates(raw.blockedDates) || !validHolidays || !Array.isArray(raw.blockedSlots) || raw.blockedSlots.some((slot) => typeof slot !== "string")) return NextResponse.json({ error: "Check operating days, hours, capacity, holidays, and blocked dates." }, { status: 400 });
    const [startHour, startMinute] = String(raw.startTime).split(":").map(Number);
    const [endHour, endMinute] = String(raw.endTime).split(":").map(Number);
    if (startHour * 60 + startMinute >= endHour * 60 + endMinute) return NextResponse.json({ error: "Closing time must be later than opening time." }, { status: 400 });
    const normalized = normalizeDeliverySchedule(raw);
    const generatedSlots = deliverySlotLabels({ ...normalized, blockedSlots: [] });
    if (generatedSlots.length === 0) return NextResponse.json({ error: "Operating hours must fit at least one complete delivery slot." }, { status: 400 });
    if (normalized.blockedSlots.some((slot) => !generatedSlots.includes(slot))) return NextResponse.json({ error: "Unavailable time slots must fall within the configured operating hours." }, { status: 400 });
    config = normalized as unknown as Record<string, unknown>;
  } else {
    config = validateConfig(body.config, category === "general" ? GENERAL_FIELDS : ORGANIZATION_FIELDS);
  }
  if (!config) return NextResponse.json({ error: "Settings contain an unsupported value or invalid format." }, { status: 400 });

  const { data, error } = await auth.context.serviceClient.rpc("ftm_save_system_setting", {
    p_category: category,
    p_config: config,
    p_actor_id: auth.context.user.id,
  });
  if (error) {
    const missing = /ftm_save_system_setting|ftm_system_settings/i.test(error.message) && /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: missing ? "System Settings database migration is required." : "Unable to save settings.", details: error.message }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ setting: data });
}
