"use client";

import { useEffect, useRef, useCallback } from "react";
import Chart from "chart.js/auto";
import { ExecutiveDataPayload } from "../../hooks/useExecutiveData";
import {
    NEU_SURFACE,
    NEU_WELL,
    NEU_BTN,
    NEU_ICON_WELL,
} from "../../lib/executiveNeuStyles";

interface OperationsTabProps {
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

export default function OperationsTab({ data, onOpenModal }: OperationsTabProps) {
    const inventoryCategoryCanvasRef = useRef<HTMLCanvasElement>(null);
    const statusCanvasRef = useRef<HTMLCanvasElement>(null);
    const documentCanvasRef = useRef<HTMLCanvasElement>(null);
    const supplierCanvasRef = useRef<HTMLCanvasElement>(null);

    const inventoryCategoryInstance = useRef<Chart | null>(null);
    const statusInstance = useRef<Chart | null>(null);
    const documentInstance = useRef<Chart | null>(null);
    const supplierInstance = useRef<Chart | null>(null);

    const renderCharts = useCallback(() => {
        const isDark = document.documentElement.classList.contains('dark');
        const textColor = isDark ? '#f8fafc' : '#0f172a';
        const mutedColor = isDark ? '#94a3b8' : '#334155';
        const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
        const cardBgColor = isDark ? '#12131b' : '#ebf0f7';

        // 1. inventory category volume
        if (inventoryCategoryCanvasRef.current) {
            if (inventoryCategoryInstance.current) inventoryCategoryInstance.current.destroy();
            const ctx = inventoryCategoryCanvasRef.current.getContext('2d');
            if (ctx) {
                const labels = Object.keys(data.inventoryCategoryBreakdown || {});
                const values = Object.values(data.inventoryCategoryBreakdown || {});

                inventoryCategoryInstance.current = new Chart(ctx, {
                    type: 'bar',
                    data: {
                        labels: labels.length > 0 ? labels : ['No Categories'],
                        datasets: [{
                            label: 'SKUs Count',
                            data: values.length > 0 ? values : [0],
                            backgroundColor: CHART_COLORS.secondary,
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
                                beginAtZero: true,
                                grid: { color: gridColor },
                                ticks: { color: mutedColor, font: { weight: 'bold', size: 10 }, stepSize: 1 }
                            }
                        }
                    }
                });
            }
        }

        // 2. purchase order fulfillment
        if (statusCanvasRef.current) {
            if (statusInstance.current) statusInstance.current.destroy();
            const poData = data.poStatusBreakdown || data.procurementStatusBreakdown || {};
            const labels = Object.keys(poData);
            const values = Object.values(poData);
            const hasData = values.some(v => (typeof v === 'number' && v > 0));

            if (hasData) {
                const ctx = statusCanvasRef.current.getContext('2d');
                if (ctx) {
                    const statusColorMap: Record<string, string> = {
                        delivered: CHART_COLORS.success,
                        completed: CHART_COLORS.success,
                        approved: CHART_COLORS.purple,
                        ordered: CHART_COLORS.secondary,
                        pending: CHART_COLORS.warning,
                        processing: CHART_COLORS.cyan,
                        draft: CHART_COLORS.primary,
                        cancelled: CHART_COLORS.danger,
                        rejected: CHART_COLORS.danger,
                    };
                    const bgColors = labels.map(l => statusColorMap[l.toLowerCase()] || CHART_COLORS.secondary);

                    statusInstance.current = new Chart(ctx, {
                        type: 'doughnut',
                        data: {
                            labels: labels,
                            datasets: [{
                                data: values,
                                backgroundColor: bgColors,
                                borderWidth: 2,
                                borderColor: cardBgColor,
                            }]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            cutout: '70%',
                            plugins: {
                                legend: {
                                    position: 'bottom',
                                    labels: {
                                        color: textColor,
                                        font: { size: 10, weight: 'bold' },
                                        padding: 8,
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
        }

        // 3. document categories
        if (documentCanvasRef.current) {
            if (documentInstance.current) documentInstance.current.destroy();
            const labels = Object.keys(data.documentTypeBreakdown);
            const values = Object.values(data.documentTypeBreakdown);
            const hasData = values.some(v => (typeof v === 'number' && v > 0));

            if (hasData) {
                const ctx = documentCanvasRef.current.getContext('2d');
                if (ctx) {
                    documentInstance.current = new Chart(ctx, {
                        type: 'bar',
                        data: {
                            labels: labels,
                            datasets: [{
                                label: 'Documents Count',
                                data: values,
                                backgroundColor: CHART_COLORS.cyan,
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
                                    beginAtZero: true,
                                    grid: { color: gridColor },
                                    ticks: { color: mutedColor, font: { weight: 'bold', size: 10 }, stepSize: 1 }
                                }
                            }
                        }
                    });
                }
            }
        }

        // 4. supplier categories
        if (supplierCanvasRef.current) {
            if (supplierInstance.current) supplierInstance.current.destroy();
            const ctx = supplierCanvasRef.current.getContext('2d');
            if (ctx) {
                const labels = Object.keys(data.supplierCategoryBreakdown);
                const values = Object.values(data.supplierCategoryBreakdown);

                supplierInstance.current = new Chart(ctx, {
                    type: 'doughnut',
                    data: {
                        labels: labels.length > 0 ? labels : ['No Suppliers'],
                        datasets: [{
                            data: values.length > 0 ? values : [0],
                            backgroundColor: [CHART_COLORS.purple, CHART_COLORS.primary, CHART_COLORS.success, CHART_COLORS.warning, CHART_COLORS.secondary],
                            borderWidth: 2,
                            borderColor: cardBgColor,
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '70%',
                        plugins: {
                            legend: {
                                position: 'bottom',
                                labels: {
                                    color: textColor,
                                    font: { size: 10, weight: 'bold' },
                                    padding: 8,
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
    }, [data]);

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
            if (inventoryCategoryInstance.current) inventoryCategoryInstance.current.destroy();
            if (statusInstance.current) statusInstance.current.destroy();
            if (documentInstance.current) documentInstance.current.destroy();
            if (supplierInstance.current) supplierInstance.current.destroy();
        };
    }, [renderCharts]);

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. inventory category distribution */}
                <div
                    onClick={() => onOpenModal('inventory')}
                    className={`${NEU_SURFACE} p-5 cursor-pointer group hover:border-indigo-300/60 dark:hover:border-indigo-800/50 transition-all`}
                >
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-indigo-500 shrink-0`}>
                                <i className="fas fa-boxes text-xs"></i>
                            </div>
                            <div className="min-w-0">
                                <h3 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider truncate">
                                    Inventory Stock Categories
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    Catalogued SKUs by operational category
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenModal('inventory'); }}
                            className={`${NEU_BTN} px-3 py-1.5 text-[11px] text-indigo-600 dark:text-indigo-400 shrink-0`}
                        >
                            Inspect
                        </button>
                    </div>
                    <div className={`${NEU_WELL} rounded-2xl p-3 h-60 relative`}>
                        {Object.values(data.inventoryCategoryBreakdown || {}).some(v => (typeof v === 'number' && v > 0)) ? (
                            <canvas ref={inventoryCategoryCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`${NEU_ICON_WELL} w-11 h-11 text-indigo-500 dark:text-indigo-400 mb-2.5`}>
                                    <i className="fas fa-boxes text-base"></i>
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Inventory Category Data</span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 max-w-[220px] mt-0.5 leading-tight">No inventory items logged in database</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* 2. purchase order fulfillment */}
                <div
                    onClick={() => onOpenModal('procurement')}
                    className={`${NEU_SURFACE} p-5 cursor-pointer group hover:border-emerald-300/60 dark:hover:border-emerald-800/50 transition-all`}
                >
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-emerald-500 shrink-0`}>
                                <i className="fas fa-file-invoice-dollar text-xs"></i>
                            </div>
                            <div className="min-w-0">
                                <h3 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider truncate">
                                    Purchase Order Fulfillment
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    Status distribution across issued orders
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenModal('procurement'); }}
                            className={`${NEU_BTN} px-3 py-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 shrink-0`}
                        >
                            Inspect
                        </button>
                    </div>
                    <div className={`${NEU_WELL} rounded-2xl p-3 h-60 relative`}>
                        {Object.values(data.poStatusBreakdown || data.procurementStatusBreakdown || {}).some(v => (typeof v === 'number' && v > 0)) ? (
                            <canvas ref={statusCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`${NEU_ICON_WELL} w-11 h-11 text-emerald-500 dark:text-emerald-400 mb-2.5`}>
                                    <i className="fas fa-file-invoice text-base"></i>
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Purchase Order Data</span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 max-w-[220px] mt-0.5 leading-tight">No purchase order fulfillment statuses recorded in the database</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* 3. document categories */}
                <div
                    onClick={() => onOpenModal('documents')}
                    className={`${NEU_SURFACE} p-5 cursor-pointer group hover:border-cyan-300/60 dark:hover:border-cyan-800/50 transition-all`}
                >
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-cyan-500 shrink-0`}>
                                <i className="fas fa-folder-open text-xs"></i>
                            </div>
                            <div className="min-w-0">
                                <h3 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider truncate">
                                    Document Category Distribution
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    Archived compliance docs and invoices
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenModal('documents'); }}
                            className={`${NEU_BTN} px-3 py-1.5 text-[11px] text-cyan-600 dark:text-cyan-400 shrink-0`}
                        >
                            Inspect
                        </button>
                    </div>
                    <div className={`${NEU_WELL} rounded-2xl p-3 h-60 relative`}>
                        {Object.values(data.documentTypeBreakdown).some(v => (typeof v === 'number' && v > 0)) ? (
                            <canvas ref={documentCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`${NEU_ICON_WELL} w-11 h-11 text-cyan-500 dark:text-cyan-400 mb-2.5`}>
                                    <i className="fas fa-folder-open text-base"></i>
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Document Data</span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 max-w-[220px] mt-0.5 leading-tight">No compliance documents archived or categorized in the system</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* 4. supplier classification */}
                <div
                    onClick={() => onOpenModal('suppliers')}
                    className={`${NEU_SURFACE} p-5 cursor-pointer group hover:border-purple-300/60 dark:hover:border-purple-800/50 transition-all`}
                >
                    <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-purple-500 shrink-0`}>
                                <i className="fas fa-building text-xs"></i>
                            </div>
                            <div className="min-w-0">
                                <h3 className="font-bold text-slate-900 dark:text-white text-xs uppercase tracking-wider truncate">
                                    Supplier Classification
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    Vendor categories and active partners
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenModal('suppliers'); }}
                            className={`${NEU_BTN} px-3 py-1.5 text-[11px] text-purple-600 dark:text-purple-400 shrink-0`}
                        >
                            Inspect
                        </button>
                    </div>
                    <div className={`${NEU_WELL} rounded-2xl p-3 h-60 relative`}>
                        {Object.values(data.supplierCategoryBreakdown).some(v => v > 0) ? (
                            <canvas ref={supplierCanvasRef} />
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center p-4">
                                <div className={`${NEU_ICON_WELL} w-11 h-11 text-purple-500 dark:text-purple-400 mb-2.5`}>
                                    <i className="fas fa-building text-base"></i>
                                </div>
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">No Supplier Categories</span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 max-w-[220px] mt-0.5 leading-tight">No active suppliers categorized in the registry</span>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
