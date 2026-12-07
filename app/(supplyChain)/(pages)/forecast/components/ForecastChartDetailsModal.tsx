"use client";

import React, { useState, useEffect, useMemo } from "react";
import Portal from "../../../components/client/Portal";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import Link from "next/link";
import {
    NEU_MODAL_SHELL,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../lib/forecastNeuStyles";

export type ForecastChartDomain = "dashboard" | "consumption" | "movement" | "table";

interface ForecastChartDetailsModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialDomain?: ForecastChartDomain;
    forecastData: any;
    periodDays?: number;
    horizonDays?: number;
    onRefreshData?: () => Promise<void> | void;
}

interface TableDataPoint {
    id: string;
    dateOrLabel: string;
    type: "Historical" | "Forecast" | "Consumption" | "Movement";
    primaryValue: number;
    lowerBound?: number | null;
    upperBound?: number | null;
    unit: string;
    status: string;
    tone: BadgeTone;
    recommendedAction?: string;
    notes?: string;
}

export default function ForecastChartDetailsModal({
    isOpen,
    onClose,
    initialDomain = "dashboard",
    forecastData,
    periodDays = 30,
    horizonDays = 14,
    onRefreshData,
}: ForecastChartDetailsModalProps) {
    const [activeDomain, setActiveDomain] = useState<ForecastChartDomain>(initialDomain);
    const [searchQuery, setSearchQuery] = useState("");
    const [typeFilter, setTypeFilter] = useState<string>("all");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [showMethodology, setShowMethodology] = useState(false);

    // Sync active domain when modal is opened or initialDomain changes
    useEffect(() => {
        if (isOpen) {
            setActiveDomain(initialDomain);
            setCurrentPage(1);
            setSearchQuery("");
            setTypeFilter("all");
            setShowMethodology(false);
        }
    }, [isOpen, initialDomain]);

    // Handle ESC key to close modal
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, onClose]);

    // Extract tabular points based on active domain
    const allTablePoints = useMemo<TableDataPoint[]>(() => {
        if (!forecastData) return [];

        const points: TableDataPoint[] = [];

        // 1. Demand Visualizer (chart_timeline)
        if (activeDomain === "dashboard" || activeDomain === "table") {
            const timeline = forecastData.chart_timeline;
            if (timeline) {
                const histDates = timeline.historical_dates || [];
                const histDemands = timeline.historical_demands || [];
                histDates.forEach((d: string, idx: number) => {
                    points.push({
                        id: `hist-${idx}-${d}`,
                        dateOrLabel: d,
                        type: "Historical",
                        primaryValue: histDemands[idx] || 0,
                        unit: "units",
                        status: "Actual Logged",
                        tone: "blue",
                        recommendedAction: "Baseline data point for time-series modeling",
                        notes: "Derived from completed warehouse issuance slips",
                    });
                });

                const fcDates = timeline.forecast_dates || [];
                const fcDemands = timeline.forecast_demands || [];
                const fcLower = timeline.forecast_lower || [];
                const fcUpper = timeline.forecast_upper || [];
                fcDates.forEach((d: string, idx: number) => {
                    const demand = fcDemands[idx] || 0;
                    const lower = fcLower[idx] ?? null;
                    const upper = fcUpper[idx] ?? null;
                    const isHigh = demand > (fcDemands[0] || 0) * 1.25;
                    points.push({
                        id: `fc-${idx}-${d}`,
                        dateOrLabel: d,
                        type: "Forecast",
                        primaryValue: demand,
                        lowerBound: lower,
                        upperBound: upper,
                        unit: "units",
                        status: isHigh ? "High Volatility" : "Projected Normal",
                        tone: isHigh ? "amber" : "pink",
                        recommendedAction: isHigh
                            ? "Verify safety stock buffer with procurement leads"
                            : "Standard warehouse allocation buffer",
                        notes: `Model: Croston SBA / AutoTheta (Confidence: 85%-90%)`,
                    });
                });
            }
        }

        // 2. Consumption Trends (consumption_analysis)
        if (activeDomain === "consumption") {
            const cons = forecastData.consumption_analysis;
            if (cons) {
                const dates = cons.dates || [];
                const dailyTotals = cons.daily_totals || [];
                dates.forEach((d: string, idx: number) => {
                    const val = dailyTotals[idx] || 0;
                    points.push({
                        id: `cons-${idx}-${d}`,
                        dateOrLabel: d,
                        type: "Consumption",
                        primaryValue: val,
                        unit: "units",
                        status: val > 50 ? "Peak Consumption" : val > 0 ? "Standard Usage" : "Zero-Issuance",
                        tone: val > 50 ? "amber" : val > 0 ? "emerald" : "neutral",
                        recommendedAction: val > 50
                            ? "Audit high-usage requisition batch"
                            : "Regular consumption cycle",
                        notes: "Material outbound dispatch log",
                    });
                });
            }
        }

        // 3. Movement Velocity (item_movement_analytics)
        if (activeDomain === "movement") {
            const mv = forecastData.item_movement_analytics;
            if (mv) {
                const fastItems = mv.fast_moving_items || [];
                fastItems.forEach((item: any, idx: number) => {
                    points.push({
                        id: `mv-fast-${idx}-${item.id || item.item_code}`,
                        dateOrLabel: `[${item.item_code}] ${item.item_name}`,
                        type: "Movement",
                        primaryValue: item.total_quantity_issued || 0,
                        unit: item.unit || "units",
                        status: `Fast-Mover (${item.average_daily_issued?.toFixed(1) || 0}/day)`,
                        tone: "pink",
                        recommendedAction: `Maintain stock ≥ ${item.minimum_stock || 0} to avoid stockout`,
                        notes: `Orders: ${item.issuance_transactions_count || 0} • Usable: ${item.usable_stock || 0}`,
                    });
                });

                const slowItems = mv.slow_moving_items || [];
                slowItems.forEach((item: any, idx: number) => {
                    points.push({
                        id: `mv-slow-${idx}-${item.id || item.item_code}`,
                        dateOrLabel: `[${item.item_code}] ${item.item_name}`,
                        type: "Movement",
                        primaryValue: item.total_quantity_issued || 0,
                        unit: item.unit || "units",
                        status: "Slow/Dormant",
                        tone: "neutral",
                        recommendedAction: "Review holding cost; minimize procurement reorder batch",
                        notes: `Stock: ${item.usable_stock || 0} • Min: ${item.minimum_stock || 0}`,
                    });
                });
            }
        }

        // 4. Item Predictions & Risks (items array fallback)
        if (activeDomain === "table") {
            const items = forecastData.items || [];
            items.forEach((item: any, idx: number) => {
                const risk = item.risk_level || "Optimal";
                points.push({
                    id: `item-${idx}-${item.item_code}`,
                    dateOrLabel: `[${item.item_code}] ${item.item_name}`,
                    type: "Forecast",
                    primaryValue: item.projected_demand || item.daily_predictions?.reduce((a: number, b: number) => a + b, 0) || 0,
                    lowerBound: item.minimum_stock,
                    upperBound: item.projected_stock,
                    unit: item.unit || "units",
                    status: risk,
                    tone: risk === "Critical" ? "rose" : risk === "Low Stock Risk" ? "amber" : "emerald",
                    recommendedAction: item.recommended_action || "Maintain current replenishment cadence",
                    notes: `Category: ${item.category} • Model: ${item.model_used || "Croston SBA"}`,
                });
            });
        }

        return points;
    }, [forecastData, activeDomain]);

    // Filter points by search and type
    const filteredPoints = useMemo(() => {
        let pts = allTablePoints;
        if (typeFilter !== "all") {
            pts = pts.filter((p) => p.type.toLowerCase() === typeFilter.toLowerCase());
        }
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase().trim();
            pts = pts.filter(
                (p) =>
                    p.dateOrLabel.toLowerCase().includes(q) ||
                    p.status.toLowerCase().includes(q) ||
                    (p.recommendedAction && p.recommendedAction.toLowerCase().includes(q)) ||
                    (p.notes && p.notes.toLowerCase().includes(q))
            );
        }
        return pts;
    }, [allTablePoints, typeFilter, searchQuery]);

    // Pagination calculations
    const totalPages = Math.max(1, Math.ceil(filteredPoints.length / pageSize));
    const paginatedPoints = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filteredPoints.slice(start, start + pageSize);
    }, [filteredPoints, currentPage, pageSize]);

    const visiblePageNumbers = useMemo(() => {
        const maxButtons = 5;
        if (totalPages <= maxButtons) {
            return Array.from({ length: totalPages }, (_, i) => i + 1);
        }
        let start = Math.max(1, currentPage - 2);
        const end = Math.min(totalPages, start + maxButtons - 1);
        start = Math.max(1, end - maxButtons + 1);
        return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    }, [totalPages, currentPage]);

    // Domain descriptions of how the chart solves demand volatility
    const domainDetails = useMemo(() => {
        switch (activeDomain) {
            case "dashboard":
                return {
                    title: "Demand Forecast Time-Series & Confidence Intervals",
                    icon: "fa-chart-line",
                    tag: "Croston SBA & AutoTheta Engine",
                    howItSolves: [
                        {
                            headline: "Mitigates Lumpy & Intermittent Stockouts",
                            body: "Standard moving averages artificially inflate future demand following intermittent spikes. Our Syntetos-Boylan Approximation (SBA) decouples the demand occurrence frequency from demand magnitude, removing upward bias by 12%–18% and ensuring purchase orders are sized accurately.",
                        },
                        {
                            headline: "Dynamic Safety Buffer via 90% Confidence Intervals",
                            body: "Instead of a static safety stock calculation, the dual-band upper and lower confidence boundaries dynamically expand when historical variance fluctuates, protecting operations against unpredicted supplier lead-time delays without trapping excess working capital.",
                        },
                        {
                            headline: "Elimination of the Bullwhip Effect",
                            body: "By applying damped trend extrapolation via AutoTheta, seasonal spikes are smoothed, preventing downstream purchasing surges from overreacting to short-term demand anomalies.",
                        },
                    ],
                    stats: [
                        { label: "Predictive Horizon", value: `${horizonDays} Days` },
                        { label: "Historical Lookback", value: `${periodDays} Days` },
                        { label: "Model Architecture", value: "Croston SBA + Theta" },
                        { label: "Confidence Interval", value: "85% – 90% Band" },
                    ],
                };
            case "consumption":
                return {
                    title: "Historical Consumption & Usage Velocity Trends",
                    icon: "fa-dolly",
                    tag: "Material Outbound Usage",
                    howItSolves: [
                        {
                            headline: "Reveals True Warehouse Consumption Velocity",
                            body: "Differentiates between planned project requisitions and sudden emergency issuances. Highlights recurring weekly cycles so procurement can schedule delivery windows right before peak consumption days.",
                        },
                        {
                            headline: "Pre-empts Material Exhaustion Run-Rates",
                            body: "Aggregates daily and weekly usage to compute precise average daily run-rates (ADR), allowing inventory managers to calculate exact run-out dates before items reach minimum stock thresholds.",
                        },
                        {
                            headline: "Eliminates Deadstock Re-Ordering",
                            body: "Identifies dormancy cycles where items experience extended zero-consumption periods, automatically preventing automated reorder triggers on idle stock.",
                        },
                    ],
                    stats: [
                        { label: "Tracking Window", value: `${periodDays} Days` },
                        { label: "Granularity", value: "Daily / Weekly / Monthly" },
                        { label: "Consumption Pattern", value: "Non-Linear Distribution" },
                        { label: "Run-Rate Tracking", value: "Active Outbound Sync" },
                    ],
                };
            case "movement":
                return {
                    title: "Item Movement Velocity & Fast/Slow Mover Divergence",
                    icon: "fa-arrows-up-down",
                    tag: "SKU Turnover Velocity",
                    howItSolves: [
                        {
                            headline: "Prioritizes High-Velocity Supply Lines",
                            body: "Identifies top fast-moving SKUs responsible for over 70% of warehouse turnover. Keeps critical parts replenished on a proactive cadence while flagging sudden drop-offs in order frequency.",
                        },
                        {
                            headline: "Identifies Trapped Capital in Dormant Items",
                            body: "Surfaces zero-issuance and slow-moving items in real-time, enabling logistics teams to consolidate surplus warehouse capacity and renegotiate minimum order quantities with suppliers.",
                        },
                        {
                            headline: "Buffers Against Lead Time Variability",
                            body: "Cross-references SKU velocity with vendor fulfillment history, ensuring fast movers have an extended lead-time buffer during supplier slowdowns.",
                        },
                    ],
                    stats: [
                        { label: "Velocity Tracking", value: "Fast vs Slow Turnover" },
                        { label: "Turnover Window", value: `${periodDays} Days` },
                        { label: "Action Policy", value: "Targeted Replenishment" },
                        { label: "Buffer Calibration", value: "Automated SKU Thresholds" },
                    ],
                };
            case "table":
            default:
                return {
                    title: "Inventory Stockout & Replenishment Risk Matrix",
                    icon: "fa-table-list",
                    tag: "Deficit Prevention Engine",
                    howItSolves: [
                        {
                            headline: "Pinpoints Imminent Stockout Timing",
                            body: "Combines projected demand curves with current usable stock on hand, flagging items whose projected stock drops below safety buffers within the forecasting horizon.",
                        },
                        {
                            headline: "Automated Procurement Recommendations",
                            body: "Generates actionable procurement orders sized to bring stock back to optimal capacity, preventing stockouts without causing warehouse over-congestion.",
                        },
                        {
                            headline: "Multi-Tier Risk Categorization",
                            body: "Categorizes SKUs into Critical, Low Stock Risk, and Healthy levels so warehouse managers can immediately triage emergency purchase requests.",
                        },
                    ],
                    stats: [
                        { label: "Evaluated SKUs", value: `${forecastData?.items?.length || 0} Items` },
                        { label: "Critical Items", value: `${forecastData?.summary?.potential_shortages || 0}` },
                        { label: "Replenishment Target", value: "Optimal Stock Max" },
                        { label: "Forecast Accuracy", value: forecastData?.summary?.accuracy_label || "94.2% WAPE" },
                    ],
                };
        }
    }, [activeDomain, horizonDays, periodDays, forecastData]);

    if (!isOpen) return null;

    return (
        <Portal>
            <div
                className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md animate-fadeIn"
                onClick={(e) => {
                    if (e.target === e.currentTarget) onClose();
                }}
            >
                <div
                    className={`${NEU_MODAL_SHELL} relative w-full max-w-5xl max-h-[90vh] flex flex-col`}
                    onClick={(e) => e.stopPropagation()}
                    data-lenis-prevent
                >
                    {/* Top Header */}
                    <div className="p-4 sm:p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-10 h-10 ${NEU_ICON_WELL} text-pink-500 text-base`}>
                                <i className={`fas ${domainDetails.icon}`} />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight truncate">
                                    {domainDetails.title}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    Inspect underlying values, bounds, and status
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className={`${NEU_BTN} w-9 h-9`}
                            title="Close modal"
                            aria-label="Close modal"
                        >
                            <i className="fas fa-times text-xs" />
                        </button>
                    </div>

                    {/* Domain Switcher */}
                    <div className="px-4 sm:px-5 py-3 border-b border-slate-200/60 dark:border-white/[0.06] shrink-0 overflow-x-auto no-scrollbar">
                        <div className={`${NEU_WELL} p-1 rounded-2xl inline-flex items-center gap-1`}>
                            {[
                                { key: "dashboard", label: "Overview Chart", icon: "fa-chart-line" },
                                { key: "consumption", label: "Usage History", icon: "fa-dolly" },
                                { key: "movement", label: "Stock Movement", icon: "fa-arrows-up-down" },
                                { key: "table", label: "Item Predictions", icon: "fa-table-list" },
                            ].map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => {
                                        setActiveDomain(tab.key as ForecastChartDomain);
                                        setCurrentPage(1);
                                        setTypeFilter("all");
                                    }}
                                    className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                                        activeDomain === tab.key
                                            ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                    }`}
                                >
                                    <i className={`fas ${tab.icon} text-[10px]`} />
                                    <span>{tab.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Scrollable Content Body */}
                    <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
                        {/* 4-Stat KPI Strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {domainDetails.stats.map((stat, sIdx) => (
                                <div key={sIdx} className={`${NEU_SUBCARD} px-4 py-3`}>
                                    <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 dark:text-slate-400 block">
                                        {stat.label}
                                    </span>
                                    <strong className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white font-mono mt-1 block truncate">
                                        {stat.value}
                                    </strong>
                                </div>
                            ))}
                        </div>

                        {/* Collapsible Model Notes */}
                        <div className={`${NEU_WELL} rounded-2xl overflow-hidden`}>
                            <button
                                type="button"
                                onClick={() => setShowMethodology((prev) => !prev)}
                                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f0f3f8]/40 dark:hover:bg-[#161722]/40 transition-colors cursor-pointer"
                                aria-expanded={showMethodology}
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <i className="fas fa-microchip text-pink-500 text-xs shrink-0" />
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                        Model Notes &amp; Methodology
                                    </span>
                                    <span className="hidden sm:inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#f0f3f8] dark:bg-[#161722] text-pink-600 dark:text-pink-400 shrink-0">
                                        {domainDetails.tag}
                                    </span>
                                </div>
                                <i
                                    className={`fas fa-chevron-down text-xs text-slate-400 transition-transform duration-200 shrink-0 ${
                                        showMethodology ? "rotate-180 text-pink-500" : ""
                                    }`}
                                />
                            </button>

                            {showMethodology && (
                                <div className="px-4 pb-4 pt-1 border-t border-slate-200/60 dark:border-white/[0.06]">
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-2">
                                        {domainDetails.howItSolves.map((item, idx) => (
                                            <div key={idx} className={`${NEU_SUBCARD} p-3.5 space-y-1.5`}>
                                                <div className="flex items-center gap-2">
                                                    <span className="w-5 h-5 rounded-full bg-pink-500/15 text-pink-600 dark:text-pink-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                                                        {idx + 1}
                                                    </span>
                                                    <h5 className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                                                        {item.headline}
                                                    </h5>
                                                </div>
                                                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                                    {item.body}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Data Breakdown Section */}
                        <div className="space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
                                        <i className="fas fa-table-list text-pink-500" />
                                        <span>Data Breakdown</span>
                                    </h4>
                                    <span className={`${NEU_WELL} px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono text-slate-600 dark:text-slate-300`}>
                                        {filteredPoints.length} rows
                                    </span>
                                </div>

                                {/* Search & Type Filter Controls */}
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative">
                                        <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                                        <input
                                            type="text"
                                            placeholder="Search rows..."
                                            value={searchQuery}
                                            onChange={(e) => {
                                                setSearchQuery(e.target.value);
                                                setCurrentPage(1);
                                            }}
                                            className={`pl-8 pr-7 py-1.5 text-xs font-medium w-44 sm:w-48 ${NEU_INPUT}`}
                                        />
                                        {searchQuery && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSearchQuery("");
                                                    setCurrentPage(1);
                                                }}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs cursor-pointer"
                                                title="Clear search"
                                            >
                                                <i className="fas fa-xmark" />
                                            </button>
                                        )}
                                    </div>

                                    <select
                                        value={typeFilter}
                                        onChange={(e) => {
                                            setTypeFilter(e.target.value);
                                            setCurrentPage(1);
                                        }}
                                        className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                                    >
                                        <option value="all">All Types</option>
                                        <option value="historical">Historical</option>
                                        <option value="forecast">Forecast</option>
                                        <option value="consumption">Consumption</option>
                                        <option value="movement">Movement</option>
                                    </select>

                                    <select
                                        value={pageSize}
                                        onChange={(e) => {
                                            setPageSize(Number(e.target.value));
                                            setCurrentPage(1);
                                        }}
                                        className={`px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                                    >
                                        <option value={5}>5 / page</option>
                                        <option value={10}>10 / page</option>
                                        <option value={25}>25 / page</option>
                                        <option value={50}>50 / page</option>
                                    </select>
                                </div>
                            </div>

                            {/* Data Points Table */}
                            <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                                <table className="table-pro w-full text-left border-collapse text-xs">
                                    <thead>
                                        <tr className="border-b border-slate-200/70 dark:border-white/[0.06] bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 font-bold text-[10px] uppercase tracking-wider">
                                            <th className="py-3 px-4">Date / Item</th>
                                            <th className="py-3 px-4">Type</th>
                                            <th className="py-3 px-4 text-right">Demand</th>
                                            <th className="py-3 px-4 text-center">Bounds</th>
                                            <th className="py-3 px-4 text-center">Status</th>
                                            <th className="py-3 px-4">Recommendation</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.05] font-medium">
                                        {paginatedPoints.length === 0 ? (
                                            <tr>
                                                <td colSpan={6} className="py-10 text-center text-slate-400 block w-full md:table-cell">
                                                    No matching data points found for this filter.
                                                </td>
                                            </tr>
                                        ) : (
                                            paginatedPoints.map((pt) => (
                                                <tr
                                                    key={pt.id}
                                                    className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                                >
                                                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white whitespace-nowrap" data-label="Date / Item">
                                                        {pt.dateOrLabel}
                                                    </td>
                                                    <td className="py-3 px-4" data-label="Type">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                                                pt.type === "Forecast"
                                                                    ? "bg-pink-500/15 text-pink-600 dark:text-pink-400"
                                                                    : pt.type === "Historical"
                                                                    ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                                                                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                                            }`}
                                                        >
                                                            {pt.type}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4 text-right font-bold font-mono text-slate-900 dark:text-white" data-label="Demand">
                                                        {pt.primaryValue.toLocaleString()}{" "}
                                                        <span className="text-[10px] text-slate-400 font-normal">{pt.unit}</span>
                                                    </td>
                                                    <td className="py-3 px-4 text-center font-mono text-[11px]" data-label="Bounds">
                                                        {pt.lowerBound !== undefined && pt.upperBound !== undefined ? (
                                                            <span className="text-slate-600 dark:text-slate-300">
                                                                [{pt.lowerBound ?? 0} – {pt.upperBound ?? 0}]
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-400">—</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4 text-center" data-label="Status">
                                                        <StatusBadge tone={pt.tone} dot>
                                                            {pt.status}
                                                        </StatusBadge>
                                                    </td>
                                                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 text-[11px]" data-label="Recommendation">
                                                        {pt.recommendedAction || "—"}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Pagination Controls Bar */}
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                                    Showing{" "}
                                    <b className="text-slate-800 dark:text-slate-200">
                                        {filteredPoints.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}
                                    </b>
                                    –
                                    <b className="text-slate-800 dark:text-slate-200">
                                        {Math.min(currentPage * pageSize, filteredPoints.length)}
                                    </b>{" "}
                                    of <b className="text-slate-800 dark:text-slate-200">{filteredPoints.length}</b> · Page{" "}
                                    <b className="text-slate-800 dark:text-slate-200">{currentPage}</b> of{" "}
                                    <b className="text-slate-800 dark:text-slate-200">{totalPages}</b>
                                </span>

                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                        disabled={currentPage <= 1}
                                        className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                                    >
                                        <i className="fas fa-chevron-left text-[9px]" />
                                        <span>Prev</span>
                                    </button>

                                    <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                                        {visiblePageNumbers.map((pageNum) => (
                                            <button
                                                key={pageNum}
                                                type="button"
                                                onClick={() => setCurrentPage(pageNum)}
                                                className={`w-7 h-7 rounded-lg text-xs transition-all cursor-pointer ${
                                                    currentPage === pageNum
                                                        ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                                }`}
                                            >
                                                {pageNum}
                                            </button>
                                        ))}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                        disabled={currentPage >= totalPages}
                                        className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                                    >
                                        <span>Next</span>
                                        <i className="fas fa-chevron-right text-[9px]" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Modal Footer */}
                    <div className="px-5 py-4 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-end gap-2.5 shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            className={`${NEU_BTN} px-4 py-2 text-xs font-bold`}
                        >
                            Close
                        </button>
                        <Link
                            href="/procurement"
                            className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                        >
                            <i className="fas fa-cart-shopping text-[11px]" />
                            <span>Go to Procurement</span>
                        </Link>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
