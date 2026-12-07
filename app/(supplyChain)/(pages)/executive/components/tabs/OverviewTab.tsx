"use client";

import { useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import Chart from "chart.js/auto";
import OperationsSummary from "../OperationsSummary";
import ProcurementCard from "../ProcurementCard";
import RecentTransactions from "../RecentTransactions";
import QuickActions from "../QuickActions";
import { ExecutiveDataPayload } from "../../hooks/useExecutiveData";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_BTN,
    NEU_ICON_WELL,
} from "../../lib/executiveNeuStyles";

interface OverviewTabProps {
    data: ExecutiveDataPayload;
    onOpenModal: (reportType: string) => void;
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

export default function OverviewTab({ data, onOpenModal }: OverviewTabProps) {
    const supplierCanvasRef = useRef<HTMLCanvasElement>(null);
    const inventoryCanvasRef = useRef<HTMLCanvasElement>(null);
    const procurementCanvasRef = useRef<HTMLCanvasElement>(null);

    const supplierChartInstance = useRef<Chart | null>(null);
    const inventoryChartInstance = useRef<Chart | null>(null);
    const procurementChartInstance = useRef<Chart | null>(null);

    const hasSupplierData = Object.values(data.supplierCategoryBreakdown || {}).some(v => typeof v === 'number' && v > 0);
    const hasInventoryData = Object.values(data.inventoryCategoryBreakdown || {}).some(v => typeof v === 'number' && v > 0);
    const hasProcurementData = Object.values(data.procurementStatusBreakdown || {}).some(v => typeof v === 'number' && v > 0);

    const renderCharts = useCallback(() => {
        const isDark = document.documentElement.classList.contains('dark');
        const textColor = isDark ? '#f8fafc' : '#0f172a';
        const mutedColor = isDark ? '#94a3b8' : '#334155';
        const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
        const cardBgColor = isDark ? '#12131b' : '#ebf0f7';

        // 1. Supplier Category Breakdown
        if (supplierChartInstance.current) {
            supplierChartInstance.current.destroy();
            supplierChartInstance.current = null;
        }

        if (supplierCanvasRef.current && hasSupplierData) {
            const ctx = supplierCanvasRef.current.getContext('2d');
            if (ctx) {
                const categories = Object.keys(data.supplierCategoryBreakdown || {});
                const values = Object.values(data.supplierCategoryBreakdown || {});

                supplierChartInstance.current = new Chart(ctx, {
                    type: 'doughnut',
                    data: {
                        labels: categories,
                        datasets: [{
                            data: values,
                            backgroundColor: [CHART_COLORS.secondary, CHART_COLORS.purple, CHART_COLORS.primary, CHART_COLORS.cyan, CHART_COLORS.warning, CHART_COLORS.success],
                            borderWidth: 2,
                            borderColor: cardBgColor,
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '65%',
                        plugins: {
                            legend: {
                                position: 'bottom',
                                labels: {
                                    color: textColor,
                                    font: { size: 11, weight: 'bold' },
                                    padding: 10,
                                    usePointStyle: true,
                                    boxWidth: 8,
                                }
                            },
                            tooltip: {
                                backgroundColor: isDark ? '#1e293b' : '#0f172a',
                                titleColor: '#ffffff',
                                bodyColor: '#ffffff',
                                cornerRadius: 8,
                            }
                        }
                    }
                });
            }
        }

        // 2. Inventory SKU categories Breakdown
        if (inventoryChartInstance.current) {
            inventoryChartInstance.current.destroy();
            inventoryChartInstance.current = null;
        }

        if (inventoryCanvasRef.current && hasInventoryData) {
            const ctx = inventoryCanvasRef.current.getContext('2d');
            if (ctx) {
                const categories = Object.keys(data.inventoryCategoryBreakdown || {});
                const values = Object.values(data.inventoryCategoryBreakdown || {});

                inventoryChartInstance.current = new Chart(ctx, {
                    type: 'doughnut',
                    data: {
                        labels: categories,
                        datasets: [{
                            data: values,
                            backgroundColor: [CHART_COLORS.primary, CHART_COLORS.secondary, CHART_COLORS.success, CHART_COLORS.warning, CHART_COLORS.purple, CHART_COLORS.cyan],
                            borderWidth: 2,
                            borderColor: cardBgColor,
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '65%',
                        plugins: {
                            legend: {
                                position: 'bottom',
                                labels: {
                                    color: textColor,
                                    font: { size: 11, weight: 'bold' },
                                    padding: 10,
                                    usePointStyle: true,
                                    boxWidth: 8,
                                }
                            },
                            tooltip: {
                                backgroundColor: isDark ? '#1e293b' : '#0f172a',
                                titleColor: '#ffffff',
                                bodyColor: '#ffffff',
                                cornerRadius: 8,
                            }
                        }
                    }
                });
            }
        }

        // 3. Procurement requests status
        if (procurementChartInstance.current) {
            procurementChartInstance.current.destroy();
            procurementChartInstance.current = null;
        }

        if (procurementCanvasRef.current && hasProcurementData) {
            const ctx = procurementCanvasRef.current.getContext('2d');
            if (ctx) {
                const statuses = Object.keys(data.procurementStatusBreakdown || {});
                const values = Object.values(data.procurementStatusBreakdown || {});

                const statusColorMap: Record<string, string> = {
                    approved: CHART_COLORS.success,
                    completed: CHART_COLORS.success,
                    pending: CHART_COLORS.warning,
                    rejected: CHART_COLORS.danger,
                    cancelled: CHART_COLORS.danger,
                };
                const bgColors = statuses.length > 0
                    ? statuses.map(s => statusColorMap[s.toLowerCase()] || CHART_COLORS.secondary)
                    : [CHART_COLORS.warning, CHART_COLORS.success, CHART_COLORS.danger, CHART_COLORS.secondary];

                procurementChartInstance.current = new Chart(ctx, {
                    type: 'bar',
                    data: {
                        labels: statuses.length > 0 ? statuses : ['Pending', 'Approved', 'Rejected', 'Completed'],
                        datasets: [{
                            label: 'Requests',
                            data: values.length > 0 ? values : [0, 0, 0, 0],
                            backgroundColor: bgColors,
                            borderRadius: 6,
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { display: false },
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
                                grid: { color: gridColor },
                                ticks: { color: mutedColor, font: { weight: 'bold', size: 10 }, stepSize: 1 }
                            }
                        }
                    }
                });
            }
        }
    }, [data, hasSupplierData, hasInventoryData, hasProcurementData]);

    useEffect(() => {
        renderCharts();

        // Listen for dark/light mode toggle only
        let lastIsDark = document.documentElement.classList.contains('dark');
        const observer = new MutationObserver(() => {
            const currentIsDark = document.documentElement.classList.contains('dark');
            if (currentIsDark !== lastIsDark) {
                lastIsDark = currentIsDark;
                renderCharts();
            }
        });

        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        });

        return () => {
            observer.disconnect();
            if (supplierChartInstance.current) {
                supplierChartInstance.current.destroy();
                supplierChartInstance.current = null;
            }
            if (inventoryChartInstance.current) {
                inventoryChartInstance.current.destroy();
                inventoryChartInstance.current = null;
            }
            if (procurementChartInstance.current) {
                procurementChartInstance.current.destroy();
                procurementChartInstance.current = null;
            }
        };
    }, [renderCharts]);

    return (
        <div className="space-y-5">
            {/* Charts Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1. Supplier Network */}
                <div
                    onClick={() => onOpenModal('suppliers')}
                    className={`${NEU_SURFACE} p-5 space-y-3.5 hover:border-purple-400/40 dark:hover:border-purple-400/30 transition-all cursor-pointer`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-purple-500 text-xs`}>
                                <i className="fas fa-handshake" />
                            </div>
                            <h3 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                Supplier Network
                            </h3>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenModal('suppliers');
                            }}
                            className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-semibold`}
                        >
                            <span>Inspect</span>
                        </button>
                    </div>
                    <div className={`${NEU_WELL} p-3 rounded-2xl h-56 relative`}>
                        {hasSupplierData ? (
                            <canvas ref={supplierCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`w-10 h-10 ${NEU_SUBCARD} flex items-center justify-center text-purple-500 mb-2`}>
                                    <i className="fas fa-handshake text-sm" />
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Suppliers</span>
                                <span className="text-[11px] text-slate-400 mt-0.5">No approved vendor partners found</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* 2. Inventory SKUs */}
                <div
                    onClick={() => onOpenModal('inventory')}
                    className={`${NEU_SURFACE} p-5 space-y-3.5 hover:border-emerald-400/40 dark:hover:border-emerald-400/30 transition-all cursor-pointer`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-emerald-500 text-xs`}>
                                <i className="fas fa-boxes-stacked" />
                            </div>
                            <h3 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                Inventory SKUs
                            </h3>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenModal('inventory');
                            }}
                            className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-semibold`}
                        >
                            <span>Inspect</span>
                        </button>
                    </div>
                    <div className={`${NEU_WELL} p-3 rounded-2xl h-56 relative`}>
                        {hasInventoryData ? (
                            <canvas ref={inventoryCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`w-10 h-10 ${NEU_SUBCARD} flex items-center justify-center text-emerald-500 mb-2`}>
                                    <i className="fas fa-boxes-stacked text-sm" />
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Inventory SKUs</span>
                                <span className="text-[11px] text-slate-400 mt-0.5">No catalogued inventory SKUs found</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* 3. Procurement Requests */}
                <div
                    onClick={() => onOpenModal('procurement')}
                    className={`${NEU_SURFACE} p-5 space-y-3.5 hover:border-indigo-400/40 dark:hover:border-indigo-400/30 transition-all cursor-pointer`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-indigo-500 text-xs`}>
                                <i className="fas fa-shopping-bag" />
                            </div>
                            <h3 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                Procurement Requests
                            </h3>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenModal('procurement');
                            }}
                            className={`${NEU_BTN} px-2.5 py-1 text-[11px] font-semibold`}
                        >
                            <span>Inspect</span>
                        </button>
                    </div>
                    <div className={`${NEU_WELL} p-3 rounded-2xl h-56 relative`}>
                        {hasProcurementData ? (
                            <canvas ref={procurementCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`w-10 h-10 ${NEU_SUBCARD} flex items-center justify-center text-indigo-500 mb-2`}>
                                    <i className="fas fa-shopping-bag text-sm" />
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Requests</span>
                                <span className="text-[11px] text-slate-400 mt-0.5">No purchase requisitions found</span>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Executive Highlights: Issued POs, Defects & Replacements */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Link
                    href="?tab=issued-pos"
                    className={`${NEU_SUBCARD} p-5 hover:border-pink-400/40 dark:hover:border-pink-400/30 transition-all group block space-y-3`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                <i className="fas fa-file-invoice-dollar" />
                            </div>
                            <span className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                Issued Purchase Orders
                            </span>
                        </div>
                        <span className="text-xs font-bold text-pink-600 dark:text-pink-400 group-hover:translate-x-0.5 transition-transform shrink-0">
                            View →
                        </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                        <div>
                            <span className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                                {data.issuedPOsAnalytics?.issuedOrdersCount ?? 0}
                            </span>
                            <span className="text-xs text-slate-500 ml-1.5 font-medium">orders</span>
                        </div>
                        <div className="text-right">
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Approved Spend</span>
                            <span className="text-sm font-black font-mono text-emerald-600 dark:text-emerald-400">
                                ₱{(data.issuedPOsAnalytics?.totalApprovedValue ?? 0).toLocaleString()}
                            </span>
                        </div>
                    </div>
                    <div className={`${NEU_WELL} px-3 py-2 rounded-xl flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400`}>
                        <span>{data.issuedPOsAnalytics?.distinctItemsOrderedCount ?? 0} distinct items</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {data.issuedPOsAnalytics?.fullyReceivedCount ?? 0} fulfilled · {data.issuedPOsAnalytics?.awaitingDeliveryCount ?? 0} awaiting
                        </span>
                    </div>
                </Link>

                <Link
                    href="?tab=defects-replacements"
                    className={`${NEU_SUBCARD} p-5 hover:border-rose-400/40 dark:hover:border-rose-400/30 transition-all group block space-y-3`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-rose-500 text-xs`}>
                                <i className="fas fa-triangle-exclamation" />
                            </div>
                            <span className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                Defective Items
                            </span>
                        </div>
                        <span className="text-xs font-bold text-rose-600 dark:text-rose-400 group-hover:translate-x-0.5 transition-transform shrink-0">
                            View →
                        </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                        <div>
                            <span className="text-2xl font-black font-mono text-rose-600 dark:text-rose-400">
                                {data.defectiveItemsAnalytics?.totalDefectiveUnits ?? 0}
                            </span>
                            <span className="text-xs text-slate-500 ml-1.5 font-medium">units</span>
                        </div>
                        <div className="text-right">
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">In Quarantine</span>
                            <span className="text-sm font-black font-mono text-amber-600 dark:text-amber-400">
                                {data.defectiveItemsAnalytics?.quarantinedUnits ?? 0} units
                            </span>
                        </div>
                    </div>
                    <div className={`${NEU_WELL} px-3 py-2 rounded-xl flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400`}>
                        <span>{data.defectiveItemsAnalytics?.affectedItemsCount ?? 0} items affected</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {data.defectiveItemsAnalytics?.approvedForReturnUnits ?? 0} approved RMA
                        </span>
                    </div>
                </Link>

                <Link
                    href="?tab=defects-replacements"
                    className={`${NEU_SUBCARD} p-5 hover:border-emerald-400/40 dark:hover:border-emerald-400/30 transition-all group block space-y-3`}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 ${NEU_ICON_WELL} text-emerald-500 text-xs`}>
                                <i className="fas fa-arrows-rotate" />
                            </div>
                            <span className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                Replacements Received
                            </span>
                        </div>
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform shrink-0">
                            View →
                        </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                        <div>
                            <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
                                {data.replacementAnalytics?.totalReplacementsReceived ?? 0}
                            </span>
                            <span className="text-xs text-slate-500 ml-1.5 font-medium">restocked</span>
                        </div>
                        <div className="text-right">
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Awaiting</span>
                            <span className="text-sm font-black font-mono text-amber-600 dark:text-amber-400">
                                {data.replacementAnalytics?.awaitingFulfillmentCount ?? 0} cases
                            </span>
                        </div>
                    </div>
                    <div className={`${NEU_WELL} px-3 py-2 rounded-xl flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400`}>
                        <span>{data.replacementAnalytics?.replacementDeliveriesCount ?? 0} deliveries</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {data.replacementAnalytics?.acceptedAfterInspectionUnits ?? 0} passed QC
                        </span>
                    </div>
                </Link>
            </div>

            {/* Middle Section */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <OperationsSummary data={data.operationsSummary} />
                <ProcurementCard data={data.procurementSummary} />
                <QuickActions />
            </div>

            {/* Bottom Section */}
            <RecentTransactions transactions={data.recentTransactions} />
        </div>
    );
}
