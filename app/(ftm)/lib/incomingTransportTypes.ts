export type TransportRequestPriority = "Low" | "Normal" | "High" | "Urgent";

export type DeliveryRequestType =
  | "company_supplies"
  | "interdepartmental_transfer"
  | "warehouse_to_branch"
  | "business_parcel";

export interface DeliveryDestinationStop {
  id: string;
  name: string;
  address: string;
  recipient_name: string;
  recipient_contact_number: string;
  delivery_instructions?: string;
  branch_id?: string | null;
  branch_name?: string | null;
  location_id?: string | null;
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface DepartmentPortalUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: string;
  department_id: string | null;
  department_name: string;
  job_position: string | null;
  is_supply_chain_department: boolean;
  must_change_password?: boolean;
  portal_access_enabled?: boolean;
}

export type IncomingTransportStatus =
  | "pending_review"
  | "clarification_requested"
  | "approved"
  | "rejected"
  | "scheduled"
  | "assigned"
  | "partially_picked_up"
  | "in_transit"
  | "partially_delivered"
  | "returning"
  | "returned"
  | "completed"
  | "cancelled";

export type TransportItemExecutionStatus =
  | "pending"
  | "picked_up"
  | "delivered"
  | "returning"
  | "returned"
  | "cancelled"
  | "failed";

export type TransportItemSyncStatus =
  | "not_synced"
  | "synced_delivery_requested"
  | "synced_on_the_way"
  | "synced_completed"
  | "synced_cancelled"
  | "sync_failed";

export type TransportAttachmentCategory =
  | "delivery_documents"
  | "packing_list"
  | "supporting_documents"
  | "additional_photos";

export interface DepartmentSupplyCatalogItem {
  id: string;
  item_code: string;
  item_name: string;
  category: string;
  unit: string;
  description: string;
  stock_on_hand: number | null;
  stock_status: string | null;
}

export interface IncomingTransportItem {
  id: string;
  sc_item_id: string;
  sc_source_type: "purchase_request_item" | "inventory_item" | "external";
  sc_purchase_request_id: string | null;
  sc_request_number: string | null;
  sc_item_code: string | null;
  department?: string | null;
  item_name: string;
  item_category: string;
  item_description: string;
  quantity: number;
  unit_of_measurement: string;
  total_weight_kg: number;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  dimensions_text: string;
  handling_requirements: string[];
  requested_qty?: number | null;
  approved_qty?: number | null;
  issued_qty?: number | null;
  remaining_qty?: number | null;
  in_stock?: number | null;
  available_quantity?: number | null;
  storage_location?: string | null;
  ftm_item_status: TransportItemExecutionStatus;
  picked_up_at: string | null;
  picked_up_by: string | null;
  delivered_at: string | null;
  delivered_by: string | null;
  sc_sync_status: TransportItemSyncStatus;
  sc_reported_status: string | null;
  sc_last_synced_at: string | null;
  sc_last_sync_error: string | null;
}

export interface IncomingTransportAttachment {
  id: string;
  category: TransportAttachmentCategory;
  file_name: string;
  content_type: string;
  file_size: number;
  storage_path: string;
  signed_url?: string | null;
  uploaded_by_name: string | null;
  uploaded_by_system: string;
  uploaded_at: string;
}

export interface TransportItemSyncLogEntry {
  stock_changed?: boolean;
  already_deducted?: boolean;
  id: string;
  request_item_id: string;
  sc_item_id: string;
  item_name: string;
  target_status: "Delivery Requested" | "On the Way" | "Picked Up" | "Completed" | "Cancelled";
  sync_result: "success" | "already_synced" | "failed";
  http_status: number | null;
  endpoint: string;
  idempotency_key: string;
  attempt_number: number;
  error_message: string | null;
  triggered_by_name: string | null;
  created_at: string;
}

