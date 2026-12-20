"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  History,
  MessageSquareWarning,
  Package,
  RefreshCw,
  ShieldAlert,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { fetchJson } from "../../../lib/api";
import {
  ATTACHMENT_CATEGORY_LABELS,
  DELIVERY_REQUEST_TYPE_LABELS,
  transportStatusBadgeClass,
  transportStatusLabel,
  type IncomingTransportRequest,
} from "../../../lib/incomingTransportTypes";

export interface AssignableVehicle {
  id: string;
  plate_number: string | null;
  vehicle_type: string | null;
  capacity_kg: number | null;
  status: string | null;
  availability: string | null;
  assignment_status: string | null;
}

export interface AssignableDriver {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  is_active: boolean | null;
  dispatch_status: string | null;
}

export interface AssignableRoutePlan {
  id: string;
  name: string | null;
  pickup_location: string | null;
  status: string | null;
}

interface IncomingRequestDetailModalProps {
  request: IncomingTransportRequest | null;
  canManage: boolean;
  vehicles: AssignableVehicle[];
  drivers: AssignableDriver[];
  routePlans: AssignableRoutePlan[];
  onClose: () => void;
  onUpdated: (updated: IncomingTransportRequest) => void;
}

const inputClass =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100";

function fmtDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-PH", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function IncomingRequestDetailModal({
  request,
  canManage,
  vehicles,
  drivers,
  routePlans,
  onClose,
  onUpdated,
}: IncomingRequestDetailModalProps) {
  const [detailState, setDetailState] = useState<{ id: string; record: IncomingTransportRequest } | null>(null);
  const [tab, setTab] = useState<"overview" | "fulfillment" | "logs">("overview");
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Review state
  const [reviewRemarks, setReviewRemarks] = useState("");

  // Schedule & assignment state
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [selectedRoutePlanId, setSelectedRoutePlanId] = useState("");
  const [scheduledPickupAt, setScheduledPickupAt] = useState("");
  const [scheduledDeliveryAt, setScheduledDeliveryAt] = useState("");
  const [assignNotes, setAssignNotes] = useState("");

  // Item-level pickup & delivery state
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [pickupScStatus, setPickupScStatus] = useState<"On the Way" | "Picked Up">("On the Way");
  const [deliveryProofUrl, setDeliveryProofUrl] = useState("");
  const [deliveryProofNotes, setDeliveryProofNotes] = useState("");
  const [completionRemarks, setCompletionRemarks] = useState("");
  const [recipientConfirmed, setRecipientConfirmed] = useState(false);

  const live = useMemo(
    () => (request && detailState?.id === request.id ? detailState.record : request),
    [request, detailState]
  );

  const requestRef = useRef(request);
  const updatedRef = useRef(onUpdated);
  useEffect(() => { requestRef.current = request; updatedRef.current = onUpdated; }, [request, onUpdated]);
  const requestId = request?.id;
  const loadDetail = useCallback(async () => {
    if (!requestId) return;
    setLoadingDetail(true);
    try {
      const res = (await fetchJson(
        `/api/transportation-requests/${encodeURIComponent(requestId)}`,
        { cache: "no-store" }
      )) as { request?: IncomingTransportRequest };
      if (res.request) {
        if (requestRef.current?.id !== requestId) return;
        setDetailState({ id: requestId, record: res.request });
        updatedRef.current(res.request);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load request details.");
    } finally {
      setLoadingDetail(false);
    }
  }, [requestId]);

  useEffect(() => {
    const request = requestRef.current;
    if (!request) return;
    const timer = window.setTimeout(() => {
      setError("");
      setNotice("");
      setSelectedItemIds([]);
      setPickupScStatus("On the Way");
      setRecipientConfirmed(false);
      const defaultPickup =
        request.scheduled_pickup_at?.slice(0, 16) ||
        `${request.requested_delivery_date}T08:00`;
      const defaultDelivery =
        request.scheduled_delivery_at?.slice(0, 16) ||
        `${request.requested_delivery_date}T${(request.preferred_delivery_time || "14:00").slice(0, 5)}`;
      setSelectedVehicleId(request.assigned_vehicle_id || "");
      setSelectedDriverId(request.assigned_driver_id || "");
      setSelectedRoutePlanId(request.route_plan_id || "");
      setScheduledPickupAt(defaultPickup);
      setScheduledDeliveryAt(defaultDelivery);
      void loadDetail();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [requestId, loadDetail]);

  if (!live) return null;

  const runAction = async (body: Record<string, unknown>, successText: string) => {
    if (acting) return;
    setActing(true);
    setError("");
    setNotice("");
    try {
      const res = (await fetchJson(
        `/api/transportation-requests/${encodeURIComponent(live.id)}`,
        { method: "PATCH", body: JSON.stringify(body) }
      )) as {
        request?: IncomingTransportRequest;
        sync_summary?: { succeeded: number; already_synced: number; failed: number };
      };
      if (res.request) {
        setDetailState({ id: live.id, record: res.request });
        onUpdated(res.request);
      }
      setSelectedItemIds([]);
      const syncMsg = res.sync_summary
        ? ` (${res.sync_summary.succeeded} synced, ${res.sync_summary.already_synced} already synced, ${res.sync_summary.failed} failed)`
        : "";
      if (res.sync_summary && res.sync_summary.failed > 0) {
        setError(
          `FTM saved the update, but ${res.sync_summary.failed} item(s) failed to sync with Supply Chain (${res.sync_summary.succeeded} synced, ${res.sync_summary.already_synced} already synced). Check the sync error details and use Retry Sync once the Supply Chain API is available.`
        );
      } else {
        setNotice(`${successText}${syncMsg}`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Action failed.");
    } finally {
      setActing(false);
    }
  };

  const toggleItem = (id: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const pendingItems = live.items.filter((i) => i.ftm_item_status === "pending");
  const pickedUpItems = live.items.filter((i) => i.ftm_item_status === "picked_up");
  const failedSyncItems = live.items.filter((i) => i.sc_sync_status === "sync_failed");

  const isSupplyChainSource = live.source_system !== "DEPARTMENT_PORTAL";
  const reservationPending = Boolean(live.delivery_submission_status && live.delivery_submission_status !== "acknowledged");
  const canReview = canManage && !reservationPending && ["pending_review", "clarification_requested"].includes(live.status);
  const canAssign = canManage && !reservationPending && ["approved", "scheduled", "assigned"].includes(live.status);
  const canFulfill =
    canManage &&
    ["assigned", "scheduled", "partially_picked_up", "in_transit", "partially_delivered"].includes(live.status);

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 1760 }}
      className="fixed inset-0 z-[1760] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !acting) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="incoming-req-detail-title"
        style={{ width: "min(96vw, 1200px)", maxHeight: "93vh", display: "flex", flexDirection: "column" }}
        className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">
                {isSupplyChainSource ? "Supply Chain → FTM Incoming Request" : "Department Portal → FTM Delivery Request"}
              </span>
              {live.request_type && (
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                  {DELIVERY_REQUEST_TYPE_LABELS[live.request_type] || live.request_type}
                </span>
              )}
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${transportStatusBadgeClass(live.status)}`}>
                {transportStatusLabel(live.status)}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                Priority: {live.request_priority}
              </span>
            </div>
            <h2 id="incoming-req-detail-title" className="mt-1 font-mono text-lg font-bold text-slate-950">
              {live.fleet_delivery_id || live.request_reference}
            </h2>
            <p className="text-xs text-slate-500">
              {live.sc_request_number ? (
                <>SC PR <b className="text-slate-700">{live.sc_request_number}</b> · </>
              ) : null}
              {live.requesting_department}
              {live.branch ? ` · ${live.branch}` : ""} · Requested by <b>{live.requester_name}</b> on {fmtDateTime(live.request_date)}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail()}
              disabled={loadingDetail || acting}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDetail ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={acting}
              aria-label="Close modal"
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <nav className="flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5">
          {[
            { key: "overview", label: "Request & Fleet Assignment" },
            {
              key: "fulfillment",
              label: isSupplyChainSource
                ? `Items & Supply Chain Sync (${live.items.length})`
                : `Cargo Items & Fulfillment (${live.items.length})`,
            },
            {
              key: "logs",
              label: isSupplyChainSource
                ? `Sync Logs & History (${live.sync_logs.length + live.events.length})`
                : `Timeline & History (${live.events.length})`,
            },
          ].map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key as typeof tab)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                tab === entry.key
                  ? "border-rose-700 bg-rose-700 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:text-rose-700"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </nav>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {tab === "overview" && (
            <>
              {/* A, B, C, E Summary Grid */}
              <div className="grid gap-3 md:grid-cols-2">
                <SectionBox title="A. Request Information">
                  {isSupplyChainSource ? (
                    <Row label="SC Request #" value={live.sc_request_number || live.items[0]?.sc_request_number || "—"} />
                  ) : (
                    live.external_reference && <Row label="External Ref" value={live.external_reference} />
                  )}
                  <Row label="Fleet Delivery ID" value={live.fleet_delivery_id || live.request_reference} />
                  <Row label="Department" value={live.source_departments?.join(", ") || live.requesting_department} />
                  {live.submitted_by_department && live.submitted_by_department !== live.requesting_department && (
                    <Row label="Submitted By Dept" value={live.submitted_by_department} />
                  )}
                  {live.receiving_department && <Row label="Receiving Dept" value={live.receiving_department} />}
                  {live.branch && <Row label="Branch" value={live.branch} />}
                  <Row
                    label="Requester"
                    value={
                      live.requester_contact_number
                        ? `${live.requester_name} (${live.requester_contact_number})`
                        : live.requester_name
                    }
                  />
                  <Row
                    label="Requested Delivery"
                    value={
                      live.preferred_delivery_time
                        ? `${live.requested_delivery_date} · ${live.preferred_delivery_time}`
                        : live.requested_delivery_date
                    }
                  />
                  <Row label="Purpose" value={live.purpose_of_transportation} />
                </SectionBox>

                <SectionBox title="E. Transportation Requirements">
                  <Row label="Preferred Vehicle Type" value={live.preferred_vehicle_type || "Assigned by FTM"} />
                  <Row
                    label="Cargo Totals"
                    value={`${live.items.length} item(s) · ${live.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0)} total qty${live.estimated_total_weight_kg > 0 ? ` · ${live.estimated_total_weight_kg} kg` : ""}`}
                  />
                  <Row
                    label="Assistance"
                    value={`Loading: ${live.loading_assistance_required ? "Yes" : "No"} · Unloading: ${live.unloading_assistance_required ? "Yes" : "No"}`}
                  />
                  <Row label="Special Requirements" value={live.special_vehicle_requirements || "None"} />
                </SectionBox>

                <SectionBox title="B. Pickup Information">
                  {live.pickup_branch_name && <Row label="Pickup Branch" value={live.pickup_branch_name} />}
                  <Row label="Warehouse / Origin" value={live.pickup_location_name} />
                  <Row label="Complete Address" value={live.pickup_complete_address || "—"} />
                  {live.pickup_lat != null && live.pickup_lng != null && (
                    <Row label="GPS Coordinates" value={`${Number(live.pickup_lat).toFixed(6)}, ${Number(live.pickup_lng).toFixed(6)}`} />
                  )}
                  <Row
                    label="Contact Person"
                    value={[live.pickup_contact_person, live.pickup_contact_number].filter(Boolean).join(" · ") || "—"}
                  />
                  <Row label="Instructions" value={live.pickup_instructions || "—"} />
                </SectionBox>

                <SectionBox title="C. Delivery Information">
                  <Row label="Destination Branch" value={live.destination_branch} />
                  {live.destination_location_name && <Row label="Location / Room" value={live.destination_location_name} />}
                  <Row label="Complete Address" value={live.delivery_complete_address || "—"} />
                  {live.destination_lat != null && live.destination_lng != null && (
                    <Row label="GPS Coordinates" value={`${Number(live.destination_lat).toFixed(6)}, ${Number(live.destination_lng).toFixed(6)}`} />
                  )}
                  <Row
                    label="Recipient"
                    value={
                      live.recipient_contact_number
                        ? `${live.recipient_name} (${live.recipient_contact_number})`
                        : live.recipient_name
                    }
                  />
                  <Row label="Instructions" value={live.delivery_instructions || "—"} />
                  {(live.delivery_destinations?.length || 0) > 1 && (
                    <div className="mt-2 space-y-1.5 border-t border-slate-200 pt-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-rose-700">
                        All Delivery Destinations ({live.delivery_destinations?.length})
                      </span>
                      {live.delivery_destinations?.map((stop, idx) => (
                        <div key={stop.id} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
                          <p className="font-semibold text-slate-900">
                            Stop {idx + 1}: {stop.name}
                          </p>
                          <p className="text-slate-600">{stop.address}</p>
                          <p className="text-slate-500">
                            Recipient: {stop.recipient_name} ({stop.recipient_contact_number})
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionBox>
              </div>

              {/* F. Private Signed-URL Attachments */}
              <SectionBox title={`F. Attachments (${live.attachments.length})`}>
                {live.attachments.length === 0 ? (
                  <p className="text-slate-500">No documents or photos were attached.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {live.attachments.map((att) => (
                      <div key={att.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{att.file_name}</p>
                          <p className="text-[10px] text-slate-500">
                            {ATTACHMENT_CATEGORY_LABELS[att.category]} · {Math.max(1, Math.round(att.file_size / 1024))} KB
                          </p>
                        </div>
                        {att.signed_url ? (
                          <a
                            href={att.signed_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-slate-200 px-2 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <ExternalLink className="h-3 w-3" />
                            View
                          </a>
                        ) : (
                          <span className="text-[10px] text-slate-400">Unavailable</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </SectionBox>

              {/* Clarification & Fleet Manager Review */}
              {live.clarification_message && (
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
                  <div>
                    <p className="font-bold">
                      Clarification Requested ({fmtDateTime(live.clarification_requested_at || null)})
                    </p>
                    <p className="mt-1">{live.clarification_message}</p>
                  </div>
                  {live.clarification_response && (
                    <div className="rounded-lg border border-emerald-200 bg-white p-2.5 text-slate-800">
                      <p className="text-[10px] font-bold uppercase text-emerald-700">
                        Department Response ({fmtDateTime(live.clarification_responded_at || null)})
                      </p>
                      <p className="mt-0.5">{live.clarification_response}</p>
                    </div>
                  )}
                </div>
              )}

              {live.rejection_reason && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-900">
                  <p className="font-bold">Rejected by {live.reviewed_by_name || "Fleet Manager"} ({fmtDateTime(live.reviewed_at)})</p>
                  <p className="mt-1">{live.rejection_reason}</p>
                </div>
              )}

              {reservationPending && <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-semibold">Supply Chain delivery submission is not confirmed</p><p className="mt-1 text-xs leading-5">Supply Chain owns this submission. FTM will keep this request out of review and assignment until Supply Chain sends the Delivery Requested acknowledgement.</p>
              </div>}
              {canReview && (
                <SectionBox title="Fleet Manager Review & Decision (FTM Only)">
                  <div className="space-y-3">
                    <input
                      value={reviewRemarks}
                      onChange={(e) => setReviewRemarks(e.target.value)}
                      placeholder="Review remarks, clarification question, or rejection reason..."
                      className={inputClass}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => void runAction({ action: "approve", remarks: reviewRemarks }, "Request approved")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                        Approve Request
                      </button>
                      <button
                        type="button"
                        disabled={acting || !reviewRemarks.trim()}
                        onClick={() =>
                          void runAction(
                            { action: "request_clarification", remarks: reviewRemarks },
                            "Clarification requested from department"
                          )
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <MessageSquareWarning className="h-4 w-4" />
                        Request Clarification
                      </button>
                      <button
                        type="button"
                        disabled={acting}
                        onClick={() => void runAction({ action: "reject", remarks: reviewRemarks }, "Request rejected")}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-4 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <XCircle className="h-4 w-4" />
                        Reject Request
                      </button>
                    </div>
                  </div>
                </SectionBox>
              )}

              {/* Primary VRDS Workflow Stage Handoff */}
              {live.status === "approved" && !reservationPending && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-slate-800">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-rose-900">Ready for Route Planning</p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      This request is approved. Organize it with pickup/drop-off coordinates and optimize the trip in Route Planning before assigning a driver and vehicle.
                    </p>
                  </div>
                  <a
                    href={`/vrds/route-planning?requests=${encodeURIComponent(live.id)}&purpose=${live.request_type === "business_parcel" ? "business_parcel" : "company_supply"}`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-800"
                  >
                    Open in Route Planning →
                  </a>
                </div>
              )}

              {live.status === "scheduled" && live.route_plan_id && !live.trip_id && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/80 p-4 text-slate-800">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-sky-900">Route Planned — Ready for Dispatch Assignment</p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Route <span className="font-mono font-semibold">{live.route_plan_id}</span> is planned. Proceed to Driver &amp; Vehicle Assignment to dispatch this trip.
                    </p>
                  </div>
                  <a
                    href={`/vrds/missions?tab=assignment&routePlanId=${encodeURIComponent(live.route_plan_id)}`}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-800"
                  >
                    Proceed to Driver &amp; Vehicle Assignment →
                  </a>
                </div>
              )}

              {/* FTM Schedule, Route Plan, Vehicle & Driver Assignment */}
              <SectionBox title="FTM Scheduling, Route Plan & Fleet Assignment">
                {(live.assigned_vehicle_plate || live.route_plan_id) && (
                  <div className="mb-3 grid gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sky-950 sm:grid-cols-3">
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-sky-700">Assigned Vehicle</span>
                      <p className="font-bold">{live.assigned_vehicle_plate ? `${live.assigned_vehicle_plate} (${live.assigned_vehicle_id})` : "Awaiting assignment"}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-sky-700">Assigned Driver</span>
                      <p className="font-bold">{live.assigned_driver_name || live.assigned_driver_id || "Awaiting assignment"}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-sky-700">Linked Trip &amp; Route</span>
                      <p className="font-mono font-bold">{live.trip_id || live.route_plan_id || "—"}</p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {live.trip_id && (
                          <a href="/vrds/missions" className="text-[10px] font-semibold text-rose-700 underline">
                            Open Active Deliveries →
                          </a>
                        )}
                        {live.route_plan_id && !live.trip_id && (
                          <a href={`/vrds/missions?tab=assignment&routePlanId=${encodeURIComponent(live.route_plan_id)}`} className="text-[10px] font-semibold text-rose-700 underline">
                            Assign Driver &amp; Vehicle →
                          </a>
                        )}
                        {live.route_plan_id && (
                          <a href="/vrds/route-planning" className="text-[10px] font-semibold text-sky-700 underline">
                            Open Route Planning →
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {canAssign ? (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Select Airship Vehicle *</span>
                        <select value={selectedVehicleId} onChange={(e) => setSelectedVehicleId(e.target.value)} className={inputClass}>
                          <option value="">Choose vehicle...</option>
                          {vehicles.map((v) => {
                            const st = String(v.availability || v.status || "available");
                            const blocked = /in transit|maintenance|out of service|unavailable/i.test(st);
                            return (
                              <option key={v.id} value={v.id} disabled={blocked && v.id !== live.assigned_vehicle_id}>
                                {v.plate_number || v.id} · {v.vehicle_type || "Vehicle"} · {v.capacity_kg ?? 0} kg [{st}]
                              </option>
                            );
                          })}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Select Airship Driver *</span>
                        <select value={selectedDriverId} onChange={(e) => setSelectedDriverId(e.target.value)} className={inputClass}>
                          <option value="">Choose driver...</option>
                          {drivers.map((d) => {
                            const busy = d.is_active === false || /assigned|busy|in use|on trip/i.test(String(d.dispatch_status || ""));
                            return (
                              <option key={d.id} value={d.id} disabled={busy && d.id !== live.assigned_driver_id}>
                                {d.full_name || d.email || d.id} [{d.dispatch_status || "available"}]
                              </option>
                            );
                          })}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Link Existing Route Plan (optional)</span>
                        <select value={selectedRoutePlanId} onChange={(e) => setSelectedRoutePlanId(e.target.value)} className={inputClass}>
                          <option value="">Auto-create Supply Route Plan</option>
                          {routePlans.map((rp) => (
                            <option key={rp.id} value={rp.id}>
                              {rp.name || rp.pickup_location || rp.id} [{rp.status || "draft"}]
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Scheduled Pickup *</span>
                        <input type="datetime-local" value={scheduledPickupAt} onChange={(e) => setScheduledPickupAt(e.target.value)} className={inputClass} />
                      </label>

                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Scheduled Delivery *</span>
                        <input type="datetime-local" value={scheduledDeliveryAt} onChange={(e) => setScheduledDeliveryAt(e.target.value)} className={inputClass} />
                      </label>

                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Dispatch Notes</span>
                        <input value={assignNotes} onChange={(e) => setAssignNotes(e.target.value)} placeholder="Driver briefing..." className={inputClass} />
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={acting || !selectedVehicleId || !selectedDriverId}
                      onClick={() =>
                        void runAction(
                          {
                            action: "schedule_assign",
                            vehicle_id: selectedVehicleId,
                            driver_id: selectedDriverId,
                            route_plan_id: selectedRoutePlanId || null,
                            scheduled_pickup_at: scheduledPickupAt,
                            scheduled_delivery_at: scheduledDeliveryAt,
                            notes: assignNotes,
                          },
                          "Schedule & fleet assigned"
                        )
                      }
                      className="inline-flex h-9 items-center gap-2 rounded-lg bg-rose-700 px-4 font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                    >
                      <Truck className="h-4 w-4" />
                      {live.assigned_vehicle_id ? "Update Schedule / Assignment" : "Assign Vehicle, Driver & Create Trip"}
                    </button>
                  </div>
                ) : (
                  <p className="text-slate-500">
                    {live.status === "pending_review"
                      ? "Approve the request above before scheduling and assigning a vehicle and driver."
                      : "Scheduling is locked in the current status."}
                  </p>
                )}
              </SectionBox>
            </>
          )}

          {tab === "fulfillment" && (
            <div className="space-y-4">
              {isSupplyChainSource && failedSyncItems.length > 0 && canManage && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      <b>{failedSyncItems.length} item(s)</b> failed to synchronize with Supply Chain. Retry safely below.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={acting}
                    onClick={() =>
                      void runAction(
                        { action: "retry_sync", item_ids: failedSyncItems.map((i) => i.id) },
                        "Retried failed Supply Chain item sync"
                      )
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry All Failed Syncs
                  </button>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[920px] border-collapse text-left">
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Select</th>
                      <th className="px-3 py-2.5">{isSupplyChainSource ? "Original SC Item ID & Name" : "Item ID & Name"}</th>
                      <th className="px-3 py-2.5">Qty / Weight / Dimensions</th>
                      <th className="px-3 py-2.5">Handling</th>
                      <th className="px-3 py-2.5">FTM Execution</th>
                      {isSupplyChainSource && <th className="px-3 py-2.5">Supply Chain Item Sync</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {live.items.map((item) => {
                      const checked = selectedItemIds.includes(item.id);
                      return (
                        <tr key={item.id} className={checked ? "bg-rose-50/40" : ""}>
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!canFulfill || item.ftm_item_status === "delivered"}
                              onChange={() => toggleItem(item.id)}
                              className="h-4 w-4 rounded accent-rose-700"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-slate-900">{item.item_name}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              SC ID: <b className="text-slate-700">{item.sc_item_id}</b>
                              {item.sc_item_code ? ` (${item.sc_item_code})` : ""}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {item.department ? `${item.department} · ` : ""}
                              {item.sc_request_number ? `PR: ${item.sc_request_number}` : ""}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-800">
                              {item.quantity} {item.unit_of_measurement}
                              {item.total_weight_kg > 0 ? ` · ${item.total_weight_kg} kg` : ""}
                            </div>
                            {(item.requested_qty != null || item.available_quantity != null) && (
                              <div className="text-[10px] text-slate-500">
                                {item.requested_qty != null ? `Req ${item.requested_qty}` : ""}
                                {item.approved_qty != null ? ` · Appr ${item.approved_qty}` : ""}
                                {item.available_quantity != null ? ` · Avail ${item.available_quantity}` : ""}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-500">{item.dimensions_text || "—"}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {item.handling_requirements.length
                                ? item.handling_requirements.map((h) => (
                                    <span key={h} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                      {h}
                                    </span>
                                  ))
                                : "Standard"}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                item.ftm_item_status === "delivered"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : item.ftm_item_status === "picked_up"
                                    ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {item.ftm_item_status === "delivered"
                                ? "Delivered"
                                : item.ftm_item_status === "picked_up"
                                  ? "Picked Up"
                                  : "Pending Pickup"}
                            </span>
                            {item.picked_up_at && (
                              <div className="mt-0.5 text-[10px] text-slate-500">Picked: {fmtDateTime(item.picked_up_at)}</div>
                            )}
                            {item.delivered_at && (
                              <div className="text-[10px] text-emerald-700">Delivered: {fmtDateTime(item.delivered_at)}</div>
                            )}
                          </td>
                          {isSupplyChainSource && (
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                  item.sc_sync_status === "synced_completed"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : item.sc_sync_status === "synced_on_the_way"
                                      ? "border-sky-200 bg-sky-50 text-sky-700"
                                      : item.sc_sync_status === "synced_delivery_requested"
                                        ? "border-amber-200 bg-amber-50 text-amber-800"
                                        : item.sc_sync_status === "synced_cancelled"
                                          ? "border-slate-300 bg-slate-100 text-slate-700"
                                          : item.sc_sync_status === "sync_failed"
                                            ? "border-rose-200 bg-rose-50 text-rose-700"
                                            : "border-slate-200 bg-slate-100 text-slate-600"
                                }`}
                              >
                                {item.sc_reported_status ||
                                  (item.sc_sync_status === "synced_delivery_requested"
                                    ? "Delivery Requested"
                                    : item.sc_sync_status === "synced_cancelled"
                                      ? "Approved (Cancelled)"
                                      : "Not Synced")}
                              </span>
                              {item.sc_last_sync_error && (
                                <p className="mt-1 max-w-[200px] text-[10px] text-rose-700">{item.sc_last_sync_error}</p>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {canFulfill && (
                <SectionBox
                  title={
                    isSupplyChainSource
                      ? "Item-Level Pickup (On the Way / Picked Up) & Delivery (Completed) Synchronization"
                      : "Item-Level Pickup & Delivery Confirmation (FTM Execution)"
                  }
                >
                  <div className="space-y-3">
                    <div className={`grid gap-3 ${isSupplyChainSource ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
                      {isSupplyChainSource && (
                        <label className="block space-y-1">
                          <span className="font-semibold text-slate-700">Step 3 Pickup Status</span>
                          <select
                            value={pickupScStatus}
                            onChange={(e) => setPickupScStatus(e.target.value as "On the Way" | "Picked Up")}
                            className={inputClass}
                          >
                            <option value="On the Way">On the Way (Default)</option>
                            <option value="Picked Up">Picked Up</option>
                          </select>
                        </label>
                      )}
                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Proof of Delivery URL</span>
                        <input
                          value={deliveryProofUrl}
                          onChange={(e) => setDeliveryProofUrl(e.target.value)}
                          placeholder="Photo/POD reference URL..."
                          className={inputClass}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Recipient / Proof Notes</span>
                        <input
                          value={deliveryProofNotes}
                          onChange={(e) => setDeliveryProofNotes(e.target.value)}
                          placeholder="Received by / condition notes..."
                          className={inputClass}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="font-semibold text-slate-700">Completion Remarks</span>
                        <input
                          value={completionRemarks}
                          onChange={(e) => setCompletionRemarks(e.target.value)}
                          placeholder="Handover remarks..."
                          className={inputClass}
                        />
                      </label>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={recipientConfirmed}
                        onChange={(e) => setRecipientConfirmed(e.target.checked)}
                        className="h-4 w-4 rounded accent-emerald-600"
                      />
                      Physical delivery and recipient handover confirmed (required before marking Step 4 &ldquo;Completed&rdquo;)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={acting || pendingItems.length === 0}
                        onClick={() =>
                          void runAction(
                            {
                              action: "pickup_items",
                              sc_status: pickupScStatus,
                              item_ids: selectedItemIds.length ? selectedItemIds : pendingItems.map((i) => i.id),
                              remarks: completionRemarks,
                            },
                            isSupplyChainSource
                              ? `Pickup confirmed & Supply Chain updated to "${pickupScStatus}"`
                              : "Pickup confirmed for selected items"
                          )
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 font-semibold text-white hover:bg-sky-800 disabled:opacity-45"
                      >
                        <Package className="h-4 w-4" />
                        {isSupplyChainSource ? `Confirm Pickup → Sync "${pickupScStatus}"` : "Confirm Pickup"}
                      </button>

                      <button
                        type="button"
                        disabled={
                          acting ||
                          pickedUpItems.length === 0 ||
                          (!recipientConfirmed &&
                            !deliveryProofUrl.trim() &&
                            !deliveryProofNotes.trim() &&
                            !completionRemarks.trim())
                        }
                        onClick={() =>
                          void runAction(
                            {
                              action: "deliver_items",
                              item_ids: selectedItemIds.length ? selectedItemIds : pickedUpItems.map((i) => i.id),
                              delivery_proof_url: deliveryProofUrl,
                              delivery_proof_notes: deliveryProofNotes,
                              completion_remarks: completionRemarks,
                              recipient_confirmed: recipientConfirmed,
                            },
                            isSupplyChainSource
                              ? "Delivery confirmed & Supply Chain updated to Completed"
                              : "Delivery confirmed for selected items"
                          )
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {isSupplyChainSource ? 'Confirm Delivery → Sync "Completed"' : "Confirm Delivery"}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Select specific item checkboxes for partial pickup/delivery, or leave unchecked to apply to all eligible items.
                    </p>
                  </div>
                </SectionBox>
              )}
            </div>
          )}

          {tab === "logs" && (
            <div className="space-y-4">
              {isSupplyChainSource && (
                <SectionBox title="Supply Chain Item Synchronization Audit Logs">
                {live.sync_logs.length === 0 ? (
                  <p className="text-slate-500">No synchronization calls recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left">
                      <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">SC Item ID</th>
                          <th className="px-3 py-2">Item</th>
                          <th className="px-3 py-2">Target Status</th>
                          <th className="px-3 py-2">Result</th>
                          <th className="px-3 py-2">Attempt</th>
                          <th className="px-3 py-2">Error / Endpoint</th>
                          <th className="px-3 py-2">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {live.sync_logs.map((log) => (
                          <tr key={log.id}>
                            <td className="px-3 py-2 font-mono text-[10px]">{log.sc_item_id}</td>
                            <td className="px-3 py-2 font-semibold">{log.item_name}</td>
                            <td className="px-3 py-2 font-semibold">{log.target_status}</td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  log.sync_result === "failed"
                                    ? "bg-rose-100 text-rose-700"
                                    : "bg-emerald-100 text-emerald-700"
                                }`}
                              >
                                {log.sync_result}
                              </span>
                            </td>
                            <td className="px-3 py-2">#{log.attempt_number}</td>
                            <td className="px-3 py-2 text-[11px] text-slate-600">{log.error_message || log.endpoint}</td>
                            <td className="px-3 py-2 text-[10px] text-slate-500">{fmtDateTime(log.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                </SectionBox>
              )}

              <SectionBox title="Request Lifecycle History">
                <div className="space-y-2">
                  {live.events.map((ev) => (
                    <div key={ev.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                      <div className="flex items-start gap-2">
                        <History className="mt-0.5 h-3.5 w-3.5 text-rose-700" />
                        <div>
                          <p className="font-semibold text-slate-900">
                            {ev.event_type.replaceAll("_", " ")} {ev.new_status ? `→ ${ev.new_status}` : ""}
                          </p>
                          {ev.remarks && <p className="text-slate-600">{ev.remarks}</p>}
                          {ev.actor_name && <p className="text-[10px] text-slate-400">By {ev.actor_name}</p>}
                        </div>
                      </div>
                      <span className="shrink-0 text-[10px] text-slate-500">{fmtDateTime(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              </SectionBox>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function SectionBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
      <h3 className="mb-2.5 border-b border-slate-200/80 pb-1.5 text-xs font-bold text-slate-900">
        {title}
      </h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-3">
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      <span className="text-right font-semibold text-slate-800">{value}</span>
    </div>
  );
}
