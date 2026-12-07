"use client";

import React, { useState, useMemo } from "react";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import { type IssuedPOsAnalyticsData, type IssuedPOAnalyticsItem } from "../hooks/useExecutiveData";
import ExecutiveInfoModal, { ExecutiveModalContentType } from "./modals/ExecutiveInfoModal";
import {
    NEU_SURFACE,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_ICON_WELL,
} from "../lib/executiveNeuStyles";

interface IssuedPurchaseOrdersSectionProps {
    data?: IssuedPOsAnalyticsData;
    isLoading?: boolean;
}

export default function IssuedPurchaseOrdersSection({
    data,
    isLoading = false
}: IssuedPurchaseOrdersSectionProps) {
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [selectedPO, setSelectedPO] = useState<IssuedPOAnalyticsItem | null>(null);
    const [infoModalContent, setInfoModalContent] = useState<ExecutiveModalContentType | null>(null);

    const issuedList = data?.issuedOrdersList || [];

    const filteredOrders = useMemo(() => {
        let list = [...issuedList];
        if (statusFilter !== "all") {
            list = list.filter((po) => po.delivery_status === statusFilter);
        }
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase().trim();
            list = list.filter(
                (po) =>
                    po.po_number.toLowerCase().includes(q) ||
                    po.supplier_name.toLowerCase().includes(q) ||
                    po.distinct_items.some((it) => it.toLowerCase().includes(q))
            );
        }
        return list;
    }, [issuedList, statusFilter, searchQuery]);

    const getDeliveryStatusTone = (status: string): BadgeTone => {
        switch (status) {
            case "Fully Received":
                return "emerald";
            case "Partially Received":
                return "amber";
            case "Awaiting Delivery":
                return "blue";
            default:
                return "neutral";
        }
    };

    return (
        <div className={`space-y-5 ${isLoading ? "opacity-80 transition-opacity" : ""}`}>
            {/* 1. Header & KPI Summary Card */}
            <div className={`${NEU_SURFACE} p-5 space-y-4`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 ${NEU_ICON_WELL} text-pink-500 text-base`}>
                            <i className="fas fa-file-invoice-dollar" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
                                Issued Purchase Orders
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                Verified purchase orders committed with suppliers (excludes drafts and cancellations).
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {data && data.inconsistentApprovalCount > 0 ? (
                            <span
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                title="Purchase orders with approval vs fulfillment mismatches"
                            >
                                <i className="fas fa-triangle-exclamation text-[10px]" />
                                <span>{data.inconsistentApprovalCount} inconsistencies</span>
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                <i className="fas fa-check-circle text-[10px]" />
                                <span>Verified</span>
                            </span>
                        )}

                        <button
                            type="button"
                            onClick={() =>
                                setInfoModalContent({
                                    type: "info",
                                    data: {
                                        title: "Executive Procurement & PO Governance",
                                        subtitle: "Authorized Workflow & Segregation of Duties",
                                        icon: "fa-stamp",
                                        description:
                                            "Executive role accounts monitor all authoritative purchase orders committed with external suppliers. Full requisition origination, supplier bidding, and quotation awarding occur in the procurement department, with all finalized purchase orders immediately synced into this dashboard in real-time.",
                                        details: [
                                            { label: "Active Issued Orders", value: `${data?.issuedOrdersCount ?? 0} POs`, tone: "emerald" },
                                            { label: "Committed Approved Value", value: `₱${(data?.totalApprovedValue ?? 0).toLocaleString()}`, tone: "blue" },
                                            { label: "Real-time Verification", value: "Active", tone: "emerald" }
                                        ],
                                        note: "Click 'Inspect' on any individual purchase order row to view its complete item breakdown and fulfillment status."
                                    }
                                })
                            }
                            className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold text-pink-600 dark:text-pink-400`}
                        >
                            <i className="fas fa-circle-info text-[11px]" />
                            <span>Oversight</span>
                        </button>
                    </div>
                </div>

                {/* 4 Clean Recessed KPI Tiles */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div className={`${NEU_WELL} p-3.5 rounded-2xl space-y-1`}>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <i className="fas fa-stamp text-pink-500" /> Issued Orders
                        </span>
                        <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                            {data?.issuedOrdersCount || 0}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Active in pipeline
                        </div>
                    </div>

                    <div className={`${NEU_WELL} p-3.5 rounded-2xl space-y-1`}>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <i className="fas fa-peso-sign text-emerald-500" /> Approved Value
                        </span>
                        <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
                            ₱{(data?.totalApprovedValue || 0).toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Committed PO total
                        </div>
                    </div>

                    <div className={`${NEU_WELL} p-3.5 rounded-2xl space-y-1`}>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <i className="fas fa-cubes text-blue-500" /> Distinct Items
                        </span>
                        <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                            {data?.distinctItemsOrderedCount || 0}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Catalog SKUs ordered
                        </div>
                    </div>

                    <div className={`${NEU_WELL} p-3.5 rounded-2xl space-y-1`}>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                            <i className="fas fa-truck text-purple-500" /> Fulfillment
                        </span>
                        <div className="flex items-center gap-2 pt-0.5 text-xs font-semibold">
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold font-mono">{data?.fullyReceivedCount || 0}</span>
                            <span className="text-slate-400 text-[10px]">Delivered</span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="text-blue-600 dark:text-blue-400 font-bold font-mono">{data?.awaitingDeliveryCount || 0}</span>
                            <span className="text-slate-400 text-[10px]">Awaiting</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {data?.partiallyReceivedCount || 0} partial
                        </div>
                    </div>
                </div>
            </div>

            {/* 2. Monthly Issuance Trend */}
            {data?.monthlyTrend && data.monthlyTrend.length > 0 && (
                <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                <i className="fas fa-chart-column" />
                            </div>
                            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                Monthly Trend &amp; Value
                            </h3>
                        </div>
                        <span className="text-[11px] text-slate-400 font-medium">
                            By creation month
                        </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                        {data.monthlyTrend.map((t) => (
                            <div
                                key={t.month}
                                className={`${NEU_WELL} p-3.5 rounded-2xl flex items-center justify-between text-xs`}
                            >
                                <div>
                                    <span className="font-mono font-bold text-slate-900 dark:text-white text-xs">
                                        {t.month}
                                    </span>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                        {t.count} order{t.count === 1 ? "" : "s"}
                                    </div>
                                </div>
                                <div className="text-right">
                                    <span className="font-bold text-pink-600 dark:text-pink-400 font-mono">
                                        ₱{t.value.toLocaleString()}
                                    </span>
                                    <div className="text-[10px] text-slate-400">Approved</div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 3. Issued Purchase Orders Register */}
            <div className={`${NEU_SURFACE} p-5 space-y-4`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                            <i className="fas fa-list-check" />
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                            Purchase Orders Register
                        </h3>
                        <span className={`${NEU_WELL} px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono text-slate-600 dark:text-slate-300`}>
                            {filteredOrders.length}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                            <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                            <input
                                type="text"
                                placeholder="Search PO #, supplier, items..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className={`pl-8 pr-7 py-1.5 text-xs font-medium w-52 sm:w-60 ${NEU_INPUT}`}
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs cursor-pointer"
                                    title="Clear search"
                                >
                                    <i className="fas fa-xmark" />
                                </button>
                            )}
                        </div>

                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                        >
                            <option value="all">All Delivery States</option>
                            <option value="Fully Received">Fully Received</option>
                            <option value="Partially Received">Partially Received</option>
                            <option value="Awaiting Delivery">Awaiting Delivery</option>
                        </select>
                    </div>
                </div>

                <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                    <table className="table-pro w-full text-left text-xs border-collapse">
                        <thead>
                            <tr className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200/70 dark:border-white/[0.06]">
                                <th className="py-3.5 px-4">PO Number</th>
                                <th className="py-3.5 px-4">Supplier</th>
                                <th className="py-3.5 px-4 text-right">Total (₱)</th>
                                <th className="py-3.5 px-4">Ordered Items</th>
                                <th className="py-3.5 px-4 text-center">Delivery</th>
                                <th className="py-3.5 px-4 text-center">Approval</th>
                                <th className="py-3.5 px-4 text-center">Target Date</th>
                                <th className="py-3.5 px-4 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.05] text-slate-700 dark:text-slate-200 font-medium">
                            {filteredOrders.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="py-10 text-center text-slate-400 block w-full md:table-cell">
                                        No issued purchase order records match the criteria.
                                    </td>
                                </tr>
                            ) : (
                                filteredOrders.map((po) => (
                                    <tr
                                        key={po.id}
                                        className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                    >
                                        <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap" data-label="PO Number">
                                            {po.po_number}
                                            {po.has_approval_inconsistency && (
                                                <span
                                                    title={po.inconsistency_reason}
                                                    className="ml-1.5 inline-block text-amber-500 cursor-help"
                                                >
                                                    <i className="fas fa-triangle-exclamation text-[10px]" />
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200" data-label="Supplier">
                                            {po.supplier_name}
                                        </td>
                                        <td className="py-3 px-4 text-right font-bold font-mono text-pink-600 dark:text-pink-400 whitespace-nowrap" data-label="Total (₱)">
                                            ₱{po.total_amount.toLocaleString()}
                                        </td>
                                        <td className="py-3 px-4" data-label="Ordered Items">
                                            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                                {po.distinct_items.length > 0 ? po.distinct_items.join(", ") : "Standard Supply"}
                                            </div>
                                            <div className="text-[10px] text-slate-400">
                                                {po.items_count} line item{po.items_count === 1 ? "" : "s"}
                                            </div>
                                        </td>
                                        <td className="py-3 px-4 text-center" data-label="Delivery">
                                            <StatusBadge tone={getDeliveryStatusTone(po.delivery_status)} dot>
                                                {po.delivery_status}
                                            </StatusBadge>
                                        </td>
                                        <td className="py-3 px-4 text-center" data-label="Approval">
                                            <StatusBadge tone={po.financial_approval === "Approved" ? "emerald" : "amber"}>
                                                {po.financial_approval || "Pending"}
                                            </StatusBadge>
                                        </td>
                                        <td className="py-3 px-4 text-center font-mono text-[11px] text-slate-500 whitespace-nowrap" data-label="Target Date">
                                            {po.delivery_date || "Open"}
                                        </td>
                                        <td className="py-3 px-4 text-right" data-label="Action">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedPO(po)}
                                                className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-bold text-pink-600 dark:text-pink-400`}
                                            >
                                                <span>Inspect</span>
                                                <i className="fas fa-chevron-right text-[9px]" />
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            <ExecutiveInfoModal
                isOpen={!!selectedPO || !!infoModalContent}
                onClose={() => {
                    setSelectedPO(null);
                    setInfoModalContent(null);
                }}
                content={selectedPO ? { type: "po", data: selectedPO } : infoModalContent}
            />
        </div>
    );
}
