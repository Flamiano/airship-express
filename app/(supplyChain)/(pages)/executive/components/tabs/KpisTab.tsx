"use client";

import { ExecutiveDataPayload } from "../../hooks/useExecutiveData";
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from "../../lib/executiveNeuStyles";

interface KpisTabProps {
    data: ExecutiveDataPayload;
    onOpenModal: (reportType: string) => void;
}

// Map each KPI id to clean icon colors
function getKpiIconStyle(kpiId: string) {
    switch (kpiId) {
        case 'warehouse-stock':
            return {
                iconColor: 'text-pink-600 dark:text-pink-400',
                icon: 'fa-boxes-stacked',
            };
        case 'active-suppliers':
            return {
                iconColor: 'text-indigo-600 dark:text-indigo-400',
                icon: 'fa-handshake',
            };
        case 'po-spend':
            return {
                iconColor: 'text-emerald-600 dark:text-emerald-400',
                icon: 'fa-file-invoice-dollar',
            };
        case 'inventory-items':
            return {
                iconColor: 'text-amber-600 dark:text-amber-400',
                icon: 'fa-warehouse',
            };
        case 'pending-requests':
            return {
                iconColor: 'text-purple-600 dark:text-purple-400',
                icon: 'fa-clock',
            };
        case 'documents':
            return {
                iconColor: 'text-cyan-600 dark:text-cyan-400',
                icon: 'fa-folder-open',
            };
        default:
            return {
                iconColor: 'text-pink-600 dark:text-pink-400',
                icon: 'fa-tachometer-alt',
            };
    }
}

export default function KpisTab({ data, onOpenModal }: KpisTabProps) {
    const handleKpiClick = (kpiId: string) => {
        switch (kpiId) {
            case 'warehouse-stock':
            case 'inventory-items':
                onOpenModal('inventory');
                break;
            case 'po-spend':
            case 'pending-requests':
                onOpenModal('procurement');
                break;
            case 'active-suppliers':
                onOpenModal('suppliers');
                break;
            case 'documents':
                onOpenModal('documents');
                break;
            default:
                onOpenModal('executive');
                break;
        }
    };

    return (
        <div className="space-y-5">
            {/* Header Banner */}
            <div className={`${NEU_SURFACE} p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
                <div className="flex items-center gap-3">
                    <div className={`${NEU_ICON_WELL} w-10 h-10 text-pink-500 shrink-0`}>
                        <i className="fas fa-tachometer-alt text-sm" />
                    </div>
                    <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                            Executive KPI Performance &amp; Deep Dive
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Core performance indicators across warehousing, inventory capacity, purchase orders, and supplier network.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                    <span className={`${NEU_WELL} inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold text-pink-600 dark:text-pink-400`}>
                        {data.kpis.length} Key Metrics
                    </span>
                </div>
            </div>

            {/* KPI Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.kpis.map((kpi) => {
                    const iconStyle = getKpiIconStyle(kpi.id);

                    return (
                        <div
                            key={kpi.id}
                            onClick={() => handleKpiClick(kpi.id)}
                            className={`${NEU_SUBCARD} p-4 cursor-pointer group flex flex-col justify-between space-y-3 hover:-translate-y-0.5 transition-transform`}
                        >
                            <div>
                                <div className="flex items-start justify-between gap-2.5 mb-2">
                                    <div className="min-w-0">
                                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                                            {kpi.label}
                                        </span>
                                        <p className="text-[11px] text-slate-400 dark:text-slate-500 line-clamp-1 mt-0.5">
                                            {kpi.description}
                                        </p>
                                    </div>

                                    <div className={`${NEU_ICON_WELL} w-9 h-9 shrink-0`}>
                                        <i className={`fas ${iconStyle.icon} text-xs ${iconStyle.iconColor}`} />
                                    </div>
                                </div>

                                <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                                    {kpi.value}
                                </div>
                            </div>

                            <div className="pt-2.5 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between gap-2">
                                <span
                                    className={`inline-flex items-center gap-1 font-bold text-[10px] px-2.5 py-0.5 rounded-full ${
                                        kpi.changeType === 'up'
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                            : kpi.changeType === 'down'
                                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                                : 'bg-slate-200/60 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                    }`}
                                >
                                    <i
                                        className={`fas ${
                                            kpi.changeType === 'up'
                                                ? 'fa-arrow-trend-up'
                                                : kpi.changeType === 'down'
                                                    ? 'fa-arrow-trend-down'
                                                    : 'fa-minus'
                                        } text-[8px]`}
                                    />
                                    <span>{kpi.change}</span>
                                </span>

                                <span className="text-slate-400 dark:text-slate-500 text-[11px] group-hover:text-pink-600 dark:group-hover:text-pink-400 transition-colors font-semibold flex items-center gap-1">
                                    <span>Deep dive</span>
                                    <i className="fas fa-arrow-right text-[9px] group-hover:translate-x-0.5 transition-transform" />
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Deep Dive Action Card */}
            <div className={`${NEU_SURFACE} p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
                <div className="flex items-center gap-3.5">
                    <div className={`${NEU_ICON_WELL} w-10 h-10 text-pink-500 shrink-0`}>
                        <i className="fas fa-microscope text-sm" />
                    </div>
                    <div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                            Executive Intelligence Deep Dive
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 max-w-xl leading-relaxed">
                            Filter metrics by department, operational status, or custom export specs with instant CSV extraction.
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => onOpenModal('executive')}
                    className={`${NEU_BTN_PRIMARY} px-4 py-2.5 text-xs shrink-0 flex items-center gap-1.5`}
                >
                    <span>Open Deep Dive</span>
                    <i className="fas fa-arrow-up-right-from-square text-[9px]" />
                </button>
            </div>
        </div>
    );
}
