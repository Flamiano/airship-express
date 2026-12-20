"use client";

import { portalFetch as fetch } from "../../../../lib/departmentPortalApi";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "../portal.module.css";
import {
  CheckCircle2,
  CircleAlert,
  Clock,
  ExternalLink,
  History,
  MapPin,
  MessageSquareWarning,
  Package,
  RefreshCw,
  Send,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import {
  ATTACHMENT_CATEGORY_LABELS,
  DELIVERY_REQUEST_TYPE_LABELS,
  transportStatusBadgeClass,
  transportStatusLabel,
  type IncomingTransportRequest,
  type IncomingTransportStatus,
} from "../../../../lib/incomingTransportTypes";

interface PortalRequestDetailModalProps {
  request: IncomingTransportRequest | null;
  onClose: () => void;
  onUpdated: (updated: IncomingTransportRequest) => void;
}

const STANDARD_STEPS: Array<{
  key: string;
  label: string;
  hint: string;
}> = [
  { key: "received", label: "Received", hint: "Transmitted to FTM" },
  { key: "reviewed", label: "Reviewed", hint: "Fleet Manager review" },
  { key: "approved", label: "Approved", hint: "Cleared for scheduling" },
  { key: "scheduled", label: "Scheduled & Assigned", hint: "Vehicle & driver assigned" },
  { key: "picked_up", label: "Picked Up", hint: "Collected from origin" },
  { key: "in_transit", label: "In Transit", hint: "En route to destination" },
  { key: "completed", label: "Completed", hint: "Delivered & confirmed" },
];

function computeActiveStepIndex(req: IncomingTransportRequest): number {
  const st: IncomingTransportStatus = req.status;
  if (st === "completed") return 6;
  if (st === "in_transit" || st === "partially_delivered" || st === "returning" || st === "returned") {
    return 5;
  }
  if (st === "partially_picked_up") return 4;
  if (req.items.some((i) => i.ftm_item_status === "picked_up" || i.ftm_item_status === "delivered")) {
    return 4;
  }
  if (st === "assigned" || st === "scheduled") return 3;
  if (st === "approved") return 2;
  if (req.reviewed_at || st === "clarification_requested" || st === "rejected") return 1;
  return 0;
}

function fmtDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-PH", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function PortalRequestDetailModal({
  request,
  onClose,
  onUpdated,
}: PortalRequestDetailModalProps) {
  const [live, setLive] = useState<IncomingTransportRequest | null>(request);
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clarificationReply, setClarificationReply] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [showCancelBox, setShowCancelBox] = useState(false);

  const dialog = useRef<HTMLElement>(null);
  const closeCallback = useRef(onClose);
  useEffect(() => { closeCallback.current = onClose; }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const focusable = () => Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea, a[href], [tabindex="0"]') || []);
    focusable()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeCallback.current();
      if (event.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, []);
  const requestId = request?.id;
  const updatedCallback = useRef(onUpdated);
  useEffect(() => { updatedCallback.current = onUpdated; }, [onUpdated]);
  const loadDetail = useCallback(async () => {
    if (!requestId) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/delivery-portal/requests/${encodeURIComponent(requestId)}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        request?: IncomingTransportRequest;
        error?: string;
      };
      if (res.ok && data.request) {
        setLive(data.request);
        updatedCallback.current(data.request);
      } else if (!res.ok) {
        setError(data.error || "Unable to load request details.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load request details.");
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadDetail(), 0);
    const poll = window.setInterval(() => { if (document.visibilityState === "visible") void loadDetail(); }, 15_000);
    return () => { window.clearTimeout(timer); window.clearInterval(poll); };
  }, [loadDetail]);

  if (!live) return null;

  const activeIdx = computeActiveStepIndex(live);
  const isTerminalNegative = ["rejected", "cancelled", "returned", "returning"].includes(live.status);
  const canRespondClarification = live.status === "clarification_requested";
  const canCancel = ["pending_review", "clarification_requested"].includes(live.status);
  const destinations = live.delivery_destinations?.length
    ? live.delivery_destinations
    : [
        {
          id: "primary",
          name: live.destination_branch,
          address: live.delivery_complete_address,
          recipient_name: live.recipient_name,
          recipient_contact_number: live.recipient_contact_number,
          delivery_instructions: live.delivery_instructions,
        },
      ];

  const runPortalPatch = async (body: Record<string, unknown>, successText: string) => {
    if (acting) return;
    setActing(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/delivery-portal/requests/${encodeURIComponent(live.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        request?: IncomingTransportRequest;
        error?: string;
      };
      if (!res.ok || !json.request) {
        setError(json.error || "Unable to update request.");
        return;
      }
      setLive(json.request);
      onUpdated(json.request);
      setNotice(successText);
      setClarificationReply("");
      setCancelReason("");
      setShowCancelBox(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Update failed.");
    } finally {
      setActing(false);
    }
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 1760 }}
      className={`${styles.modalRoot} fixed inset-0 z-[1760] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !acting) onClose();
      }}
    >
      <section
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="portal-request-detail-title"
        style={{ width: "min(96vw, 1080px)", maxHeight: "92vh", display: "flex", flexDirection: "column" }}
        className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
                {live.request_type
                  ? DELIVERY_REQUEST_TYPE_LABELS[live.request_type]
                  : "Department Delivery Request"}
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${transportStatusBadgeClass(live.status)}`}>
                {transportStatusLabel(live.status)}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                Priority: {live.request_priority}
              </span>
            </div>
            <h2 id="portal-request-detail-title" className="mt-1 font-mono text-lg font-bold text-slate-950">
              {live.request_reference}
            </h2>
            <p className="text-xs text-slate-500">
              {live.requesting_department} · Requested by <b>{live.requester_name}</b> on {fmtDateTime(live.request_date)}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail()}
              disabled={loading || acting}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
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

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 text-xs">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Delivery Workflow Timeline */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#b80049]">
                FTM Operational Progress Timeline
              </h3>
              {live.trip_id && (
                <span className="font-mono text-[11px] font-semibold text-slate-600">
                  Trip: {live.trip_id}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {STANDARD_STEPS.map((step, idx) => {
                const done = !isTerminalNegative && idx < activeIdx;
                const current =
                  live.status === "completed"
                    ? idx === 6
                    : !isTerminalNegative && idx === activeIdx;
                return (
                  <div
                    key={step.key}
                    className={`rounded-xl border p-2.5 transition ${
                      done || (current && live.status === "completed")
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : current
                          ? "border-[#b80049] bg-rose-50 text-rose-950 ring-2 ring-rose-100"
                          : "border-slate-200 bg-white text-slate-400"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-bold">
                      {done || (current && live.status === "completed") ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : current ? (
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[#b80049]" />
                      ) : (
                        <span className="h-2.5 w-2.5 rounded-full bg-slate-200" />
                      )}
                      <span className="truncate">{step.label}</span>
                    </div>
                    <p className="mt-1 text-[10px] leading-tight opacity-85">{step.hint}</p>
                  </div>
                );
              })}
            </div>

            {live.status === "clarification_requested" && (
              <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50 p-3.5 text-orange-950">
                <p className="flex items-center gap-1.5 font-bold">
                  <MessageSquareWarning className="h-4 w-4 text-orange-700" />
                  Clarification Requested by {live.clarification_requested_by || "Fleet Manager"} ({fmtDateTime(live.clarification_requested_at)})
                </p>
                <p className="mt-1 text-slate-800">{live.clarification_message}</p>
              </div>
            )}

            {live.status === "rejected" && live.rejection_reason && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-950">
                <p className="flex items-center gap-1.5 font-bold">
                  <XCircle className="h-4 w-4 text-rose-700" />
                  Rejected by {live.reviewed_by_name || "Fleet Manager"} ({fmtDateTime(live.reviewed_at)})
                </p>
                <p className="mt-1">{live.rejection_reason}</p>
              </div>
            )}

            {(live.status === "returning" || live.status === "returned") && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <b>{transportStatusLabel(live.status)}:</b> A delivery exception occurred after pickup; items are handled via Return to Origin.
              </div>
            )}
          </section>

          {/* Interactive Clarification Response */}
          {canRespondClarification && (
            <section className="space-y-2.5 rounded-2xl border border-orange-200 bg-orange-50/40 p-4">
              <h3 className="text-xs font-bold text-slate-900">Respond to FTM Clarification Request</h3>
              <textarea
                rows={3}
                value={clarificationReply}
                onChange={(e) => setClarificationReply(e.target.value)}
                placeholder="Provide updated contact details, dock instructions, or requested clarifications..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#b80049]"
              />
              <button
                type="button"
                disabled={acting || clarificationReply.trim().length < 3}
                onClick={() =>
                  void runPortalPatch(
                    { action: "respond_clarification", response: clarificationReply.trim() },
                    "Clarification response sent to FTM Fleet Managers."
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#b80049] px-4 text-xs font-semibold text-white hover:bg-[#9b003c] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Submit Response &amp; Return to Review
              </button>
            </section>
          )}

          {/* Fleet Assignment & Schedule Summary (FTM Controlled) */}
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">
              <Truck className="h-3.5 w-3.5 text-[#b80049]" />
              FTM Dispatch &amp; Schedule Status
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <span className="text-[10px] font-semibold uppercase text-slate-400">Assigned Vehicle</span>
                <p className="font-bold text-slate-900">{live.assigned_vehicle_plate || "Pending FTM Assignment"}</p>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase text-slate-400">Assigned Driver</span>
                <p className="font-bold text-slate-900">{live.assigned_driver_name || "Pending FTM Assignment"}</p>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase text-slate-400">Scheduled Pickup</span>
                <p className="font-semibold text-slate-800">{fmtDateTime(live.scheduled_pickup_at)}</p>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase text-slate-400">Scheduled Delivery</span>
                <p className="font-semibold text-slate-800">{fmtDateTime(live.scheduled_delivery_at)}</p>
              </div>
            </div>
            {(live.delivery_proof_notes || live.completion_remarks || live.delivery_proof_url) && (
              <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-700">
                <b>Completion Notes:</b> {live.delivery_proof_notes || live.completion_remarks || "Delivery proof recorded"}
                {live.delivery_proof_url && (
                  <>
                    {" · "}
                    <a
                      href={live.delivery_proof_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#b80049] underline"
                    >
                      View Proof
                    </a>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Request, Pickup & Destinations */}
          <div className="grid gap-3 md:grid-cols-2">
            <InfoBox title="Request Details">
              <InfoRow label="Origin Dept(s)" value={live.source_departments?.join(", ") || live.requesting_department} />
              {live.submitted_by_department && live.submitted_by_department !== live.requesting_department && (
                <InfoRow label="Submitted By Dept" value={live.submitted_by_department} />
              )}
              <InfoRow label="Purpose" value={live.purpose_of_transportation} />
              <InfoRow
                label="Requested Schedule"
                value={
                  live.preferred_delivery_time
                    ? `${live.requested_delivery_date} · ${live.preferred_delivery_time}`
                    : live.requested_delivery_date
                }
              />
              {live.receiving_department && (
                <InfoRow label="Receiving Dept" value={live.receiving_department} />
              )}
              {(live.external_reference || live.sc_request_number) && (
                <InfoRow label="External / SC Ref" value={live.source_sc_request_numbers?.join(", ") || live.sc_request_number || live.external_reference || "—"} />
              )}
              <InfoRow
                label="Vehicle Preference"
                value={live.preferred_vehicle_type || "Assigned by FTM"}
              />
            </InfoBox>

            <InfoBox title="Pickup Origin">
              <InfoRow label="Location" value={live.pickup_location_name} />
              <InfoRow label="Address" value={live.pickup_complete_address || "—"} />
              <InfoRow
                label="Contact"
                value={[live.pickup_contact_person, live.pickup_contact_number].filter(Boolean).join(" · ") || "—"}
              />
              <InfoRow label="Instructions" value={live.pickup_instructions || "—"} />
            </InfoBox>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-[#b80049]" />
              Delivery Destination(s) ({destinations.length})
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {destinations.map((dest, idx) => (
                <div key={dest.id || idx} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <p className="font-bold text-slate-900">
                    Stop #{idx + 1}: {dest.name}
                  </p>
                  <p className="mt-0.5 text-slate-600">{dest.address}</p>
                  <p className="mt-1 text-[11px] text-slate-700">
                    Recipient: <b>{dest.recipient_name}</b> ({dest.recipient_contact_number})
                  </p>
                  {dest.delivery_instructions && (
                    <p className="mt-0.5 text-[11px] text-slate-500">{dest.delivery_instructions}</p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Items Manifest */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                <Package className="h-3.5 w-3.5 text-[#b80049]" />
                Cargo Manifest ({live.items.length} item(s))
              </span>
              <span className="text-[11px] text-slate-500">
                Total Weight: {live.estimated_total_weight_kg} kg
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2">Item &amp; Category</th>
                    <th className="px-3.5 py-2">Qty / Specs</th>
                    <th className="px-3.5 py-2">Handling</th>
                    <th className="px-3.5 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {live.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-900">{item.item_name}</div>
                        <div className="text-[10px] text-slate-500">
                          {item.department ? `${item.department} · ` : ""}
                          {item.sc_request_number ? `${item.sc_request_number} · ` : ""}
                          {item.item_category}
                          {item.item_description ? ` · ${item.item_description}` : ""}
                        </div>
                        {item.sc_item_id && (
                          <div className="font-mono text-[10px] text-slate-400">ID: {item.sc_item_id}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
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
                        {item.dimensions_text && (
                          <div className="text-[10px] text-slate-500">{item.dimensions_text}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {item.handling_requirements.length ? item.handling_requirements.join(", ") : "Standard"}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {item.ftm_item_status.replace(/_/g, " ")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Attachments */}
          {live.attachments.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                Supporting Attachments ({live.attachments.length})
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {live.attachments.map((att) => (
                  <div key={att.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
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
                        className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 px-2 text-[11px] font-semibold text-[#b80049] hover:bg-rose-50"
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
            </section>
          )}

          {/* Event Audit Trail */}
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">
              <History className="h-3.5 w-3.5 text-[#b80049]" />
              Request Activity Timeline
            </h3>
            <ul className="space-y-2">
              {live.events.map((ev) => (
                <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <div>
                    <span className="font-semibold text-slate-900">{ev.event_type.replace(/_/g, " ")}</span>
                    {ev.remarks && <span className="ml-2 text-slate-600">— {ev.remarks}</span>}
                    {ev.actor_name && <span className="ml-2 text-[10px] text-slate-400">by {ev.actor_name}</span>}
                  </div>
                  <span className="text-[10px] text-slate-500">{fmtDateTime(ev.created_at)}</span>
                </li>
              ))}
            </ul>
          </section>

          {canCancel && (
            <section className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
              {!showCancelBox ? (
                <button
                  type="button"
                  onClick={() => setShowCancelBox(true)}
                  className="text-xs font-semibold text-rose-700 hover:underline"
                >
                  Cancel this delivery request…
                </button>
              ) : (
                <div className="space-y-2.5">
                  <p className="font-bold text-rose-900">Cancel Delivery Request</p>
                  <input
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Reason for cancellation..."
                    className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs outline-none focus:border-rose-500"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() =>
                        void runPortalPatch(
                          { action: "cancel", reason: cancelReason.trim() },
                          "Delivery request cancelled."
                        )
                      }
                      className="rounded-lg bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                    >
                      Confirm Cancellation
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => setShowCancelBox(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      Keep Request
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </section>
    </div>
  );
}

function InfoBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-700">{title}</h3>
      <dl className="space-y-1.5">{children}</dl>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-words font-medium text-slate-900">{value}</dd>
    </div>
  );
}
