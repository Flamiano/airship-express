"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Download,
  Eye,
  Package,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Truck,
} from "lucide-react";
import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import { useFtmProfile } from "../../../components/global/useFtmProfile";
import { fetchJson } from "../../../lib/api";
import { hasAppPermission } from "../../../lib/roleAccess";
import FvmSubnavBar from "../components/FvmSubnavBar";
import { RequestSuppliesModal } from "./components/RequestSuppliesModal";
import { SupplyRequestDetailModal } from "./components/SupplyRequestDetailModal";
import { SupplyRequestsPanel } from "./components/SupplyRequestsPanel";
import {
  formatDateTimeLabel,
  getSupplyRequestStatusBadgeClass,
  type FtmRequestedSupplyItem,
  type NormalizedSupplyRequestStatusKey,
  type SupplyRequestRecord,
  type SupplyRequestsSummary,
} from "./components/supplyRequestTypes";

const EMPTY_REQUESTS_SUMMARY: SupplyRequestsSummary = {
  total: 0,
  pending: 0,
  approved: 0,
  partially_fulfilled: 0,
  fulfilled: 0,
  rejected: 0,
};

function computeSummary(rows: SupplyRequestRecord[]): SupplyRequestsSummary {
  return {
    total: rows.length,
    pending: rows.filter((r) => r.status_key === "pending_approval" || r.status_key === "draft").length,
    approved: rows.filter((r) => r.status_key === "approved" || r.status_key === "processing").length,
    partially_fulfilled: rows.filter((r) => r.status_key === "partially_fulfilled").length,
    fulfilled: rows.filter((r) => r.status_key === "fulfilled").length,
    rejected: rows.filter((r) => r.status_key === "rejected").length,
  };
}

function csvCell(value: unknown) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

