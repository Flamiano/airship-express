"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  CircleAlert,
  Clock,
  Eye,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import {
  formatDateTimeLabel,
  getSupplyRequestStatusBadgeClass,
  type NormalizedSupplyRequestStatusKey,
  type SupplyRequestRecord,
  type SupplyRequestsSummary,
} from "./supplyRequestTypes";

interface SupplyRequestsPanelProps {
  requests: SupplyRequestRecord[];
  summary: SupplyRequestsSummary;
  loading: boolean;
  syncing: boolean;
  error: string;
  warnings: string[];
  syncedAt: string | null;
  canRequest: boolean;
  onRefresh: () => void;
  onOpenRequestModal: () => void;
  onViewRequest: (req: SupplyRequestRecord) => void;
}

type StatusFilter = "all" | NormalizedSupplyRequestStatusKey;

const STATUS_PILLS: Array<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "All requests" },
  { key: "pending_approval", label: "Pending Approval" },
  { key: "approved", label: "Approved" },
  { key: "processing", label: "Processing" },
  { key: "partially_fulfilled", label: "Partially Fulfilled" },
  { key: "fulfilled", label: "Fulfilled" },
  { key: "rejected", label: "Rejected" },
];

export function SupplyRequestsPanel({
  requests,
  summary,
  loading,
  syncing,
  error,
  warnings,
  syncedAt,
  canRequest,
  onRefresh,
  onOpenRequestModal,
  onViewRequest,
}: SupplyRequestsPanelProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requests.filter((req) => {
      if (statusFilter !== "all" && req.status_key !== statusFilter) return false;
      if (term) {
        const itemsText = req.items.map((item) => `${item.name} ${item.item_code || ""}`).join(" ");
        const hay = [
          req.request_number,
          req.integration_ref,
          req.requested_by,
          req.purpose,
          req.sc_status,
          req.status_label,
          req.delivery_status,
          req.rejection_reason,
          itemsText,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [requests, search, statusFilter]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="Submitted requests"
          value={loading ? "—" : summary.total}
          hint="Tracked with Supply Chain"
          icon={<Clock className="h-4 w-4" />}
          tone="slate"
          selected={statusFilter === "all"}
          onClick={() => setStatusFilter("all")}
        />
        <SummaryCard
          title="Pending approval"
          value={loading ? "—" : summary.pending}
          hint="Awaiting Supply Chain review"
          icon={<CircleAlert className="h-4 w-4" />}
          tone="amber"
          selected={statusFilter === "pending_approval"}
          onClick={() => setStatusFilter("pending_approval")}
        />
        <SummaryCard
          title="Approved / In progress"
          value={loading ? "—" : summary.approved + summary.partially_fulfilled}
          hint={`${summary.partially_fulfilled} partially fulfilled`}
          icon={<PackageCheck className="h-4 w-4" />}
          tone="sky"
          selected={statusFilter === "approved"}
          onClick={() => setStatusFilter("approved")}
        />
        <SummaryCard
          title="Fulfilled"
          value={loading ? "—" : summary.fulfilled}
          hint={`${summary.rejected} rejected`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="emerald"
          selected={statusFilter === "fulfilled"}
          onClick={() => setStatusFilter("fulfilled")}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
          <button onClick={onRefresh} className="ml-auto shrink-0 font-semibold underline">
            Retry Sync
          </button>
        </div>
      )}

      {warnings.map((warning) => (
        <div
          key={warning}
          role="status"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
        >
          {warning}
        </div>
      ))}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                Supply Chain Requisitions &amp; Status Tracking
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Synchronized live with the Supply Chain Request Portal
                {syncedAt ? ` · Last synced ${formatDateTimeLabel(syncedAt)}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRefresh}
                disabled={syncing}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                Sync Status
              </button>
              {canRequest && (
                <button
                  type="button"
                  onClick={onOpenRequestModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white hover:bg-rose-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Request Supplies
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <label className="relative max-w-md flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search PR #, integration ref, item name, purpose, remarks..."
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
              />
            </label>

            <div className="flex flex-wrap gap-1.5">
              {STATUS_PILLS.map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    statusFilter === pill.key
                      ? "border-rose-700 bg-rose-700 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:text-rose-700"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="h-14 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <ShieldAlert className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-slate-800">
              {requests.length ? "No supply requests match these filters" : "No supply requests submitted yet"}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {requests.length
                ? "Try clearing the search query or selecting All requests."
                : canRequest
                  ? "Submit your first supply requisition to the Supply Chain Request Portal."
                  : "Authorized Fleet Managers and Admins can submit supply requisitions here."}
            </p>
            {!requests.length && canRequest && (
              <button
                type="button"
                onClick={onOpenRequestModal}
                className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                <Plus className="h-4 w-4" />
                Request Supplies
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Request # &amp; Ref</th>
                  <th className="px-4 py-3">Requester</th>
                  <th className="px-4 py-3">Requested Items</th>
                  <th className="px-4 py-3">Priority &amp; Purpose</th>
                  <th className="px-4 py-3">Synchronized Status</th>
                  <th className="px-4 py-3">Remarks / Fulfillment</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((req) => (
                  <tr
                    key={req.id}
                    onClick={() => onViewRequest(req)}
                    className="cursor-pointer align-top hover:bg-slate-50/80"
                  >
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="font-mono font-bold text-rose-700">{req.request_number}</div>
                      {req.integration_ref && (
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {req.integration_ref}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{req.requested_by}</div>
                      <div className="text-[10px] text-slate-500">
                        {req.requester_position || req.department}
                      </div>
                    </td>
                    <td className="max-w-[260px] px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {req.items.map((item) => (
                          <span
                            key={item.id}
                            className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-800"
                          >
                            {item.name} · <b>{item.quantity} {item.unit}</b>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="max-w-[240px] px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          req.priority === "Critical"
                            ? "bg-rose-100 text-rose-800"
                            : req.priority === "Urgent"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {req.priority}
                      </span>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-700">{req.purpose}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getSupplyRequestStatusBadgeClass(req.status_key)}`}
                      >
                        {req.status_label}
                      </span>
                      {req.delivery_status && (
                        <div className="mt-1 text-[10px] text-slate-500">
                          {req.delivery_status}
                        </div>
                      )}
                    </td>
                    <td className="max-w-[240px] px-4 py-3 text-[11px] text-slate-600">
                      {req.rejection_reason ? (
                        <span className="line-clamp-2 font-medium text-rose-700">
                          Rejected: {req.rejection_reason}
                        </span>
                      ) : req.total_issued_units > 0 ? (
                        <span className="font-medium text-emerald-700">
                          {req.total_issued_units}/{req.total_requested_units} units issued
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[11px] text-slate-500">
                      {formatDateTimeLabel(req.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onViewRequest(req);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function SummaryCard({
  title,
  value,
  hint,
  icon,
  selected,
  onClick,
  tone,
}: {
  title: string;
  value: string | number;
  hint: string;
  icon: React.ReactNode;
  selected?: boolean;
  onClick?: () => void;
  tone: "slate" | "emerald" | "amber" | "sky";
}) {
  const iconTone = {
    slate: "bg-slate-100 text-slate-600",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    sky: "bg-sky-50 text-sky-700",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-0 items-center justify-between gap-2.5 rounded-xl border bg-white px-3.5 py-2.5 text-left shadow-xs transition hover:border-pink-300 ${
        selected ? "border-[#c2185b] ring-2 ring-pink-100" : "border-pink-100"
      }`}
    >
      <div className="min-w-0">
        <span className="block truncate text-[10px] font-bold uppercase tracking-wider text-slate-500">{title}</span>
        <span className="mt-0.5 block truncate text-xl font-black tracking-tight text-slate-950 tabular-nums">
          {value}
        </span>
        <span className="block truncate text-[9px] text-slate-400">{hint}</span>
      </div>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconTone}`}>
        {icon}
      </span>
    </button>
  );
}
