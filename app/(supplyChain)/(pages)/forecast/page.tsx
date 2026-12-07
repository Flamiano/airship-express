// app/(supplyChain)/(pages)/forecast/page.tsx
"use client";

import { useEffect, useRef, useState, useCallback, useMemo, Suspense } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import Chart from "chart.js/auto";
import { SessionGuard } from "../../components/server/SessionGuard";
import { StatusBadge, type BadgeTone } from "../../components/ui/StatusBadge";
import { toast } from "sonner";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "./lib/forecastNeuStyles";
import ForecastExportModal from "./components/ForecastExportModal";
import ItemForecastModal from "./components/ItemForecastModal";
import ItemHistoryModal from "./components/ItemHistoryModal";
import ForecastChartDetailsModal, { type ForecastChartDomain } from "./components/ForecastChartDetailsModal";
import ItemMovementSection, { type ItemMovementAnalyticsData } from "./components/ItemMovementSection";
import ForecastAiSummaryPanel from "./components/ForecastAiSummaryPanel";

interface ForecastSummary {
    total_items: number;
    items_forecasted: number;
    has_sufficient_data: boolean;
    has_three_years_history?: boolean;
    is_prediction_valid?: boolean;
    history_span_days?: number;
    required_history_days?: number;
    earliest_record_date?: string | null;
    total_predicted_demand: number;
    primary_units_breakdown: Record<string, number>;
    potential_shortages: number;
    critical_count: number;
    low_stock_count: number;
    normal_count: number;
    average_accuracy: number | null;
    average_mae: number | null;
    accuracy_label: string;
    prediction_status?: string;
    prediction_message?: string;
}

interface ForecastItem {
    id: string | number;
    item_code: string;
    item_name: string;
    category: string;
    unit: string;
    current_stock: number;
    exporting_stock: number;
    available_stock: number;
    minimum_stock: number;
    purchase_price: number;
    supplier: string;

    is_prediction_valid?: boolean;
    prediction_message?: string;

    total_consumed_period: number;
    consumption_events_count: number;
    average_daily_consumption: number;
    zero_days_fraction: number;
    demand_trend: "Increasing" | "Decreasing" | "Stable" | "Insufficient Data";
    trend_percentage: number;

    forecast_demand: number;
    daily_predictions: number[];
    prediction_dates: string[];
    lower_bounds: number[];
    upper_bounds: number[];
    confidence: string;
    model_used: string;

    expected_incoming: number;
    incoming_pos_details: {
        po_number: string;
        delivery_date: string;
        quantity: number;
    }[];

    projected_stock: number;
    risk_level: "Critical" | "Low Stock Risk" | "Normal";
    recommended_action: string;
    evaluation?: {
        has_evaluation: boolean;
        mae: number;
        rmse: number;
        wape: number;
        accuracy_percentage: number;
        actual_holdout_sum: number;
        forecast_holdout_sum: number;
        model_tested: string;
    } | null;
}

interface ConsumptionAnalysis {
    dates: string[];
    daily_totals: number[];
    weekly_labels: string[];
    weekly_totals: number[];
    monthly_labels: string[];
    monthly_totals: number[];
    department_breakdown: { department: string; count: number; total_quantity: number }[];
    top_consumed_items: { item_code: string; item_name: string; unit: string; total_quantity: number; events: number }[];
    increasing_items: { item_code: string; item_name: string; growth: number }[];
    decreasing_items: { item_code: string; item_name: string; decline: number }[];
    unmet_requests_summary: {
        total_pending_qty: number;
        pending_requests_count: number;
        items_with_pending: number;
    };
}

interface ForecastApiResponse {
    success: boolean;
    timestamp: string;
    historical_period_days: number;
    horizon_days: number;
    summary: ForecastSummary;
    chart_timeline: {
        historical_dates: string[];
        historical_demands: number[];
        forecast_dates: string[];
        forecast_demands: number[];
        forecast_lower: number[];
        forecast_upper: number[];
    };
    items: ForecastItem[];
    item_movement_analytics?: ItemMovementAnalyticsData;
    consumption_analysis: ConsumptionAnalysis;
    ai_insights: {
        summary: string;
        critical_shortages: string[];
        trend_observations: string[];
        procurement_actions: string[];
        uncertainty_notes: string[];
    };
    persistence_info: {
        is_persisted: boolean;
        message: string;
        required_schema?: string;
    };
    error?: string;
}

export type ForecastTabId = "dashboard" | "table" | "consumption" | "movement";

const parseTabParam = (param: string | null): ForecastTabId => {
    if (!param) return "dashboard";
    const normalized = param.toLowerCase().trim();
    if (normalized === "dashboard" || normalized === "chart" || normalized === "visualizer" || normalized === "overview") return "dashboard";
    if (normalized === "table" || normalized === "items" || normalized === "predictions" || normalized === "stock") return "table";
    if (normalized === "consumption" || normalized === "usage" || normalized === "history-consumption") return "consumption";
    if (normalized === "movement" || normalized === "velocity" || normalized === "items-movement") return "movement";
    return "dashboard";
};

