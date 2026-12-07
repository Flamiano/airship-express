"use client";

import React, { useState, useMemo } from "react";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import {
    type ExecutiveDataPayload,
    type DefectiveItemsAnalyticsData,
    type ReplacementItemsAnalyticsData,
    type DefectiveIncidentAnalyticsItem,
    type ReplacementCaseAnalyticsItem
} from "../hooks/useExecutiveData";
import ExecutiveInfoModal, { ExecutiveModalContentType } from "./modals/ExecutiveInfoModal";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_ICON_WELL,
} from "../lib/executiveNeuStyles";

interface DefectiveAndReplacementSectionProps {
    data?: ExecutiveDataPayload;
    defectiveData?: DefectiveItemsAnalyticsData;
    replacementData?: ReplacementItemsAnalyticsData;
    isLoading?: boolean;
}

export default function DefectiveAndReplacementSection({
    data,
    defectiveData,
    replacementData,
    isLoading = false
}: DefectiveAndReplacementSectionProps) {
    const defective = defectiveData || data?.defectiveItemsAnalytics;
    const replacement = replacementData || data?.replacementAnalytics;

    const [activeSubTab, setActiveSubTab] = useState<"defects" | "replacements">("defects");
    const [defectSearch, setDefectSearch] = useState("");
    const [defectStatusFilter, setDefectStatusFilter] = useState<string>("all");

    const [replacementSearch, setReplacementSearch] = useState("");
    const [replacementStatusFilter, setReplacementStatusFilter] = useState<string>("all");

    const [selectedIncident, setSelectedIncident] = useState<DefectiveIncidentAnalyticsItem | null>(null);
    const [selectedReturn, setSelectedReturn] = useState<ReplacementCaseAnalyticsItem | null>(null);
    const [infoModalContent, setInfoModalContent] = useState<ExecutiveModalContentType | null>(null);

    // Defective Incidents Filtering
    const allIncidents = useMemo(() => {
        if (!defective) return [];
        return [...(defective.unresolvedCases || []), ...(defective.completedCases || [])];
    }, [defective]);

    const filteredIncidents = useMemo(() => {
        let list = [...allIncidents];
        if (defectStatusFilter !== "all") {
            list = list.filter((item) => {
                const s = (item.status || "").toLowerCase();
                if (defectStatusFilter === "unresolved") {
                    return !s.includes("resolved") && !s.includes("replaced") && !s.includes("returned");
                }
                if (defectStatusFilter === "quarantined") {
                    return s.includes("quarantine");
                }
                if (defectStatusFilter === "approved_return") {
                    return s.includes("return");
                }
                if (defectStatusFilter === "resolved") {
                    return s.includes("resolved") || s.includes("replaced");
                }
                return true;
            });
        }
        if (defectSearch.trim()) {
            const q = defectSearch.toLowerCase().trim();
            list = list.filter(
                (item) =>
                    item.incident_number.toLowerCase().includes(q) ||
                    item.item_name.toLowerCase().includes(q) ||
                    item.item_code.toLowerCase().includes(q) ||
                    item.supplier_name.toLowerCase().includes(q) ||
                    item.po_number.toLowerCase().includes(q) ||
                    item.discrepancy_type.toLowerCase().includes(q)
            );
        }
        return list;
    }, [allIncidents, defectStatusFilter, defectSearch]);

    // Replacement Cases Filtering
    const allReplacements = useMemo(() => {
        return replacement?.replacementCases || [];
    }, [replacement]);

    const filteredReplacements = useMemo(() => {
        let list = [...allReplacements];
        if (replacementStatusFilter !== "all") {
            list = list.filter((item) => {
                if (replacementStatusFilter === "fulfilled") {
                    return item.outstanding_quantity === 0 && item.replacement_quantity_received > 0;
                }
                if (replacementStatusFilter === "partial") {
                    return item.replacement_quantity_received > 0 && item.outstanding_quantity > 0;
                }
                if (replacementStatusFilter === "awaiting") {
                    return item.replacement_quantity_received === 0;
                }
                return true;
            });
        }
        if (replacementSearch.trim()) {
            const q = replacementSearch.toLowerCase().trim();
            list = list.filter(
                (item) =>
                    item.return_request_number.toLowerCase().includes(q) ||
                    item.po_number.toLowerCase().includes(q) ||
                    item.supplier_name.toLowerCase().includes(q) ||
                    item.item_name.toLowerCase().includes(q)
            );
        }
        return list;
    }, [allReplacements, replacementStatusFilter, replacementSearch]);

    const getIncidentBadgeTone = (status: string): BadgeTone => {
        const s = (status || "").toLowerCase();
        if (s.includes("resolved") || s.includes("replaced")) return "emerald";
        if (s.includes("approved")) return "blue";
        if (s.includes("quarantine")) return "amber";
        if (s.includes("review") || s.includes("report")) return "rose";
        return "neutral";
    };

    const getReplacementBadge = (item: ReplacementCaseAnalyticsItem) => {
        if (item.outstanding_quantity === 0 && item.replacement_quantity_received > 0) {
            return { label: "Fully Replaced", tone: "emerald" as BadgeTone };
        }
        if (item.replacement_quantity_received > 0 && item.outstanding_quantity > 0) {
            return {
                label: `Partially Replaced (${item.replacement_quantity_received}/${item.defective_quantity})`,
                tone: "amber" as BadgeTone
            };
        }
        return { label: "Awaiting Delivery", tone: "rose" as BadgeTone };
    };

    return (
        <div className={`space-y-5 ${isLoading ? "opacity-80 transition-opacity" : ""}`}>
            {/* Unified Header Card */}
            <div className={`${NEU_SURFACE} p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4`}>
                <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 ${NEU_ICON_WELL} text-pink-500 text-base`}>
                        <i className="fas fa-shield-halved" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
                            Defects &amp; Replacements
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            Receiving discrepancies, supplier RMA returns, and verified replacement stock.
                        </p>
                    </div>
                </div>

                {/* Segmented Sub-Tab Switcher */}
                <div className={`${NEU_WELL} p-1 rounded-xl inline-flex items-center gap-1 self-start lg:self-auto`}>
                    <button
                        type="button"
                        onClick={() => setActiveSubTab("defects")}
                        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer ${
                            activeSubTab === "defects"
                                ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                        }`}
                    >
                        <i className="fas fa-triangle-exclamation text-[11px]" />
                        <span>Defective Items</span>
                        <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${
                                activeSubTab === "defects"
                                    ? "bg-white text-pink-600"
                                    : "bg-[#f0f3f8] dark:bg-[#1b1c28] text-rose-600 dark:text-rose-400"
                            }`}
                        >
                            {defective?.totalDefectiveUnits ?? 0}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveSubTab("replacements")}
                        className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer ${
                            activeSubTab === "replacements"
                                ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                        }`}
                    >
                        <i className="fas fa-arrows-rotate text-[11px]" />
                        <span>Replacements</span>
                        <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${
                                activeSubTab === "replacements"
                                    ? "bg-white text-pink-600"
                                    : "bg-[#f0f3f8] dark:bg-[#1b1c28] text-emerald-600 dark:text-emerald-400"
                            }`}
                        >
                            {replacement?.totalReplacementsReceived ?? 0}
                        </span>
                    </button>
                </div>
            </div>

            {/* SUB-TAB 1: DEFECTIVE ITEMS RECEIVED */}
            {activeSubTab === "defects" && (
                <div className="space-y-5">
                    {/* Defect KPI Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Defective Units
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-rose-600 dark:text-rose-400">
                                    {defective?.totalDefectiveUnits ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">flagged</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                {allIncidents.length} incidents
                            </span>
                        </div>

                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                In Quarantine
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
                                    {defective?.quarantinedUnits ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">units</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                Isolated stock
                            </span>
                        </div>

                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Approved RMA
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-blue-600 dark:text-blue-400">
                                    {defective?.approvedForReturnUnits ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">units</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                Pending dispatch
                            </span>
                        </div>

                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Returned / Replaced
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
                                    {defective?.actuallyReturnedUnits ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">settled</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                Replaced or credited
                            </span>
                        </div>
                    </div>

                    {/* Breakdown & Suppliers Summary */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2.5">
                                <span className={`w-7 h-7 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                    <i className="fas fa-boxes-packing" />
                                </span>
                                <span>Defect Categories</span>
                            </h3>
                            {Object.keys(defective?.categoriesBreakdown || {}).length === 0 ? (
                                <p className="text-xs text-slate-400 py-4 text-center">No categorized defect incidents recorded.</p>
                            ) : (
                                <div className="space-y-2.5">
                                    {Object.entries(defective?.categoriesBreakdown || {}).map(([cat, qty]) => {
                                        const total = defective?.totalDefectiveUnits || 1;
                                        const pct = Math.round((qty / total) * 100);
                                        return (
                                            <div key={cat} className={`${NEU_WELL} p-3 rounded-xl space-y-1.5`}>
                                                <div className="flex items-center justify-between text-xs">
                                                    <span className="font-semibold text-slate-800 dark:text-slate-200">{cat}</span>
                                                    <span className="font-mono text-slate-500 dark:text-slate-400">{qty} units ({pct}%)</span>
                                                </div>
                                                <div className="h-1.5 w-full bg-slate-300/60 dark:bg-white/[0.06] rounded-full overflow-hidden">
                                                    <div
                                                        className="h-full bg-pink-500/80 rounded-full"
                                                        style={{ width: `${pct}%` }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2.5">
                                <span className={`w-7 h-7 ${NEU_ICON_WELL} text-rose-500 text-xs`}>
                                    <i className="fas fa-truck-ramp-box" />
                                </span>
                                <span>Top Suppliers with Defects</span>
                            </h3>
                            {(defective?.topSuppliers || []).length === 0 ? (
                                <p className="text-xs text-slate-400 py-4 text-center">No supplier defect records found.</p>
                            ) : (
                                <div className="space-y-2">
                                    {(defective?.topSuppliers || []).map((sup, idx) => (
                                        <div
                                            key={sup.supplier}
                                            className={`${NEU_WELL} flex items-center justify-between p-3 rounded-xl`}
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className="w-6 h-6 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[10px] font-bold font-mono flex items-center justify-center shrink-0">
                                                    #{idx + 1}
                                                </span>
                                                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                                    {sup.supplier}
                                                </span>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <span className="text-xs font-bold font-mono text-rose-600 dark:text-rose-400">
                                                    {sup.defectiveUnits} units
                                                </span>
                                                <span className="text-[10px] text-slate-500 block">
                                                    {sup.incidentCount} incidents
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Defect Incidents Audit Table */}
                    <div className={`${NEU_SURFACE} p-5 space-y-4`}>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                                <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                    <i className="fas fa-list-check" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Damage Incidents
                                </h3>
                                <span className={`${NEU_WELL} px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono text-slate-600 dark:text-slate-300`}>
                                    {filteredIncidents.length}
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative min-w-[200px]">
                                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                                    <input
                                        type="text"
                                        placeholder="Search incident, item, supplier..."
                                        value={defectSearch}
                                        onChange={(e) => setDefectSearch(e.target.value)}
                                        className={`w-full pl-8 pr-7 py-1.5 text-xs font-medium ${NEU_INPUT}`}
                                    />
                                    {defectSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setDefectSearch("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs cursor-pointer"
                                            title="Clear search"
                                        >
                                            <i className="fas fa-xmark" />
                                        </button>
                                    )}
                                </div>

                                <select
                                    value={defectStatusFilter}
                                    onChange={(e) => setDefectStatusFilter(e.target.value)}
                                    className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="unresolved">Unresolved</option>
                                    <option value="quarantined">Quarantined</option>
                                    <option value="approved_return">Approved Return</option>
                                    <option value="resolved">Resolved / Replaced</option>
                                </select>
                            </div>
                        </div>

                        <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                            <table className="table-pro w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200/70 dark:border-white/[0.06]">
                                        <th className="py-3.5 px-4">Incident ID</th>
                                        <th className="py-3.5 px-4">Item</th>
                                        <th className="py-3.5 px-4">Supplier &amp; PO</th>
                                        <th className="py-3.5 px-4 text-center">Qty</th>
                                        <th className="py-3.5 px-4">Discrepancy</th>
                                        <th className="py-3.5 px-4">Status</th>
                                        <th className="py-3.5 px-4 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.05] text-xs text-slate-700 dark:text-slate-300">
                                    {filteredIncidents.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-10 text-center text-slate-400 block w-full md:table-cell">
                                                No damage incidents match the selected filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredIncidents.map((inc) => (
                                            <tr key={inc.id} className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors">
                                                <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white" data-label="Incident ID">
                                                    {inc.incident_number}
                                                    <span className="block text-[10px] text-slate-500 font-sans font-normal">
                                                        {inc.reported_at ? new Date(inc.reported_at).toLocaleDateString() : "-"}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200" data-label="Item">
                                                    {inc.item_name}
                                                    <span className="block text-[10px] font-mono text-slate-500 font-normal">
                                                        {inc.item_code}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4" data-label="Supplier & PO">
                                                    <span className="font-semibold">{inc.supplier_name}</span>
                                                    <span className="block text-[10px] font-mono text-slate-500">
                                                        {inc.po_number || "No PO"}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-center font-mono" data-label="Qty">
                                                    <span className="font-bold text-rose-600 dark:text-rose-400 text-sm">
                                                        {inc.quantity}
                                                    </span>
                                                    <span className="text-[10px] text-slate-500 ml-1 font-sans">{inc.unit}</span>
                                                </td>
                                                <td className="py-3 px-4" data-label="Discrepancy">
                                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                                        {inc.discrepancy_type}
                                                    </span>
                                                    <span className="block text-[10px] text-slate-500 capitalize">
                                                        {inc.severity}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4" data-label="Status">
                                                    <StatusBadge tone={getIncidentBadgeTone(inc.status)}>
                                                        {inc.status}
                                                    </StatusBadge>
                                                </td>
                                                <td className="py-3 px-4 text-right" data-label="Action">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedIncident(inc)}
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
                </div>
            )}

            {/* SUB-TAB 2: REPLACEMENT ITEMS RECEIVED */}
            {activeSubTab === "replacements" && (
                <div className="space-y-5">
                    {/* Replacement KPI Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Received Units
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
                                    {replacement?.totalReplacementsReceived ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">restocked</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                Verified physical deliveries
                            </span>
                        </div>

                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Deliveries
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                                    {replacement?.replacementDeliveriesCount ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">shipments</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                From suppliers
                            </span>
                        </div>

                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Awaiting Delivery
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
                                    {replacement?.awaitingFulfillmentCount ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">pending</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                RMA claims pending
                            </span>
                        </div>

                        <div className={`${NEU_SUBCARD} p-4`}>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                                Passed QC
                            </span>
                            <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-black font-mono text-blue-600 dark:text-blue-400">
                                    {replacement?.acceptedAfterInspectionUnits ?? 0}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500">units</span>
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block">
                                Cleared inspection
                            </span>
                        </div>
                    </div>

                    {/* Replacement Tracking Table */}
                    <div className={`${NEU_SURFACE} p-5 space-y-4`}>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                                <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                    <i className="fas fa-boxes-stacked" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                                    Replacement Delivery &amp; QC
                                </h3>
                                <span className={`${NEU_WELL} px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono text-slate-600 dark:text-slate-300`}>
                                    {filteredReplacements.length}
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative min-w-[200px]">
                                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                                    <input
                                        type="text"
                                        placeholder="Search return #, PO, item, supplier..."
                                        value={replacementSearch}
                                        onChange={(e) => setReplacementSearch(e.target.value)}
                                        className={`w-full pl-8 pr-7 py-1.5 text-xs font-medium ${NEU_INPUT}`}
                                    />
                                    {replacementSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setReplacementSearch("")}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs cursor-pointer"
                                            title="Clear search"
                                        >
                                            <i className="fas fa-xmark" />
                                        </button>
                                    )}
                                </div>

                                <select
                                    value={replacementStatusFilter}
                                    onChange={(e) => setReplacementStatusFilter(e.target.value)}
                                    className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="fulfilled">Fully Replaced</option>
                                    <option value="partial">Partially Replaced</option>
                                    <option value="awaiting">Awaiting Delivery</option>
                                </select>
                            </div>
                        </div>

                        <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                            <table className="table-pro w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200/70 dark:border-white/[0.06]">
                                        <th className="py-3.5 px-4">Return #</th>
                                        <th className="py-3.5 px-4">PO #</th>
                                        <th className="py-3.5 px-4">Item &amp; Supplier</th>
                                        <th className="py-3.5 px-4 text-center">Defective</th>
                                        <th className="py-3.5 px-4 text-center">Received</th>
                                        <th className="py-3.5 px-4 text-center">Due</th>
                                        <th className="py-3.5 px-4">Receipt Date</th>
                                        <th className="py-3.5 px-4">Status</th>
                                        <th className="py-3.5 px-4 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.05] text-xs text-slate-700 dark:text-slate-300">
                                    {filteredReplacements.length === 0 ? (
                                        <tr>
                                            <td colSpan={9} className="py-10 text-center text-slate-400 block w-full md:table-cell">
                                                No replacement records match the selected filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredReplacements.map((rep) => {
                                            const badge = getReplacementBadge(rep);
                                            return (
                                                <tr key={rep.id} className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors">
                                                    <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white" data-label="Return #">
                                                        {rep.return_request_number}
                                                        <span className="block text-[10px] text-slate-500 font-sans font-normal">
                                                            {rep.created_at ? new Date(rep.created_at).toLocaleDateString() : "-"}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200" data-label="PO #">
                                                        {rep.po_number || "Direct RMA"}
                                                    </td>
                                                    <td className="py-3 px-4" data-label="Item & Supplier">
                                                        <span className="font-bold text-slate-800 dark:text-slate-200 block">
                                                            {rep.item_name}
                                                        </span>
                                                        <span className="text-[10px] text-slate-500">
                                                            {rep.supplier_name}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-center font-bold font-mono text-rose-600 dark:text-rose-400" data-label="Defective">
                                                        {rep.defective_quantity}
                                                    </td>
                                                    <td className="py-3 px-4 text-center font-bold font-mono text-emerald-600 dark:text-emerald-400" data-label="Received">
                                                        {rep.replacement_quantity_received}
                                                    </td>
                                                    <td className="py-3 px-4 text-center font-mono" data-label="Due">
                                                        {rep.outstanding_quantity > 0 ? (
                                                            <span className="font-bold text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full bg-amber-500/15">
                                                                {rep.outstanding_quantity}
                                                            </span>
                                                        ) : (
                                                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                                                0
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 font-mono text-[11px]" data-label="Receipt Date">
                                                        {rep.replacement_received_date ? (
                                                            new Date(rep.replacement_received_date).toLocaleDateString()
                                                        ) : (
                                                            <span className="text-amber-500 font-sans text-[11px] font-medium">
                                                                Pending
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4" data-label="Status">
                                                        <StatusBadge tone={badge.tone}>
                                                            {badge.label}
                                                        </StatusBadge>
                                                    </td>
                                                    <td className="py-3 px-4 text-right" data-label="Action">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedReturn(rep)}
                                                            className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-bold text-pink-600 dark:text-pink-400`}
                                                        >
                                                            <span>Inspect</span>
                                                            <i className="fas fa-chevron-right text-[9px]" />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            <ExecutiveInfoModal
                isOpen={!!selectedIncident || !!selectedReturn || !!infoModalContent}
                onClose={() => {
                    setSelectedIncident(null);
                    setSelectedReturn(null);
                    setInfoModalContent(null);
                }}
                content={
                    selectedIncident
                        ? { type: "incident", data: selectedIncident }
                        : selectedReturn
                        ? { type: "return", data: selectedReturn }
                        : infoModalContent
                }
            />
        </div>
    );
}
