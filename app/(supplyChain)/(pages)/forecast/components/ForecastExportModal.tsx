"use client";

import { useState, useEffect } from "react";
import Portal from "../../../components/client/Portal";
import { toast } from "sonner";
import { exportForecastReport, DemandForecastExportData } from "../lib/forecastExportUtils";
import {
    NEU_MODAL_SHELL,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../lib/forecastNeuStyles";

interface ForecastExportModalProps {
    isOpen: boolean;
    onClose: () => void;
    forecastData: DemandForecastExportData | any | null;
    chartCanvases?: {
        demandChart?: HTMLCanvasElement | null;
        consumptionChart?: HTMLCanvasElement | null;
        parcelChart?: HTMLCanvasElement | null;
        expenseChart?: HTMLCanvasElement | null;
    };
}

export default function ForecastExportModal({
    isOpen,
    onClose,
    forecastData,
    chartCanvases,
}: ForecastExportModalProps) {
    const [selectedFormat, setSelectedFormat] = useState<'pdf' | 'word' | 'excel'>('pdf');
    const [includeCharts, setIncludeCharts] = useState<boolean>(true);
    const [isExporting, setIsExporting] = useState<boolean>(false);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen && !isExporting) {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, isExporting, onClose]);

    if (!isOpen || !forecastData) return null;

    const handleExecuteExport = async () => {
        setIsExporting(true);
        try {
            await exportForecastReport(forecastData, {
                format: selectedFormat,
                includeCharts,
                chartCanvases,
            });

            const formatNames = {
                pdf: 'PDF (Print & Save)',
                word: 'Microsoft Word (.doc)',
                excel: 'Microsoft Excel (.xls)',
            };
            toast.success(`Forecast report generated in ${formatNames[selectedFormat]}!`);
            onClose();
        } catch (err: any) {
            console.error("Export error:", err);
            toast.error(err?.message || "Failed to generate report export.");
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <Portal>
            <div
                className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
                onClick={(e) => {
                    if (e.target === e.currentTarget && !isExporting) onClose();
                }}
            >
                <div
                    className={`${NEU_MODAL_SHELL} max-w-xl w-full flex flex-col animate-in zoom-in-95 duration-150`}
                    data-lenis-prevent
                >
                    {/* Header */}
                    <div className="p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-10 h-10 ${NEU_ICON_WELL} p-1.5`}>
                                <img
                                    src="/images/logo-remove-bg.png"
                                    alt="Airship Express Logo"
                                    className="w-full h-full object-contain"
                                />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                    Export Forecast Report
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    Choose file format and content layout
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isExporting}
                            className={`${NEU_BTN} w-9 h-9`}
                            aria-label="Close export modal"
                            title="Close"
                        >
                            <i className="fas fa-times text-xs" />
                        </button>
                    </div>

                    {/* Modal Body */}
                    <div className="p-5 sm:p-6 space-y-5 text-sm text-slate-700 dark:text-slate-300">
                        {/* 1. Format Selection */}
                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                                Export Format
                            </label>
                            <div className="grid grid-cols-3 gap-3">
                                {/* PDF */}
                                <button
                                    type="button"
                                    onClick={() => setSelectedFormat('pdf')}
                                    className={`p-3.5 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5 active:scale-[0.98] ${
                                        selectedFormat === 'pdf'
                                            ? 'rounded-2xl bg-pink-500 text-white border border-pink-400/50 shadow-[4px_4px_10px_rgba(236,72,153,0.28)] font-bold'
                                            : `${NEU_SUBCARD} text-slate-700 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400`
                                    }`}
                                >
                                    <div
                                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-base ${
                                            selectedFormat === 'pdf'
                                                ? 'bg-white/20 text-white'
                                                : 'bg-pink-500/15 text-pink-600 dark:text-pink-400'
                                        }`}
                                    >
                                        <i className="fas fa-file-pdf" />
                                    </div>
                                    <span className="font-bold text-xs">PDF</span>
                                    <span className={`text-[10px] leading-tight ${selectedFormat === 'pdf' ? 'text-pink-100' : 'text-slate-400'}`}>
                                        Print &amp; Save
                                    </span>
                                </button>

                                {/* Word */}
                                <button
                                    type="button"
                                    onClick={() => setSelectedFormat('word')}
                                    className={`p-3.5 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5 active:scale-[0.98] ${
                                        selectedFormat === 'word'
                                            ? 'rounded-2xl bg-blue-600 text-white border border-blue-400/50 shadow-[4px_4px_10px_rgba(37,99,235,0.28)] font-bold'
                                            : `${NEU_SUBCARD} text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400`
                                    }`}
                                >
                                    <div
                                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-base ${
                                            selectedFormat === 'word'
                                                ? 'bg-white/20 text-white'
                                                : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                        }`}
                                    >
                                        <i className="fas fa-file-word" />
                                    </div>
                                    <span className="font-bold text-xs">Word (.doc)</span>
                                    <span className={`text-[10px] leading-tight ${selectedFormat === 'word' ? 'text-blue-100' : 'text-slate-400'}`}>
                                        Editable Report
                                    </span>
                                </button>

                                {/* Excel */}
                                <button
                                    type="button"
                                    onClick={() => setSelectedFormat('excel')}
                                    className={`p-3.5 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5 active:scale-[0.98] ${
                                        selectedFormat === 'excel'
                                            ? 'rounded-2xl bg-emerald-600 text-white border border-emerald-400/50 shadow-[4px_4px_10px_rgba(5,150,105,0.28)] font-bold'
                                            : `${NEU_SUBCARD} text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400`
                                    }`}
                                >
                                    <div
                                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-base ${
                                            selectedFormat === 'excel'
                                                ? 'bg-white/20 text-white'
                                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                        }`}
                                    >
                                        <i className="fas fa-file-excel" />
                                    </div>
                                    <span className="font-bold text-xs">Excel (.xls)</span>
                                    <span className={`text-[10px] leading-tight ${selectedFormat === 'excel' ? 'text-emerald-100' : 'text-slate-400'}`}>
                                        Spreadsheet
                                    </span>
                                </button>
                            </div>
                        </div>

                        {/* 2. Content Layout Options */}
                        <div>
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
                                Content Layout
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setIncludeCharts(true)}
                                    className={`p-4 text-left transition-all cursor-pointer flex items-start gap-3 select-none active:scale-[0.99] ${
                                        includeCharts
                                            ? `${NEU_WELL} rounded-2xl border-pink-500/60 dark:border-pink-500/50`
                                            : `${NEU_SUBCARD} opacity-85 hover:opacity-100`
                                    }`}
                                >
                                    <div
                                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                                            includeCharts ? 'border-pink-500 bg-pink-500 text-white' : 'border-slate-400'
                                        }`}
                                    >
                                        {includeCharts && <i className="fas fa-check text-[9px]" />}
                                    </div>
                                    <div>
                                        <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                                            <i className="fas fa-chart-line text-pink-500 text-xs" />
                                            <span>With Charts</span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                                            Includes trend chart visuals alongside data tables.
                                        </p>
                                    </div>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setIncludeCharts(false)}
                                    className={`p-4 text-left transition-all cursor-pointer flex items-start gap-3 select-none active:scale-[0.99] ${
                                        !includeCharts
                                            ? `${NEU_WELL} rounded-2xl border-pink-500/60 dark:border-pink-500/50`
                                            : `${NEU_SUBCARD} opacity-85 hover:opacity-100`
                                    }`}
                                >
                                    <div
                                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${
                                            !includeCharts ? 'border-pink-500 bg-pink-500 text-white' : 'border-slate-400'
                                        }`}
                                    >
                                        {!includeCharts && <i className="fas fa-check text-[9px]" />}
                                    </div>
                                    <div>
                                        <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                                            <i className="fas fa-table-list text-pink-500 text-xs" />
                                            <span>Tables Only</span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                                            Compact tabular breakdown with smaller file size.
                                        </p>
                                    </div>
                                </button>
                            </div>
                        </div>

                        {/* 3. Export Contents Summary (2x2 Key-Value Grid) */}
                        <div className={`${NEU_WELL} p-4 rounded-2xl grid grid-cols-2 gap-3 text-xs`}>
                            <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                    Items
                                </span>
                                <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                                    {forecastData?.items?.length || 0} audited
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                    Horizon
                                </span>
                                <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                                    Next {forecastData?.horizon_days || 7} days
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                    Models
                                </span>
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    Croston SBA · AutoTheta
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                    Pipeline
                                </span>
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    Pending incoming POs
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Footer / Actions */}
                    <div className="px-5 py-4 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-end gap-2.5 shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isExporting}
                            className={`${NEU_BTN} px-4 py-2 text-xs font-bold`}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleExecuteExport}
                            disabled={isExporting}
                            className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                        >
                            {isExporting ? (
                                <>
                                    <i className="fas fa-circle-notch fa-spin text-xs" />
                                    <span>Generating...</span>
                                </>
                            ) : (
                                <>
                                    <i className="fas fa-download text-xs" />
                                    <span>Export Report</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
