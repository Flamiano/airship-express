"use client";

import React, { useState, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import { type ExecutiveDataPayload } from "../hooks/useExecutiveData";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../lib/executiveNeuStyles";

export interface TabSummaryTableRow {
    tabKey: string;
    tabName: string;
    icon: string;
    metricsDisplay: string;
    healthStatus: string;
    statusTone: BadgeTone;
    findings: string[];
    recommendation: string;
}

interface SummarySection {
    title: string;
    content: string;
    tabKey: string;
}

interface ExecutiveAiSummaryPanelProps {
    data: ExecutiveDataPayload;
    activeDashboardTab?: string;
    onSelectTab?: (tabKey: string) => void;
}

const TAB_OPTIONS = [
    { key: "all", label: "All", icon: "fa-table-cells" },
    { key: "overview", label: "Overview", icon: "fa-chart-pie" },
    { key: "issued-pos", label: "Issued POs", icon: "fa-file-invoice-dollar" },
    { key: "defects-replacements", label: "Defects", icon: "fa-shield-halved" },
    { key: "operations", label: "Operations", icon: "fa-boxes-stacked" },
    { key: "kpis", label: "KPIs", icon: "fa-tachometer-alt" },
];

export default function ExecutiveAiSummaryPanel({
    data,
    activeDashboardTab = "overview",
    onSelectTab
}: ExecutiveAiSummaryPanelProps) {
    const router = useRouter();
    const [analyzing, setAnalyzing] = useState(false);
    const [hasGenerated, setHasGenerated] = useState(false);
    const [rawSummary, setRawSummary] = useState<string>("");
    const [sections, setSections] = useState<SummarySection[]>([]);
    const [tableRows, setTableRows] = useState<TabSummaryTableRow[]>([]);
    const [selectedTabFilter, setSelectedTabFilter] = useState<string>("all");
    const [isMinimized, setIsMinimized] = useState<boolean>(false);
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

    // Run AI analysis
    const runAnalysis = useCallback(async (tabToAnalyze: string = "all") => {
        try {
            setAnalyzing(true);
            const res = await fetch("/executive/api/summarize", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    executiveData: data,
                    activeTab: tabToAnalyze,
                }),
            });

            const resJson = await res.json();
            if (resJson.success) {
                setRawSummary(resJson.summary);
                setSections(resJson.sections || []);
                setTableRows(resJson.tableRows || []);
                setHasGenerated(true);
                setIsMinimized(false);
                toast.success("Executive AI summary matrix generated successfully");
            } else {
                throw new Error(resJson.error || "Failed to generate AI summary");
            }
        } catch (err: any) {
            console.error("Executive AI summary error:", err);
            toast.error(err.message || "Failed to generate AI executive summary");
        } finally {
            setAnalyzing(false);
        }
    }, [data]);

    // Filter table rows based on user tab filter and search query
    const filteredTableRows = useMemo(() => {
        let rows = [...tableRows];
        if (selectedTabFilter !== "all") {
            rows = rows.filter((r) => r.tabKey === selectedTabFilter);
        }
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase().trim();
            rows = rows.filter(
                (r) =>
                    r.tabName.toLowerCase().includes(q) ||
                    r.metricsDisplay.toLowerCase().includes(q) ||
                    r.recommendation.toLowerCase().includes(q) ||
                    r.findings.some((f) => f.toLowerCase().includes(q))
            );
        }
        return rows;
    }, [tableRows, selectedTabFilter, searchQuery]);

    // Copy full briefing to clipboard
    const handleCopy = () => {
        if (!rawSummary) return;
        navigator.clipboard.writeText(rawSummary);
        toast.success("Executive AI summary copied to clipboard.");
    };

    const handleJumpToTab = (tabKey: string) => {
        if (onSelectTab) {
            onSelectTab(tabKey);
        } else {
            router.replace(`?tab=${tabKey}`, { scroll: false });
        }
    };

    const healthCounts = useMemo(() => {
        let attention = 0;
        let healthy = 0;
        tableRows.forEach((row) => {
            if (row.statusTone === "rose" || row.statusTone === "amber") {
                attention += 1;
            } else {
                healthy += 1;
            }
        });
        return { attention, healthy };
    }, [tableRows]);

    const headlineSnippet = useMemo(() => {
        return (sections[0]?.content || rawSummary || "").replace(/\s+/g, " ").trim();
    }, [sections, rawSummary]);

    // MINIMIZED STATE VIEW
    if (isMinimized) {
        return (
            <div
                id="executive-ai-summary-panel"
                className={`px-4 sm:px-5 py-3 ${NEU_SUBCARD} flex flex-wrap items-center justify-between gap-3 transition-all`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                        <i className="fas fa-wand-magic-sparkles" />
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                            AI Executive Summary
                        </span>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#ebf0f7] dark:bg-[#12131b] text-pink-600 dark:text-pink-400">
                            {hasGenerated ? `${tableRows.length} audited` : "Ready"}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => runAnalysis("all")}
                        disabled={analyzing}
                        className={`${NEU_BTN_PRIMARY} px-3.5 py-1.5 text-xs font-bold`}
                    >
                        <i className={`fas fa-wand-magic-sparkles text-[11px] ${analyzing ? "fa-spin" : ""}`} />
                        <span>{analyzing ? "Analyzing..." : "Generate"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsMinimized(false)}
                        className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                        title="Expand AI Summary"
                    >
                        <i className="fas fa-expand text-[10px]" />
                        <span>Expand</span>
                    </button>
                </div>
            </div>
        );
    }

    // INITIAL SLIM STRIP
    if (!hasGenerated && !analyzing) {
        return (
            <div
                id="executive-ai-summary-panel"
                className={`px-4 sm:px-5 py-3.5 ${NEU_SUBCARD} flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-sm`}>
                        <i className="fas fa-wand-magic-sparkles" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xs sm:text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                            AI Executive Summary
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            Summarize Overview, Issued POs, Defects, Replacements, and Operations across tabs.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    <button
                        type="button"
                        onClick={() => runAnalysis("all")}
                        disabled={analyzing}
                        className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                    >
                        <i className="fas fa-wand-magic-sparkles text-[11px]" />
                        <span>Generate Summary</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsMinimized(true)}
                        className={`${NEU_BTN} w-8 h-8`}
                        title="Minimize"
                    >
                        <i className="fas fa-minus text-[11px]" />
                    </button>
                </div>
            </div>
        );
    }

    // FULL EXPANDED VIEW WITH INSIGHT CARDS / TABLE
    return (
        <div
            id="executive-ai-summary-panel"
            className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4 transition-all`}
        >
            {/* Header & Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200/60 dark:border-white/[0.06]">
                <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 ${NEU_ICON_WELL} text-pink-500 text-sm`}>
                        <i className="fas fa-wand-magic-sparkles" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
                                AI Executive Summary
                            </h2>
                            {hasGenerated && (
                                <span className={`${NEU_WELL} px-2.5 py-0.5 rounded-full text-[11px] font-semibold text-pink-600 dark:text-pink-400`}>
                                    {tableRows.length} sections
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Cross-tab metrics, key findings, and strategic recommendations.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {rawSummary && (
                        <button
                            type="button"
                            onClick={handleCopy}
                            className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                            title="Copy full briefing to clipboard"
                        >
                            <i className="fa-regular fa-copy text-[11px]" />
                            <span className="hidden sm:inline">Copy</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => runAnalysis(selectedTabFilter)}
                        disabled={analyzing}
                        className={`${NEU_BTN_PRIMARY} px-3.5 py-1.5 text-xs font-bold`}
                    >
                        <i className={`fas fa-wand-magic-sparkles text-[11px] ${analyzing ? "fa-spin" : ""}`} />
                        <span>{analyzing ? "Analyzing..." : "Regenerate"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsMinimized(true)}
                        className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                        title="Minimize AI Summary"
                    >
                        <i className="fas fa-minus text-[10px]" />
                        <span className="hidden sm:inline">Minimize</span>
                    </button>
                </div>
            </div>

            {/* Quick Health Strip */}
            {!analyzing && tableRows.length > 0 && (
                <div className={`${NEU_WELL} px-4 py-2.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}>
                    <div className="flex items-center gap-2 shrink-0 text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            {healthCounts.attention} need attention
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {healthCounts.healthy} healthy
                        </span>
                    </div>
                    {headlineSnippet && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 sm:text-right">
                            {headlineSnippet}
                        </p>
                    )}
                </div>
            )}

            {/* Filter Pills, Search & Cards/Table Toggle */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl overflow-x-auto no-scrollbar max-w-full`}>
                    {TAB_OPTIONS.map((tab) => {
                        const isSelected = selectedTabFilter === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setSelectedTabFilter(tab.key)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-all shrink-0 cursor-pointer ${
                                    isSelected
                                        ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                <i className={`fas ${tab.icon} text-[10px]`} />
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative flex-1 sm:flex-initial min-w-[200px]">
                        <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                        <input
                            type="text"
                            placeholder="Search summary..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className={`w-full pl-8 pr-7 py-1.5 text-xs font-medium ${NEU_INPUT}`}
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

                    <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl shrink-0`}>
                        <button
                            type="button"
                            onClick={() => setViewMode("cards")}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                viewMode === "cards"
                                    ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <i className="fas fa-grip text-[10px]" />
                            <span>Cards</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode("table")}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                viewMode === "table"
                                    ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <i className="fas fa-table-list text-[10px]" />
                            <span>Table</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Loading Indicator */}
            {analyzing && (
                <div className={`p-8 text-center space-y-3 ${NEU_WELL} rounded-2xl`}>
                    <div className={`w-10 h-10 mx-auto ${NEU_SUBCARD} text-pink-500 flex items-center justify-center animate-spin`}>
                        <i className="fa-solid fa-circle-notch text-base" />
                    </div>
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        Analyzing Executive Tabs...
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                        Synthesizing purchase orders, damage reports, replacements, and stock capacity.
                    </p>
                </div>
            )}

            {/* MAIN AI SUMMARY CONTENT */}
            {!analyzing && (
                <div className="space-y-4">
                    {viewMode === "cards" ? (
                        filteredTableRows.length === 0 ? (
                            <div className={`${NEU_WELL} p-8 rounded-2xl text-center text-xs text-slate-400`}>
                                No tab summaries match your search query.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {filteredTableRows.map((row) => (
                                    <div
                                        key={row.tabKey}
                                        className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-3.5`}
                                    >
                                        <div className="space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                                        <i className={`fas ${row.icon}`} />
                                                    </div>
                                                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                                                        {row.tabName}
                                                    </h3>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <StatusBadge tone={row.statusTone} size="xs">
                                                        {row.healthStatus}
                                                    </StatusBadge>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleJumpToTab(row.tabKey)}
                                                        className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-bold text-pink-600 dark:text-pink-400`}
                                                    >
                                                        <span>Open</span>
                                                        <i className="fas fa-chevron-right text-[9px]" />
                                                    </button>
                                                </div>
                                            </div>

                                            <div className={`${NEU_WELL} px-3 py-2 rounded-xl font-mono text-xs font-semibold text-slate-800 dark:text-slate-200`}>
                                                {row.metricsDisplay}
                                            </div>

                                            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                                {row.findings.map((finding, fIdx) => (
                                                    <li key={fIdx} className="flex items-start gap-2">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-pink-500 mt-1.5 shrink-0" />
                                                        <span>{finding}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>

                                        <div className={`${NEU_WELL} px-3.5 py-2.5 rounded-xl flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 leading-relaxed`}>
                                            <i className="fas fa-lightbulb text-pink-500 text-xs mt-0.5 shrink-0" />
                                            <span>{row.recommendation}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )
                    ) : (
                        <div className={`${NEU_WELL} rounded-2xl overflow-hidden`}>
                            <div className="overflow-x-auto">
                                <table className="table-pro w-full text-left border-collapse">
                                    <thead>
                                        <tr className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-500 dark:text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200/60 dark:border-white/[0.06]">
                                            <th className="py-3 px-4 min-w-[160px]">Section</th>
                                            <th className="py-3 px-4 min-w-[180px]">Key Metrics</th>
                                            <th className="py-3 px-4 text-center min-w-[110px]">Status</th>
                                            <th className="py-3 px-4 min-w-[260px]">Findings</th>
                                            <th className="py-3 px-4 min-w-[230px]">Recommended Action</th>
                                            <th className="py-3 px-4 text-right min-w-[90px]">View</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.05] text-xs text-slate-700 dark:text-slate-300">
                                        {filteredTableRows.length === 0 ? (
                                            <tr>
                                                <td colSpan={6} className="py-8 text-center text-slate-400 block w-full md:table-cell">
                                                    No tab summaries match your search query.
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredTableRows.map((row) => (
                                                <tr
                                                    key={row.tabKey}
                                                    className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                                >
                                                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white" data-label="Section">
                                                        <div className="flex items-center gap-2.5">
                                                            <div className={`w-7 h-7 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                                                <i className={`fas ${row.icon}`} />
                                                            </div>
                                                            <span>{row.tabName}</span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200" data-label="Key Metrics">
                                                        {row.metricsDisplay}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center" data-label="Status">
                                                        <StatusBadge tone={row.statusTone} size="xs">
                                                            {row.healthStatus}
                                                        </StatusBadge>
                                                    </td>
                                                    <td className="py-3.5 px-4" data-label="Findings">
                                                        <ul className="space-y-1 text-[11px] list-disc pl-4 text-slate-600 dark:text-slate-300">
                                                            {row.findings.map((finding, fIdx) => (
                                                                <li key={fIdx} className="leading-snug">{finding}</li>
                                                            ))}
                                                        </ul>
                                                    </td>
                                                    <td className="py-3.5 px-4 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed" data-label="Recommended Action">
                                                        {row.recommendation}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-right" data-label="View">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleJumpToTab(row.tabKey)}
                                                            className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-bold text-pink-600 dark:text-pink-400`}
                                                        >
                                                            <span>Open</span>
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
                    )}

                    {/* Detailed Tab Audit Breakdowns */}
                    {selectedTabFilter === "issued-pos" && (
                        <div className={`${NEU_WELL} p-4 rounded-2xl space-y-3`}>
                            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                <i className="fas fa-file-invoice text-pink-500" />
                                Issued Purchase Orders Breakdown
                            </h4>
                            <div className="overflow-x-auto rounded-xl border border-slate-200/50 dark:border-white/[0.05]">
                                <table className="table-pro w-full text-left text-xs">
                                    <thead>
                                        <tr className="bg-[#f0f3f8] dark:bg-[#161722] text-slate-500 dark:text-slate-400 text-[10px] font-bold uppercase border-b border-slate-200/60 dark:border-white/[0.06]">
                                            <th className="p-2.5">PO Number</th>
                                            <th className="p-2.5">Supplier</th>
                                            <th className="p-2.5 text-right">Total Outlay</th>
                                            <th className="p-2.5 text-center">Fulfillment</th>
                                            <th className="p-2.5 text-center">Approval</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/40 dark:divide-white/[0.05]">
                                        {(data?.issuedPOsAnalytics?.issuedOrdersList || []).slice(0, 5).map((po) => (
                                            <tr key={po.id} className="hover:bg-[#f0f3f8]/60 dark:hover:bg-[#191b27]/60">
                                                <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-white" data-label="PO Number">{po.po_number}</td>
                                                <td className="p-2.5" data-label="Supplier">{po.supplier_name}</td>
                                                <td className="p-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400" data-label="Total Outlay">₱{po.total_amount.toLocaleString()}</td>
                                                <td className="p-2.5 text-center" data-label="Fulfillment"><StatusBadge tone={po.delivery_status === "Fully Received" ? "emerald" : "amber"} size="xs">{po.delivery_status}</StatusBadge></td>
                                                <td className="p-2.5 text-center" data-label="Approval"><StatusBadge tone="neutral" size="xs">{po.financial_approval || "Approved"}</StatusBadge></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {selectedTabFilter === "defects-replacements" && (
                        <div className={`${NEU_WELL} p-4 rounded-2xl space-y-3`}>
                            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                <i className="fas fa-boxes-packing text-rose-500" />
                                Defective Incidents &amp; Replacement Tracking
                            </h4>
                            <div className="overflow-x-auto rounded-xl border border-slate-200/50 dark:border-white/[0.05]">
                                <table className="table-pro w-full text-left text-xs">
                                    <thead>
                                        <tr className="bg-[#f0f3f8] dark:bg-[#161722] text-slate-500 dark:text-slate-400 text-[10px] font-bold uppercase border-b border-slate-200/60 dark:border-white/[0.06]">
                                            <th className="p-2.5">Reference #</th>
                                            <th className="p-2.5">Item</th>
                                            <th className="p-2.5 text-center">Defective</th>
                                            <th className="p-2.5 text-center">Replaced</th>
                                            <th className="p-2.5 text-center">Outstanding</th>
                                            <th className="p-2.5 text-center">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/40 dark:divide-white/[0.05]">
                                        {(data?.replacementAnalytics?.replacementCases || []).slice(0, 5).map((rep) => (
                                            <tr key={rep.id} className="hover:bg-[#f0f3f8]/60 dark:hover:bg-[#191b27]/60">
                                                <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-white" data-label="Reference #">{rep.return_request_number}</td>
                                                <td className="p-2.5 font-semibold" data-label="Item">{rep.item_name}</td>
                                                <td className="p-2.5 text-center font-bold text-rose-600 dark:text-rose-400" data-label="Defective">{rep.defective_quantity}</td>
                                                <td className="p-2.5 text-center font-bold text-emerald-600 dark:text-emerald-400" data-label="Replaced">{rep.replacement_quantity_received}</td>
                                                <td className="p-2.5 text-center font-bold" data-label="Outstanding">{rep.outstanding_quantity}</td>
                                                <td className="p-2.5 text-center" data-label="Status"><StatusBadge tone={rep.outstanding_quantity === 0 ? "emerald" : "amber"} size="xs">{rep.outstanding_quantity === 0 ? "Fulfilled" : "Pending"}</StatusBadge></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
