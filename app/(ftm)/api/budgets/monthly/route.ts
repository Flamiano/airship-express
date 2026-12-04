import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
const categories = new Set(["fuel", "preventive_maintenance", "corrective_maintenance", "breakdown_emergency", "parts_tires_batteries", "vehicle_servicing", "driver_allowances", "tolls_parking", "other"]);
const roles = (role: string) => role === "admin" || role === "finance";
const str = (value: unknown, limit = 2000) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const dateOk = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "costAnalysis", "view")) return NextResponse.json({ error: "Permission denied: costAnalysis.view" }, { status: 403 });
  let query = context.serviceClient.from("ftm_monthly_budget_requests").select("*").order("period_start", { ascending: false });
  if (!roles(context.user.role)) query = query.eq("requester_id", context.user.id);
  const { data: requests, error } = await query;
  if (error) return NextResponse.json({ error: `Unable to load monthly Finance budgets: ${error.message}` }, { status: 503 });
  const ids = (requests || []).map((row) => row.id);
  const [linesResult, historyResult, allocationsResult, noticeResult] = await Promise.all([
    ids.length ? context.serviceClient.from("ftm_monthly_budget_request_lines").select("*").in("request_id", ids) : Promise.resolve({ data: [], error: null }),
    ids.length ? context.serviceClient.from("ftm_monthly_budget_history").select("*").in("request_id", ids).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    ids.length ? context.serviceClient.from("ftm_monthly_budget_allocations").select("*").in("request_id", ids).order("allocated_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    context.serviceClient.from("ftm_monthly_budget_notifications").select("*").eq("recipient_id", context.user.id).order("created_at", { ascending: false }).limit(50),
  ]);
  const allocationIds = (allocationsResult.data || []).map((row) => row.id);
  const txResult = roles(context.user.role)
    ? await context.serviceClient.from("ftm_monthly_budget_expense_transactions").select("*").order("expense_date", { ascending: false }).limit(20000)
    : allocationIds.length ? await context.serviceClient.from("ftm_monthly_budget_expense_transactions").select("*").in("allocation_id", allocationIds).order("expense_date", { ascending: false }).limit(20000) : { data: [], error: null };
  const problem = linesResult.error || historyResult.error || allocationsResult.error || txResult.error || noticeResult.error;
  if (problem) return NextResponse.json({ error: `Unable to load monthly budget details: ${problem.message}` }, { status: 503 });
  const { data: separateDriverAllocations, error: separateError } = await context.serviceClient.from("ftm_driver_cost_allocations").select("amount").eq("funding_source", "separate").eq("status", "allocated");
  if (separateError) return NextResponse.json({ error: `Unable to load separately funded driver costs: ${separateError.message}` }, { status: 503 });
  const lineIds = (linesResult.data || []).map((line) => line.id);
  const { data: requesters } = ids.length ? await context.serviceClient.from("users").select("id,full_name,email").in("id", [...new Set((requests || []).map((row) => row.requester_id))]) : { data: [] };
  const users = new Map((requesters || []).map((person) => [String(person.id), person]));
  const utilizedByAllocation = new Map<string, number>();
  for (const tx of txResult.data || []) if (tx.allocation_id) utilizedByAllocation.set(String(tx.allocation_id), (utilizedByAllocation.get(String(tx.allocation_id)) || 0) + Number(tx.amount || 0));
  return NextResponse.json({
    requests: (requests || []).map((row) => ({ ...row, requester_name: users.get(String(row.requester_id))?.full_name || users.get(String(row.requester_id))?.email || null })),
    lines: linesResult.data || [], history: historyResult.data || [],
    allocations: (allocationsResult.data || []).map((row) => ({ ...row, utilized_amount: utilizedByAllocation.get(String(row.id)) || 0 })),
    transactions: txResult.data || [], notifications: noticeResult.data || [], lineIds,
    consolidated: {
      monthlyFundedActuals: (txResult.data || []).reduce((sum, row) => sum + Number(row.amount || 0), 0),
      separatelyFundedDriverCosts: (separateDriverAllocations || []).reduce((sum, row) => sum + Number(row.amount || 0), 0),
    },
  });
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "A valid JSON object is required." }, { status: 400 }); }
  const action = str(body.action, 40);
  const db = context.serviceClient;

  if (action === "submit_monthly") {
    if (!(context.user.role === "admin" || context.user.role === "fleet_manager") || !hasPermission(context.user.role, "costAnalysis", "create")) return NextResponse.json({ error: "Only FTM managers can submit monthly funding requests." }, { status: 403 });
    const periodStart = body.period_start, periodEnd = body.period_end;
    const lines = Array.isArray(body.lines) ? body.lines as Array<Record<string, unknown>> : [];
    const validLines = lines.filter((line) => categories.has(str(line.category, 60)) && Number.isFinite(Number(line.requested_amount)) && Number(line.requested_amount) > 0).map((line) => ({ category: str(line.category, 60), requested_amount: Number(line.requested_amount), justification: str(line.justification, 1500) || null }));
    if (!dateOk(periodStart) || !dateOk(periodEnd) || String(periodEnd) < String(periodStart) || !validLines.length || validLines.length !== lines.length || new Set(validLines.map((line) => line.category)).size !== validLines.length) return NextResponse.json({ error: "Choose a valid monthly funding period and enter one positive amount for each unique cost category." }, { status: 400 });
    const total = validLines.reduce((sum, line) => sum + line.requested_amount, 0);
    const reference = `FTM-MONTH-${String(periodStart).slice(0, 7).replace("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const { data: created, error } = await db.from("ftm_monthly_budget_requests").insert({ reference, department: str(body.department, 120) || "Fleet & Transportation", period_start: periodStart, period_end: periodEnd, requested_total: total, requester_id: context.user.id }).select("*").single();
    if (error) return NextResponse.json({ error: `Unable to submit monthly budget: ${error.message}` }, { status: 500 });
    const { error: lineError } = await db.from("ftm_monthly_budget_request_lines").insert(validLines.map((line) => ({ ...line, request_id: created.id })));
    if (lineError) { await db.from("ftm_monthly_budget_requests").delete().eq("id", created.id); return NextResponse.json({ error: `Monthly category breakdown could not be saved: ${lineError.message}` }, { status: 500 }); }
    const { error: auditError } = await db.from("ftm_monthly_budget_history").insert({ request_id: created.id, action: "submitted", requested_total: total, comment: "Monthly consolidated FTM budget submitted to Finance.", actor_id: context.user.id });
    if (auditError) { await db.from("ftm_monthly_budget_requests").delete().eq("id", created.id); return NextResponse.json({ error: `Monthly request audit could not be recorded: ${auditError.message}` }, { status: 500 }); }
    const { data: financeUsers } = await db.from("users").select("id").in("role", ["finance", "admin"]);
    const notifications = (financeUsers || []).filter((person) => String(person.id) !== context.user.id).map((person) => ({ request_id: created.id, recipient_id: person.id, event_type: "submitted", message: `Monthly FTM operating budget ${reference} is ready for Finance review.` }));
    if (notifications.length) await db.from("ftm_monthly_budget_notifications").insert(notifications);
    return NextResponse.json({ request: created }, { status: 201 });
  }

  if (action === "revise_monthly") {
    if (!(context.user.role === "admin" || context.user.role === "fleet_manager") || !hasPermission(context.user.role, "costAnalysis", "update")) return NextResponse.json({ error: "Only the requesting FTM manager can revise a returned monthly request." }, { status: 403 });
    const requestId = str(body.request_id, 80);
    const periodStart = body.period_start, periodEnd = body.period_end;
    const lines = Array.isArray(body.lines) ? body.lines as Array<Record<string, unknown>> : [];
    const validLines = lines.filter((line) => categories.has(str(line.category, 60)) && Number.isFinite(Number(line.requested_amount)) && Number(line.requested_amount) > 0).map((line) => ({ category: str(line.category, 60), requested_amount: Number(line.requested_amount), justification: str(line.justification, 1500) || null }));
    if (!requestId || !dateOk(periodStart) || !dateOk(periodEnd) || String(periodEnd) < String(periodStart) || !validLines.length || validLines.length !== lines.length || new Set(validLines.map((line) => line.category)).size !== validLines.length) return NextResponse.json({ error: "Choose a valid revision, funding period, and one positive amount for each unique cost category." }, { status: 400 });
    const { data, error } = await db.rpc("revise_ftm_monthly_budget_request", { p_request_id: requestId, p_actor_id: context.user.id, p_department: str(body.department, 120), p_period_start: periodStart, p_period_end: periodEnd, p_lines: validLines });
    if (error) return NextResponse.json({ error: `Unable to revise monthly Finance request: ${error.message}` }, { status: 409 });
    return NextResponse.json({ request: data });
  }

  if (action === "review_monthly") {
    if (!roles(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "update")) return NextResponse.json({ error: "Finance review permission is required." }, { status: 403 });
    const requestId = str(body.request_id, 80), decision = str(body.decision, 40), comment = str(body.comment, 2000);
    if (!requestId || !["under_review", "revision_requested", "approved", "partially_approved", "rejected"].includes(decision)) return NextResponse.json({ error: "Select a valid Finance decision." }, { status: 400 });
    if (["revision_requested", "rejected"].includes(decision) && !comment) return NextResponse.json({ error: "A reason is required for revision or rejection." }, { status: 400 });
    const approvedByCategory = body.approved_by_category && typeof body.approved_by_category === "object" ? body.approved_by_category : {};
    const { data, error } = await db.rpc("review_ftm_monthly_budget_request", { p_request_id: requestId, p_actor_id: context.user.id, p_decision: decision, p_approved_by_category: approvedByCategory, p_comment: comment || null });
    if (error) return NextResponse.json({ error: `Unable to record monthly Finance decision: ${error.message}` }, { status: 409 });
    return NextResponse.json({ request: data });
  }

  if (action === "allocate_monthly") {
    if (!roles(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "update")) return NextResponse.json({ error: "Finance allocation permission is required." }, { status: 403 });
    const lineId = str(body.line_id, 80), amount = Number(body.amount);
    if (!lineId || !Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: "Select an approved category and enter a positive allocation." }, { status: 400 });
    const { data, error } = await db.rpc("create_ftm_monthly_budget_allocation", { p_line_id: lineId, p_actor_id: context.user.id, p_amount: amount });
    if (error) return NextResponse.json({ error: `Unable to create monthly allocation: ${error.message}` }, { status: 409 });
    return NextResponse.json({ allocation: data }, { status: 201 });
  }

  if (action === "read_monthly_notification") {
    const id = str(body.notification_id, 80);
    const { data, error } = await db.from("ftm_monthly_budget_notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("recipient_id", context.user.id).select("id,read_at").maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 503 });
    return NextResponse.json({ notification: data });
  }
  return NextResponse.json({ error: "Unsupported monthly budget action." }, { status: 400 });
}
