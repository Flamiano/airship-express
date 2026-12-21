"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import Chart from "chart.js/auto";
import { ExecutiveDataPayload } from "../../hooks/useExecutiveData";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../../lib/executiveNeuStyles";

interface ForecastTabProps {
    data: ExecutiveDataPayload;
    onOpenModal: (reportType: string, extraData?: any) => void;
    realtimeVersion?: number;
}

const CHART_COLORS = {
    primary: '#EC4899',
    secondary: '#6366F1',
    success: '#10B981',
    warning: '#F59E0B',
    danger: '#EF4444',
    purple: '#8B5CF6',
    cyan: '#06B6D4',
};

export default function ForecastTab({ data, onOpenModal, realtimeVersion }: ForecastTabProps) {
    const forecastCanvasRef = useRef<HTMLCanvasElement>(null);
    const forecastInstance = useRef<Chart | null>(null);
    const [forecastApiData, setForecastApiData] = useState<any>(null);
    const [loadingForecast, setLoadingForecast] = useState<boolean>(true);
    const hasLoadedForecastRef = useRef<boolean>(false);

    // Fetch Rust/WASM forecast prediction from server API route
    useEffect(() => {
        let isMounted = true;
        const controller = new AbortController();
        async function loadWasmForecast() {
            try {
                if (!hasLoadedForecastRef.current) {
                    setLoadingForecast(true);
                }
                const res = await fetch('/forecast/api', { signal: controller.signal });
                if (res.ok) {
                    const json = await res.json();
                    if (isMounted && json.success) {
                        setForecastApiData(json);
                        hasLoadedForecastRef.current = true;
                    }
                }
            } catch (err: unknown) {
                if ((err as { name?: string })?.name !== 'AbortError') {
                    console.error("Failed to load forecast data:", err);
                }
            } finally {
                if (isMounted) setLoadingForecast(false);
            }
        }
        loadWasmForecast();
        return () => {
            isMounted = false;
            controller.abort();
        };
    }, [realtimeVersion]);

    const renderForecastChart = useCallback(() => {
        const isDark = document.documentElement.classList.contains('dark');
        const textColor = isDark ? '#f8fafc' : '#0f172a';
        const mutedColor = isDark ? '#94a3b8' : '#334155';
        const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

        if (forecastCanvasRef.current) {
            if (forecastInstance.current) forecastInstance.current.destroy();
            const ctx = forecastCanvasRef.current.getContext('2d');
            if (ctx) {
                let labels: string[] = [];
                let actualSeries: (number | null)[] = [];
                let forecastSeries: (number | null)[] = [];

                if (forecastApiData?.parcel_7_day) {
                    const p7 = forecastApiData.parcel_7_day;
                    const histLabels = p7.historical?.display_dates || data.dailyTrend.map(t => t.dayLabel);
                    const histCounts = p7.historical?.display_counts || data.dailyTrend.map(t => t.receivedCount);
                    const fcDates = p7.dates || [];
                    const fcValues = p7.predictions || [];

                    labels = [...histLabels, ...fcDates.map((d: string) => `Fcst ${d.slice(5)}`)];
                    actualSeries = [...histCounts, ...fcValues.map(() => null)];
                    
                    const connectVal = histCounts.length > 0 ? histCounts[histCounts.length - 1] : null;
                    forecastSeries = [...histCounts.map(() => null), ...fcValues];
                    if (actualSeries.length > histCounts.length && connectVal !== null) {
                        forecastSeries[histCounts.length - 1] = connectVal;
                    }
                } else {
                    labels = data.dailyTrend.map(t => t.dayLabel);
                    actualSeries = data.dailyTrend.map(t => t.receivedCount);
                    forecastSeries = data.dailyTrend.map(t => t.receivedCount);
                }

                forecastInstance.current = new Chart(ctx, {
                    type: 'line',
                    data: {
                        labels,
                        datasets: [
                            {
                                label: 'Actual Warehouse Inbound Data',
                                data: actualSeries,
                                borderColor: CHART_COLORS.primary,
                                backgroundColor: `${CHART_COLORS.primary}20`,
                                fill: true,
                                tension: 0.3,
                            },
                            {
                                label: '7-Day Inbound WASM Prediction',
                                data: forecastSeries,
                                borderColor: CHART_COLORS.secondary,
                                borderDash: [6, 6],
                                backgroundColor: 'transparent',
                                tension: 0.3,
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: {
                                labels: {
                                    color: textColor,
                                    font: { size: 11, weight: 'bold' }
                                }
                            },
                            tooltip: {
                                backgroundColor: isDark ? '#1e293b' : '#0f172a',
                                titleColor: '#ffffff',
                                bodyColor: '#ffffff',
                                cornerRadius: 8,
                            }
                        },
                        scales: {
                            x: {
                                grid: { display: false },
                                ticks: { color: mutedColor, font: { weight: 'bold', size: 10 } }
                            },
                            y: {
                                beginAtZero: true,
                                grid: { color: gridColor },
                                ticks: { color: mutedColor, font: { weight: 'bold', size: 10 }, stepSize: 1 }
                            }
                        }
                    }
                });
            }
        }
    }, [data, forecastApiData]);

    useEffect(() => {
        renderForecastChart();

        // Listen for dark/light mode toggle only
        let lastIsDark = document.documentElement.classList.contains('dark');
        const observer = new MutationObserver(() => {
            const currentIsDark = document.documentElement.classList.contains('dark');
            if (currentIsDark !== lastIsDark) {
                lastIsDark = currentIsDark;
                renderForecastChart();
            }
        });

        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        });

        return () => {
            observer.disconnect();
            if (forecastInstance.current) forecastInstance.current.destroy();
        };
    }, [renderForecastChart]);

    const p7 = forecastApiData?.parcel_7_day;
    const nextWeekTotal = p7?.total_next_week ?? 0;
    const confidenceLevel = p7?.confidence ?? "N/A";
    const modelUsed = p7?.model_used ?? "Time Series Statistical Model";
    const prevEval = p7?.previous_week_evaluation;

    return (
        <div className="space-y-6">
            <div
                onClick={() => onOpenModal('forecast', forecastApiData)}
                className={`${NEU_SURFACE} p-5 cursor-pointer group hover:border-pink-300/60 dark:hover:border-pink-800/50 transition-all`}
            >
                <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <div className={`${NEU_ICON_WELL} w-8 h-8 text-pink-500 shrink-0`}>
                            <i className="fas fa-chart-line text-xs"></i>
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
                                Warehouse Inbound Demand: 7-Day WASM Prediction
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Holt-Winters additive forecasting over historical warehouse inbound volume
                            </p>
                        </div>
                        {prevEval?.has_evaluation && (
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                prevEval.met_percentage >= 90
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                            }`}>
                                <i className="fas fa-bullseye text-[9px]"></i>
                                <span>Prev Week: {prevEval.met_percentage}% Met</span>
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2.5">
                        {loadingForecast && (
                            <span className="text-xs text-slate-400 font-mono animate-pulse">Running WASM Engine...</span>
                        )}
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenModal('forecast', forecastApiData);
                            }}
                            className={`${NEU_BTN_PRIMARY} inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs`}
                            title="Inspect WASM Demand & Inventory Forecasting Intelligence"
                        >
                            <span>Inspect Forecast Models</span>
                            <i className="fas fa-chart-line text-[10px]" />
                        </button>
                    </div>
                </div>
                <div className={`${NEU_WELL} rounded-2xl p-3.5 h-72 relative`}>
                    <canvas ref={forecastCanvasRef} />
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={`${NEU_SUBCARD} p-4`}>
                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Projected Next 7 Days</p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                        {nextWeekTotal.toLocaleString()} <span className="text-xs font-normal text-slate-400">units</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Projected incoming warehouse stock units</p>
                </div>
                <div className={`${NEU_SUBCARD} p-4`}>
                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Prev Week Target Met</p>
                    <p className="text-xl font-bold text-pink-600 dark:text-pink-400 mt-1">
                        {prevEval?.has_evaluation ? `${prevEval.met_percentage}%` : 'N/A'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={prevEval?.summary || 'Attainment vs Forecast'}>
                        {prevEval?.has_evaluation ? `${prevEval.actual_volume} actual / ${prevEval.predicted_volume} pred` : 'No prior week data'}
                    </p>
                </div>
                <div className={`${NEU_SUBCARD} p-4`}>
                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Confidence Level</p>
                    <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                        {confidenceLevel}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Engine: @sipemu/anofox-forecast</p>
                </div>
                <div className={`${NEU_SUBCARD} p-4`}>
                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Forecasting Model</p>
                    <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400 mt-1 line-clamp-1">
                        {modelUsed}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Historical database series</p>
                </div>
            </div>
        </div>
    );
}
