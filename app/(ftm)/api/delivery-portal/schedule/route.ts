import { NextResponse } from "next/server";
import { authenticateDepartmentPortalRequest } from "../../../lib/server/ftmDepartmentPortalAuth";
import { deliverySlotLabels, normalizeDeliverySchedule } from "../../../lib/deliverySchedule";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;

  const url = new URL(request.url);
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  if (!start || !end || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return NextResponse.json({ error: "A valid calendar date range is required." }, { status: 400 });
  }
  if (Date.parse(`${end}T00:00:00Z`) < Date.parse(`${start}T00:00:00Z`) || Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) > 93 * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ error: "The delivery calendar range must cover 93 days or fewer." }, { status: 400 });
  }

  const service = auth.context.serviceClient;
  const [{ data: saved, error: settingsError }, { data: bookings, error: bookingsError }] = await Promise.all([
    service.from("ftm_system_settings").select("config").eq("category", "transportation").maybeSingle(),
    service.from("bookings").select("id, pickup_date, status, booking_type, special_instructions")
      .gte("pickup_date", start).lte("pickup_date", end)
      .in("booking_type", ["Department Delivery Request", "Business Parcel"]),
  ]);
  if (settingsError || bookingsError) {
    return NextResponse.json({ error: "Unable to load delivery schedule availability." }, { status: 503 });
  }

  const config = normalizeDeliverySchedule(saved?.config);
  const slotLabels = deliverySlotLabels(config);
  const counts: Record<string, Record<string, number>> = {};
  for (const booking of bookings || []) {
    if (["cancelled", "canceled", "rejected", "declined"].includes(String(booking.status || "").toLowerCase())) continue;
    let envelope: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(String(booking.special_instructions || "{}")) as { data?: Record<string, unknown> };
      envelope = parsed.data || parsed;
    } catch { /* Legacy bookings may not have a request envelope. */ }
    const date = String(envelope.requested_delivery_date || booking.pickup_date || "").slice(0, 10);
    const slot = String(envelope.preferred_delivery_time || "");
    if (!date || !slotLabels.includes(slot)) continue;
    counts[date] ||= {};
    counts[date][slot] = (counts[date][slot] || 0) + 1;
  }

  return NextResponse.json({ config, slots: slotLabels, counts, server_time: new Date().toISOString() }, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
