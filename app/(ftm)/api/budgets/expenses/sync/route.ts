import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
type Row = Record<string, unknown>;
const finitePositive = (value: unknown) => Number.isFinite(Number(value)) && Number(value) > 0;
const expenseDate = (value: unknown) => {
  const parsed = value ? new Date(String(value)) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : null;
};
const vehicleId = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;

function budgetCategory(category: unknown, details: unknown, maintenance?: Row | null) {
  const nested = typeof details === "object" && details !== null ? details as Row : {};
  const text = [category, nested.maintenance_type, nested.description, nested.note, nested.type, maintenance?.maintenance_category, maintenance?.maintenance_type, maintenance?.reported_issue, maintenance?.diagnosis]
    .filter((item) => typeof item === "string").join(" ").toLowerCase();
  if (/fuel|gasoline|diesel/.test(text)) return "fuel";
  if (/breakdown|emergency|roadside|unexpected failure/.test(text)) return "breakdown_emergency";
  if (/vehicle servicing|servicing/.test(text)) return "vehicle_servicing";
  if (/preventive|scheduled maintenance|routine service/.test(text)) return "preventive_maintenance";
  if (/tire|tyre|battery|spare part|replacement part/.test(text)) return "parts_tires_batteries";
  if (/towing|tow truck/.test(text)) return "towing";
  if (/inspection|safety check/.test(text)) return "vehicle_inspections";
  if (/mechanic labor|mechanic|labor charge/.test(text)) return "mechanic_labor";
  if (/corrective|repair|maintenance/.test(text)) return "corrective_maintenance";
  if (/driver|salary|allowance/.test(text)) return "driver_allowances";
  if (/toll|parking/.test(text)) return "tolls_parking";
  return String(category || "").trim() ? "other" : null;
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;
  if (!["admin", "finance", "fleet_manager"].includes(context.user.role) || !hasPermission(context.user.role, "costAnalysis", "view")) {
    return NextResponse.json({ error: "Budget utilization access is required." }, { status: 403 });
  }
  const supabase = context.serviceClient;
  const appliedSources = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("ftm_monthly_budget_expense_transactions")
      .select("source_module,source_record_id").range(from, from + 999);
    if (error) return NextResponse.json({ error: `Unable to check existing budget expense applications: ${error.message}` }, { status: 503 });
    for (const row of data || []) appliedSources.add(`${row.source_module}:${row.source_record_id}`);
    if ((data || []).length < 1000) break;
  }
  const { data: costs, error: costError } = await supabase.from("cost_entries").select("*").eq("review_status", "approved").order("entry_date", { ascending: true }).limit(20000);
  if (costError) return NextResponse.json({ error: `Unable to reconcile approved expenses: ${costError.message}` }, { status: 503 });
  const linkedMaintenanceIds = [...new Set((costs || []).map((row) => row.source_maintenance_record_id).filter(Boolean).map(String))];
  const linkedMaintenanceResult = linkedMaintenanceIds.length ? await supabase.from("maintenance_history").select("*").in("id", linkedMaintenanceIds) : { data: [], error: null };
  if (linkedMaintenanceResult.error) return NextResponse.json({ error: `Unable to verify maintenance expense links: ${linkedMaintenanceResult.error.message}` }, { status: 503 });
  const maintenanceById = new Map((linkedMaintenanceResult.data || []).map((row) => [String(row.id), row as Row] as const));
  const linkedCostIds = new Set((costs || []).map((row) => row.source_maintenance_record_id).filter(Boolean).map(String));
  const { data: maintenance, error: maintenanceError } = await supabase.from("maintenance_history").select("*").eq("status", "completed").eq("cost_review_status", "approved").order("performed_at", { ascending: true }).limit(20000);
  if (maintenanceError) return NextResponse.json({ error: `Unable to reconcile approved maintenance expenses: ${maintenanceError.message}` }, { status: 503 });

  let applied = 0, ignored = 0, alreadyApplied = 0;
  const apply = async (source: "cost_entries" | "maintenance_history", id: unknown, amount: unknown, date: unknown, category: string | null, vehicle: unknown) => {
    if (!category || !finitePositive(amount) || !expenseDate(date)) { ignored++; return; }
    const sourceKey = `${source}:${String(id)}`;
    if (appliedSources.has(sourceKey)) { alreadyApplied++; return; }
    const result = await supabase.rpc("apply_ftm_monthly_budget_expense", {
      p_source_module: source,
      p_source_record_id: String(id),
      p_amount: Number(amount),
      p_expense_date: expenseDate(date),
      p_category: category,
      p_vehicle_id: vehicleId(vehicle),
      p_allocation_id: null,
    });
    if (result.error) throw new Error(result.error.message);
    const n = Number(result.data || 0);
    applied += n;
    appliedSources.add(sourceKey);
  };

  try {
    for (const row of costs || []) {
      if (row.driver_id || String(row.source_app || "").toLowerCase() === "driver_app") { ignored++; continue; }
      const categoryName = String(row.category || "").toLowerCase();
      const flags = Array.isArray(row.review_flags) ? row.review_flags : [];
      const isFuelVerified = categoryName !== "fuel" || row.receipt_verified === true;
      if (categoryName === "revenue" || flags.length || !isFuelVerified || !finitePositive(row.amount)) { ignored++; continue; }
      const linked = row.source_maintenance_record_id ? maintenanceById.get(String(row.source_maintenance_record_id)) : null;
      const category = budgetCategory(row.category, row.category_details ?? row.category_metadata ?? row.details, linked);
      await apply("cost_entries", row.id, row.amount, row.entry_date ?? row.created_at, category, row.vehicle_id);
    }
    for (const row of maintenance || []) {
      if (row.source_cost_entry_id || linkedCostIds.has(String(row.id))) { ignored++; continue; }
      const labor = Number(row.labor_cost), parts = Number(row.parts_cost);
      const laborAndParts = row.labor_cost != null && row.parts_cost != null && Number.isFinite(labor) && Number.isFinite(parts) ? labor + parts : 0;
      const amount = laborAndParts > 0 ? laborAndParts : Number(row.cost);
      const category = budgetCategory(row.maintenance_category ?? row.maintenance_type, row, row as Row);
      await apply("maintenance_history", row.id, amount, row.performed_at ?? row.created_at, category, row.vehicle_id);
    }
  } catch (error) {
    return NextResponse.json({ error: `Budget expense reconciliation stopped: ${error instanceof Error ? error.message : "unknown database error"}`, applied, ignored, alreadyApplied }, { status: 500 });
  }
  const { count: unallocated } = await supabase.from("ftm_monthly_budget_expense_transactions").select("id", { count: "exact", head: true }).eq("is_unallocated", true);
  return NextResponse.json({ applied, ignored, alreadyApplied, unallocated: unallocated || 0, message: "Approved expense records were checked against active budget allocations. Unmatched balances remain visible as unallocated." });
}
