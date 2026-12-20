"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, CircleAlert, RefreshCw, X } from "lucide-react";
import { fetchJson } from "../../../../lib/api";
import {
  formatDateTimeLabel,
  getSupplyRequestStatusBadgeClass,
  type SupplyRequestRecord,
} from "./supplyRequestTypes";

interface SupplyRequestDetailModalProps {
  request: SupplyRequestRecord | null;
  onClose: () => void;
  onUpdated?: (updated: SupplyRequestRecord) => void;
}

export function SupplyRequestDetailModal({
  request,
  onClose,
  onUpdated,
}: SupplyRequestDetailModalProps) {
  const [syncedState, setSyncedState] = useState<{ id: string; record: SupplyRequestRecord } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState("");

  const liveRequest =
    request && syncedState && syncedState.id === request.id ? syncedState.record : request;

  const syncSingle = useCallback(async () => {
    if (!request) return;
    setSyncing(true);
    setSyncError("");
    try {
      const res = (await fetchJson(
        `/api/fvm/supply-requests/${encodeURIComponent(request.id)}`,
        { cache: "no-store" }
      )) as { request?: SupplyRequestRecord };
      if (res.request) {
        setSyncedState({ id: request.id, record: res.request });
        onUpdated?.(res.request);
      }
    } catch (reason) {
      setSyncError(
        reason instanceof Error ? reason.message : "Unable to sync latest status."
      );
    } finally {
      setSyncing(false);
    }
  }, [request, onUpdated]);

  useEffect(() => {
    if (!request) return;
    const timer = window.setTimeout(() => {
      void syncSingle();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [request, syncSingle]);

  if (!liveRequest) return null;

  const badgeClass = getSupplyRequestStatusBadgeClass(liveRequest.status_key);

  return (
    <div
      className="fixed inset-0 z-[1760] flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="supply-request-detail-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">
                Synchronized Supply Request
              </p>
              {liveRequest.integration_ref && (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                  {liveRequest.integration_ref}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h2
                id="supply-request-detail-title"
                className="font-mono text-lg font-bold text-slate-950"
              >
                {liveRequest.request_number}
              </h2>
              <span
                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
              >
                {liveRequest.status_label}
              </span>
              {liveRequest.sc_status &&
                liveRequest.sc_status.toLowerCase() !== liveRequest.status_label.toLowerCase() && (
                  <span className="text-[11px] text-slate-500">
                    SC Status: <b>{liveRequest.sc_status}</b>
                  </span>
                )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void syncSingle()}
              disabled={syncing}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Sync
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close request details"
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {syncError && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              <CircleAlert className="h-4 w-4 shrink-0" />
              <span>{syncError}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <InfoBox label="Requested by" value={liveRequest.requested_by} sub={liveRequest.requester_position || undefined} />
            <InfoBox
              label="Department & Source"
              value={`${liveRequest.department} (${liveRequest.source_system})`}
              sub={liveRequest.requested_for || undefined}
            />
            <InfoBox
              label="Priority & Needed By"
              value={liveRequest.priority}
              sub={liveRequest.needed_by_date ? `Needed by ${liveRequest.needed_by_date}` : "No target date"}
            />
            <InfoBox label="Submitted" value={formatDateTimeLabel(liveRequest.created_at)} />
            <InfoBox label="Reviewed" value={formatDateTimeLabel(liveRequest.reviewed_at)} />
            <InfoBox
              label="Delivery Status"
              value={liveRequest.delivery_status || liveRequest.status_label}
              sub={
                liveRequest.completed_at
                  ? `Completed ${formatDateTimeLabel(liveRequest.completed_at)}`
                  : `Synced ${formatDateTimeLabel(liveRequest.synced_at)}`
              }
            />
          </div>

          <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <h3 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Purpose / Operational Justification
            </h3>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{liveRequest.purpose}</p>
            {liveRequest.urgency_reason && (
              <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                <b>Urgency reason:</b> {liveRequest.urgency_reason}
              </p>
            )}
            {liveRequest.requester_notes && (
              <p className="mt-2 text-xs text-slate-600">
                <b>Requester notes:</b> {liveRequest.requester_notes}
              </p>
            )}
          </section>

          {liveRequest.rejection_reason && (
            <section className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-rose-900">
              <h3 className="text-[10px] font-bold uppercase tracking-wide text-rose-700">
                Supply Chain Rejection Remarks
              </h3>
              <p className="mt-1 text-xs font-medium">{liveRequest.rejection_reason}</p>
            </section>
          )}

          {(liveRequest.status_key === "partially_fulfilled" || liveRequest.status_key === "fulfilled") && (
            <section className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
              <div className="flex items-center gap-2 font-semibold">
                <Check className="h-4 w-4 text-emerald-700" />
                <span>
                  Fulfillment Progress: {liveRequest.total_issued_units.toLocaleString()} of{" "}
                  {liveRequest.total_requested_units.toLocaleString()} units issued
                </span>
              </div>
              {liveRequest.total_deficit_units > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  {liveRequest.total_deficit_units.toLocaleString()} units remaining
                </span>
              )}
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-bold text-slate-900">
              Requested Line Items ({liveRequest.items.length})
            </h3>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[600px] border-collapse text-left">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Item</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5 text-right">Requested</th>
                    <th className="px-3 py-2.5 text-right">Approved</th>
                    <th className="px-3 py-2.5 text-right">Issued</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Specs / Handover</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {liveRequest.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        <div>{item.name}</div>
                        {item.item_code && (
                          <div className="font-mono text-[10px] font-normal text-slate-500">
                            {item.item_code}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{item.category}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                        {item.approved_quantity !== null ? `${item.approved_quantity} ${item.unit}` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                        {item.issued_quantity > 0 ? `${item.issued_quantity} ${item.unit}` : "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {item.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <div>{item.specs || "—"}</div>
                        {item.released_by && (
                          <div className="mt-0.5 text-[10px] text-emerald-700">
                            Released by {item.released_by}
                            {item.recipient_name ? ` to ${item.recipient_name}` : ""}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <footer className="flex items-center justify-end border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}

function InfoBox({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-words text-xs font-bold text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 break-words text-[10px] text-slate-500">{sub}</p>}
    </div>
  );
}