function ForecastContent() {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const router = useRouter();

    // 1. Controls State
    const [periodDays, setPeriodDays] = useState<number>(30);
    const [horizonDays, setHorizonDays] = useState<number>(7);
    const [categoryFilter, setCategoryFilter] = useState<string>("all");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [riskFilter, setRiskFilter] = useState<string>("all");

    // 2. Data State
    const [forecastData, setForecastData] = useState<ForecastApiResponse | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
    const [activeTab, setActiveTab] = useState<ForecastTabId>(() =>
        parseTabParam(searchParams.get("tab"))
    );
    const [consumptionView, setConsumptionView] = useState<"daily" | "weekly" | "monthly">("daily");
    const [selectedChartItem, setSelectedChartItem] = useState<string>("all");
    const [customDateRange, setCustomDateRange] = useState<{ from: string; to: string } | null>(null);

    // Sync tab when searchParams change in the URL
    useEffect(() => {
        const tabFromUrl = parseTabParam(searchParams.get("tab"));
        setActiveTab(tabFromUrl);
    }, [searchParams]);

    // Handle tab change and synchronize URL
    const handleTabChange = useCallback((newTab: ForecastTabId) => {
        setActiveTab(newTab);
        try {
            const currentParams = new URLSearchParams(searchParams.toString());
            currentParams.set("tab", newTab);
            window.history.replaceState(null, "", `${pathname}?${currentParams.toString()}`);
        } catch {
            // fallback
        }
    }, [pathname, searchParams]);

    // 3. Modals State
    const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
    const [detailModalItem, setDetailModalItem] = useState<ForecastItem | null>(null);
    const [historyModalItem, setHistoryModalItem] = useState<ForecastItem | null>(null);
    const [chartModalDomain, setChartModalDomain] = useState<ForecastChartDomain | null>(null);

    // 4. Chart References
    const demandChartRef = useRef<HTMLCanvasElement | null>(null);
    const demandChartInstance = useRef<Chart | null>(null);
    const consumptionChartRef = useRef<HTMLCanvasElement | null>(null);
    const consumptionChartInstance = useRef<Chart | null>(null);

    // Fetch Forecast Data
    const fetchForecast = useCallback(async (isManualRefresh = false) => {
        if (isManualRefresh) setIsRefreshing(true);
        else setLoading(true);

        try {
            const params = new URLSearchParams({
                period: String(periodDays),
                horizon: String(horizonDays),
                category: categoryFilter,
                search: searchQuery,
                risk: riskFilter
            });

            if (customDateRange?.from && customDateRange?.to) {
                params.set("startDate", customDateRange.from);
                params.set("endDate", customDateRange.to);
            }

            const res = await fetch(`/forecast/api?${params.toString()}`);
            const data: ForecastApiResponse = await res.json();

            if (!data.success) {
                throw new Error(data.error || "Failed to fetch demand forecast");
            }

            setForecastData(data);

            if (isManualRefresh) {
                toast.success("Demand forecast refreshed with current inventory & movement logs!");
            }
        } catch (err: any) {
            console.error("Forecast fetch error:", err);
            toast.error(err?.message || "Error loading demand forecast data");
        } finally {
            setLoading(false);
            setIsRefreshing(false);
        }
    }, [periodDays, horizonDays, categoryFilter, searchQuery, riskFilter, customDateRange]);

    useEffect(() => {
        fetchForecast(false);
    }, [fetchForecast]);

    // Categories list dynamically derived from all items
    const availableCategories = useMemo(() => {
        if (!forecastData?.items) return [];
        const cats = new Set<string>();
        forecastData.items.forEach((i) => {
            if (i.category) cats.add(i.category);
        });
        return Array.from(cats).sort();
    }, [forecastData?.items]);

    // Filtered items list for Table
    const displayItems = useMemo(() => {
        if (!forecastData?.items) return [];
        let items = [...forecastData.items];

        if (categoryFilter !== "all") {
            items = items.filter((i) => i.category.toLowerCase() === categoryFilter.toLowerCase());
        }

        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase().trim();
            items = items.filter(
                (i) => i.item_name.toLowerCase().includes(q) || i.item_code.toLowerCase().includes(q)
            );
        }

        if (riskFilter !== "all") {
            if (riskFilter === "critical") {
                items = items.filter((i) => i.risk_level === "Critical");
            } else if (riskFilter === "low_stock") {
                items = items.filter((i) => i.risk_level === "Low Stock Risk");
            } else if (riskFilter === "normal") {
                items = items.filter((i) => i.risk_level === "Normal");
            }
        }

        return items;
    }, [forecastData?.items, categoryFilter, searchQuery, riskFilter]);

    // 5. Theme change detection for high-contrast chart rendering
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

    // 6. Render Demand Forecast Chart (Historical Actuals + Future Forecast with Bounds)
    useEffect(() => {
        if (activeTab !== "dashboard" || !forecastData || loading) return;

        const timer = setTimeout(() => {
            const canvas = demandChartRef.current;
            if (!canvas) return;

            if (demandChartInstance.current) {
                demandChartInstance.current.destroy();
                demandChartInstance.current = null;
            }
            const existing = Chart.getChart(canvas);
            if (existing) {
                existing.destroy();
            }

            const ctx = canvas.getContext("2d");
            if (!ctx) return;

            const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
            const textColor = isDark ? "#e2e8f0" : "#1e293b";
            const mutedColor = isDark ? "#94a3b8" : "#64748b";
            const gridColor = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(166, 175, 195, 0.2)";

            let histDates = forecastData.chart_timeline?.historical_dates || [];
            let histValues = forecastData.chart_timeline?.historical_demands || [];
            let fcDates = forecastData.chart_timeline?.forecast_dates || [];
            let fcValues = forecastData.chart_timeline?.forecast_demands || [];
            let fcLower = forecastData.chart_timeline?.forecast_lower || [];
            let fcUpper = forecastData.chart_timeline?.forecast_upper || [];
            let itemLabel = "Aggregate Inventory Demand";
            let unitLabel = "units";

            // If a specific item is selected from the dropdown
            if (selectedChartItem !== "all") {
                const item = forecastData.items?.find((i) => String(i.id) === selectedChartItem || i.item_code === selectedChartItem);
                if (item) {
                    itemLabel = `${item.item_name} (${item.item_code})`;
                    unitLabel = item.unit || "units";
                    fcValues = item.daily_predictions || [];
                    fcLower = item.lower_bounds || [];
                    fcUpper = item.upper_bounds || [];
                }
            }

            // Downsample historical dates if long window (> 60 days) for clean x-axis readability
            const displayLabels = [
                ...histDates.map((d) => d.slice(5)),
                ...fcDates.map((d) => `${d.slice(5)} (Fc)`)
            ];

            // Pad historical values with nulls for the forecast window
            const historicalDataset = [...histValues, ...Array(fcDates.length).fill(null)];

            const isInvalidHistory = forecastData.summary?.has_three_years_history === false;

            // Connect the forecast line starting from the last historical point
            const lastHistVal = histValues.length > 0 ? histValues[histValues.length - 1] : 0;
            const forecastDataset = isInvalidHistory
                ? [
                    ...Array(Math.max(0, histValues.length - 1)).fill(null),
                    0,
                    ...Array(fcDates.length).fill(0)
                ]
                : [
                    ...Array(Math.max(0, histValues.length - 1)).fill(null),
                    lastHistVal,
                    ...fcValues
                ];
            const lowerDataset = isInvalidHistory
                ? Array(displayLabels.length).fill(null)
                : [
                    ...Array(Math.max(0, histValues.length - 1)).fill(null),
                    lastHistVal,
                    ...fcLower
                ];
            const upperDataset = isInvalidHistory
                ? Array(displayLabels.length).fill(null)
                : [
                    ...Array(Math.max(0, histValues.length - 1)).fill(null),
                    lastHistVal,
                    ...fcUpper
                ];

            const forecastLineLabel = isInvalidHistory
                ? "No Prediction (0% Confidence — Data < 3 Years)"
                : (selectedChartItem === "all" ? "Forecasted Future Demand" : `Forecast: ${itemLabel}`);

            demandChartInstance.current = new Chart(ctx, {
                type: "line",
                data: {
                    labels: displayLabels,
                    datasets: [
                        {
                            label: "Historical Actual Demand",
                            data: historicalDataset,
                            borderColor: "#3b82f6",
                            backgroundColor: "rgba(59, 130, 246, 0.08)",
                            borderWidth: 2.5,
                            pointRadius: 2,
                            pointHoverRadius: 5,
                            pointBackgroundColor: "#3b82f6",
                            tension: 0.25,
                            fill: true
                        },
                        {
                            label: "Upper Confidence Bound",
                            data: upperDataset,
                            borderColor: "transparent",
                            backgroundColor: isInvalidHistory ? "transparent" : "rgba(236, 72, 153, 0.12)",
                            pointRadius: 0,
                            fill: "+1",
                            tension: 0.3
                        },
                        {
                            label: "Lower Confidence Bound",
                            data: lowerDataset,
                            borderColor: "transparent",
                            backgroundColor: "transparent",
                            pointRadius: 0,
                            fill: false,
                            tension: 0.3
                        },
                        {
                            label: forecastLineLabel,
                            data: forecastDataset,
                            borderColor: isInvalidHistory ? "#94a3b8" : "#ec4899",
                            backgroundColor: isInvalidHistory ? "transparent" : "rgba(236, 72, 153, 0.18)",
                            borderWidth: 2.5,
                            borderDash: [5, 4],
                            pointRadius: isInvalidHistory ? 0 : 3,
                            pointHoverRadius: isInvalidHistory ? 2 : 6,
                            pointBackgroundColor: isInvalidHistory ? "#94a3b8" : "#ec4899",
                            tension: 0.3,
                            fill: false
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        mode: "index",
                        intersect: false
                    },
                    plugins: {
                        legend: {
                            position: "top",
                            labels: {
                                color: textColor,
                                font: { size: 11, weight: "bold" },
                                boxWidth: 12,
                                padding: 14,
                                filter: (legendItem) => {
                                    return (
                                        legendItem.text !== "Upper Confidence Bound" &&
                                        legendItem.text !== "Lower Confidence Bound"
                                    );
                                }
                            }
                        },
                        tooltip: {
                            callbacks: {
                                label: (ctx) => {
                                    if (ctx.raw === null || ctx.raw === undefined) return "";
                                    const val = ctx.raw as number;
                                    const dsLabel = ctx.dataset.label || "";
                                    if (dsLabel.includes("Upper Confidence") || dsLabel.includes("Lower Confidence")) return `${dsLabel}: ${val}`;
                                    if (dsLabel.includes("No Prediction")) return `${dsLabel}: 0 ${unitLabel} (Insufficient 3-year records)`;
                                    return `${dsLabel}: ${val} ${unitLabel}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: {
                                color: mutedColor,
                                font: { size: 10, weight: "bold" },
                                maxRotation: 45,
                                autoSkip: true,
                                maxTicksLimit: 14
                            }
                        },
                        y: {
                            beginAtZero: true,
                            grid: { color: gridColor },
                            ticks: {
                                color: mutedColor,
                                font: { size: 10, weight: "bold" },
                                stepSize: 1
                            }
                        }
                    }
                }
            });
        }, 40);

        return () => {
            clearTimeout(timer);
            if (demandChartInstance.current) {
                demandChartInstance.current.destroy();
                demandChartInstance.current = null;
            }
            if (demandChartRef.current) {
                const existing = Chart.getChart(demandChartRef.current);
                if (existing) existing.destroy();
            }
        };
    }, [forecastData, loading, selectedChartItem, activeTab, isDarkMode]);

    // 7. Render Consumption Overview Chart
    useEffect(() => {
        if (activeTab !== "consumption" || !forecastData || loading) return;

        const timer = setTimeout(() => {
            const canvas = consumptionChartRef.current;
            if (!canvas) return;

            if (consumptionChartInstance.current) {
                consumptionChartInstance.current.destroy();
                consumptionChartInstance.current = null;
            }
            const existing = Chart.getChart(canvas);
            if (existing) {
                existing.destroy();
            }

            const ctx = canvas.getContext("2d");
            if (!ctx) return;

            const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
            const mutedColor = isDark ? "#94a3b8" : "#64748b";
            const gridColor = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(166, 175, 195, 0.2)";

            const analysis = forecastData.consumption_analysis;
            let labels = analysis?.dates?.map((d) => d.slice(5)) || [];
            let dataValues = analysis?.daily_totals || [];

            if (consumptionView === "weekly") {
                labels = analysis?.weekly_labels || [];
                dataValues = analysis?.weekly_totals || [];
            } else if (consumptionView === "monthly") {
                labels = analysis?.monthly_labels || [];
                dataValues = analysis?.monthly_totals || [];
            }

            consumptionChartInstance.current = new Chart(ctx, {
                type: "bar",
                data: {
                    labels,
                    datasets: [
                        {
                            label: `${consumptionView.toUpperCase()} Consumption Issuances`,
                            data: dataValues,
                            backgroundColor: "rgba(99, 102, 241, 0.65)",
                            borderColor: "#6366f1",
                            borderWidth: 1.5,
                            borderRadius: 6
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: (ctx) => `Issued Volume: ${ctx.parsed.y} units`
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: {
                                color: mutedColor,
                                font: { size: 10, weight: "bold" },
                                autoSkip: true,
                                maxTicksLimit: 12
                            }
                        },
                        y: {
                            beginAtZero: true,
                            grid: { color: gridColor },
                            ticks: {
                                color: mutedColor,
                                font: { size: 10, weight: "bold" }
                            }
                        }
                    }
                }
            });
        }, 40);

        return () => {
            clearTimeout(timer);
            if (consumptionChartInstance.current) {
                consumptionChartInstance.current.destroy();
                consumptionChartInstance.current = null;
            }
            if (consumptionChartRef.current) {
                const existing = Chart.getChart(consumptionChartRef.current);
                if (existing) existing.destroy();
            }
        };
    }, [forecastData, loading, consumptionView, activeTab, isDarkMode]);

    const summary = forecastData?.summary;
    const ai = forecastData?.ai_insights;

    // Unit breakdown string
    const unitsSummaryStr = useMemo(() => {
        if (!summary?.primary_units_breakdown) return "";
        return Object.entries(summary.primary_units_breakdown)
            .map(([unit, qty]) => `${qty} ${unit}`)
            .join(", ");
    }, [summary?.primary_units_breakdown]);

    const hasActiveFilters =
        periodDays !== 30 ||
        horizonDays !== 7 ||
        categoryFilter !== "all" ||
        riskFilter !== "all" ||
        searchQuery.trim() !== "" ||
        customDateRange !== null;

    const resetFilters = () => {
        setPeriodDays(30);
        setHorizonDays(7);
        setCategoryFilter("all");
        setRiskFilter("all");
        setSearchQuery("");
        setCustomDateRange(null);
    };

    const topConsumedMax = useMemo(() => {
        const list = forecastData?.consumption_analysis?.top_consumed_items || [];
        return Math.max(1, ...list.map((i) => Number(i.total_quantity) || 0));
    }, [forecastData?.consumption_analysis?.top_consumed_items]);

    const departmentMax = useMemo(() => {
        const list = forecastData?.consumption_analysis?.department_breakdown || [];
        return Math.max(1, ...list.map((d) => Number(d.total_quantity) || 0));
    }, [forecastData?.consumption_analysis?.department_breakdown]);

    return (
        <SessionGuard>
            <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#14151c] text-slate-800 dark:text-slate-100 p-4 sm:p-6 lg:p-8 bgCard">
                <div className="max-w-[1440px] mx-auto space-y-5">
                    {/* 1. Header & Quick Actions */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5">
                            <div className={`w-11 h-11 ${NEU_ICON_WELL} text-pink-500 text-lg`}>
                                <i className="fas fa-boxes-stacked" />
                            </div>
                            <div>
                                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                                    Inventory Demand Forecast
                                </h1>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    Track usage trends, stock risks, and upcoming demand.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 self-start sm:self-auto">
                            <button
                                type="button"
                                onClick={() => setIsExportModalOpen(true)}
                                disabled={loading || !forecastData}
                                className={`${NEU_BTN} px-3.5 py-2 text-xs font-bold`}
                            >
                                <i className="fas fa-file-export text-xs" />
                                <span>Export</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => fetchForecast(true)}
                                disabled={isRefreshing}
                                className={`${NEU_BTN_PRIMARY} px-3.5 py-2 text-xs font-bold`}
                            >
                                <i className={`fas fa-rotate text-xs ${isRefreshing ? "fa-spin" : ""}`} />
                                <span>Refresh</span>
                            </button>
                        </div>
                    </div>

                    {/* 2. Dashboard KPI Overview Cards */}
                    {loading ? (
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                            {[0, 1, 2, 3].map((idx) => (
                                <div key={idx} className={`${NEU_SUBCARD} p-4 h-[116px] animate-pulse`} />
                            ))}
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                            {/* KPI 1: Items Tracked */}
                            <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Items Tracked
                                    </span>
                                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-blue-500 text-xs`}>
                                        <i className="fas fa-boxes-stacked" />
                                    </div>
                                </div>
                                <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                    {summary?.has_three_years_history === false ? "0" : (summary?.items_forecasted || 0)}
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="truncate">
                                        {summary?.has_three_years_history === false
                                            ? "Needs 3+ yrs data"
                                            : `${summary?.items_forecasted || 0} of ${summary?.total_items || 0} with history`}
                                    </span>
                                    <span className={`${NEU_WELL} px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0`}>
                                        {summary?.has_three_years_history === false
                                            ? "Paused"
                                            : `${summary?.items_forecasted || 0}/${summary?.total_items || 0}`}
                                    </span>
                                </div>
                            </div>

                            {/* KPI 2: Expected Demand */}
                            <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Expected Demand
                                    </span>
                                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                        <i className="fas fa-chart-line" />
                                    </div>
                                </div>
                                <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                    {summary?.has_three_years_history === false
                                        ? "0 units"
                                        : (summary?.total_predicted_demand || 0).toLocaleString()}
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="truncate">
                                        {summary?.has_three_years_history === false
                                            ? "Forecast paused"
                                            : unitsSummaryStr || `Next ${horizonDays} days`}
                                    </span>
                                    <span className={`${NEU_WELL} px-2 py-0.5 rounded-full text-[10px] font-bold text-pink-600 dark:text-pink-400 shrink-0`}>
                                        {horizonDays}d window
                                    </span>
                                </div>
                            </div>

                            {/* KPI 3: Low Stock Alerts (Clickable Shortcut) */}
                            <button
                                type="button"
                                onClick={() => {
                                    setRiskFilter((summary?.potential_shortages || 0) > 0 ? "critical" : "all");
                                    handleTabChange("table");
                                }}
                                className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5 text-left hover:border-rose-400/40 dark:hover:border-rose-400/30 active:scale-[0.99] transition-all cursor-pointer`}
                                title="View items in Item Predictions table"
                            >
                                <div className="flex items-center justify-between gap-2 w-full">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Low Stock Alerts
                                    </span>
                                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-rose-500 text-xs`}>
                                        <i className="fas fa-triangle-exclamation" />
                                    </div>
                                </div>
                                <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                    {summary?.potential_shortages || 0}
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 w-full">
                                    <span className="truncate">
                                        {summary?.critical_count || 0} critical · {summary?.low_stock_count || 0} low
                                    </span>
                                    <span
                                        className={`${NEU_WELL} px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                            summary?.potential_shortages
                                                ? "text-rose-600 dark:text-rose-400"
                                                : "text-emerald-600 dark:text-emerald-400"
                                        }`}
                                    >
                                        {summary?.potential_shortages ? "Inspect" : "Healthy"}
                                    </span>
                                </div>
                            </button>

                            {/* KPI 4: Forecast Accuracy */}
                            <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        Forecast Accuracy
                                    </span>
                                    <div className={`w-8 h-8 ${NEU_ICON_WELL} text-emerald-500 text-xs`}>
                                        <i className="fas fa-bullseye" />
                                    </div>
                                </div>
                                <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                    {summary?.has_three_years_history === false
                                        ? "0%"
                                        : summary?.average_accuracy !== null && summary?.average_accuracy !== undefined
                                        ? `${summary.average_accuracy}%`
                                        : "Evaluating"}
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="truncate">
                                        {summary?.has_three_years_history === false
                                            ? "3-yr baseline required"
                                            : summary?.accuracy_label || "Tested vs past usage"}
                                    </span>
                                    {summary?.has_three_years_history !== false && summary?.average_mae !== null && summary?.average_mae !== undefined && (
                                        <span className={`${NEU_WELL} px-2 py-0.5 rounded-full text-[10px] font-bold text-emerald-600 dark:text-emerald-400 font-mono shrink-0`}>
                                            ±{summary.average_mae}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* 3. Single Consolidated 3-Year Safeguard Strip */}
                    {!loading && summary?.has_three_years_history === false && (
                        <div className={`${NEU_WELL} px-4 py-3 rounded-2xl border-amber-500/25 flex flex-wrap items-center justify-between gap-2.5`}>
                            <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                                <span className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                    <i className="fas fa-triangle-exclamation text-xs" />
                                </span>
                                <span>
                                    Predictions are paused until 3 years (1,095 days) of usage history are recorded — historical usage remains active.
                                </span>
                            </div>
                            <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                                {summary.history_span_days || 0} / 1,095 days
                            </span>
                        </div>
                    )}

                    {/* 4. Compact Filter Bar */}
                    <div className={`${NEU_SURFACE} p-3.5 sm:p-4 rounded-2xl`}>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[1fr_1fr_1fr_1fr_1.4fr_auto] gap-2.5 items-end">
                            <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                                    History
                                </label>
                                <select
                                    value={periodDays}
                                    onChange={(e) => setPeriodDays(Number(e.target.value))}
                                    className={`w-full text-xs font-semibold px-3 py-2 cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value={30}>Past 30 Days</option>
                                    <option value={90}>Past 90 Days</option>
                                    <option value={180}>Past 6 Months</option>
                                    <option value={210}>Past 7 Months</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                                    Horizon
                                </label>
                                <select
                                    value={horizonDays}
                                    onChange={(e) => setHorizonDays(Number(e.target.value))}
                                    className={`w-full text-xs font-semibold px-3 py-2 cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value={7}>Next 7 Days</option>
                                    <option value={14}>Next 14 Days</option>
                                    <option value={30}>Next 30 Days</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                                    Category
                                </label>
                                <select
                                    value={categoryFilter}
                                    onChange={(e) => setCategoryFilter(e.target.value)}
                                    className={`w-full text-xs font-semibold px-3 py-2 cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value="all">All Categories</option>
                                    {availableCategories.map((c) => (
                                        <option key={c} value={c}>
                                            {c}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                                    Stock Status
                                </label>
                                <select
                                    value={riskFilter}
                                    onChange={(e) => setRiskFilter(e.target.value)}
                                    className={`w-full text-xs font-semibold px-3 py-2 cursor-pointer ${NEU_INPUT}`}
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="critical">Critical Risk</option>
                                    <option value="low_stock">Low Stock</option>
                                    <option value="normal">Normal</option>
                                </select>
                            </div>

                            <div className="col-span-2 sm:col-span-1">
                                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                                    Search
                                </label>
                                <div className="relative group">
                                    <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 group-focus-within:text-pink-500 transition-colors pointer-events-none" />
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Name or code..."
                                        className={`w-full text-xs font-medium pl-8 pr-7 py-2 ${NEU_INPUT}`}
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
                            </div>

                            {hasActiveFilters && (
                                <div className="col-span-2 sm:col-span-1 flex justify-end lg:justify-start">
                                    <button
                                        type="button"
                                        onClick={resetFilters}
                                        className={`${NEU_BTN} px-3 py-2 text-xs font-semibold w-full lg:w-auto`}
                                        title="Reset all filters"
                                    >
                                        <i className="fas fa-rotate-left text-[11px]" />
                                        <span>Reset</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* 5. Slim AI Summary Panel */}
                    {forecastData && !loading && (
                        <ForecastAiSummaryPanel
                            forecastData={forecastData}
                            activeTab={activeTab}
                            onSelectTab={(tab) => handleTabChange(tab as ForecastTabId)}
                            onOpenChartModal={(domain) => setChartModalDomain(domain as ForecastChartDomain)}
                        />
                    )}

                    {/* 6. Navigation Tabs (Clean Neumorphic Segmented Control) */}
                    <div className="flex items-center justify-between">
                        <div className={`${NEU_WELL} p-1.5 rounded-2xl inline-flex flex-wrap sm:flex-nowrap items-center gap-1 max-w-full overflow-x-auto no-scrollbar`}>
                            <button
                                type="button"
                                onClick={() => handleTabChange("dashboard")}
                                className={`px-4 py-2 rounded-xl text-xs sm:text-sm transition-all duration-200 flex items-center gap-2 cursor-pointer active:scale-[0.98] shrink-0 select-none ${
                                    activeTab === "dashboard"
                                        ? "bg-pink-500 text-white font-bold shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                }`}
                            >
                                <i className="fas fa-chart-line text-xs" />
                                <span>Overview Chart</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleTabChange("table")}
                                className={`px-4 py-2 rounded-xl text-xs sm:text-sm transition-all duration-200 flex items-center gap-2 cursor-pointer active:scale-[0.98] shrink-0 select-none ${
                                    activeTab === "table"
                                        ? "bg-pink-500 text-white font-bold shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                }`}
                            >
                                <i className="fas fa-table-list text-xs" />
                                <span>Item Predictions</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono leading-none ${
                                        activeTab === "table"
                                            ? "bg-white text-pink-600"
                                            : "bg-[#f0f3f8] dark:bg-[#1b1c28] text-pink-600 dark:text-pink-400"
                                    }`}
                                >
                                    {displayItems.length}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleTabChange("consumption")}
                                className={`px-4 py-2 rounded-xl text-xs sm:text-sm transition-all duration-200 flex items-center gap-2 cursor-pointer active:scale-[0.98] shrink-0 select-none ${
                                    activeTab === "consumption"
                                        ? "bg-pink-500 text-white font-bold shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                }`}
                            >
                                <i className="fas fa-dolly text-xs" />
                                <span>Usage History</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => handleTabChange("movement")}
                                className={`px-4 py-2 rounded-xl text-xs sm:text-sm transition-all duration-200 flex items-center gap-2 cursor-pointer active:scale-[0.98] shrink-0 select-none ${
                                    activeTab === "movement"
                                        ? "bg-pink-500 text-white font-bold shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                        : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                }`}
                            >
                                <i className="fas fa-arrows-up-down text-xs" />
                                <span>Stock Movement</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono leading-none ${
                                        activeTab === "movement"
                                            ? "bg-white text-pink-600"
                                            : "bg-[#f0f3f8] dark:bg-[#1b1c28] text-pink-600 dark:text-pink-400"
                                    }`}
                                >
                                    {(forecastData?.item_movement_analytics?.active_moving_items_count ?? 0) +
                                        (forecastData?.item_movement_analytics?.zero_issuance_items_count ?? 0)}
                                </span>
                            </button>
                        </div>
                    </div>

                    {/* TAB 1: Overview Chart */}
                    {activeTab === "dashboard" && (
                        <div className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4`}>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                        <i className="fas fa-chart-line" />
                                    </div>
                                    <div>
                                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                            Demand Overview
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            Past recorded usage compared with expected future demand
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    <select
                                        value={selectedChartItem}
                                        onChange={(e) => setSelectedChartItem(e.target.value)}
                                        className={`text-xs font-semibold px-3 py-2 cursor-pointer max-w-[240px] ${NEU_INPUT}`}
                                    >
                                        <option value="all">All Items (Total Demand)</option>
                                        {forecastData?.items?.map((item) => (
                                            <option key={item.id} value={String(item.id)}>
                                                {item.item_name} ({item.item_code})
                                            </option>
                                        ))}
                                    </select>

                                    <button
                                        type="button"
                                        onClick={() => setChartModalDomain("dashboard")}
                                        className={`${NEU_BTN} px-3 py-2 text-xs font-semibold`}
                                    >
                                        <i className="fas fa-expand text-[11px]" />
                                        <span>Inspect</span>
                                    </button>
                                </div>
                            </div>

                            {/* Recessed Chart Well */}
                            <div
                                onClick={() => setChartModalDomain("dashboard")}
                                className={`${NEU_WELL} p-4 sm:p-5 rounded-2xl cursor-pointer`}
                            >
                                {loading ? (
                                    <div className="h-72 sm:h-80 w-full flex flex-col items-center justify-center gap-3">
                                        <div className={`w-10 h-10 ${NEU_SUBCARD} text-pink-500 flex items-center justify-center animate-spin`}>
                                            <i className="fas fa-circle-notch text-base" />
                                        </div>
                                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                            Loading demand overview chart...
                                        </span>
                                    </div>
                                ) : (
                                    <div className="h-72 sm:h-80 w-full relative">
                                        <canvas ref={demandChartRef} className="w-full h-full block" />
                                    </div>
                                )}
                            </div>

                            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                <i className="fas fa-circle-info text-pink-500 text-[10px]" />
                                <span>Click chart to inspect full data &amp; model breakdown.</span>
                            </p>
                        </div>
                    )}

                    {/* TAB 2: Item Predictions */}
                    {activeTab === "table" && (
                        <div className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4`}>
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                        <i className="fas fa-table-list" />
                                    </div>
                                    <div>
                                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                            Item Predictions
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                            Projected Stock = In Stock + Incoming − Expected Demand
                                        </p>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2.5">
                                    <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                                        {[
                                            { key: "all", label: "All" },
                                            { key: "critical", label: "Critical" },
                                            { key: "low_stock", label: "Low Stock" },
                                            { key: "normal", label: "Normal" },
                                        ].map((opt) => (
                                            <button
                                                key={opt.key}
                                                type="button"
                                                onClick={() => setRiskFilter(opt.key)}
                                                className={`px-2.5 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                                    riskFilter === opt.key
                                                        ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                                        : "text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white"
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>

                                    <span className={`${NEU_WELL} px-3 py-1.5 rounded-full text-xs font-bold text-slate-600 dark:text-slate-300 font-mono`}>
                                        {displayItems.length} items
                                    </span>
                                </div>
                            </div>

                            <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                                <table className="table-pro w-full min-w-[960px] text-left text-xs border-collapse">
                                    <thead className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-200/70 dark:border-white/[0.06]">
                                        <tr>
                                            <th className="px-4 py-3.5 font-bold min-w-[220px]">Item</th>
                                            <th className="px-4 py-3.5 text-right font-bold whitespace-nowrap">In Stock</th>
                                            <th className="px-4 py-3.5 text-right font-bold whitespace-nowrap">Demand</th>
                                            <th className="px-4 py-3.5 text-right font-bold whitespace-nowrap">Incoming</th>
                                            <th className="px-4 py-3.5 text-right font-bold whitespace-nowrap">Projected</th>
                                            <th className="px-4 py-3.5 text-right font-bold whitespace-nowrap">Min Stock</th>
                                            <th className="px-4 py-3.5 text-center font-bold whitespace-nowrap">Status</th>
                                            <th className="px-4 py-3.5 font-bold min-w-[220px]">Suggested Action</th>
                                            <th className="px-4 py-3.5 text-center font-bold whitespace-nowrap">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.05]">
                                        {displayItems.length === 0 ? (
                                            <tr>
                                                <td colSpan={9} className="p-10 text-center text-slate-400 block w-full md:table-cell">
                                                    No inventory items match the current filter criteria.
                                                </td>
                                            </tr>
                                        ) : (
                                            displayItems.map((item) => {
                                                const riskTone: BadgeTone =
                                                    item.risk_level === "Critical"
                                                        ? "rose"
                                                        : item.risk_level === "Low Stock Risk"
                                                        ? "amber"
                                                        : "emerald";

                                                return (
                                                    <tr
                                                        key={item.id}
                                                        className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                                    >
                                                        <td className="px-4 py-3.5" data-label="Item">
                                                            <div className="font-bold text-slate-900 dark:text-white">
                                                                {item.item_name}
                                                            </div>
                                                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                                                <span className="font-mono font-semibold">{item.item_code}</span>
                                                                <span>·</span>
                                                                <span>{item.category}</span>
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-3.5 text-right font-semibold whitespace-nowrap" data-label="In Stock">
                                                            {item.available_stock}{" "}
                                                            <span className="text-[10px] text-slate-400 font-normal">{item.unit}</span>
                                                        </td>
                                                        <td className="px-4 py-3.5 text-right font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap" data-label="Demand">
                                                            {item.is_prediction_valid === false || summary?.has_three_years_history === false ? (
                                                                <div>
                                                                    <span className="text-slate-500 dark:text-slate-400">0</span>{" "}
                                                                    <span className="text-[10px] text-slate-400 font-normal">{item.unit}</span>
                                                                    <span className="block text-[9px] font-bold text-amber-600 dark:text-amber-400">
                                                                        Needs 3+ Yrs
                                                                    </span>
                                                                </div>
                                                            ) : (
                                                                <>
                                                                    {item.forecast_demand}{" "}
                                                                    <span className="text-[10px] text-slate-400 font-normal">{item.unit}</span>
                                                                </>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-3.5 text-right font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap" data-label="Incoming">
                                                            +{item.expected_incoming}
                                                        </td>
                                                        <td
                                                            className={`px-4 py-3.5 text-right font-black whitespace-nowrap ${
                                                                item.risk_level === "Critical"
                                                                    ? "text-rose-600 dark:text-rose-400"
                                                                    : item.risk_level === "Low Stock Risk"
                                                                    ? "text-amber-600 dark:text-amber-400"
                                                                    : "text-emerald-600 dark:text-emerald-400"
                                                            }`}
                                                            data-label="Projected"
                                                        >
                                                            {item.projected_stock}{" "}
                                                            <span className="text-[10px] text-slate-400 font-normal">{item.unit}</span>
                                                        </td>
                                                        <td className="px-4 py-3.5 text-right text-slate-500 font-medium whitespace-nowrap" data-label="Min Stock">
                                                            {item.minimum_stock}
                                                        </td>
                                                        <td className="px-4 py-3.5 text-center whitespace-nowrap" data-label="Status">
                                                            <StatusBadge tone={riskTone} dot>
                                                                {item.risk_level}
                                                            </StatusBadge>
                                                        </td>
                                                        <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed" data-label="Suggested Action">
                                                            {item.recommended_action}
                                                        </td>
                                                        <td className="px-4 py-3.5 text-center whitespace-nowrap" data-label="Actions">
                                                            <div className="flex items-center justify-center gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setDetailModalItem(item)}
                                                                    className={`${NEU_BTN_PRIMARY} px-3 py-1.5 text-xs font-bold`}
                                                                    title="View Forecast Details"
                                                                >
                                                                    <i className="fas fa-chart-line text-[11px]" />
                                                                    <span>Forecast</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setHistoryModalItem(item)}
                                                                    className={`${NEU_BTN} px-3 py-1.5 text-xs font-bold`}
                                                                    title="View Stock History"
                                                                >
                                                                    <i className="fas fa-clock-rotate-left text-[11px]" />
                                                                    <span>History</span>
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: Usage History */}
                    {activeTab === "consumption" && (
                        <div className="space-y-5">
                            {/* Periodic Issuance Trend */}
                            <div className={`${NEU_SURFACE} p-5 sm:p-6 space-y-4`}>
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                            <i className="fas fa-chart-column" />
                                        </div>
                                        <div>
                                            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                                Warehouse Usage
                                            </h3>
                                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                                Total items issued out of warehouse storage
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2.5 self-start sm:self-auto">
                                        <div className={`inline-flex items-center gap-1 ${NEU_WELL} p-1 rounded-xl`}>
                                            {(["daily", "weekly", "monthly"] as const).map((view) => (
                                                <button
                                                    key={view}
                                                    type="button"
                                                    onClick={() => setConsumptionView(view)}
                                                    className={`px-3 py-1 rounded-lg text-xs capitalize transition-all cursor-pointer ${
                                                        consumptionView === view
                                                            ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                                            : "text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white"
                                                    }`}
                                                >
                                                    {view}
                                                </button>
                                            ))}
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setChartModalDomain("consumption")}
                                            className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                                        >
                                            <i className="fas fa-expand text-[11px]" />
                                            <span>Inspect</span>
                                        </button>
                                    </div>
                                </div>

                                {/* Recessed Chart Well */}
                                <div
                                    onClick={() => setChartModalDomain("consumption")}
                                    className={`${NEU_WELL} p-4 sm:p-5 rounded-2xl cursor-pointer`}
                                >
                                    {loading ? (
                                        <div className="h-64 sm:h-72 w-full flex flex-col items-center justify-center gap-3">
                                            <div className={`w-10 h-10 ${NEU_SUBCARD} text-indigo-500 flex items-center justify-center animate-spin`}>
                                                <i className="fas fa-circle-notch text-base" />
                                            </div>
                                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                                Loading warehouse usage history...
                                            </span>
                                        </div>
                                    ) : (
                                        <div className="h-64 sm:h-72 w-full relative">
                                            <canvas ref={consumptionChartRef} className="w-full h-full block" />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Top Consumed & Department Breakdown */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                {/* Top Consumed Items */}
                                <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2.5">
                                        <span className={`w-7 h-7 ${NEU_ICON_WELL} text-amber-500 text-xs`}>
                                            <i className="fas fa-ranking-star" />
                                        </span>
                                        <span>Top Consumed Items</span>
                                    </h4>
                                    <div className="space-y-2.5">
                                        {forecastData?.consumption_analysis?.top_consumed_items?.length ? (
                                            forecastData.consumption_analysis.top_consumed_items.map((item, idx) => {
                                                const widthPct = Math.max(
                                                    6,
                                                    Math.round(((Number(item.total_quantity) || 0) / topConsumedMax) * 100)
                                                );
                                                return (
                                                    <div
                                                        key={idx}
                                                        className={`${NEU_WELL} p-3 rounded-2xl space-y-2 text-xs`}
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <div className="min-w-0">
                                                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                                                    <span className="text-pink-600 dark:text-pink-400 font-mono mr-1.5">
                                                                        #{idx + 1}
                                                                    </span>
                                                                    {item.item_name}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                                                    {item.item_code} · {item.events} events
                                                                </div>
                                                            </div>
                                                            <span className="font-bold font-mono text-slate-800 dark:text-slate-200 shrink-0">
                                                                {item.total_quantity} {item.unit}
                                                            </span>
                                                        </div>
                                                        <div className="h-1.5 w-full rounded-full bg-slate-300/60 dark:bg-white/[0.06] overflow-hidden">
                                                            <div
                                                                className="h-full rounded-full bg-pink-500/80"
                                                                style={{ width: `${widthPct}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        ) : (
                                            <p className="text-xs text-slate-400 py-6 text-center">
                                                No issuance records logged in this period.
                                            </p>
                                        )}
                                    </div>
                                </div>

                                {/* Department Breakdown */}
                                <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2.5">
                                        <span className={`w-7 h-7 ${NEU_ICON_WELL} text-blue-500 text-xs`}>
                                            <i className="fas fa-building" />
                                        </span>
                                        <span>Usage by Department</span>
                                    </h4>
                                    <div className="space-y-2.5">
                                        {forecastData?.consumption_analysis?.department_breakdown?.length ? (
                                            forecastData.consumption_analysis.department_breakdown.map((dept, idx) => {
                                                const widthPct = Math.max(
                                                    6,
                                                    Math.round(((Number(dept.total_quantity) || 0) / departmentMax) * 100)
                                                );
                                                return (
                                                    <div
                                                        key={idx}
                                                        className={`${NEU_WELL} p-3 rounded-2xl space-y-2 text-xs`}
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <div className="min-w-0">
                                                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                                                    <span className="text-blue-600 dark:text-blue-400 font-mono mr-1.5">
                                                                        #{idx + 1}
                                                                    </span>
                                                                    {dept.department}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                                    {dept.count} requisitions
                                                                </div>
                                                            </div>
                                                            <span className="font-bold font-mono text-blue-600 dark:text-blue-400 shrink-0">
                                                                {dept.total_quantity} units
                                                            </span>
                                                        </div>
                                                        <div className="h-1.5 w-full rounded-full bg-slate-300/60 dark:bg-white/[0.06] overflow-hidden">
                                                            <div
                                                                className="h-full rounded-full bg-blue-500/80"
                                                                style={{ width: `${widthPct}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        ) : (
                                            <p className="text-xs text-slate-400 py-6 text-center">
                                                No department issuance recorded.
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 4: Stock Movement */}
                    {activeTab === "movement" && (
                        <ItemMovementSection
                            movementData={forecastData?.item_movement_analytics}
                            periodDays={periodDays}
                            onPeriodChange={(days) => {
                                setCustomDateRange(null);
                                setPeriodDays(days);
                            }}
                            onCustomRangeApply={(from, to) => {
                                setCustomDateRange({ from, to });
                            }}
                            currentStartDate={customDateRange?.from || forecastData?.item_movement_analytics?.start_date}
                            currentEndDate={customDateRange?.to || forecastData?.item_movement_analytics?.end_date}
                            isLoading={loading || isRefreshing}
                            onOpenChartModal={(domain) => setChartModalDomain(domain as ForecastChartDomain)}
                        />
                    )}
                </div>

                {/* Modals */}
                <ForecastExportModal
                    isOpen={isExportModalOpen}
                    onClose={() => setIsExportModalOpen(false)}
                    forecastData={forecastData}
                    chartCanvases={{
                        demandChart: demandChartRef.current,
                        consumptionChart: consumptionChartRef.current
                    }}
                />

                <ItemForecastModal
                    isOpen={!!detailModalItem}
                    onClose={() => setDetailModalItem(null)}
                    item={detailModalItem}
                    horizonDays={horizonDays}
                    historicalPeriodDays={periodDays}
                />

                <ItemHistoryModal
                    isOpen={!!historyModalItem}
                    onClose={() => setHistoryModalItem(null)}
                    item={historyModalItem}
                    historicalPeriodDays={periodDays}
                />

                <ForecastChartDetailsModal
                    isOpen={Boolean(chartModalDomain)}
                    onClose={() => setChartModalDomain(null)}
                    initialDomain={chartModalDomain || "dashboard"}
                    forecastData={forecastData}
                    periodDays={periodDays}
                    horizonDays={horizonDays}
                    onRefreshData={() => fetchForecast(true)}
                />
            </div>
        </SessionGuard>
    );
}

export default function ForecastPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#14151c] p-4 sm:p-6 lg:p-8">
                    <div className="max-w-[1440px] mx-auto grid grid-cols-2 lg:grid-cols-4 gap-4">
                        {[0, 1, 2, 3].map((idx) => (
                            <div key={idx} className={`${NEU_SUBCARD} p-4 h-[116px] animate-pulse`} />
                        ))}
                    </div>
                </div>
            }
        >
            <ForecastContent />
        </Suspense>
    );
}
