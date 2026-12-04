import "server-only";

type DataClient = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null; data?: unknown }> };
type RecordValue = Record<string, unknown> | null | undefined;

function detailsRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") {
    try { const parsed: unknown = JSON.parse(value); return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; }
    catch { return {}; }
  }
  return {};
}

export function resolveFtmBudgetCategory(category: unknown, details?: unknown, maintenance?: RecordValue) {
  const nested = detailsRecord(details);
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
  if (String(category || "").trim()) return "other";
  return null;
}

export async function applyFtmBudgetExpense(client: DataClient, args: {
  sourceModule: "cost_entries" | "maintenance_history";
  sourceRecordId: string | number;
  amount: number;
  expenseDate: string;
  category: string;
  vehicleId?: string | null;
  allocationId?: string | null;
}) {
  const result = await client.rpc("apply_ftm_monthly_budget_expense", {
    p_source_module: args.sourceModule,
    p_source_record_id: String(args.sourceRecordId),
    p_amount: args.amount,
    p_expense_date: args.expenseDate,
    p_category: args.category,
    p_vehicle_id: args.vehicleId || null,
    p_allocation_id: args.allocationId || null,
  });
  if (result.error) throw new Error(result.error.message);
  return Number(result.data || 0);
}
