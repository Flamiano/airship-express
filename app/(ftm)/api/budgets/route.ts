import { NextResponse } from "next/server";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
type Body = Record<string, unknown>;
const CATEGORIES = new Set(["fuel", "preventive_maintenance", "corrective_maintenance", "breakdown_emergency", "parts_tires_batteries", "mechanic_labor", "towing", "vehicle_inspections", "driver_allowances", "tolls_parking", "other"]);
const isoDate = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
const text = (value: unknown, max = 5000) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!hasPermission(context.user.role, "costAnalysis", "view")) return NextResponse.json({ error: "Permission denied: costAnalysis.view" }, { status: 403 });
  const financeView = ["admin", "finance"].includes(context.user.role);
  const params = new URL(request.url).searchParams;
  const requestId = params.get("requestId");
  let query = context.serviceClient.from("transport_budget_requests").select("*").order("created_at", { ascending: false });
  if (!financeView) {
    const { data: requesterProfile } = await context.serviceClient.from("users").select("department").eq("id", context.user.id).maybeSingle();
    const department = text(requesterProfile?.department ?? context.profile?.department, 120);
    if (department) {
      const { data: departmentUsers, error: usersError } = await context.serviceClient.from("users").select("id").eq("department", department);
      if (usersError) return NextResponse.json({ error: `Unable to determine budget department access: ${usersError.message}` }, { status: 503 });
      const ids = [...new Set([context.user.id, ...(departmentUsers || []).map((user) => String(user.id))])];
      query = query.in("requester_id", ids);
    } else query = query.eq("requester_id", context.user.id);
  }
  if (requestId) query = query.eq("id", requestId);
  const { data: requests, error } = await query;
  if (error) return NextResponse.json({ error: `Unable to load budget requests: ${error.message}`, code: "BUDGET_SCHEMA_UNAVAILABLE" }, { status: 503 });
  const requestIds = (requests || []).map((row) => String(row.id));
  const [{ data: allocations, error: allocationError }, { data: history, error: historyError }, { data: attachments, error: attachmentError }] = await Promise.all([
    requestIds.length ? context.serviceClient.from("transport_budget_allocations").select("*").in("request_id", requestIds).order("allocated_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    requestIds.length ? context.serviceClient.from("transport_budget_approval_history").select("*").in("request_id", requestIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    requestIds.length ? context.serviceClient.from("transport_budget_request_attachments").select("id,request_id,file_name,content_type,file_size,uploaded_by,created_at").in("request_id", requestIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  const failure = allocationError || historyError || attachmentError;
  if (failure) return NextResponse.json({ error: `Unable to load budget details: ${failure.message}`, code: "BUDGET_SCHEMA_UNAVAILABLE" }, { status: 503 });
  const { data: notifications, error: notificationError } = await context.serviceClient.from("transport_budget_notifications").select("*").eq("recipient_id", context.user.id).order("created_at", { ascending: false }).limit(50);
  if (notificationError) return NextResponse.json({ error: `Unable to load budget notifications: ${notificationError.message}`, code: "BUDGET_SCHEMA_UNAVAILABLE" }, { status: 503 });
  const allocationIds = (allocations || []).map((row) => String(row.id));
  const userIds = [...new Set((requests || []).flatMap((row) => [row.requester_id, row.assigned_reviewer_id]).filter(Boolean).map(String))];
  const { data: users, error: userError } = userIds.length ? await context.serviceClient.from("users").select("id,full_name,email").in("id", userIds) : { data: [], error: null };
  if (userError) return NextResponse.json({ error: `Unable to load budget user references: ${userError.message}` }, { status: 503 });
  const usersById = new Map((users || []).map((user) => [String(user.id), user] as const));
  let transactionQuery = context.serviceClient.from("transport_budget_expense_transactions").select("*");
  if (!financeView) transactionQuery = allocationIds.length ? transactionQuery.in("allocation_id", allocationIds) : transactionQuery.eq("source_module", "__none__");
  const { data: transactions, error: transactionError } = await transactionQuery;
  if (transactionError) return NextResponse.json({ error: `Unable to load budget utilization: ${transactionError.message}`, code: "BUDGET_SCHEMA_UNAVAILABLE" }, { status: 503 });
  const balanceByAllocation = new Map<string, number>();
  for (const transaction of transactions || []) if (transaction.allocation_id) balanceByAllocation.set(String(transaction.allocation_id), (balanceByAllocation.get(String(transaction.allocation_id)) || 0) + Number(transaction.amount || 0));
  return NextResponse.json({ requests: (requests || []).map((row) => ({ ...row, requester_name: usersById.get(String(row.requester_id))?.full_name || usersById.get(String(row.requester_id))?.email || null, reviewer_name: usersById.get(String(row.assigned_reviewer_id || ""))?.full_name || usersById.get(String(row.assigned_reviewer_id || ""))?.email || null })), allocations: (allocations || []).map((row) => ({ ...row, utilized_amount: balanceByAllocation.get(String(row.id)) || 0 })), history: history || [], attachments: attachments || [], transactions: transactions || [], notifications: notifications || [] });
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  let body: Body;
  try { body = await request.json() as Body; } catch { return NextResponse.json({ error: "A valid JSON object is required." }, { status: 400 }); }
  const action = text(body.action, 40);
  const supabase = context.serviceClient;

  if (action === "create_request") {
    if (!(["admin", "fleet_manager"].includes(context.user.role) && hasPermission(context.user.role, "costAnalysis", "create"))) return NextResponse.json({ error: "Only Fleet Managers and administrators can submit budget requests." }, { status: 403 });
    const title = text(body.title, 180), category = text(body.category, 60), amount = Number(body.requested_amount);
    let department = text(body.department, 120);
    if (context.user.role === "fleet_manager") {
      const { data: profile, error: profileError } = await supabase.from("users").select("department").eq("id", context.user.id).maybeSingle();
      if (profileError) return NextResponse.json({ error: `Unable to verify your department: ${profileError.message}` }, { status: 503 });
      const ownDepartment = text(profile?.department, 120);
      if (ownDepartment && department && ownDepartment.toLowerCase() !== department.toLowerCase()) return NextResponse.json({ error: "Fleet Managers can only submit requests for their own department." }, { status: 403 });
      if (ownDepartment) department = ownDepartment;
    }
    const purpose = text(body.purpose, 500), justification = text(body.justification, 5000);
    const requestDate = body.request_date, fundingDate = body.required_funding_date, periodStart = body.period_start, periodEnd = body.period_end;
    const scope = text(body.scope, 30), vehicleIds = Array.isArray(body.vehicle_ids) ? [...new Set(body.vehicle_ids.map(String).map((id) => id.trim()).filter(Boolean))] : [];
    if (!title || !CATEGORIES.has(category) || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000 || !department || !purpose || !justification) return NextResponse.json({ error: "Enter a title, valid category and amount, department, purpose, and detailed justification." }, { status: 400 });
    if (![requestDate, fundingDate, periodStart, periodEnd].every(isoDate) || String(periodEnd) < String(periodStart) || String(fundingDate) < String(requestDate)) return NextResponse.json({ error: "Enter valid request and funding dates; funding period and required funding date must be valid." }, { status: 400 });
    if (!["fleet", "single_vehicle", "multiple_vehicles"].includes(scope) || (scope === "single_vehicle" && vehicleIds.length !== 1) || (scope === "multiple_vehicles" && vehicleIds.length < 2) || (scope === "fleet" && vehicleIds.length)) return NextResponse.json({ error: "Select fleet-wide coverage or the required one or more vehicles." }, { status: 400 });
    if (vehicleIds.length) {
      const { data: vehicles, error } = await supabase.from("vehicles").select("id").in("id", vehicleIds);
      if (error || (vehicles || []).length !== vehicleIds.length) return NextResponse.json({ error: "One or more selected vehicles could not be verified." }, { status: 400 });
    }
    const refDate = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    const reference = `TCAO-${refDate}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const record = { reference, title, category, requested_amount: amount, request_date: requestDate, required_funding_date: fundingDate, period_start: periodStart, period_end: periodEnd, department, scope, vehicle_ids: vehicleIds, work_order_reference: text(body.work_order_reference, 160) || null, breakdown_reference: text(body.breakdown_reference, 160) || null, purpose, justification, priority: ["low", "normal", "high", "urgent"].includes(text(body.priority, 20)) ? text(body.priority, 20) : "normal", status: "submitted", requester_id: context.user.id };
    const { data: created, error } = await supabase.from("transport_budget_requests").insert(record).select("*").single();
    if (error) return NextResponse.json({ error: `Unable to submit budget request: ${error.message}` }, { status: 500 });
    const { error: historyError } = await supabase.from("transport_budget_approval_history").insert({ request_id: created.id, action: "submitted", requested_amount: amount, comment: "Request submitted to Finance for review.", actor_id: context.user.id });
    if (historyError) {
      await supabase.from("transport_budget_requests").delete().eq("id", created.id);
      return NextResponse.json({ error: `Request could not be recorded in its audit history: ${historyError.message}` }, { status: 500 });
    }
    const { data: financeUsers, error: financeLookupError } = await supabase.from("users").select("id").in("role", ["finance", "admin"]);
    let notificationWarning: string | undefined;
    if (financeLookupError) notificationWarning = "The request was saved, but Finance notifications could not be sent.";
    else if (financeUsers?.length) {
      const notifications = financeUsers.filter((user) => user.id !== context.user.id).map((user) => ({ recipient_id: user.id, request_id: created.id, event_type: "submitted", message: `A transportation budget request ${reference} is waiting for Finance review.` }));
      if (notifications.length) {
        const { error: notifyError } = await supabase.from("transport_budget_notifications").insert(notifications);
        if (notifyError) notificationWarning = "The request was saved, but Finance notifications could not be sent.";
      }
    }
    return NextResponse.json({ request: created, warning: notificationWarning }, { status: 201 });
  }

  if (action === "revise_request") {
    if (!["admin", "fleet_manager"].includes(context.user.role)) return NextResponse.json({ error: "Only the request owner can revise a request." }, { status: 403 });
    const requestId = text(body.request_id, 80);
    const { data: existing, error: readError } = await supabase.from("transport_budget_requests").select("*").eq("id", requestId).maybeSingle();
    if (readError) return NextResponse.json({ error: readError.message }, { status: 503 });
    if (!existing || existing.requester_id !== context.user.id || existing.status !== "revision_requested") return NextResponse.json({ error: "This request is not available for revision by your account." }, { status: 409 });
    const title = text(body.title, 180), category = text(body.category, 60), amount = Number(body.requested_amount);
    let department = text(body.department, 120);
    if (context.user.role === "fleet_manager") {
      const { data: profile, error: profileError } = await supabase.from("users").select("department").eq("id", context.user.id).maybeSingle();
      if (profileError) return NextResponse.json({ error: `Unable to verify your department: ${profileError.message}` }, { status: 503 });
      const ownDepartment = text(profile?.department, 120);
      if (ownDepartment && department && ownDepartment.toLowerCase() !== department.toLowerCase()) return NextResponse.json({ error: "Fleet Managers can only revise requests for their own department." }, { status: 403 });
      if (ownDepartment) department = ownDepartment;
    }
    const purpose = text(body.purpose, 500), justification = text(body.justification, 5000);
    if (!title || !CATEGORIES.has(category) || !Number.isFinite(amount) || amount <= 0 || !department || !purpose || !justification) return NextResponse.json({ error: "Complete the required request fields before resubmitting." }, { status: 400 });
    const scope = text(body.scope, 30) || String(existing.scope);
    const vehicleIds = Array.isArray(body.vehicle_ids) ? [...new Set(body.vehicle_ids.map(String).map((id) => id.trim()).filter(Boolean))] : (existing.vehicle_ids || []);
    if (!["fleet", "single_vehicle", "multiple_vehicles"].includes(scope) || (scope === "single_vehicle" && vehicleIds.length !== 1) || (scope === "multiple_vehicles" && vehicleIds.length < 2) || (scope === "fleet" && vehicleIds.length)) return NextResponse.json({ error: "Select fleet-wide coverage or the required one or more vehicles." }, { status: 400 });
    if (vehicleIds.length) {
      const { data: vehicles, error: vehicleError } = await supabase.from("vehicles").select("id").in("id", vehicleIds);
      if (vehicleError || (vehicles || []).length !== vehicleIds.length) return NextResponse.json({ error: "One or more selected vehicles could not be verified." }, { status: 400 });
    }
    const updates = { title, category, requested_amount: amount, department, purpose, justification, request_date: isoDate(body.request_date) ? body.request_date : existing.request_date, required_funding_date: body.required_funding_date, period_start: body.period_start, period_end: body.period_end, scope, vehicle_ids: vehicleIds, work_order_reference: text(body.work_order_reference, 160) || null, breakdown_reference: text(body.breakdown_reference, 160) || null, priority: ["low", "normal", "high", "urgent"].includes(text(body.priority, 20)) ? text(body.priority, 20) : existing.priority, status: "submitted", approved_amount: null, assigned_reviewer_id: null, reviewed_at: null, updated_at: new Date().toISOString() };
    if (![updates.required_funding_date, updates.period_start, updates.period_end].every(isoDate) || String(updates.period_end) < String(updates.period_start)) return NextResponse.json({ error: "Enter valid required funding and budget period dates." }, { status: 400 });
    const { data: revised, error } = await supabase.from("transport_budget_requests").update(updates).eq("id", requestId).eq("status", "revision_requested").select("*").maybeSingle();
    if (error) return NextResponse.json({ error: `Unable to revise request: ${error.message}` }, { status: 500 });
    if (!revised) return NextResponse.json({ error: "The request changed while you were revising it. Refresh and try again." }, { status: 409 });
    const { error: historyError } = await supabase.from("transport_budget_approval_history").insert({ request_id: requestId, action: "revised", requested_amount: amount, comment: text(body.revision_comment, 2000) || "Request updated and resubmitted.", actor_id: context.user.id });
    if (historyError) return NextResponse.json({ error: `Request updated but its revision history failed to record: ${historyError.message}` }, { status: 500 });
    const { data: reviewers } = await supabase.from("users").select("id").in("role", ["finance", "admin"]);
    const notices = (reviewers || []).filter((user) => String(user.id) !== context.user.id).map((user) => ({ recipient_id: user.id, request_id: requestId, event_type: "submitted", message: `A revised transportation budget request ${revised.reference} is waiting for Finance review.` }));
    if (notices.length) await supabase.from("transport_budget_notifications").upsert(notices, { onConflict: "recipient_id,request_id,event_type" });
    return NextResponse.json({ request: revised });
  }

  if (action === "review_request") {
    if (!["admin", "finance"].includes(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "update")) return NextResponse.json({ error: "Finance review permission is required." }, { status: 403 });
    const requestId = text(body.request_id, 80), decision = text(body.decision, 40), comment = text(body.comment, 2000), approvedAmount = Number(body.approved_amount);
    if (!requestId || !["under_review", "revision_requested", "approved", "partially_approved", "rejected"].includes(decision)) return NextResponse.json({ error: "A valid request and Finance decision are required." }, { status: 400 });
    if (["revision_requested", "rejected"].includes(decision) && !comment) return NextResponse.json({ error: "Add a reason when requesting revisions or rejecting a request." }, { status: 400 });
    if (["approved", "partially_approved"].includes(decision) && (!Number.isFinite(approvedAmount) || approvedAmount <= 0)) return NextResponse.json({ error: "Enter the approved amount." }, { status: 400 });
    const { data, error } = await supabase.rpc("review_transport_budget_request", { p_request_id: requestId, p_actor_id: context.user.id, p_decision: decision, p_approved_amount: ["approved", "partially_approved"].includes(decision) ? approvedAmount : null, p_comment: comment || null });
    if (error) return NextResponse.json({ error: `Unable to record Finance decision: ${error.message}` }, { status: 409 });
    return NextResponse.json({ request: data });
  }

  if (action === "allocate_budget") {
    if (!["admin", "finance"].includes(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "update")) return NextResponse.json({ error: "Finance allocation permission is required." }, { status: 403 });
    const requestId = text(body.request_id, 80), amount = Number(body.amount);
    if (!requestId || !Number.isFinite(amount) || amount <= 0) return NextResponse.json({ error: "A valid approved request and positive allocation amount are required." }, { status: 400 });
    const { data, error } = await supabase.rpc("create_transport_budget_allocation", { p_request_id: requestId, p_actor_id: context.user.id, p_amount: amount });
    if (error) return NextResponse.json({ error: `Unable to create budget allocation: ${error.message}` }, { status: 409 });
    return NextResponse.json({ allocation: data }, { status: 201 });
  }

  if (action === "mark_notification_read") {
    const notificationId = text(body.notification_id, 80);
    if (!notificationId) return NextResponse.json({ error: "A notification id is required." }, { status: 400 });
    const { data, error } = await supabase.from("transport_budget_notifications").update({ read_at: new Date().toISOString() }).eq("id", notificationId).eq("recipient_id", context.user.id).select("id,read_at").maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 503 });
    return NextResponse.json({ notification: data });
  }

  return NextResponse.json({ error: "Unsupported budget action." }, { status: 400 });
}