export interface TransportRequestEventEntry {
  id: string;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  remarks: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface IncomingTransportRequest {
  delivery_submission_status?: "pending" | "failed" | "acknowledged" | "superseded";
  delivery_submission_reused_reference?: string | null;
  submission_fingerprint?: string | null;
  id: string;
  request_reference: string;
  request_type?: DeliveryRequestType;
  department_id?: string | null;
  requester_user_id?: string | null;
  external_reference?: string | null;
  origin_department?: string | null;
  receiving_department?: string | null;
  submitted_by_department?: string | null;
  source_departments?: string[];
  source_sc_request_ids?: string[];
  source_sc_request_numbers?: string[];
  fleet_delivery_id?: string | null;
  sc_request_id?: string | null;
  sc_request_number?: string | null;
  branch?: string | null;
  delivery_location?: string | null;
  idempotency_key: string | null;
  source_system: string;

  // A. Request Information
  requesting_department: string;
  requester_name: string;
  requester_contact_number: string;
  requester_email: string | null;
  request_date: string;
  request_priority: TransportRequestPriority;
  requested_delivery_date: string;
  preferred_delivery_time: string;
  purpose_of_transportation: string;

  // B. Pickup Information
  pickup_branch_id?: string | null;
  pickup_branch_name?: string | null;
  pickup_location_id?: string | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  pickup_location_name: string;
  pickup_complete_address: string;
  pickup_contact_person: string;
  pickup_contact_number: string;
  pickup_instructions: string;

  // C. Delivery Information (single + optional multi-destination stops)
  destination_branch_id?: string | null;
  destination_location_id?: string | null;
  destination_location_name?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  destination_branch: string;
  delivery_complete_address: string;
  recipient_name: string;
  recipient_contact_number: string;
  delivery_instructions: string;
  delivery_destinations?: DeliveryDestinationStop[];

  // D. Cargo / Item Details
  items: IncomingTransportItem[];

  // E. Transportation Requirements
  preferred_vehicle_type: string;
  estimated_total_weight_kg: number;
  total_items_packages: number;
  special_vehicle_requirements: string;
  loading_assistance_required: boolean;
  unloading_assistance_required: boolean;

  // F. Attachments
  attachments: IncomingTransportAttachment[];

  // G. Confirmation
  requester_confirmed: boolean;
  requester_confirmed_at: string | null;
  additional_remarks: string;

  // FTM-only operational execution fields & clarification state
  status: IncomingTransportStatus;
  clarification_message?: string | null;
  clarification_requested_by?: string | null;
  clarification_requested_at?: string | null;
  clarification_response?: string | null;
  clarification_responded_at?: string | null;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_remarks: string | null;
  rejection_reason: string | null;
  assigned_vehicle_id: string | null;
  assigned_vehicle_plate: string | null;
  assigned_driver_id: string | null;
  assigned_driver_name: string | null;
  route_plan_id: string | null;
  booking_id: string | null;
  trip_id: string | null;
  scheduled_pickup_at: string | null;
  scheduled_delivery_at: string | null;
  trip_status: string | null;
  delivery_proof_url: string | null;
  delivery_proof_notes: string | null;
  completion_remarks: string | null;
  completed_at: string | null;

  sync_logs: TransportItemSyncLogEntry[];
  events: TransportRequestEventEntry[];
  created_at: string;
  updated_at: string;
}

export interface ApprovedSupplyChainRequestItem {
  item_id: string;
  catalog_item_id: string | null;
  item_code: string | null;
  item_name: string;
  description: string | null;
  unit: string;
  category: string | null;
  requested_qty: number;
  approved_qty?: number | null;
  issued_qty: number;
  remaining_qty: number;
  in_stock: number | null;
  available_to_issue: number;
  already_committed_qty?: number;
  selectable_qty?: number;
  item_status?: string | null;
  handling_instructions?: string | null;
  eligible_for_transport?: boolean;
  ineligible_reason?: string | null;
}

export interface ApprovedSupplyChainRequest {
  request_id: string;
  request_number: string;
  status: string;
  department: string;
  department_ref?: string | null;
  branch: string | null;
  pickup_location?: string | null;
  delivery_location: string | null;
  requested_by: string | null;
  requester_contact: string | null;
  requested_for: string | null;
  priority: string | null;
  needed_by_date: string | null;
  purpose: string | null;
  description: string | null;
  requester_notes?: string | null;
  admin_notes?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  urgency_reason?: string | null;
  rejection_reason?: string | null;
  partially_available?: boolean;
  created_at: string | null;
  eligible_for_transport?: boolean;
  eligibility_reason?: string | null;
  items: ApprovedSupplyChainRequestItem[];
}

export interface ScReferenceRequisitionItem {
  sc_item_id: string;
  sc_purchase_request_id: string;
  sc_request_number: string;
  sc_item_code: string | null;
  item_name: string;
  category: string;
  quantity: number;
  available_quantity: number | null;
  stock_on_hand?: number | null;
  storage_location?: string | null;
  unit: string;
  specs: string;
  current_status: string;
  department: string;
  requested_by?: string | null;
  branch?: string | null;
  delivery_location?: string | null;
}

export interface RegisteredLocationOption {
  id: string;
  label: string;
  name: string;
  address: string;
  contact_person: string | null;
  contact_number: string | null;
  source: "ftm_location" | "sc_warehouse";
}

export interface AuthenticatedRequesterProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  department: string;
  role: string;
}

