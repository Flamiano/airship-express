"use client";

import React, { useState, useCallback, useMemo } from "react";
import { toast } from "sonner";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../lib/forecastNeuStyles";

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

interface ForecastAiSummaryPanelProps {
    forecastData: any;
    activeTab?: string;
    onSelectTab?: (tabKey: "dashboard" | "table" | "consumption" | "movement") => void;
    onOpenChartModal?: (domain: string) => void;
}

const TAB_OPTIONS = [
    { key: "all", label: "All", icon: "fa-table-cells" },
    { key: "dashboard", label: "Overview", icon: "fa-chart-line" },
    { key: "table", label: "Predictions", icon: "fa-table-list" },
    { key: "consumption", label: "Usage", icon: "fa-dolly" },
    { key: "movement", label: "Movement", icon: "fa-arrows-up-down" },
];

export default function ForecastAiSummaryPanel({
    forecastData,
    activeTab = "dashboard",
    onSelectTab,
    onOpenChartModal
}: ForecastAiSummaryPanelProps) {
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
    const runAnalysis = useCallback(async () => {
        if (!forecastData) {
            toast.error("Forecast data is not available yet.");
            return;
        }

        try {
            setAnalyzing(true);
            const res = await fetch("/forecast/api/summarize", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    forecastData,
                }),
            });

            const resJson = await res.json();
            if (resJson.success) {
                setRawSummary(resJson.summary);
                setSections(resJson.sections || []);
                setTableRows(resJson.tableRows || []);
                setHasGenerated(true);
                setIsMinimized(false);
                toast.success("AI Forecast summary matrix generated successfully");
            } else {
                throw new Error(resJson.error || "Failed to generate AI summary");
            }
        } catch (err: any) {
            console.error("Forecast AI summary error:", err);
            toast.error(err.message || "Failed to generate AI forecast summary");
        } finally {
            setAnalyzing(false);
        }
    }, [forecastData]);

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

    // Critical shortage items for deep-dive table
    const criticalItems = useMemo(() => {
        const items = forecastData?.items || [];
        return items.filter((i: any) => i.risk_level === "Critical" || i.risk_level === "Low Stock Risk").slice(0, 5);
    }, [forecastData]);

    // Copy full briefing
    const handleCopy = () => {
        if (!rawSummary) return;
        navigator.clipboard.writeText(rawSummary);
        toast.success("Forecast AI summary copied to clipboard.");
    };

    const handleJumpToTab = (tabKey: string) => {
        if (onSelectTab) {
            onSelectTab(tabKey as any);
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
        const text = (sections[0]?.content || rawSummary || "").replace(/\s+/g, " ").trim();
        return text;
    }, [sections, rawSummary]);

    // 1. MINIMIZED STATE VIEW
    if (isMinimized) {
        return (
            <div
                id="forecast-ai-summary-panel"
                className={`px-4 sm:px-5 py-3 ${NEU_SUBCARD} flex flex-wrap items-center justify-between gap-3 transition-all`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                        <i className="fas fa-wand-magic-sparkles" />
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                            AI Forecast Summary
                        </span>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#ebf0f7] dark:bg-[#12131b] text-pink-600 dark:text-pink-400">
                            {hasGenerated ? `${tableRows.length} Audited` : "Ready"}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={runAnalysis}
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
                        title="Expand AI Forecast Summary"
                    >
                        <i className="fas fa-expand text-[10px]" />
                        <span>Expand</span>
                    </button>
                </div>
            </div>
        );
    }

    // 2. INITIAL UN-GENERATED SLIM STRIP
    if (!hasGenerated && !analyzing) {
        return (
            <div
                id="forecast-ai-summary-panel"
                className={`px-4 sm:px-5 py-3.5 ${NEU_SUBCARD} flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-sm`}>
                        <i className="fas fa-wand-magic-sparkles" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xs sm:text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                            AI Forecast Summary
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            Summarize low-stock risks, usage trends, and reorder priorities across tabs.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    <button
                        type="button"
                        onClick={runAnalysis}
                        disabled={analyzing}
                        className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                    >
                        <i className="fas fa-wand-magic-sparkles text-[11px]" />
                        <span>{analyzing ? "Analyzing..." : "Generate Summary"}</span>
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

    // 3. FULL EXPANDED VIEW WITH INSIGHT CARDS / TABLE
    return (
        <div
            id="forecast-ai-summary-panel"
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
                                AI Forecast Summary
                            </h2>
                            {hasGenerated && (
                                <span className={`${NEU_WELL} px-2.5 py-0.5 rounded-full text-[11px] font-semibold text-pink-600 dark:text-pink-400`}>
                                    {tableRows.length} sections
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Cross-tab findings, expected demand, and reorder priorities.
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
                        onClick={runAnalysis}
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

            {/* Controls Row: Filter Pills, Search Input & Cards/Table Toggle */}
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
                        Analyzing Forecast Data...
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                        Synthesizing predictions, low-stock risks, usage trends, and movement velocity.
                    </p>
                </div>
            )}

            {/* MAIN AI SUMMARY CONTENT */}
            {!analyzing && (
                <div className="space-y-4">
                    {viewMode === "cards" ? (
                        filteredTableRows.length === 0 ? (
                            <div className={`${NEU_WELL} p-8 rounded-2xl text-center text-xs text-slate-400`}>
                                No forecast domains match your search query.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {filteredTableRows.map((row) => (
                                    <div
                                        key={row.tabKey}
                                        className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-3.5`}
                                    >
                                        <div className="space-y-3">
                                            {/* Card Top Row */}
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                                        <i className={`fas ${row.icon}`} />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                                                            {row.tabName}
                                                        </h3>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <StatusBadge tone={row.statusTone} size="xs">
                                                        {row.healthStatus}
                                                    </StatusBadge>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            if (onOpenChartModal) {
                                                                onOpenChartModal(row.tabKey);
                                                            } else {
                                                                handleJumpToTab(row.tabKey);
                                                            }
                                                        }}
                                                        className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-bold text-pink-600 dark:text-pink-400`}
                                                        title="Inspect detailed breakdown"
                                                    >
                                                        <span>Inspect</span>
                                                        <i className="fas fa-chevron-right text-[9px]" />
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Metrics Recessed Pill */}
                                            <div className={`${NEU_WELL} px-3 py-2 rounded-xl font-mono text-xs font-semibold text-slate-800 dark:text-slate-200`}>
                                                {row.metricsDisplay}
                                            </div>

                                            {/* Scannable Findings */}
                                            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                                {row.findings.map((finding, fIdx) => (
                                                    <li key={fIdx} className="flex items-start gap-2">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-pink-500 mt-1.5 shrink-0" />
                                                        <span>{finding}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>

                                        {/* Recommended Action */}
                                        <div className={`${NEU_WELL} px-3.5 py-2.5 rounded-xl flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 leading-relaxed`}>
                                            <i className="fas fa-lightbulb text-pink-500 text-xs mt-0.5 shrink-0" />
                                            <span>{row.recommendation}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )
                    ) : (
                        /* Matrix Table View */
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
                                                    No forecast domains match your search query.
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
                                                            onClick={() => {
                                                                if (onOpenChartModal) {
                                                                    onOpenChartModal(row.tabKey);
                                                                } else {
                                                                    handleJumpToTab(row.tabKey);
                                                                }
                                                            }}
                                                            className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-bold text-pink-600 dark:text-pink-400`}
                                                            title="Open chart modal and view details"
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

                    {/* Detailed Critical Deficit Breakdown */}
                    {(selectedTabFilter === "all" || selectedTabFilter === "table") && criticalItems.length > 0 && (
                        <div className={`${NEU_WELL} p-4 rounded-2xl space-y-3`}>
                            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                <i className="fas fa-triangle-exclamation text-rose-500" />
                                Priority Reorder Alerts
                            </h4>
                            <div className="overflow-x-auto rounded-xl border border-slate-200/50 dark:border-white/[0.05]">
                                <table className="table-pro w-full text-left text-xs">
                                    <thead>
                                        <tr className="bg-[#f0f3f8] dark:bg-[#161722] text-slate-500 dark:text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200/60 dark:border-white/[0.06]">
                                            <th className="p-2.5">Item</th>
                                            <th className="p-2.5 text-center">In Stock</th>
                                            <th className="p-2.5 text-center">Demand</th>
                                            <th className="p-2.5 text-center">Incoming</th>
                                            <th className="p-2.5 text-center">Projected</th>
                                            <th className="p-2.5 text-center">Status</th>
                                            <th className="p-2.5">Suggested Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/40 dark:divide-white/[0.05]">
                                        {criticalItems.map((item: any) => (
                                            <tr key={item.id} className="hover:bg-[#f0f3f8]/60 dark:hover:bg-[#191b27]/60">
                                                <td className="p-2.5 font-bold text-slate-900 dark:text-white" data-label="Item">
                                                    <div>{item.item_name}</div>
                                                    <span className="text-[10px] text-slate-400 font-mono font-normal">{item.item_code}</span>
                                                </td>
                                                <td className="p-2.5 text-center font-mono" data-label="In Stock">{item.current_stock}</td>
                                                <td className="p-2.5 text-center font-mono font-bold text-pink-600 dark:text-pink-400" data-label="Demand">{item.forecast_demand}</td>
                                                <td className="p-2.5 text-center font-mono text-emerald-600 dark:text-emerald-400" data-label="Incoming">{item.expected_incoming || 0}</td>
                                                <td className={`p-2.5 text-center font-mono font-bold ${item.projected_stock < 0 ? "text-rose-600 dark:text-rose-400" : "text-amber-600 dark:text-amber-400"}`} data-label="Projected">
                                                    {item.projected_stock}
                                                </td>
                                                <td className="p-2.5 text-center" data-label="Status">
                                                    <StatusBadge tone={item.risk_level === "Critical" ? "rose" : "amber"} size="xs">
                                                        {item.risk_level}
                                                    </StatusBadge>
                                                </td>
                                                <td className="p-2.5 text-[11px] text-slate-600 dark:text-slate-400" data-label="Suggested Action">
                                                    {item.recommended_action || "Issue PO replenishment to maintain safety stock"}
                                                </td>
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
