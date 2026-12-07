// app/(supplyChain)/(pages)/forecast/components/ItemForecastModal.tsx
"use client";

import { useEffect, useRef } from "react";
import Chart from "chart.js/auto";
import Portal from "../../../components/client/Portal";
import { StatusBadge, type BadgeTone } from "../../../components/ui/StatusBadge";
import Link from "next/link";
import {
    NEU_MODAL_SHELL,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../lib/forecastNeuStyles";

interface ItemForecastModalProps {
    isOpen: boolean;
    onClose: () => void;
    item: any | null;
    horizonDays: number;
    historicalPeriodDays: number;
}

export default function ItemForecastModal({
    isOpen,
    onClose,
    item,
    horizonDays,
    historicalPeriodDays
}: ItemForecastModalProps) {
    const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const chartInstanceRef = useRef<Chart | null>(null);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen || !item) return;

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
            const mutedColor = isDark ? "#94a3b8" : "#64748b";
            const gridColor = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(166, 175, 195, 0.2)";

            const predictionDates = item.prediction_dates || [];
            const dailyPredictions = item.daily_predictions || [];
            const lowerBounds = item.lower_bounds || [];
            const upperBounds = item.upper_bounds || [];

            const labels = predictionDates.map((d: string) => {
                const parts = d.split("-");
                return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : d;
            });

            chartInstanceRef.current = new Chart(ctx, {
                type: "line",
                data: {
                    labels,
                    datasets: [
                        {
                            label: "Upper Interval",
                            data: upperBounds,
                            borderColor: "transparent",
                            backgroundColor: "rgba(236, 72, 153, 0.12)",
                            pointRadius: 0,
                            fill: "+1",
                            tension: 0.3
                        },
                        {
                            label: "Lower Interval",
                            data: lowerBounds,
                            borderColor: "transparent",
                            backgroundColor: "transparent",
                            pointRadius: 0,
                            fill: false,
                            tension: 0.3
                        },
                        {
                            label: "Projected Demand",
                            data: dailyPredictions,
                            borderColor: "#ec4899",
                            backgroundColor: "rgba(236, 72, 153, 0.2)",
                            borderWidth: 2.5,
                            pointRadius: 3,
                            pointHoverRadius: 5,
                            pointBackgroundColor: "#ec4899",
                            tension: 0.3,
                            fill: false
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            display: false
                        },
                        tooltip: {
                            callbacks: {
                                label: (ctx) => {
                                    const val = ctx.parsed.y ?? 0;
                                    return `Predicted Demand: ${val} ${item.unit || "units"}`;
                                }
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: { display: false },
                            ticks: { font: { size: 10 }, color: mutedColor }
                        },
                        y: {
                            beginAtZero: true,
                            grid: { color: gridColor },
                            ticks: {
                                font: { size: 10 },
                                color: mutedColor,
                                stepSize: 1
                            }
                        }
                    }
                }
            });
        }, 50);

        return () => {
            clearTimeout(timer);
            if (chartInstanceRef.current) {
                chartInstanceRef.current.destroy();
                chartInstanceRef.current = null;
            }
            if (chartCanvasRef.current) {
                const existing = Chart.getChart(chartCanvasRef.current);
                if (existing) existing.destroy();
            }
        };
    }, [isOpen, item]);

    if (!isOpen || !item) return null;

    const riskTone: BadgeTone =
        item.risk_level === "Critical"
            ? "rose"
            : item.risk_level === "Low Stock Risk"
            ? "amber"
            : "emerald";

    return (
        <Portal>
            <div
                className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
                onClick={(e) => {
                    if (e.target === e.currentTarget) onClose();
                }}
            >
                <div
                    className={`${NEU_MODAL_SHELL} max-w-2xl w-full flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150`}
                    data-lenis-prevent
                >
                    {/* Header */}
                    <div className="p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-10 h-10 ${NEU_ICON_WELL} text-pink-500 text-base`}>
                                <i className="fas fa-chart-line" />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                                        {item.item_name}
                                    </h2>
                                    <span className={`${NEU_WELL} text-[11px] font-mono px-2 py-0.5 rounded-lg text-slate-700 dark:text-slate-300 font-bold`}>
                                        {item.item_code}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {item.category} · {horizonDays}-Day Horizon
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <StatusBadge tone={riskTone} dot>
                                {item.risk_level}
                            </StatusBadge>
                            <button
                                type="button"
                                onClick={onClose}
                                className={`${NEU_BTN} w-9 h-9`}
                                aria-label="Close modal"
                                title="Close"
                            >
                                <i className="fas fa-times text-xs" />
                            </button>
                        </div>
                    </div>

                    {/* Scrollable Body */}
                    <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
                        {/* Summary Metrics Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className={`${NEU_SUBCARD} p-3.5`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Available
                                </span>
                                <div className="text-lg font-bold font-mono text-slate-900 dark:text-white mt-1">
                                    {item.available_stock}{" "}
                                    <span className="text-xs font-sans font-normal text-slate-500">{item.unit}</span>
                                </div>
                                <span className="text-[10px] text-slate-400 mt-0.5 block">
                                    Gross: {item.current_stock}
                                </span>
                            </div>

                            <div className={`${NEU_SUBCARD} p-3.5`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Forecast Demand
                                </span>
                                <div className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
                                    {item.forecast_demand}{" "}
                                    <span className="text-xs font-sans font-normal text-slate-500">{item.unit}</span>
                                </div>
                                <span className="text-[10px] text-slate-400 mt-0.5 block">
                                    {item.is_prediction_valid === false ? "Needs 3+ yrs data" : `Next ${horizonDays} days`}
                                </span>
                            </div>

                            <div className={`${NEU_SUBCARD} p-3.5`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Incoming
                                </span>
                                <div className="text-lg font-bold font-mono text-sky-600 dark:text-sky-400 mt-1">
                                    +{item.expected_incoming}{" "}
                                    <span className="text-xs font-sans font-normal text-slate-500">{item.unit}</span>
                                </div>
                                <span className="text-[10px] text-slate-400 mt-0.5 block">
                                    {item.incoming_pos_details?.length || 0} active orders
                                </span>
                            </div>

                            <div className={`${NEU_SUBCARD} p-3.5`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Projected Stock
                                </span>
                                <div
                                    className={`text-lg font-bold font-mono mt-1 ${
                                        item.risk_level === "Critical"
                                            ? "text-rose-600 dark:text-rose-400"
                                            : item.risk_level === "Low Stock Risk"
                                            ? "text-amber-600 dark:text-amber-400"
                                            : "text-emerald-600 dark:text-emerald-400"
                                    }`}
                                >
                                    {item.projected_stock}{" "}
                                    <span className="text-xs font-sans font-normal text-slate-500">{item.unit}</span>
                                </div>
                                <span className="text-[10px] text-slate-400 mt-0.5 block">
                                    Min buffer: {item.minimum_stock}
                                </span>
                            </div>
                        </div>

                        {/* Chart Well */}
                        <div className={`${NEU_WELL} p-4 rounded-2xl space-y-3`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                        Daily Demand Projection
                                    </h4>
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/15 text-pink-600 dark:text-pink-400 font-bold">
                                        {item.model_used}
                                    </span>
                                </div>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                    Confidence:{" "}
                                    <b className={item.confidence === "0%" ? "text-rose-500 font-bold" : "text-slate-800 dark:text-slate-200"}>
                                        {item.confidence}
                                    </b>
                                </span>
                            </div>

                            {item.is_prediction_valid === false && (
                                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
                                    <i className="fas fa-triangle-exclamation text-amber-500 shrink-0" />
                                    <span>More usage history is needed for prediction (requires 3+ years).</span>
                                </div>
                            )}

                            <div className="h-48 w-full relative">
                                <canvas ref={chartCanvasRef} />
                            </div>
                        </div>

                        {/* Recommendation Card */}
                        <div className={`${NEU_SUBCARD} p-4 flex items-start gap-3`}>
                            <div
                                className={`w-9 h-9 ${NEU_ICON_WELL} text-sm ${
                                    item.risk_level === "Critical"
                                        ? "text-rose-500"
                                        : item.risk_level === "Low Stock Risk"
                                        ? "text-amber-500"
                                        : "text-emerald-500"
                                }`}
                            >
                                <i
                                    className={`fas ${
                                        item.risk_level === "Critical"
                                            ? "fa-triangle-exclamation"
                                            : item.risk_level === "Low Stock Risk"
                                            ? "fa-circle-exclamation"
                                            : "fa-circle-check"
                                    }`}
                                />
                            </div>
                            <div>
                                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                    Suggested Action
                                </h4>
                                <p className="text-xs mt-1 leading-relaxed font-medium text-slate-700 dark:text-slate-200">
                                    {item.recommended_action}
                                </p>
                            </div>
                        </div>

                        {/* Model Backtesting & Holdout Accuracy */}
                        {item.evaluation?.has_evaluation && (
                            <div className={`${NEU_WELL} p-4 rounded-2xl space-y-2.5`}>
                                <div className="flex items-center justify-between">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                        Backtesting Accuracy
                                    </h4>
                                    <span className="text-[10px] font-mono text-slate-400">
                                        {item.evaluation.model_tested || "Automated Selection"}
                                    </span>
                                </div>
                                <div className="grid grid-cols-3 gap-2.5 text-center">
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <div className="text-sm font-bold font-mono text-slate-900 dark:text-white">
                                            {item.evaluation.accuracy_percentage}%
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-medium">Holdout Accuracy</div>
                                    </div>
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <div className="text-sm font-bold font-mono text-slate-900 dark:text-white">
                                            {item.evaluation.mae}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-medium">MAE</div>
                                    </div>
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <div className="text-sm font-bold font-mono text-slate-900 dark:text-white">
                                            {item.evaluation.wape}%
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-medium">WAPE Error</div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Forecast Training Details */}
                        {item.ml_metadata && (
                            <div className={`${NEU_WELL} p-4 rounded-2xl space-y-3`}>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className={`w-6 h-6 ${NEU_SUBCARD} text-pink-500 flex items-center justify-center text-[10px]`}>
                                            <i className="fas fa-brain" />
                                        </span>
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                            Model Parameters
                                        </h4>
                                    </div>
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/15 text-pink-600 dark:text-pink-400 font-bold">
                                        Pattern Learning
                                    </span>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <span className="text-[10px] text-slate-500 block font-medium">Epochs</span>
                                        <span className="font-bold font-mono text-slate-900 dark:text-white">{item.ml_metadata.epochs}</span>
                                    </div>
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <span className="text-[10px] text-slate-500 block font-medium">Loss (MSE)</span>
                                        <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400">{item.ml_metadata.finalLoss}</span>
                                    </div>
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <span className="text-[10px] text-slate-500 block font-medium">R² Score</span>
                                        <span className="font-bold font-mono text-blue-600 dark:text-blue-400">{item.ml_metadata.r2Score}</span>
                                    </div>
                                    <div className={`${NEU_SUBCARD} p-2.5`}>
                                        <span className="text-[10px] text-slate-500 block font-medium">Learning Rate</span>
                                        <span className="font-bold font-mono text-pink-600 dark:text-pink-400">{item.ml_metadata.learningRate}</span>
                                    </div>
                                </div>

                                {item.ml_metadata.featureImportances?.length > 0 && (
                                    <div className="pt-2 border-t border-slate-200/60 dark:border-white/[0.06]">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                                            Feature Importance Weights
                                        </span>
                                        <div className="space-y-1.5">
                                            {item.ml_metadata.featureImportances.map((feat: any, idx: number) => (
                                                <div key={idx} className="flex items-center justify-between text-[11px]">
                                                    <span className="text-slate-600 dark:text-slate-300 font-medium">{feat.featureName}</span>
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-20 h-1.5 rounded-full bg-slate-300/60 dark:bg-white/[0.08] overflow-hidden">
                                                            <div
                                                                className="h-full bg-pink-500/80 rounded-full"
                                                                style={{ width: `${feat.importancePercentage}%` }}
                                                            />
                                                        </div>
                                                        <span className="font-mono text-[10px] text-slate-500 w-8 text-right font-semibold">
                                                            {feat.importancePercentage}%
                                                        </span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-5 py-4 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            Supplier: <b className="text-slate-700 dark:text-slate-200">{item.supplier || "Internal / Standard"}</b>
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                            <button
                                type="button"
                                onClick={onClose}
                                className={`${NEU_BTN} px-4 py-2 text-xs font-bold`}
                            >
                                Close
                            </button>
                            <Link
                                href={`/procurement?search=${encodeURIComponent(item.item_code)}`}
                                className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                            >
                                <i className="fas fa-shopping-cart text-[11px]" />
                                <span>Review in Procurement</span>
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