export const TRANSPORT_PURPOSE_OPTIONS = [
  "Branch Replenishment",
  "Warehouse Transfer",
  "Supply Delivery",
  "Equipment Dispatch",
  "Document Transport",
  "Other",
] as const;

export const PREFERRED_DELIVERY_TIME_OPTIONS = [
  "",
  "Morning (08:00 - 12:00)",
  "Afternoon (13:00 - 17:00)",
  "End of Day (17:00 - 19:00)",
] as const;

export interface ScWarehouseZoneRef {
  id: string;
  zone_code: string;
  zone_name: string;
  building_or_hub: string | null;
  description: string | null;
}

export const TRANSPORT_PRIORITY_OPTIONS: TransportRequestPriority[] = ["Low", "Normal", "High", "Urgent"];

export const HANDLING_REQUIREMENT_OPTIONS = [
  "Fragile",
  "Heavy",
  "Perishable",
  "Keep Dry",
  "Keep Upright",
  "Temperature Controlled",
  "Secured Documents",
] as const;

export const VEHICLE_TYPE_PREFERENCES = [
  "Motorcycle / Light Courier",
  "Delivery Van",
  "Pickup Truck",
  "Medium Truck (4-Wheeler / 6-Wheeler)",
  "Heavy Truck (10-Wheeler)",
  "Refrigerated Van",
] as const;

export const ATTACHMENT_CATEGORY_LABELS: Record<TransportAttachmentCategory, string> = {
  delivery_documents: "Delivery Documents",
  packing_list: "Item List / Packing List",
  supporting_documents: "Supporting Documents",
  additional_photos: "Additional Photos",
};

export const DELIVERY_REQUEST_TYPE_LABELS: Record<DeliveryRequestType, string> = {
  company_supplies: "Company Supplies Transportation",
  interdepartmental_transfer: "Interdepartmental Transfer",
  warehouse_to_branch: "Warehouse-to-Branch Delivery",
  business_parcel: "Business Parcel Transportation",
};

export function transportStatusLabel(status: IncomingTransportStatus): string {
  const labels: Record<IncomingTransportStatus, string> = {
    pending_review: "Pending Review",
    clarification_requested: "Clarification Requested",
    approved: "Approved",
    rejected: "Rejected",
    scheduled: "Scheduled",
    assigned: "Assigned",
    partially_picked_up: "Partially Picked Up",
    in_transit: "In Transit",
    partially_delivered: "Partially Delivered",
    returning: "Returning",
    returned: "Returned to Origin",
    completed: "Completed",
    cancelled: "Cancelled",
  };
  return labels[status] || status;
}

export function transportStatusBadgeClass(status: IncomingTransportStatus): string {
  switch (status) {
    case "completed":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "clarification_requested":
      return "border-orange-200 bg-orange-50 text-orange-800";
    case "in_transit":
      return "border-indigo-200 bg-indigo-50 text-indigo-700";
    case "returning":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "returned":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "partially_picked_up":
    case "partially_delivered":
      return "border-amber-200 bg-amber-50 text-amber-800";
    case "assigned":
    case "scheduled":
    case "approved":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "rejected":
    case "cancelled":
      return "border-rose-200 bg-rose-50 text-rose-700";
    case "pending_review":
    default:
      return "border-amber-200 bg-amber-50 text-amber-800";
  }
}
