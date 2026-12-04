import { NextResponse } from "next/server";
import { hasPermission } from "../../../lib/permissions";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
const reviewers = new Set(["admin", "fleet_manager"]);
const text = (value: unknown, max = 2000) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!["admin", "fleet_manager", "finance"].includes(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "view")) return NextResponse.json({ error: "Driver costing view permission is required." }, { status: 403 });
  const { data: expenses, error } = await context.serviceClient.from("cost_entries").select("*").or("driver_id.not.is.null,source_app.eq.driver_app").order("entry_date", { ascending: false }).limit(5000);
  if (error) return NextResponse.json({ error: `Unable to load Driver App cost submissions: ${error.message}` }, { status: 503 });
  const sourceIds = (expenses || []).map((row) => String(row.id));
  const [costingsResult, driversResult, monthlyAllocationsResult] = await Promise.all([
    sourceIds.length ? context.serviceClient.from("ftm_driver_costing_records").select("*").in("source_record_id", sourceIds) : Promise.resolve({ data: [], error: null }),
    [...new Set((expenses || []).map((row) => String(row.driver_id)))].length ? context.serviceClient.from("users").select("id,full_name,email").in("id", [...new Set((expenses || []).map((row) => String(row.driver_id)))]) : Promise.resolve({ data: [], error: null }),
    context.serviceClient.from("ftm_monthly_budget_allocations").select("id,category,period_start,period_end,allocated_amount,status").eq("status", "active").order("period_start", { ascending: false }),
  ]);
  if (costingsResult.error || driversResult.error || monthlyAllocationsResult.error) return NextResponse.json({ error: `Unable to load driver costing details: ${(costingsResult.error || driversResult.error || monthlyAllocationsResult.error)?.message}` }, { status: 503 });
  const costings = new Map((costingsResult.data || []).map((item) => [String(item.source_record_id), item] as const));
  const drivers = new Map((driversResult.data || []).map((driver) => [String(driver.id), driver] as const));
  const costingIds = (costingsResult.data || []).map((item) => item.id);
  const [historyResult, allocationsResult] = await Promise.all([
    costingIds.length ? context.serviceClient.from("ftm_driver_costing_history").select("*").in("costing_id", costingIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    costingIds.length ? context.serviceClient.from("ftm_driver_cost_allocations").select("*").in("costing_id", costingIds).order("allocated_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  if (historyResult.error || allocationsResult.error) return NextResponse.json({ error: `Unable to load driver costing history: ${(historyResult.error || allocationsResult.error)?.message}` }, { status: 503 });
  const rows = (expenses || []).map((expense) => {
    const costing = costings.get(String(expense.id));
    const driver = drivers.get(String(expense.driver_id));
    return { ...expense, costing: costing || null, costing_status: costing?.processing_status || "pending", validation_status: costing?.validation_status || "pending", driver_name: driver?.full_name || driver?.email || (expense.driver_id ? String(expense.driver_id) : "Driver not linked") };
  });
  const { data: monthlyTransactions, error: monthlyTransactionError } = await context.serviceClient.from("ftm_monthly_budget_expense_transactions").select("allocation_id,amount").not("allocation_id", "is", null).limit(20000);
  if (monthlyTransactionError) return NextResponse.json({ error: `Unable to load monthly budget balances: ${monthlyTransactionError.message}` }, { status: 503 });
  const utilized = new Map<string, number>();
  for (const tx of monthlyTransactions || []) if (tx.allocation_id) utilized.set(String(tx.allocation_id), (utilized.get(String(tx.allocation_id)) || 0) + Number(tx.amount || 0));
  const monthlyAllocations = (monthlyAllocationsResult.data || []).map((allocation) => ({ ...allocation, utilized_amount: utilized.get(String(allocation.id)) || 0 }));
  return NextResponse.json({ rows, history: historyResult.data || [], allocations: allocationsResult.data || [], monthly_allocations: monthlyAllocations });
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!reviewers.has(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "update")) return NextResponse.json({ error: "FTM driver cost validation permission is required." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "A valid JSON object is required." }, { status: 400 }); }
  const sourceId = text(body.source_record_id, 100), decision = text(body.decision, 40), comment = text(body.comment, 2000);
  if (!sourceId || !["validated", "approved", "partially_approved", "rejected"].includes(decision)) return NextResponse.json({ error: "Choose a driver expense and a supported processing action." }, { status: 400 });
  if (decision === "rejected" && !comment) return NextResponse.json({ error: "A rejection reason is required." }, { status: 400 });
  const amount = Number(body.approved_amount);
  if (["approved", "partially_approved"].includes(decision) && (!Number.isFinite(amount) || amount <= 0)) return NextResponse.json({ error: "Enter an approved amount greater than zero." }, { status: 400 });
  const funding = text(body.funding_source, 30);
  if (["approved", "partially_approved"].includes(decision) && !["monthly_ftm", "separate"].includes(funding)) return NextResponse.json({ error: "Select whether this cost uses a monthly FTM allocation or separate funding." }, { status: 400 });
  const allocationId = funding === "monthly_ftm" ? text(body.monthly_allocation_id, 80) : "";
  if (["approved", "partially_approved"].includes(decision) && funding === "monthly_ftm" && !allocationId) return NextResponse.json({ error: "Select the monthly category allocation to charge." }, { status: 400 });
  const { data, error } = await context.serviceClient.rpc("decide_ftm_driver_cost", {
    p_source_record_id: sourceId,
    p_actor_id: context.user.id,
    p_decision: decision,
    p_approved_amount: ["approved", "partially_approved"].includes(decision) ? amount : null,
    p_funding_source: ["approved", "partially_approved"].includes(decision) ? funding : null,
    p_monthly_allocation_id: allocationId || null,
    p_comment: comment || null,
  });
  if (error) return NextResponse.json({ error: `Unable to process driver cost: ${error.message}` }, { status: 409 });
  return NextResponse.json({ costing: data });
}
