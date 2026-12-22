"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileText,
  MapPin,
  Package,
  Phone,
  RotateCcw,
  ShieldCheck,
  Truck,
  User,
  X,
  XCircle,
} from "lucide-react";
import type { VrdsHistoryRecord, VrdsHistoryStatus } from "../../../../lib/vrdsHistory";

type DrawerTab = "overview" | "manifest" | "proof" | "timeline";

export function historyStatusBadgeClass(status: VrdsHistoryStatus | string): string {
  const s = String(status).toLowerCase();
  if (s.includes("completed") || s.includes("delivered")) {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (s.includes("returned")) {
    return "border-sky-200 bg-sky-50 text-sky-700";
  }
  if (s.includes("cancelled") || s.includes("rejected")) {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }
  if (s.includes("missing") || s.includes("fail") || s.includes("issue")) {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  return "border-slate-200 bg-slate-50 text-slate-700";
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function HistoryDetailDrawer({
  record,
  onClose,
}: {
  record: VrdsHistoryRecord | null;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<DrawerTab>("overview");

  useEffect(() => {
    setTab("overview");
  }, [record?.id]);

  useEffect(() => {
    if (!record) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [record, onClose]);

  if (!record) return null;

  const isMoto = record.workflowMode === "motorcycle_last_mile";
  const totalQty =
    record.quantities.totalParcels + record.quantities.totalSupplies || record.cargoQuantity;
  const deliveredQty =
    record.quantities.deliveredParcels + record.quantities.deliveredSupplies;
  const failedQty = record.quantities.failedParcels + record.quantities.failedSupplies;
  const returnedQty =
    record.quantities.returnedParcels + record.quantities.returnedSupplies;

  return (
    <div
      className="fixed inset-0 z-[1300] flex justify-end bg-slate-950/40 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="vrds-history-drawer-title"
        className="flex h-full w-full max-w-2xl flex-col border-l border-pink-100 bg-white shadow-2xl"
      >
        {/* Drawer Header */}
        <header className="shrink-0 border-b border-pink-100 bg-[#fffafd] px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="vrds-history-drawer-title"
                  className="truncate font-mono text-base font-black text-slate-900"
                >
                  {record.reference}
                </h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${historyStatusBadgeClass(record.deliveryStatus)}`}
                >
                  {record.deliveryStatus}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[10px] font-bold text-[#c2185b]">
                  {isMoto ? <Bike className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
                  {isMoto ? "Motorcycle Last-Mile" : "Truck Bulk Transport"}
                </span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                <span>{record.transportationType}</span>
                <span>·</span>
                <span>{record.branch}</span>
                <span>·</span>
                <span>{record.barangay}</span>
                {record.completionDate && (
                  <>
                    <span>·</span>
                    <span>{formatDateTime(record.completionDate)}</span>
                  </>
                )}
              </p>
              {record.tripIsStillActive && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800">
                  <Clock className="h-3 w-3" />
                  Recorded while parent trip {record.parentTripId?.slice(0, 8)} remains active
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-pink-200 hover:text-[#c2185b]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Drawer Tabs */}
          <div
            role="tablist"
            aria-label="History record details"
            className="mt-3 flex flex-wrap gap-1 rounded-lg bg-pink-50/70 p-0.5"
          >
            {(
              [
                { id: "overview", label: "Overview & Workflow", icon: FileText },
                { id: "manifest", label: `Cargo (${record.cargoManifest.length})`, icon: Package },
                { id: "proof", label: "Proof & Exceptions", icon: ShieldCheck },
                { id: "timeline", label: `Timeline (${record.statusHistory.length})`, icon: Clock },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                  tab === id
                    ? "bg-[#c2185b] text-white shadow-xs"
                    : "text-slate-600 hover:text-[#c2185b]"
                }`}
              >
                <Icon className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>
        </header>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {tab === "overview" && (
            <>
              {/* Driver & Vehicle */}
              <div className="grid gap-3 sm:grid-cols-2">
                <section className="rounded-xl border border-pink-100 bg-white p-3">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
                    <User className="h-3.5 w-3.5 text-[#c2185b]" />
                    Assigned Driver
                  </h3>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">{record.assignedDriverName}</p>
                  {record.driverPhone && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-600">
                      <Phone className="h-3 w-3 text-slate-400" />
                      {record.driverPhone}
                    </p>
                  )}
                  {isMoto && record.designatedBarangays.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {record.designatedBarangays.map((b) => (
                        <span
                          key={b}
                          className="rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[10px] font-semibold text-[#c2185b]"
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-pink-100 bg-white p-3">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
                    {isMoto ? (
                      <Bike className="h-3.5 w-3.5 text-[#c2185b]" />
                    ) : (
                      <Truck className="h-3.5 w-3.5 text-[#c2185b]" />
                    )}
                    Assigned Vehicle
                  </h3>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">{record.assignedVehiclePlate}</p>
                  <p className="mt-0.5 text-[11px] text-slate-600">{record.vehicleType}</p>
                  {record.deliveryBatchLabel && (
                    <p className="mt-1.5 inline-flex rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {record.deliveryBatchLabel}
                    </p>
                  )}
                </section>
              </div>

              {/* Request Details */}
              {record.requestDetails && (
                <section className="rounded-xl border border-pink-100 bg-[#fffafd] p-3 text-xs">
                  <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    Request Information
                    {record.requestReference ? ` · ${record.requestReference}` : ""}
                  </h3>
                  <dl className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2 text-[11px]">
                    {record.requestDetails.department && (
                      <div>
                        <dt className="text-slate-400">Department</dt>
                        <dd className="font-semibold text-slate-900">{record.requestDetails.department}</dd>
                      </div>
                    )}
                    {record.requestDetails.requesterName && (
                      <div>
                        <dt className="text-slate-400">Requester</dt>
                        <dd className="font-semibold text-slate-900">
                          {record.requestDetails.requesterName}
                          {record.requestDetails.requesterContact ? ` · ${record.requestDetails.requesterContact}` : ""}
                        </dd>
                      </div>
                    )}
                    {record.requestDetails.priority && (
                      <div>
                        <dt className="text-slate-400">Priority</dt>
                        <dd className="font-semibold text-slate-900">{record.requestDetails.priority}</dd>
                      </div>
                    )}
                    {record.requestDetails.requestedDeliveryDate && (
                      <div>
                        <dt className="text-slate-400">Requested Delivery</dt>
                        <dd className="font-semibold text-slate-900">{record.requestDetails.requestedDeliveryDate}</dd>
                      </div>
                    )}
                    {record.requestDetails.purpose && (
                      <div className="sm:col-span-2">
                        <dt className="text-slate-400">Purpose</dt>
                        <dd className="font-medium text-slate-800">{record.requestDetails.purpose}</dd>
                      </div>
                    )}
                    {record.requestDetails.notes && (
                      <div className="sm:col-span-2">
                        <dt className="text-slate-400">Remarks</dt>
                        <dd className="text-slate-700">{record.requestDetails.notes}</dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              {/* Pickup & Delivery Locations */}
              <section className="rounded-xl border border-pink-100 bg-white p-3">
                <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <MapPin className="h-3.5 w-3.5 text-[#c2185b]" />
                  Pickup &amp; Delivery Locations
                </h3>
                <div className="mt-2 space-y-2 text-xs">
                  <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase text-slate-500">Pickup</span>
                      {record.pickupLocation.timestamp && (
                        <span className="text-[10px] text-slate-400">{formatDateTime(record.pickupLocation.timestamp)}</span>
                      )}
                    </div>
                    <p className="mt-0.5 font-bold text-slate-900">{record.pickupLocation.name}</p>
                    <p className="text-[11px] text-slate-600">{record.pickupLocation.address || "—"}</p>
                    {(record.pickupLocation.contactName || record.pickupLocation.contactPhone) && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Contact: {record.pickupLocation.contactName || "—"}
                        {record.pickupLocation.contactPhone ? ` · ${record.pickupLocation.contactPhone}` : ""}
                      </p>
                    )}
                  </div>

                  {record.deliveryLocations.map((loc, idx) => (
                    <div key={`loc-${idx}`} className="rounded-lg border border-pink-100 bg-[#fffafd] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase text-[#c2185b]">
                          Drop-off #{idx + 1}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold ${historyStatusBadgeClass(loc.status)}`}>
                          {loc.status}
                        </span>
                      </div>
                      <p className="mt-0.5 font-bold text-slate-900">{loc.name}</p>
                      <p className="text-[11px] text-slate-600">{loc.address}</p>
                      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>
                          Recipient: {loc.recipientName || "—"}
                          {loc.recipientPhone ? ` · ${loc.recipientPhone}` : ""}
                        </span>
                        {loc.timestamp && <span>{formatDateTime(loc.timestamp)}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Workflow-Specific Operational Panel */}
              {isMoto ? (
                <section className="rounded-xl border border-pink-100 bg-white p-3">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-[#c2185b]">
                    <Bike className="h-3.5 w-3.5" />
                    Motorcycle Last-Mile Breakdown
                  </h3>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2">
                      <p className="text-[9px] font-bold uppercase text-emerald-700">Completed</p>
                      <p className="text-lg font-black tabular-nums text-emerald-800">{record.quantities.deliveredParcels}</p>
                    </div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2">
                      <p className="text-[9px] font-bold uppercase text-amber-700">Failed</p>
                      <p className="text-lg font-black tabular-nums text-amber-800">{record.quantities.failedParcels}</p>
                    </div>
                    <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2">
                      <p className="text-[9px] font-bold uppercase text-sky-700">Returned</p>
                      <p className="text-lg font-black tabular-nums text-sky-800">{record.quantities.returnedParcels}</p>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-700">
                    <Truck className="h-3.5 w-3.5 text-[#c2185b]" />
                    Truck Bulk Transport Checks
                  </h3>
                  {record.vehicleInspection ? (
                    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                          <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600" />
                          Pre-Trip Vehicle Inspection
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {formatDateTime(record.vehicleInspection.inspectedAt)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[
                          ["Brakes", record.vehicleInspection.brakesOk],
                          ["Tires", record.vehicleInspection.tiresOk],
                          ["Lights", record.vehicleInspection.lightsOk],
                          ["Cargo Locks", record.vehicleInspection.cargoLocksOk],
                          ["Fuel Checked", record.vehicleInspection.fuelChecked],
                          ["Cargo Verified", record.vehicleInspection.cargoVerified],
                        ].map(([lbl, ok]) => (
                          <span
                            key={String(lbl)}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              ok
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-white text-slate-500"
                            }`}
                          >
                            {ok ? "✓" : "○"} {String(lbl)}
                          </span>
                        ))}
                      </div>
                      {record.vehicleInspection.remarks && (
                        <p className="mt-1 text-slate-600">Note: {record.vehicleInspection.remarks}</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">No pre-trip inspection log recorded on this record.</p>
                  )}

                  {record.cargoAcknowledgment ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-emerald-900">Recipient Cargo Acknowledgment</span>
                        <span className="text-[10px] text-emerald-700">
                          {formatDateTime(record.cargoAcknowledgment.acknowledgedAt)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-slate-700">
                        <span>Recipient: <strong>{record.cargoAcknowledgment.recipientName || "—"}</strong></span>
                        <span>Condition: <strong className="capitalize">{record.cargoAcknowledgment.cargoCondition}</strong></span>
                        {record.cargoAcknowledgment.deliveredQuantity != null && (
                          <span>Qty Received: <strong>{record.cargoAcknowledgment.deliveredQuantity}</strong></span>
                        )}
                      </div>
                      {record.cargoAcknowledgment.remarks && (
                        <p className="mt-1 text-slate-600">{record.cargoAcknowledgment.remarks}</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400">No bulk cargo acknowledgment recorded.</p>
                  )}
                </section>
              )}
            </>
          )}

          {tab === "manifest" && (
            <>
              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: "Total Qty", val: totalQty, tone: "border-pink-200 bg-pink-50 text-[#c2185b]" },
                  { label: "Delivered", val: deliveredQty, tone: "border-emerald-200 bg-emerald-50 text-emerald-700" },
                  { label: "Failed", val: failedQty, tone: "border-amber-200 bg-amber-50 text-amber-800" },
                  { label: "Returned", val: returnedQty, tone: "border-sky-200 bg-sky-50 text-sky-700" },
                ].map((tile) => (
                  <div key={tile.label} className={`rounded-xl border p-2 ${tile.tone}`}>
                    <p className="text-[9px] font-bold uppercase tracking-wider">{tile.label}</p>
                    <p className="mt-0.5 text-lg font-black tabular-nums">{tile.val}</p>
                  </div>
                ))}
              </div>

              {record.cargoManifest.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  No individual manifest line items were attached to this record.
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-pink-100 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-pink-100 bg-[#fff7fb] text-[9px] font-black uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Item / Reference</th>
                        <th className="px-3 py-2 text-center">Qty</th>
                        <th className="px-3 py-2">Weight / Dim</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-pink-50">
                      {record.cargoManifest.map((item) => (
                        <tr key={`${item.itemKind}-${item.id}`} className="align-top">
                          <td className="px-3 py-2">
                            <p className="font-bold text-slate-900">{item.name}</p>
                            <p className="font-mono text-[10px] text-slate-500">{item.reference} · {item.category}</p>
                            {item.fragile && (
                              <span className="mt-0.5 inline-flex rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700">
                                Fragile
                              </span>
                            )}
                            {item.handlingInstructions && (
                              <p className="mt-0.5 text-[10px] text-slate-500">{item.handlingInstructions}</p>
                            )}
                            {item.failureReason && (
                              <p className="mt-0.5 text-[10px] font-semibold text-amber-800">{item.failureReason}</p>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center font-bold tabular-nums text-slate-900 whitespace-nowrap">
                            {item.quantity} {item.unit}
                          </td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                            {item.weightKg != null ? `${item.weightKg} kg` : "—"}
                            {item.dimensions && <span className="block text-[10px] text-slate-400">{item.dimensions}</span>}
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[9px] font-bold ${historyStatusBadgeClass(item.status)}`}>
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === "proof" && (
            <div className="space-y-3 text-xs">
              {record.cancellationReason && (
                <section className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-rose-700">
                    <XCircle className="h-3.5 w-3.5" />
                    Cancellation / Rejection Reason
                  </h3>
                  <p className="mt-1 font-semibold text-slate-900">{record.cancellationReason}</p>
                </section>
              )}

              {record.failureReason && (
                <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Failure / Exception Reason
                  </h3>
                  <p className="mt-1 font-semibold text-slate-900">{record.failureReason}</p>
                </section>
              )}

              {/* Proof of Pickup */}
              <section className="rounded-xl border border-slate-200 bg-white p-3">
                <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Proof of Pickup
                </h3>
                {record.proofOfPickup ? (
                  <div className="mt-1.5 space-y-1 text-[11px] text-slate-700">
                    <p>Timestamp: <strong>{formatDateTime(record.proofOfPickup.timestamp)}</strong></p>
                    {record.proofOfPickup.receiverName && (
                      <p>Confirmed by: <strong>{record.proofOfPickup.receiverName}</strong></p>
                    )}
                    {record.proofOfPickup.notes && <p>Notes: {record.proofOfPickup.notes}</p>}
                    <div className="flex flex-wrap gap-3 pt-1">
                      {record.proofOfPickup.photoUrl && (
                        <a href={record.proofOfPickup.photoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-[#c2185b] underline">
                          Pickup Photo <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {record.proofOfPickup.signatureUrl && (
                        <a href={record.proofOfPickup.signatureUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-[#c2185b] underline">
                          Pickup Signature <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">No pickup proof recorded.</p>
                )}
              </section>

              {/* Proof of Delivery */}
              <section className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Proof of Delivery
                </h3>
                {record.proofOfDelivery ? (
                  <div className="mt-1.5 space-y-1 text-[11px] text-slate-700">
                    <p>Timestamp: <strong>{formatDateTime(record.proofOfDelivery.timestamp)}</strong></p>
                    {record.proofOfDelivery.receiverName && (
                      <p>Receiver: <strong>{record.proofOfDelivery.receiverName}</strong></p>
                    )}
                    {record.proofOfDelivery.notes && <p>Notes: {record.proofOfDelivery.notes}</p>}
                    {record.proofOfDelivery.scannedBarcodes.length > 0 && (
                      <p>Scanned Codes: <span className="font-mono">{record.proofOfDelivery.scannedBarcodes.join(", ")}</span></p>
                    )}
                    <div className="flex flex-wrap gap-3 pt-1">
                      {record.proofOfDelivery.photoUrl && (
                        <a href={record.proofOfDelivery.photoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-[#c2185b] underline">
                          Delivery Photo <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {record.proofOfDelivery.signatureUrl && (
                        <a href={record.proofOfDelivery.signatureUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-[#c2185b] underline">
                          Receiver Signature <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">No delivery proof attached.</p>
                )}
              </section>

              {/* Return Proof */}
              <section className="rounded-xl border border-sky-200 bg-sky-50/50 p-3">
                <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-sky-800">
                  <RotateCcw className="h-3.5 w-3.5" />
                  Return-to-Origin Proof
                </h3>
                {record.returnProof ? (
                  <div className="mt-1.5 space-y-1 text-[11px] text-slate-700">
                    {record.returnProof.returnDestination && (
                      <p>Return Destination: <strong>{record.returnProof.returnDestination}</strong></p>
                    )}
                    {record.returnProof.timestamp && (
                      <p>Confirmed: <strong>{formatDateTime(record.returnProof.timestamp)}</strong></p>
                    )}
                    {record.returnProof.receiverName && (
                      <p>Receiving Person: <strong>{record.returnProof.receiverName}</strong></p>
                    )}
                    {record.returnProof.scanResult && (
                      <p>Scan Verification: <strong>{record.returnProof.scanResult}</strong></p>
                    )}
                    {record.returnProof.scanFallbackReason && (
                      <p>Scan Fallback Reason: <strong>{record.returnProof.scanFallbackReason}</strong></p>
                    )}
                    {record.returnProof.remarks && <p>Remarks: {record.returnProof.remarks}</p>}
                    {record.returnProof.photoUrl && (
                      <a href={record.returnProof.photoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 pt-1 font-bold text-[#c2185b] underline">
                        Return Proof Photo <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">No return-to-origin proof on this record.</p>
                )}
              </section>
            </div>
          )}

          {tab === "timeline" && (
            <div className="space-y-2">
              {record.statusHistory.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  No status change events recorded yet.
                </div>
              ) : (
                <ol className="relative space-y-2 border-l-2 border-pink-100 pl-4">
                  {record.statusHistory.map((evt) => (
                    <li key={evt.id} className="relative rounded-xl border border-pink-100 bg-white px-3 py-2 text-xs">
                      <span className="absolute -left-[21px] top-3 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#c2185b]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${historyStatusBadgeClass(evt.status)}`}>
                            {evt.status}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-500">
                            {evt.source}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 whitespace-nowrap">
                          {formatDateTime(evt.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-700">{evt.message}</p>
                      {evt.actorName && (
                        <p className="mt-0.5 text-[10px] text-slate-400">By {evt.actorName}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
