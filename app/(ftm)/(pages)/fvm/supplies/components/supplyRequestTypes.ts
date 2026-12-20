export type NormalizedSupplyRequestStatusKey =
  | "draft"
  | "pending_approval"
  | "approved"
  | "processing"
  | "partially_fulfilled"
  | "fulfilled"
  | "rejected";

export interface FtmRequestedSupplyItem {
  id: string;
  request_id: string;
  request_number: string;
  integration_ref: string | null;
  item_code: string | null;
  item_name: string;
  category: string;
  requested_quantity: number;
  approved_quantity: number | null;
  issued_quantity: number;
  unit: string;
  approval_status: string;
  delivery_status: string;
  status_key: NormalizedSupplyRequestStatusKey;
  purpose: string;
  needed_by_date: string | null;
  requested_by: string;
  updated_at: string | null;
}

export interface SupplyRequestLineItem {
  id: string;
  inventory_item_id: string | null;
  item_code: string | null;
  name: string;
  category: string;
  quantity: number;
  approved_quantity: number | null;
  issued_quantity: number;
  deficit_quantity: number;
  unit: string;
  specs: string;
  status: string;
  released_by: string | null;
  released_at: string | null;
  recipient_name: string | null;
  handover_notes: string | null;
}

export interface SupplyRequestRecord {
  id: string;
  request_number: string;
  integration_ref: string | null;
  source_system: "FTM";
  department: string;
  requested_for: string | null;
  requested_by: string;
  requester_position: string | null;
  priority: "Normal" | "Urgent" | "Critical" | string;
  urgency_reason: string | null;
  needed_by_date: string | null;
  purpose: string;
  requester_notes: string | null;
  sc_status: string;
  status_key: NormalizedSupplyRequestStatusKey;
  status_label: string;
  delivery_status: string;
  reviewed_at: string | null;
  completed_at: string | null;
  rejection_reason: string | null;
  items: SupplyRequestLineItem[];
  total_requested_units: number;
  total_approved_units: number;
  total_issued_units: number;
  total_deficit_units: number;
  created_at: string | null;
  updated_at: string | null;
  synced_at: string;
}

export interface SupplyRequestsSummary {
  total: number;
  pending: number;
  approved: number;
  partially_fulfilled: number;
  fulfilled: number;
  rejected: number;
}

export function getSupplyRequestStatusBadgeClass(statusKey: NormalizedSupplyRequestStatusKey): string {
  switch (statusKey) {
    case "fulfilled":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "partially_fulfilled":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "approved":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "processing":
      return "border-indigo-200 bg-indigo-50 text-indigo-700";
    case "rejected":
      return "border-rose-200 bg-rose-50 text-rose-700";
    case "draft":
      return "border-slate-200 bg-slate-100 text-slate-700";
    case "pending_approval":
    default:
      return "border-amber-200 bg-amber-50 text-amber-800";
  }
}

export function formatDateTimeLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-PH", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
