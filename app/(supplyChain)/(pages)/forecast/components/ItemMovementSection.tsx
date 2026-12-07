"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import Chart from "chart.js/auto";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import {
    NEU_SURFACE,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../lib/forecastNeuStyles";

export interface MovementItem {
    id: string | number;
    item_code: string;
    item_name: string;
    category: string;
    unit: string;
    total_quantity_issued: number;
    issuance_transactions_count: number;
    average_daily_issued: number;
    usable_stock: number;
    current_stock: number;
    minimum_stock: number;
    last_issuance_date: string | null;
    days_since_last_issuance: number | null;
    days_since_created?: number;
    created_at?: string | null;
    is_zero_issue?: boolean;
    stock_status: "Out of Stock" | "Low Stock" | "Adequate Stock";
    movement_classification: string;
}

export interface ItemMovementAnalyticsData {
    period_days: number;
    start_date: string;
    end_date: string;
    total_catalog_items: number;
    active_moving_items_count: number;
    zero_issuance_items_count: number;
    low_consumption_items_count: number;
    fast_moving_items: MovementItem[];
    slow_moving_items: MovementItem[];
    zero_issue_items: MovementItem[];
    low_consumption_items: MovementItem[];
    ranking_method_explanation: string;
}

interface ItemMovementSectionProps {
    movementData?: ItemMovementAnalyticsData | null;
    periodDays: number;
    onPeriodChange: (days: number) => void;
    onCustomRangeApply: (startDate: string, endDate: string) => void;
    currentStartDate?: string;
    currentEndDate?: string;
    isLoading?: boolean;
    onOpenChartModal?: (domain: string) => void;
}