export default function FvmSupplyManagementPage() {
  const { role } = useFtmProfile();
  const canCreate = hasAppPermission(role, "fvm", "create");
  const canRequestSupplies = (role === "admin" || role === "fleet_manager") && canCreate;

  const [activeTab, setActiveTab] = useState<"requests" | "items">("requests");
  const [supplyRequests, setSupplyRequests] = useState<SupplyRequestRecord[]>([]);
  const [requestedItems, setRequestedItems] = useState<FtmRequestedSupplyItem[]>([]);
  const [requestsSummary, setRequestsSummary] = useState<SupplyRequestsSummary>(EMPTY_REQUESTS_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [selectedSupplyRequest, setSelectedSupplyRequest] = useState<SupplyRequestRecord | null>(null);

  const [itemSearch, setItemSearch] = useState("");
  const [itemCategory, setItemCategory] = useState("all");
  const [itemStatus, setItemStatus] = useState<"all" | NormalizedSupplyRequestStatusKey>("all");

  const syncAll = useCallback(async (quiet = false) => {
    if (quiet) setSyncing(true);
    else setLoading(true);
    setError("");
    try {
      const [reqResult, itemsResult] = await Promise.all([
        fetchJson("/api/fvm/supply-requests?view=requests", { cache: "no-store" }) as Promise<{
          requests?: SupplyRequestRecord[];
          summary?: SupplyRequestsSummary;
          warnings?: string[];
          synced_at?: string;
        }>,
        fetchJson("/api/fvm/supplies", { cache: "no-store" }) as Promise<{
          items?: FtmRequestedSupplyItem[];
          warnings?: string[];
          synced_at?: string;
        }>,
      ]);
      const reqRows = Array.isArray(reqResult.requests) ? reqResult.requests : [];
      const itemRows = Array.isArray(itemsResult.items) ? itemsResult.items : [];
      setSupplyRequests(reqRows);
      setRequestedItems(itemRows);
      setRequestsSummary(reqResult.summary || computeSummary(reqRows));
      setWarnings([...new Set([...(reqResult.warnings || []), ...(itemsResult.warnings || [])])]);
      setSyncedAt(reqResult.synced_at || itemsResult.synced_at || new Date().toISOString());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to synchronize FTM supply requests.");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void syncAll(false), 0);
    return () => window.clearTimeout(timer);
  }, [syncAll]);

  const itemCategories = useMemo(
    () => [...new Set(requestedItems.map((i) => i.category || "General"))].sort((a, b) => a.localeCompare(b)),
    [requestedItems]
  );

  const filteredItems = useMemo(() => {
    const term = itemSearch.trim().toLowerCase();
    return requestedItems.filter((item) => {
      if (itemCategory !== "all" && (item.category || "General") !== itemCategory) return false;
      if (itemStatus !== "all" && item.status_key !== itemStatus) return false;
      if (!term) return true;
      return [
        item.item_name,
        item.item_code,
        item.request_number,
        item.integration_ref,
        item.category,
        item.approval_status,
        item.delivery_status,
        item.purpose,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [requestedItems, itemCategory, itemStatus, itemSearch]);

  const itemKpis = useMemo(
    () => ({
      total: requestedItems.length,
      pending: requestedItems.filter((i) => i.status_key === "pending_approval" || i.status_key === "draft").length,
      approved: requestedItems.filter(
        (i) => i.status_key === "approved" || i.status_key === "processing" || i.status_key === "partially_fulfilled"
      ).length,
      delivered: requestedItems.filter((i) => i.status_key === "fulfilled").length,
    }),
    [requestedItems]
  );

  const exportRequestedSuppliesCsv = () => {
    const columns: Array<[string, (item: FtmRequestedSupplyItem) => unknown]> = [
      ["Request Ref #", (item) => item.request_number],
      ["Integration Ref", (item) => item.integration_ref || ""],
      ["Supply Name", (item) => item.item_name],
      ["Item Code", (item) => item.item_code || ""],
      ["Category", (item) => item.category],
      ["Requested Qty", (item) => item.requested_quantity],
      ["Approved Qty", (item) => item.approved_quantity ?? ""],
      ["Issued Qty", (item) => item.issued_quantity],
      ["Unit", (item) => item.unit],
      ["Approval Status", (item) => item.approval_status],
      ["Delivery Status", (item) => item.delivery_status],
      ["Updated", (item) => item.updated_at || ""],
    ];
    const content = [
      columns.map(([heading]) => csvCell(heading)).join(","),
      ...filteredItems.map((item) => columns.map(([, fn]) => csvCell(fn(item))).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ftm-requested-supplies.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fvm-page-shell flex min-h-screen flex-col bg-[#fffafd] text-slate-900">
      <GlobalNavbar />
      <main className="mx-auto w-full max-w-[1720px] flex-1 space-y-3 px-3 py-3.5 sm:px-5 lg:px-6">
        <div className="flex flex-col gap-2.5">
          <header className="flex flex-col justify-between gap-2.5 rounded-xl border border-pink-100 bg-white px-4 py-3 shadow-[0_6px_20px_rgba(236,72,153,0.05)] sm:flex-row sm:items-center">
            <div>
              <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-[#c2185b]">
                <Package className="h-3.5 w-3.5" /> Fleet &amp; Vehicle Management
              </p>
              <h1 className="text-lg font-black tracking-tight text-slate-950">Supply Management</h1>
              <p className="text-[11px] text-slate-500">
                Request supplies from Supply Chain and track FTM&apos;s own requested items, approval status, and delivery progress.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Link
                href="/fvm/cargo"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-pink-50/70 px-2.5 text-[11px] font-bold text-[#c2185b] hover:bg-pink-100"
              >
                <Boxes className="h-3.5 w-3.5" />
                Cargo Monitoring
              </Link>
              <button
                type="button"
                onClick={() => void syncAll(true)}
                disabled={syncing}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-pink-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={exportRequestedSuppliesCsv}
                disabled={!filteredItems.length}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:border-pink-300 hover:text-[#c2185b] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              {canRequestSupplies && (
                <button
                  type="button"
                  onClick={() => setRequestModalOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#c2185b] px-3 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#a9134d]"
                >
                  <Send className="h-3.5 w-3.5" />
                  Request Supplies
                </button>
              )}
            </div>
          </header>
          <FvmSubnavBar />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2">
          <p className="flex items-center gap-2 text-[10px] font-medium text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#c2185b]" />
            <span>Showing only supply items requested by FTM. Internal Supply Chain warehouse data remains restricted.</span>
          </p>

          <nav aria-label="Supply management views" className="flex items-center gap-1 rounded-lg bg-pink-50/70 p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("requests")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-bold transition ${
                activeTab === "requests"
                  ? "bg-[#c2185b] text-white shadow-xs"
                  : "text-slate-700 hover:text-[#c2185b]"
              }`}
            >
              <ClipboardList className="h-3 w-3" />
              Supply Chain Requests
              <span className={`rounded-full px-1.5 py-0.5 text-[9px] tabular-nums ${activeTab === "requests" ? "bg-white/20 text-white" : "bg-white text-slate-600"}`}>
                {supplyRequests.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("items")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-bold transition ${
                activeTab === "items"
                  ? "bg-[#c2185b] text-white shadow-xs"
                  : "text-slate-700 hover:text-[#c2185b]"
              }`}
            >
              <Package className="h-3 w-3" />
              Requested Supplies
              <span className={`rounded-full px-1.5 py-0.5 text-[9px] tabular-nums ${activeTab === "items" ? "bg-white/20 text-white" : "bg-white text-slate-600"}`}>
                {requestedItems.length}
              </span>
            </button>
          </nav>
        </div>

        {activeTab === "requests" ? (
          <SupplyRequestsPanel
            requests={supplyRequests}
            summary={requestsSummary}
            loading={loading}
            syncing={syncing}
            error={error}
            warnings={warnings}
            syncedAt={syncedAt}
            canRequest={canRequestSupplies}
            onRefresh={() => void syncAll(true)}
            onOpenRequestModal={() => setRequestModalOpen(true)}
            onViewRequest={(req) => setSelectedSupplyRequest(req)}
          />
        ) : (
          <div className="space-y-4">
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <ItemKpiCard
                title="Requested items"
                value={loading ? "—" : itemKpis.total}
                hint="Across FTM supply requests"
                icon={<Package className="h-4 w-4" />}
                tone="slate"
              />
              <ItemKpiCard
                title="Pending approval"
                value={loading ? "—" : itemKpis.pending}
                hint="Awaiting Supply Chain decision"
                icon={<CircleAlert className="h-4 w-4" />}
                tone="amber"
              />
              <ItemKpiCard
                title="Approved / In delivery"
                value={loading ? "—" : itemKpis.approved}
                hint="Ready or in fulfillment"
                icon={<Truck className="h-4 w-4" />}
                tone="sky"
              />
              <ItemKpiCard
                title="Delivered / Fulfilled"
                value={loading ? "—" : itemKpis.delivered}
                hint="Received by FTM"
                icon={<CheckCircle2 className="h-4 w-4" />}
                tone="emerald"
              />
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="space-y-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-950">FTM Requested Supplies</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Only items requested by FTM through the Supply Chain integration.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setItemSearch("");
                      setItemCategory("all");
                      setItemStatus("all");
                    }}
                    className="text-xs font-semibold text-slate-600 underline-offset-2 hover:text-rose-700 hover:underline"
                  >
                    Reset filters
                  </button>
                </div>

                <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                  <label className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      placeholder="Search supply name, item code, request ref #, status..."
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                    />
                  </label>
                  <select
                    aria-label="Filter by category"
                    value={itemCategory}
                    onChange={(e) => setItemCategory(e.target.value)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 outline-none focus:border-rose-400"
                  >
                    <option value="all">All categories</option>
                    {itemCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by status"
                    value={itemStatus}
                    onChange={(e) => setItemStatus(e.target.value as "all" | NormalizedSupplyRequestStatusKey)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 outline-none focus:border-rose-400"
                  >
                    <option value="all">All statuses</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="approved">Approved</option>
                    <option value="processing">Processing</option>
                    <option value="partially_fulfilled">Partially Fulfilled</option>
                    <option value="fulfilled">Fulfilled</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              </div>

              {loading ? (
                <div className="space-y-2 p-4">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="h-12 animate-pulse rounded-lg bg-slate-100" />
                  ))}
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="px-5 py-14 text-center">
                  <Package className="mx-auto h-8 w-8 text-slate-300" />
                  <h3 className="mt-3 text-sm font-semibold text-slate-800">
                    {requestedItems.length ? "No requested supplies match these filters" : "No supplies requested by FTM yet"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Submit a request using Request Supplies to track requested supply items here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] border-collapse text-left">
                    <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Supply Name</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3 text-right">Requested Qty</th>
                        <th className="px-4 py-3 text-right">Approved / Issued</th>
                        <th className="px-4 py-3">Request Ref #</th>
                        <th className="px-4 py-3">Approval Status</th>
                        <th className="px-4 py-3">Delivery Status</th>
                        <th className="px-4 py-3">Updated</th>
                        <th className="px-4 py-3 text-right">Request</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredItems.map((item) => {
                        const parent = supplyRequests.find((r) => r.id === item.request_id) || null;
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/80">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">{item.item_name}</div>
                              {item.item_code && (
                                <div className="font-mono text-[10px] text-slate-500">{item.item_code}</div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-600">{item.category}</td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                              {item.requested_quantity} {item.unit}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                              {item.approved_quantity !== null ? `${item.approved_quantity}` : "—"} / {item.issued_quantity} {item.unit}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-rose-700">
                              {item.request_number}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getSupplyRequestStatusBadgeClass(item.status_key)}`}
                              >
                                {item.approval_status}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                              {item.delivery_status}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-[11px] text-slate-500">
                              {formatDateTimeLabel(item.updated_at)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {parent && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedSupplyRequest(parent)}
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-[11px] font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  View
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
      <GlobalFooter />

      <RequestSuppliesModal
        open={requestModalOpen}
        onClose={() => {
          setRequestModalOpen(false);
          void syncAll(true);
        }}
      />

      <SupplyRequestDetailModal
        request={selectedSupplyRequest}
        onClose={() => setSelectedSupplyRequest(null)}
        onUpdated={(updated) => {
          setSupplyRequests((prev) => {
            const next = prev.map((row) => (row.id === updated.id ? updated : row));
            setRequestsSummary(computeSummary(next));
            return next;
          });
        }}
      />
    </div>
  );
}

function ItemKpiCard({
  title,
  value,
  hint,
  icon,
  tone,
}: {
  title: string;
  value: string | number;
  hint: string;
  icon: React.ReactNode;
  tone: "slate" | "emerald" | "amber" | "sky";
}) {
  const iconTone = {
    slate: "bg-slate-100 text-slate-600",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    sky: "bg-sky-50 text-sky-700",
  }[tone];

  return (
    <div className="flex min-w-0 items-center justify-between gap-2.5 rounded-xl border border-pink-100 bg-white px-3.5 py-2.5 shadow-xs">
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
    </div>
  );
}
