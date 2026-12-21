"use client";

import AiQuestions from "../../../components/global/AiQuestions";
import ExecutiveCharts from './ExecutiveCharts';
import { useExecutiveData } from '../hooks/useExecutiveData';
import { ChartsSkeleton } from '../../../components/ui/SkeletonLoader';
import ExecutivePdfExportModal from './modals/ExecutivePdfExportModal';
import ExecutiveAiSummaryPanel from './ExecutiveAiSummaryPanel';
import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from '../lib/executiveNeuStyles';

export default function ExecutiveClientPage() {
    const { data, loading, isRefreshing, isLoadedFromCache, isRealtimeActive, realtimeVersion, refresh, applyDateFilter, resetDateFilter, activeDateRange } = useExecutiveData();
    const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
    const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [showCustomRange, setShowCustomRange] = useState(false);
    const searchParams = useSearchParams();
    const currentTab = searchParams.get('tab') || 'overview';

    // Synchronize inputs and selected year with active filter
    useEffect(() => {
        if (activeDateRange?.from) {
            setDateFrom(activeDateRange.from);
            setDateTo(activeDateRange.to || activeDateRange.from);
            const y = parseInt(activeDateRange.from.slice(0, 4));
            if (!isNaN(y)) setSelectedYear(y);
        } else {
            setDateFrom('');
            setDateTo('');
        }
    }, [activeDateRange]);

    const handleApplyFilter = () => {
        let from = dateFrom?.trim();
        let to = dateTo?.trim();
        if (!from && !to) return;
        if (!from && to) from = to;
        if (from && !to) to = from;
        if (from > to) {
            const temp = from;
            from = to;
            to = temp;
            setDateFrom(from);
            setDateTo(to);
        }
        applyDateFilter({ from, to });
    };

    const handleResetFilter = () => {
        setDateFrom('');
        setDateTo('');
        resetDateFilter();
    };

    // Determine active month info if activeDateRange matches a full month
    const activeMonthInfo = (() => {
        if (!activeDateRange?.from || !activeDateRange?.to) return null;
        const fromY = activeDateRange.from.slice(0, 4);
        const fromM = activeDateRange.from.slice(5, 7);
        const toY = activeDateRange.to.slice(0, 4);
        const toM = activeDateRange.to.slice(5, 7);
        if (fromY === toY && fromM === toM) {
            const mIdx = parseInt(fromM, 10) - 1;
            const lastDay = new Date(parseInt(fromY, 10), mIdx + 1, 0).getDate();
            if (activeDateRange.from.endsWith('-01') && activeDateRange.to.endsWith(`-${String(lastDay).padStart(2, '0')}`)) {
                const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
                return {
                    monthName: months[mIdx],
                    year: parseInt(fromY, 10),
                    fullName: `${months[mIdx]} ${fromY}`,
                    monthIndex: mIdx,
                };
            }
        }
        return null;
    })();

    const pageKpis = data?.pageKpis || {
        totalStockUnits: 0,
        totalStockUnitsFormatted: "0 Units",
        inventorySkus: 0,
        lowStockAlerts: 0,
        openPOs: 0,
        mtdSpend: 0,
        mtdSpendFormatted: "₱0",
        activeSuppliers: 0,
        totalSuppliers: 0,
        parcelsToday: 0,
        parcelsChangePct: "0% vs yesterday",
        readyForDispatch: 0,
        readyPct: "0.0%",
        dispatchedMtd: 0,
        dispatchedChangePct: "0 shipments",
        ontimeRate: "0.0%",
    };

    return (
        <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#14151c] text-slate-800 dark:text-slate-100 p-4 sm:p-6 lg:p-8 bgCard fade-in">
            <div className="max-w-[1440px] mx-auto space-y-5">
                {/* Header Section */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                        <div className={`w-11 h-11 ${NEU_ICON_WELL} p-1.5`}>
                            <img
                                src="/images/logo-remove-bg.png"
                                alt="Airship Express"
                                className="w-full h-full object-contain"
                            />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                                    Executive Intelligence
                                </h1>
                                <div className={`${NEU_WELL} inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold text-slate-600 dark:text-slate-300`}>
                                    <span
                                        className={`w-2 h-2 rounded-full ${
                                            isRefreshing
                                                ? 'bg-amber-500 animate-ping'
                                                : isRealtimeActive
                                                    ? 'bg-emerald-500 animate-pulse'
                                                    : isLoadedFromCache
                                                        ? 'bg-blue-500'
                                                        : 'bg-emerald-500'
                                        }`}
                                    />
                                    <span>
                                        {isRefreshing
                                            ? "Syncing..."
                                            : isRealtimeActive
                                                ? "Live"
                                                : isLoadedFromCache
                                                    ? "Cached"
                                                    : loading ? "Loading" : "Live"}
                                    </span>
                                    {data?.lastUpdated && (
                                        <span className="text-[10px] text-slate-400 font-mono hidden sm:inline">
                                            · {data.lastUpdated}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Live snapshot of stock capacity, purchase orders, and supplier performance.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
                        <button
                            type="button"
                            onClick={refresh}
                            disabled={isRefreshing}
                            className={`${NEU_BTN} px-3.5 py-2 text-xs font-bold`}
                            title="Refresh executive data"
                        >
                            <i className={`fas fa-rotate text-xs ${isRefreshing ? 'fa-spin' : ''}`} />
                            <span>Refresh</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsPdfModalOpen(true)}
                            disabled={!data}
                            className={`${NEU_BTN_PRIMARY} px-3.5 py-2 text-xs font-bold`}
                        >
                            <i className="fas fa-file-export text-xs" />
                            <span>Export Report</span>
                        </button>
                    </div>
                </div>

                {/* Streamlined Date Filter Bar */}
                <div className={`${NEU_SURFACE} p-4 rounded-2xl space-y-3`}>
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                        {/* Left: Year Stepper & Month Pills */}
                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className={`${NEU_WELL} inline-flex items-center gap-1 px-2 py-1 rounded-xl`}>
                                <button
                                    type="button"
                                    onClick={() => setSelectedYear(y => y - 1)}
                                    className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-pink-600 dark:hover:text-pink-400 cursor-pointer transition-colors"
                                    title="Previous year"
                                >
                                    <i className="fas fa-chevron-left text-[9px]" />
                                </button>
                                <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200 px-1 select-none">
                                    {selectedYear}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedYear(y => y + 1)}
                                    className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-pink-600 dark:hover:text-pink-400 cursor-pointer transition-colors"
                                    title="Next year"
                                >
                                    <i className="fas fa-chevron-right text-[9px]" />
                                </button>
                            </div>

                            <div className={`${NEU_WELL} p-1 rounded-xl inline-flex flex-wrap items-center gap-0.5`}>
                                {(() => {
                                    const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
                                    return monthNames.map((name, idx) => {
                                        const monthNum = String(idx + 1).padStart(2, '0');
                                        const lastDay = new Date(selectedYear, idx + 1, 0).getDate();
                                        const fromVal = `${selectedYear}-${monthNum}-01`;
                                        const toVal = `${selectedYear}-${monthNum}-${String(lastDay).padStart(2, '0')}`;
                                        const isActive = activeDateRange?.from === fromVal && activeDateRange?.to === toVal;
                                        return (
                                            <button
                                                key={name}
                                                type="button"
                                                onClick={() => {
                                                    if (isActive) {
                                                        handleResetFilter();
                                                    } else {
                                                        setDateFrom(fromVal);
                                                        setDateTo(toVal);
                                                        applyDateFilter({ from: fromVal, to: toVal });
                                                    }
                                                }}
                                                title={isActive ? `Clear ${name} ${selectedYear} filter` : `Filter ${name} ${selectedYear}`}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] transition-all cursor-pointer ${
                                                    isActive
                                                        ? 'bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]'
                                                        : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white'
                                                }`}
                                            >
                                                {name}
                                            </button>
                                        );
                                    });
                                })()}
                            </div>
                        </div>

                        {/* Right: Scope Status, Custom Toggle & Reset */}
                        <div className="flex flex-wrap items-center gap-2">
                            <span
                                className={`${NEU_WELL} inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold ${
                                    activeDateRange
                                        ? 'text-pink-600 dark:text-pink-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        activeDateRange ? 'bg-pink-500' : 'bg-emerald-500'
                                    }`}
                                />
                                <span>
                                    {activeMonthInfo
                                        ? activeMonthInfo.fullName
                                        : activeDateRange
                                            ? `${activeDateRange.from} → ${activeDateRange.to}`
                                            : 'All-Time'}
                                </span>
                            </span>

                            <button
                                type="button"
                                onClick={() => setShowCustomRange((prev) => !prev)}
                                className={`${showCustomRange ? NEU_BTN_PRIMARY : NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                            >
                                <i className="fas fa-calendar-alt text-[10px]" />
                                <span>Custom</span>
                            </button>

                            {activeDateRange && (
                                <button
                                    type="button"
                                    onClick={handleResetFilter}
                                    className={`${NEU_BTN} px-3 py-1.5 text-xs font-semibold`}
                                    title="Clear date filter"
                                >
                                    <i className="fas fa-rotate-left text-[10px]" />
                                    <span>Reset</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Expandable Custom Range Strip */}
                    {showCustomRange && (
                        <div className={`${NEU_WELL} p-3 rounded-2xl flex flex-wrap items-center gap-3`}>
                            <div className="flex items-center gap-2">
                                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">From</label>
                                <input
                                    type="date"
                                    value={dateFrom}
                                    onChange={(e) => setDateFrom(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleApplyFilter(); }}
                                    className={`px-3 py-1.5 text-xs font-medium ${NEU_INPUT}`}
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">To</label>
                                <input
                                    type="date"
                                    value={dateTo}
                                    onChange={(e) => setDateTo(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleApplyFilter(); }}
                                    className={`px-3 py-1.5 text-xs font-medium ${NEU_INPUT}`}
                                />
                            </div>
                            <button
                                type="button"
                                onClick={handleApplyFilter}
                                disabled={!dateFrom && !dateTo}
                                className={`${NEU_BTN_PRIMARY} px-3.5 py-1.5 text-xs font-bold`}
                            >
                                <i className="fas fa-check text-[10px]" />
                                <span>Apply</span>
                            </button>
                        </div>
                    )}
                </div>

                {/* 4 Clean Neumorphic KPI Cards */}
                {loading && !data ? (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        {[0, 1, 2, 3].map((idx) => (
                            <div key={idx} className={`${NEU_SUBCARD} p-4 h-[116px] animate-pulse`} />
                        ))}
                    </div>
                ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* KPI 1: Total Stock Units */}
                        <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Total Stock Units
                                </span>
                                <div className={`w-8 h-8 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                                    <i className="fas fa-warehouse" />
                                </div>
                            </div>
                            <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                {pageKpis.totalStockUnits.toLocaleString()}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {pageKpis.inventorySkus} catalogued SKUs
                            </div>
                        </div>

                        {/* KPI 2: Inventory SKUs */}
                        <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Inventory SKUs
                                </span>
                                <div className={`w-8 h-8 ${NEU_ICON_WELL} text-blue-500 text-xs`}>
                                    <i className="fas fa-boxes-stacked" />
                                </div>
                            </div>
                            <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                {pageKpis.inventorySkus.toLocaleString()}
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-slate-500 dark:text-slate-400 truncate">
                                    {pageKpis.lowStockAlerts > 0 ? `${pageKpis.lowStockAlerts} low-stock alerts` : 'All items optimal'}
                                </span>
                                <span
                                    className={`${NEU_WELL} px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                        pageKpis.lowStockAlerts > 0
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                >
                                    {pageKpis.lowStockAlerts > 0 ? 'Alert' : 'Healthy'}
                                </span>
                            </div>
                        </div>

                        {/* KPI 3: Purchase Orders */}
                        <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    {activeDateRange?.from ? "Period POs" : "Purchase Orders"}
                                </span>
                                <div className={`w-8 h-8 ${NEU_ICON_WELL} text-emerald-500 text-xs`}>
                                    <i className="fas fa-file-invoice-dollar" />
                                </div>
                            </div>
                            <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                {pageKpis.openPOs.toLocaleString()}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                ₱{pageKpis.mtdSpend.toLocaleString()} {activeDateRange?.from ? 'period spend' : 'committed spend'}
                            </div>
                        </div>

                        {/* KPI 4: Approved Suppliers */}
                        <div className={`${NEU_SUBCARD} p-4 sm:p-5 flex flex-col justify-between gap-2.5`}>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Approved Suppliers
                                </span>
                                <div className={`w-8 h-8 ${NEU_ICON_WELL} text-purple-500 text-xs`}>
                                    <i className="fas fa-handshake" />
                                </div>
                            </div>
                            <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                {pageKpis.activeSuppliers.toLocaleString()}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {pageKpis.totalSuppliers} registered vendors
                            </div>
                        </div>
                    </div>
                )}

                <AiQuestions />

                {/* AI Cross-Tab Summary & Executive Briefing */}
                {data && !loading && (
                    <ExecutiveAiSummaryPanel
                        data={data}
                        activeDashboardTab={currentTab}
                    />
                )}

                {/* Executive Charts Container */}
                {loading && !data ? (
                    <ChartsSkeleton layout="dual-line-doughnut" />
                ) : (
                    data && (
                        <ExecutiveCharts
                            data={data}
                            activeDateRange={activeDateRange}
                            isParentLoading={loading || isRefreshing}
                            realtimeVersion={realtimeVersion}
                        />
                    )
                )}

                {/* Executive Official Multi-Tab Export Modal */}
                {data && (
                    <ExecutivePdfExportModal
                        isOpen={isPdfModalOpen}
                        onClose={() => setIsPdfModalOpen(false)}
                        data={data}
                        initialTab={currentTab}
                    />
                )}
            </div>
        </div>
    );
}