export default function ItemMovementSection({
    movementData,
    periodDays,
    onPeriodChange,
    onCustomRangeApply,
    currentStartDate,
    currentEndDate,
    isLoading = false,
    onOpenChartModal
}: ItemMovementSectionProps) {
    // Chart Controls & Metrics
    const [chartMetric, setChartMetric] = useState<"issued_qty" | "daily_rate" | "usable_stock" | "transactions">("issued_qty");
    const [chartLimit, setChartLimit] = useState<number>(10);
    const [showFastLine, setShowFastLine] = useState<boolean>(true);
    const [showSlowLine, setShowSlowLine] = useState<boolean>(true);
    const [isChartVisible, setIsChartVisible] = useState<boolean>(true);

    // View Options (View Scope & Layout Density)
    const [viewScope, setViewScope] = useState<"both" | "fast_only" | "slow_only">("fast_only");
    const [layoutStyle, setLayoutStyle] = useState<"table" | "cards">("table");
    const [isDarkMode, setIsDarkMode] = useState<boolean>(false);

    useEffect(() => {
        const checkDark = () => {
            if (typeof document !== "undefined") {
                setIsDarkMode(document.documentElement.classList.contains("dark"));
            }
        };
        checkDark();
        const observer = new MutationObserver(checkDark);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        return () => observer.disconnect();
    }, []);

    const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const chartInstanceRef = useRef<Chart | null>(null);

    // Fast-Moving Controls
    const [fastViewLimit, setFastViewLimit] = useState<"top10" | "all">("top10");
    const [fastSearchQuery, setFastSearchQuery] = useState<string>("");
    const [fastCategoryFilter, setFastCategoryFilter] = useState<string>("all");

    // Slowest-Moving Controls
    const [slowViewLimit, setSlowViewLimit] = useState<"bottom10" | "all">("bottom10");
    const [slowMovementFilter, setSlowMovementFilter] = useState<"all" | "zero" | "low">("all");
    const [slowSearchQuery, setSlowSearchQuery] = useState<string>("");
    const [slowCategoryFilter, setSlowCategoryFilter] = useState<string>("all");

    // Custom date inputs
    const [customFrom, setCustomFrom] = useState<string>(currentStartDate || "");
    const [customTo, setCustomTo] = useState<string>(currentEndDate || "");
    const [isCustomExpanded, setIsCustomExpanded] = useState<boolean>(false);

    // Extract categories
    const categories = useMemo(() => {
        const set = new Set<string>();
        movementData?.fast_moving_items?.forEach((i) => i.category && set.add(i.category));
        movementData?.slow_moving_items?.forEach((i) => i.category && set.add(i.category));
        return Array.from(set).sort();
    }, [movementData]);

    // Filtered Fast-Moving Items
    const displayedFastMoving = useMemo(() => {
        if (!movementData?.fast_moving_items) return [];
        let items = [...movementData.fast_moving_items];

        if (fastCategoryFilter !== "all") {
            items = items.filter((i) => i.category.toLowerCase() === fastCategoryFilter.toLowerCase());
        }

        if (fastSearchQuery.trim()) {
            const q = fastSearchQuery.toLowerCase().trim();
            items = items.filter(
                (i) => i.item_name.toLowerCase().includes(q) || i.item_code.toLowerCase().includes(q)
            );
        }

        if (fastViewLimit === "top10") {
            return items.slice(0, 10);
        }
        return items;
    }, [movementData?.fast_moving_items, fastCategoryFilter, fastSearchQuery, fastViewLimit]);

    // Filtered Slowest-Moving Items
    const displayedSlowMoving = useMemo(() => {
        if (!movementData?.slow_moving_items) return [];
        let items = [...movementData.slow_moving_items];

        if (slowMovementFilter === "zero") {
            items = items.filter((i) => i.total_quantity_issued === 0);
        } else if (slowMovementFilter === "low") {
            items = items.filter((i) => i.total_quantity_issued > 0);
        }

        if (slowCategoryFilter !== "all") {
            items = items.filter((i) => i.category.toLowerCase() === slowCategoryFilter.toLowerCase());
        }

        if (slowSearchQuery.trim()) {
            const q = slowSearchQuery.toLowerCase().trim();
            items = items.filter(
                (i) => i.item_name.toLowerCase().includes(q) || i.item_code.toLowerCase().includes(q)
            );
        }

        if (slowViewLimit === "bottom10") {
            return items.slice(0, 10);
        }
        return items;
    }, [
        movementData?.slow_moving_items,
        slowMovementFilter,
        slowCategoryFilter,
        slowSearchQuery,
        slowViewLimit
    ]);

    const handleApplyCustomDate = (e: React.FormEvent) => {
        e.preventDefault();
        if (customFrom && customTo) {
            onCustomRangeApply(customFrom, customTo);
        }
    };

    const getClassificationTone = (classification: string): BadgeTone => {
        switch (classification) {
            case "Newly Added":
                return "emerald";
            case "Fast Mover":
                return "pink";
            case "Slow Mover":
                return "blue";
            case "Dormant Stock":
                return "amber";
            case "Dead Stock Candidate":
            case "Excess Stock Risk":
                return "rose";
            default:
                return "neutral";
        }
    };

    const getStockStatusTone = (status: string): BadgeTone => {
        switch (status) {
            case "Out of Stock":
                return "rose";
            case "Low Stock":
                return "amber";
            default:
                return "emerald";
        }
    };

    const getMetricValue = (item: MovementItem, metric: typeof chartMetric): number => {
        switch (metric) {
            case "issued_qty":
                return Number(item.total_quantity_issued || 0);
            case "daily_rate":
                return Number(item.average_daily_issued || 0);
            case "usable_stock":
                return Number(item.usable_stock || 0);
            case "transactions":
                return Number(item.issuance_transactions_count || 0);
            default:
                return 0;
        }
    };

    const getMetricLabel = (metric: typeof chartMetric): string => {
        switch (metric) {
            case "issued_qty":
                return "Total Issued Quantity (Units)";
            case "daily_rate":
                return "Average Daily Run-Rate (Units/Day)";
            case "usable_stock":
                return "Usable Stock on Hand";
            case "transactions":
                return "Warehouse Issuance Transactions Count";
            default:
                return "";
        }
    };

    const getMetricShortUnit = (metric: typeof chartMetric): string => {
        switch (metric) {
            case "issued_qty":
                return "units";
            case "daily_rate":
                return "u/day";
            case "usable_stock":
                return "units";
            case "transactions":
                return "tx";
            default:
                return "";
        }
    };

    // Chart.js lifecycle management
    useEffect(() => {
        if (!isChartVisible) return;

        const timer = setTimeout(() => {
            if (!chartCanvasRef.current) return;

            if (chartInstanceRef.current) {
                chartInstanceRef.current.destroy();
                chartInstanceRef.current = null;
            }

            const existing = Chart.getChart(chartCanvasRef.current);
            if (existing) {
                existing.destroy();
            }

            const ctx = chartCanvasRef.current.getContext("2d");
            if (!ctx) return;

            const isDark =
                typeof document !== "undefined" && document.documentElement.classList.contains("dark");
            const textColor = isDark ? "#e2e8f0" : "#1e293b";
            const mutedColor = isDark ? "#94a3b8" : "#64748b";
            const gridColor = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(166, 175, 195, 0.22)";
            const pointRingColor = isDark ? "#12131b" : "#ffffff";

            const fastList = movementData?.fast_moving_items?.slice(0, chartLimit) || [];
            const slowList = movementData?.slow_moving_items?.slice(0, chartLimit) || [];
            const maxLen = Math.max(fastList.length, slowList.length);
            if (maxLen === 0) return;

            const labels = Array.from({ length: maxLen }, (_, i) => `Rank #${i + 1}`);

            const fastData = labels.map((_, i) => (fastList[i] ? getMetricValue(fastList[i], chartMetric) : null));
            const slowData = labels.map((_, i) => (slowList[i] ? getMetricValue(slowList[i], chartMetric) : null));

            const datasets: any[] = [];

            if (showFastLine) {
                datasets.push({
                    label: "Fast-Moving Items",
                    data: fastData,
                    borderColor: "#ec4899",
                    backgroundColor: "rgba(236, 72, 153, 0.08)",
                    borderWidth: 2.5,
                    fill: false,
                    tension: 0.35,
                    pointRadius: 4.5,
                    pointHoverRadius: 7,
                    pointBackgroundColor: "#ec4899",
                    pointBorderColor: pointRingColor,
                    pointBorderWidth: 2,
                });
            }

            if (showSlowLine) {
                datasets.push({
                    label: "Slow & Dormant Items",
                    data: slowData,
                    borderColor: "#f59e0b",
                    backgroundColor: "rgba(245, 158, 11, 0.08)",
                    borderWidth: 2.5,
                    borderDash: [6, 4],
                    fill: false,
                    tension: 0.35,
                    pointRadius: 4.5,
                    pointHoverRadius: 7,
                    pointBackgroundColor: "#f59e0b",
                    pointBorderColor: pointRingColor,
                    pointBorderWidth: 2,
                });
            }

            chartInstanceRef.current = new Chart(ctx, {
                type: "line",
                data: {
                    labels,
                    datasets
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        mode: "index",
                        intersect: false,
                    },
                    plugins: {
                        legend: {
                            display: true,
                            position: "top",
                            labels: {
                                boxWidth: 12,
                                boxHeight: 12,
                                usePointStyle: true,
                                pointStyle: "circle",
                                font: { size: 11, weight: "bold" },
                                color: textColor
                            }
                        },
                        tooltip: {
                            backgroundColor: isDark ? "rgba(18, 19, 27, 0.96)" : "rgba(15, 23, 42, 0.95)",
                            titleColor: "#ffffff",
                            bodyColor: "#cbd5e1",
                            borderColor: "rgba(255, 255, 255, 0.1)",
                            borderWidth: 1,
                            padding: 12,
                            boxPadding: 6,
                            callbacks: {
                                title: (items) => {
                                    if (!items.length) return "";
                                    const idx = items[0].dataIndex;
                                    return `Velocity Comparison — Rank #${idx + 1}`;
                                },
                                afterTitle: (items) => {
                                    const idx = items[0].dataIndex;
                                    const f = fastList[idx];
                                    const s = slowList[idx];
                                    const lines: string[] = [];
                                    if (f && showFastLine) {
                                        lines.push(`Fast: [${f.item_code}] ${f.item_name}`);
                                    }
                                    if (s && showSlowLine) {
                                        const extra = s.is_zero_issue ? " (Zero Demand)" : s.days_since_last_issuance ? ` (${s.days_since_last_issuance}d inactive)` : "";
                                        lines.push(`Slow: [${s.item_code}] ${s.item_name}${extra}`);
                                    }
                                    return lines.join("\n");
                                },
                                label: (context) => {
                                    const idx = context.dataIndex;
                                    const isFast = context.datasetIndex === 0 && showFastLine;
                                    const item = isFast ? fastList[idx] : slowList[idx];
                                    const rawVal = context.parsed.y !== null ? context.parsed.y : 0;
                                    const formattedVal = chartMetric === "daily_rate" ? rawVal.toFixed(2) : rawVal.toLocaleString();
                                    const unit = item?.unit ? ` ${item.unit}` : ` ${getMetricShortUnit(chartMetric)}`;
                                    return ` ${context.dataset.label}: ${formattedVal}${unit}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: {
                                color: gridColor
                            },
                            ticks: {
                                font: { size: 11, weight: "bold" },
                                color: mutedColor
                            }
                        },
                        y: {
                            beginAtZero: true,
                            grid: {
                                color: gridColor
                            },
                            ticks: {
                                font: { size: 11 },
                                color: mutedColor,
                                callback: (value) => Number(value).toLocaleString()
                            }
                        }
                    }
                }
            });
        }, 80);

        return () => {
            clearTimeout(timer);
            if (chartInstanceRef.current) {
                chartInstanceRef.current.destroy();
                chartInstanceRef.current = null;
            }
        };
    }, [
        movementData,
        chartMetric,
        chartLimit,
        showFastLine,
        showSlowLine,
        isChartVisible,
        isDarkMode
    ]);

    // Summary calculations for chart header & widgets
    const topFastItem = movementData?.fast_moving_items?.[0];
    const topSlowItem = movementData?.slow_moving_items?.[0];
    const fastSumMetric = useMemo(() => {
        return (movementData?.fast_moving_items?.slice(0, chartLimit) || []).reduce(
            (acc, i) => acc + getMetricValue(i, chartMetric),
            0
        );
    }, [movementData?.fast_moving_items, chartLimit, chartMetric]);
    const slowSumMetric = useMemo(() => {
        return (movementData?.slow_moving_items?.slice(0, chartLimit) || []).reduce(
            (acc, i) => acc + getMetricValue(i, chartMetric),
            0
        );
    }, [movementData?.slow_moving_items, chartLimit, chartMetric]);

    const fastCount = movementData?.fast_moving_items?.length || 0;
    const slowCount = movementData?.slow_moving_items?.length || 0;

    return (
        <div className={`space-y-5 ${isLoading ? "opacity-80 transition-opacity" : ""}`}>
            {/* 1. Unified Neumorphic Control Card */}
            <div className={`${NEU_SURFACE} p-4 sm:p-5 space-y-3.5`}>
                {/* Row 1: Title + Metadata & Period Selector */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 ${NEU_ICON_WELL} text-pink-500 text-sm`}>
                            <i className="fas fa-arrows-up-down" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
                                Stock Movement
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {movementData?.period_days || periodDays}d · {movementData?.start_date || "—"} to {movementData?.end_date || "—"} ·{" "}
                                <span className="font-semibold text-pink-600 dark:text-pink-400">
                                    {movementData?.active_moving_items_count || 0} active
                                </span>{" "}
                                · {movementData?.zero_issuance_items_count || 0} zero-issue
                            </p>
                        </div>
                    </div>

                    <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl self-start lg:self-auto`}>
                        {[
                            { label: "30d", days: 30 },
                            { label: "90d", days: 90 },
                            { label: "365d", days: 365 },
                        ].map((btn) => {
                            const active = periodDays === btn.days && !isCustomExpanded;
                            return (
                                <button
                                    key={btn.days}
                                    type="button"
                                    onClick={() => {
                                        setIsCustomExpanded(false);
                                        onPeriodChange(btn.days);
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer ${
                                        active
                                            ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    {btn.label}
                                </button>
                            );
                        })}

                        <button
                            type="button"
                            onClick={() => setIsCustomExpanded(!isCustomExpanded)}
                            className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                                isCustomExpanded
                                    ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <i className="fas fa-calendar-range text-[10px]" />
                            <span>Custom</span>
                        </button>
                    </div>
                </div>

                {/* Custom Date Range Drawer */}
                {isCustomExpanded && (
                    <form
                        onSubmit={handleApplyCustomDate}
                        className={`${NEU_WELL} p-3 rounded-2xl flex flex-wrap items-center gap-3`}
                    >
                        <div className="flex items-center gap-2">
                            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">From</label>
                            <input
                                type="date"
                                value={customFrom}
                                onChange={(e) => setCustomFrom(e.target.value)}
                                required
                                className={`px-3 py-1.5 text-xs font-medium ${NEU_INPUT}`}
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">To</label>
                            <input
                                type="date"
                                value={customTo}
                                onChange={(e) => setCustomTo(e.target.value)}
                                required
                                className={`px-3 py-1.5 text-xs font-medium ${NEU_INPUT}`}
                            />
                        </div>
                        <button
                            type="submit"
                            className={`${NEU_BTN_PRIMARY} px-3.5 py-1.5 text-xs font-bold`}
                        >
                            <i className="fas fa-check text-[10px]" />
                            <span>Apply</span>
                        </button>
                    </form>
                )}

                {/* Row 2: Focus Switcher & Display Mode */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/60 dark:border-white/[0.06]">
                    <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl max-w-full overflow-x-auto no-scrollbar`}>
                        <button
                            type="button"
                            onClick={() => setViewScope("fast_only")}
                            className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                                viewScope === "fast_only"
                                    ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <i className="fas fa-bolt text-[10px]" />
                            <span>Fast-Moving ({fastCount})</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setViewScope("slow_only")}
                            className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                                viewScope === "slow_only"
                                    ? "bg-amber-500 text-white font-bold shadow-[2px_2px_6px_rgba(245,158,11,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <i className="fas fa-hourglass-half text-[10px]" />
                            <span>Slow &amp; Dormant ({slowCount})</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setViewScope("both")}
                            className={`px-3 py-1.5 rounded-lg text-xs transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                                viewScope === "both"
                                    ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            <i className="fas fa-table-cells text-[10px]" />
                            <span>Both</span>
                        </button>
                    </div>

                    <div className="flex items-center gap-2">
                        <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                            <button
                                type="button"
                                onClick={() => setLayoutStyle("table")}
                                className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                                    layoutStyle === "table"
                                        ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                }`}
                                title="Table layout"
                            >
                                <i className="fas fa-table-list text-[10px]" />
                                <span>Table</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setLayoutStyle("cards")}
                                className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                                    layoutStyle === "cards"
                                        ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                }`}
                                title="Cards layout"
                            >
                                <i className="fas fa-grip text-[10px]" />
                                <span>Cards</span>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsChartVisible(!isChartVisible)}
                            className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                        >
                            <i className={`fas ${isChartVisible ? "fa-eye-slash" : "fa-chart-line"} text-[10px]`} />
                            <span>{isChartVisible ? "Hide Chart" : "Show Chart"}</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* 2. STREAMLINED VELOCITY COMPARISON CHART */}
            {isChartVisible && (
                <div className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4`}>
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                <i className="fas fa-chart-line" />
                            </div>
                            <div>
                                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                    Velocity Comparison
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {getMetricLabel(chartMetric)} · Top {chartLimit} fast vs slow items
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={chartMetric}
                                onChange={(e) => setChartMetric(e.target.value as typeof chartMetric)}
                                className={`text-xs font-semibold px-3 py-1.5 cursor-pointer ${NEU_INPUT}`}
                                title="Select chart metric"
                            >
                                <option value="issued_qty">Issued Qty</option>
                                <option value="daily_rate">Daily Run-Rate</option>
                                <option value="usable_stock">Usable Stock</option>
                                <option value="transactions">Transactions</option>
                            </select>

                            <select
                                value={chartLimit}
                                onChange={(e) => setChartLimit(Number(e.target.value))}
                                className={`text-xs font-semibold px-3 py-1.5 cursor-pointer ${NEU_INPUT}`}
                                title="Select rank sample size"
                            >
                                <option value={5}>Top 5</option>
                                <option value={10}>Top 10</option>
                                <option value={15}>Top 15</option>
                            </select>

                            <button
                                type="button"
                                onClick={() => setShowFastLine(!showFastLine)}
                                className={`${NEU_BTN} px-2.5 py-1.5 text-xs font-semibold ${
                                    showFastLine ? "text-pink-600 dark:text-pink-400" : "opacity-50"
                                }`}
                                title="Toggle Fast Line"
                            >
                                <span className="w-2 h-2 rounded-full bg-pink-500 inline-block" />
                                <span>Fast Line</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setShowSlowLine(!showSlowLine)}
                                className={`${NEU_BTN} px-2.5 py-1.5 text-xs font-semibold ${
                                    showSlowLine ? "text-amber-600 dark:text-amber-400" : "opacity-50"
                                }`}
                                title="Toggle Slow/Dormant Line"
                            >
                                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                                <span>Slow/Dormant Line</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => onOpenChartModal?.("movement")}
                                className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                            >
                                <i className="fas fa-expand text-[10px]" />
                                <span>Inspect</span>
                            </button>
                        </div>
                    </div>

                    {/* Recessed Chart Well */}
                    <div
                        onClick={() => onOpenChartModal?.("movement")}
                        className={`${NEU_WELL} h-64 sm:h-72 w-full p-3.5 rounded-2xl cursor-pointer`}
                    >
                        <canvas ref={chartCanvasRef} />
                    </div>

                    {/* 3 Clean Recessed Stat Tiles */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className={`${NEU_WELL} px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2`}>
                            <div className="min-w-0">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                    Top Fast Mover
                                </span>
                                <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                                    {topFastItem ? topFastItem.item_name : "None"}
                                </span>
                            </div>
                            <span className="text-xs font-black font-mono text-pink-600 dark:text-pink-400 shrink-0">
                                {topFastItem ? `${topFastItem.total_quantity_issued.toLocaleString()} ${topFastItem.unit}` : "0"}
                            </span>
                        </div>

                        <div className={`${NEU_WELL} px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2`}>
                            <div className="min-w-0">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                    Zero-Demand SKUs
                                </span>
                                <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                                    {movementData?.zero_issuance_items_count || 0} logged 0 demand
                                </span>
                            </div>
                            <span className="text-xs font-black font-mono text-amber-600 dark:text-amber-400 shrink-0">
                                {movementData?.zero_issue_items?.length || 0} stagnant
                            </span>
                        </div>

                        <div className={`${NEU_WELL} px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2`}>
                            <div className="min-w-0">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                    Velocity Spread
                                </span>
                                <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                                    {slowSumMetric > 0 ? `${(fastSumMetric / slowSumMetric).toFixed(1)}x gap` : "Zero slow usage"}
                                </span>
                            </div>
                            <span className="text-xs font-bold font-mono text-slate-600 dark:text-slate-300 shrink-0">
                                {fastSumMetric.toLocaleString()} vs {slowSumMetric.toLocaleString()}
                            </span>
                        </div>
                    </div>
                </div>
            )}

            {/* 3. FAST-MOVING ITEMS SECTION */}
            {viewScope !== "slow_only" && (
                <div className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4`}>
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                <i className="fas fa-bolt" />
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                Fast-Moving Items
                            </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative">
                                <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                                <input
                                    type="text"
                                    placeholder="Search items..."
                                    value={fastSearchQuery}
                                    onChange={(e) => setFastSearchQuery(e.target.value)}
                                    className={`pl-8 pr-3 py-1.5 text-xs font-medium w-44 sm:w-48 ${NEU_INPUT}`}
                                />
                            </div>

                            {categories.length > 0 && (
                                <select
                                    value={fastCategoryFilter}
                                    onChange={(e) => setFastCategoryFilter(e.target.value)}
                                    className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value="all">All Categories</option>
                                    {categories.map((c) => (
                                        <option key={c} value={c}>{c}</option>
                                    ))}
                                </select>
                            )}

                            <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                                <button
                                    type="button"
                                    onClick={() => setFastViewLimit("top10")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        fastViewLimit === "top10"
                                            ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    Top 10
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFastViewLimit("all")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        fastViewLimit === "all"
                                            ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    All ({fastCount})
                                </button>
                            </div>
                        </div>
                    </div>

                    {layoutStyle === "cards" ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                            {displayedFastMoving.length === 0 ? (
                                <div className="col-span-full py-8 text-center text-slate-400 text-xs">
                                    No warehouse stock issuance records found for the selected {periodDays}-day window.
                                </div>
                            ) : (
                                displayedFastMoving.map((item, index) => (
                                    <div
                                        key={item.id}
                                        className={`${NEU_WELL} p-4 rounded-2xl flex flex-col justify-between space-y-3`}
                                    >
                                        <div>
                                            <div className="flex items-center justify-between gap-2 mb-1.5">
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-pink-500/15 text-pink-600 dark:text-pink-400 font-bold">
                                                    #{index + 1} · {item.item_code}
                                                </span>
                                                <StatusBadge tone={getStockStatusTone(item.stock_status)} dot size="xs">
                                                    {item.stock_status}
                                                </StatusBadge>
                                            </div>
                                            <h4 className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
                                                {item.item_name}
                                            </h4>
                                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                {item.category}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06] text-[11px]">
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Issued</span>
                                                <strong className="text-slate-900 dark:text-white font-mono">
                                                    {item.total_quantity_issued.toLocaleString()} {item.unit}
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Daily Rate</span>
                                                <strong className="text-pink-600 dark:text-pink-400 font-mono">
                                                    {item.average_daily_issued.toFixed(2)}/d
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Usable Stock</span>
                                                <span className="font-mono text-slate-700 dark:text-slate-300 font-bold">
                                                    {item.usable_stock.toLocaleString()}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Orders</span>
                                                <span className="font-mono text-slate-600 dark:text-slate-400">
                                                    {item.issuance_transactions_count}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    ) : (
                        <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                            <table className="table-pro w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200/70 dark:border-white/[0.06]">
                                        <th className="py-3.5 px-3.5 text-center w-12">#</th>
                                        <th className="py-3.5 px-3.5">Item</th>
                                        <th className="py-3.5 px-3.5">Category</th>
                                        <th className="py-3.5 px-3.5 text-right">Issued</th>
                                        <th className="py-3.5 px-3.5 text-center">Orders</th>
                                        <th className="py-3.5 px-3.5 text-right">Avg / Day</th>
                                        <th className="py-3.5 px-3.5 text-right">Usable</th>
                                        <th className="py-3.5 px-3.5 text-right">Min Stock</th>
                                        <th className="py-3.5 px-3.5 text-center">Last Issue</th>
                                        <th className="py-3.5 px-3.5 text-center">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.05] text-slate-700 dark:text-slate-200 font-medium">
                                    {displayedFastMoving.length === 0 ? (
                                        <tr>
                                            <td colSpan={10} className="py-8 text-center text-slate-400 block w-full md:table-cell">
                                                No warehouse stock issuance records found for the selected {periodDays}-day window.
                                            </td>
                                        </tr>
                                    ) : (
                                        displayedFastMoving.map((item, index) => (
                                            <tr
                                                key={item.id}
                                                className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                            >
                                                <td className="py-3 px-3.5 text-center font-bold text-pink-600 dark:text-pink-400" data-label="#">
                                                    #{index + 1}
                                                </td>
                                                <td className="py-3 px-3.5" data-label="Item">
                                                    <div className="font-bold text-slate-900 dark:text-white">
                                                        {item.item_name}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                                        {item.item_code}
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3.5 text-slate-500 dark:text-slate-400" data-label="Category">
                                                    {item.category}
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-bold font-mono text-slate-900 dark:text-white" data-label="Issued">
                                                    {item.total_quantity_issued.toLocaleString()} <span className="text-[10px] font-normal text-slate-400">{item.unit}</span>
                                                </td>
                                                <td className="py-3 px-3.5 text-center font-mono text-blue-600 dark:text-blue-400" data-label="Orders">
                                                    {item.issuance_transactions_count}
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-mono font-bold text-pink-600 dark:text-pink-400" data-label="Avg / Day">
                                                    {item.average_daily_issued.toFixed(2)}/d
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-mono font-bold text-slate-800 dark:text-slate-200" data-label="Usable">
                                                    {item.usable_stock.toLocaleString()}
                                                </td>
                                                <td className="py-3 px-3.5 text-right text-slate-500 font-mono" data-label="Min Stock">
                                                    {item.minimum_stock.toLocaleString()}
                                                </td>
                                                <td className="py-3 px-3.5 text-center text-[11px] font-mono text-slate-500" data-label="Last Issue">
                                                    {item.last_issuance_date || "N/A"}
                                                </td>
                                                <td className="py-3 px-3.5 text-center" data-label="Status">
                                                    <StatusBadge
                                                        tone={getStockStatusTone(item.stock_status)}
                                                        dot
                                                    >
                                                        {item.stock_status}
                                                    </StatusBadge>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Daily run-rate = Net issued quantity ÷ {movementData?.period_days || periodDays} calendar days.
                    </p>
                </div>
            )}

            {/* 4. SLOW & DORMANT ITEMS SECTION */}
            {viewScope !== "fast_only" && (
                <div className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4`}>
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className={`w-9 h-9 ${NEU_ICON_WELL} text-amber-500 text-xs`}>
                                <i className="fas fa-hourglass-half" />
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                Slow &amp; Dormant Items
                            </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                                <button
                                    type="button"
                                    onClick={() => setSlowMovementFilter("all")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        slowMovementFilter === "all"
                                            ? "bg-amber-500 text-white font-bold shadow-[2px_2px_6px_rgba(245,158,11,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    All
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSlowMovementFilter("zero")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        slowMovementFilter === "zero"
                                            ? "bg-amber-500 text-white font-bold shadow-[2px_2px_6px_rgba(245,158,11,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    Zero ({movementData?.zero_issuance_items_count || 0})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSlowMovementFilter("low")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        slowMovementFilter === "low"
                                            ? "bg-amber-500 text-white font-bold shadow-[2px_2px_6px_rgba(245,158,11,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    Low (&gt;0)
                                </button>
                            </div>

                            <div className="relative">
                                <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none" />
                                <input
                                    type="text"
                                    placeholder="Search slow items..."
                                    value={slowSearchQuery}
                                    onChange={(e) => setSlowSearchQuery(e.target.value)}
                                    className={`pl-8 pr-3 py-1.5 text-xs font-medium w-40 sm:w-44 ${NEU_INPUT}`}
                                />
                            </div>

                            {categories.length > 0 && (
                                <select
                                    value={slowCategoryFilter}
                                    onChange={(e) => setSlowCategoryFilter(e.target.value)}
                                    className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value="all">All Categories</option>
                                    {categories.map((c) => (
                                        <option key={c} value={c}>{c}</option>
                                    ))}
                                </select>
                            )}

                            <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                                <button
                                    type="button"
                                    onClick={() => setSlowViewLimit("bottom10")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        slowViewLimit === "bottom10"
                                            ? "bg-amber-500 text-white font-bold shadow-[2px_2px_6px_rgba(245,158,11,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    Bottom 10
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSlowViewLimit("all")}
                                    className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                        slowViewLimit === "all"
                                            ? "bg-amber-500 text-white font-bold shadow-[2px_2px_6px_rgba(245,158,11,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                    }`}
                                >
                                    All ({slowCount})
                                </button>
                            </div>
                        </div>
                    </div>

                    {layoutStyle === "cards" ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                            {displayedSlowMoving.length === 0 ? (
                                <div className="col-span-full py-8 text-center text-slate-400 text-xs">
                                    No inventory records match the selected slow movement filters.
                                </div>
                            ) : (
                                displayedSlowMoving.map((item, idx) => (
                                    <div
                                        key={item.id}
                                        className={`${NEU_WELL} p-4 rounded-2xl flex flex-col justify-between space-y-3`}
                                    >
                                        <div>
                                            <div className="flex items-center justify-between gap-2 mb-1.5">
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                                                    #{idx + 1} · {item.item_code}
                                                </span>
                                                <StatusBadge tone={getClassificationTone(item.movement_classification)} dot size="xs">
                                                    {item.movement_classification}
                                                </StatusBadge>
                                            </div>
                                            <h4 className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
                                                {item.item_name}
                                            </h4>
                                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                {item.category}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06] text-[11px]">
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Period Issued</span>
                                                <strong className="text-slate-900 dark:text-white font-mono">
                                                    {item.total_quantity_issued === 0 ? "0 units" : `${item.total_quantity_issued.toLocaleString()} ${item.unit}`}
                                                </strong>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Inactivity</span>
                                                <span className="font-mono text-amber-600 dark:text-amber-400 font-bold">
                                                    {item.days_since_last_issuance !== null ? `${item.days_since_last_issuance}d` : "Never"}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Usable Stock</span>
                                                <span className="font-mono text-slate-700 dark:text-slate-300 font-bold">
                                                    {item.usable_stock.toLocaleString()}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-400 block">Safety Min</span>
                                                <span className="font-mono text-slate-500">
                                                    {item.minimum_stock.toLocaleString()}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    ) : (
                        <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                            <table className="table-pro w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200/70 dark:border-white/[0.06]">
                                        <th className="py-3.5 px-3.5">Item</th>
                                        <th className="py-3.5 px-3.5">Category</th>
                                        <th className="py-3.5 px-3.5 text-right">Issued</th>
                                        <th className="py-3.5 px-3.5 text-center">Orders</th>
                                        <th className="py-3.5 px-3.5 text-right">Usable</th>
                                        <th className="py-3.5 px-3.5 text-right">Min Stock</th>
                                        <th className="py-3.5 px-3.5 text-center">Last Issue</th>
                                        <th className="py-3.5 px-3.5 text-center">Inactivity</th>
                                        <th className="py-3.5 px-3.5 text-center">Classification</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.05] text-slate-700 dark:text-slate-200 font-medium">
                                    {displayedSlowMoving.length === 0 ? (
                                        <tr>
                                            <td colSpan={9} className="py-8 text-center text-slate-400 block w-full md:table-cell">
                                                No inventory records match the selected slow movement filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        displayedSlowMoving.map((item) => (
                                            <tr
                                                key={item.id}
                                                className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                            >
                                                <td className="py-3 px-3.5" data-label="Item">
                                                    <div className="font-bold text-slate-900 dark:text-white">
                                                        {item.item_name}
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                                        {item.item_code}
                                                    </div>
                                                </td>
                                                <td className="py-3 px-3.5 text-slate-500 dark:text-slate-400" data-label="Category">
                                                    {item.category}
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-bold font-mono" data-label="Issued">
                                                    {item.total_quantity_issued === 0 ? (
                                                        <span className="text-slate-400">0 {item.unit}</span>
                                                    ) : (
                                                        <span className="text-slate-900 dark:text-white">
                                                            {item.total_quantity_issued.toLocaleString()} {item.unit}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3.5 text-center font-mono text-slate-500" data-label="Orders">
                                                    {item.issuance_transactions_count}
                                                </td>
                                                <td className="py-3 px-3.5 text-right font-mono font-bold text-slate-800 dark:text-slate-200" data-label="Usable">
                                                    {item.usable_stock.toLocaleString()}
                                                </td>
                                                <td className="py-3 px-3.5 text-right text-slate-500 font-mono" data-label="Min Stock">
                                                    {item.minimum_stock.toLocaleString()}
                                                </td>
                                                <td className="py-3 px-3.5 text-center text-[11px] font-mono" data-label="Last Issue">
                                                    {item.last_issuance_date ? (
                                                        <span className="text-slate-600 dark:text-slate-400">{item.last_issuance_date}</span>
                                                    ) : (
                                                        <span className="text-slate-400">Never</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3.5 text-center font-mono" data-label="Inactivity">
                                                    {item.days_since_last_issuance !== null ? (
                                                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                                            {item.days_since_last_issuance}d
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400 text-[11px]">—</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-3.5 text-center" data-label="Classification">
                                                    <StatusBadge
                                                        tone={getClassificationTone(item.movement_classification)}
                                                        dot
                                                    >
                                                        {item.movement_classification}
                                                    </StatusBadge>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Classification rules: ≤30d zero-usage = Newly Added · &gt;90d inactive = Dormant Stock · &gt;3× safety min with low run-rate = Excess Stock Risk.
                    </p>
                </div>
            )}
        </div>
    );
}
