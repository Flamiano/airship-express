"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import ExecutiveChartModal from "../../../components/modals/ExecutiveChartModal";
import OverviewTab from "./tabs/OverviewTab";
import OperationsTab from "./tabs/OperationsTab";
import KpisTab from "./tabs/KpisTab";
import ReportsTab from "./tabs/ReportsTab";
import { ExecutiveDataPayload } from "../hooks/useExecutiveData";
import { buildExecutiveModalConfig } from "../lib/executiveModalConfig";
import { ChartsSkeleton } from "../../../components/ui/SkeletonLoader";
import { NEU_WELL } from "../lib/executiveNeuStyles";

import IssuedPurchaseOrdersSection from "./IssuedPurchaseOrdersSection";
import DefectiveAndReplacementSection from "./DefectiveAndReplacementSection";

// Lazy-load heavy tabs with Chart.js / WASM / Prompt logic on-demand
const ForecastTab = dynamic(() => import("./tabs/ForecastTab"), {
    loading: () => <ChartsSkeleton layout="dual-line-doughnut" />,
    ssr: false,
});

const AiChartGeneratorTab = dynamic(() => import("./tabs/AiChartGeneratorTab"), {
    loading: () => <ChartsSkeleton layout="grid-2" />,
    ssr: false,
});

export type TabType = 'overview' | 'issued-pos' | 'defects-replacements' | 'operations' | 'kpis' | 'forecast' | 'reports' | 'ai-charts';

export const TABS: { readonly key: TabType; readonly label: string; readonly icon: string }[] = [
    { key: 'overview', label: 'Overview', icon: 'fa-chart-pie' },
    { key: 'issued-pos', label: 'Issued POs', icon: 'fa-file-invoice-dollar' },
    { key: 'defects-replacements', label: 'Defects & Replacements', icon: 'fa-shield-halved' },
    { key: 'operations', label: 'Operations', icon: 'fa-boxes-stacked' },
    { key: 'kpis', label: 'KPI Deep Dive', icon: 'fa-tachometer-alt' },
    { key: 'ai-charts', label: 'AI Custom Charts', icon: 'fa-wand-magic-sparkles' },
    { key: 'forecast', label: 'Forecast', icon: 'fa-chart-line' },
    { key: 'reports', label: 'Reports', icon: 'fa-file-csv' },
] as const;

interface ExecutiveChartsProps {
    data: ExecutiveDataPayload;
    activeDateRange?: { from: string; to: string } | null;
    isParentLoading?: boolean;
    realtimeVersion?: number;
}

export default function ExecutiveCharts({ data, activeDateRange, isParentLoading, realtimeVersion }: ExecutiveChartsProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [activeTab, setActiveTab] = useState<TabType>('overview');
    const [activeModalRequest, setActiveModalRequest] = useState<{ reportType: string; extraData?: unknown } | null>(null);

    const activeChartModal = useMemo(
        () => (activeModalRequest ? buildExecutiveModalConfig(activeModalRequest.reportType, data, activeModalRequest.extraData) : null),
        [activeModalRequest, data]
    );

    // Sync tab with URL param
    useEffect(() => {
        const tabParam = searchParams.get('tab') as TabType;
        if (tabParam && TABS.some(t => t.key === tabParam)) {
            setActiveTab(tabParam);
        }
    }, [searchParams]);

    // Recalculate Lenis scroll boundaries smoothly when tab changes
    useEffect(() => {
        const timer = setTimeout(() => {
            (window as any).__lenis?.resize();
        }, 100);
        return () => clearTimeout(timer);
    }, [activeTab]);

    // Switch tab using router.replace (prevents polluting navigation history stack)
    const handleTabChange = useCallback((tab: TabType) => {
        if (tab === activeTab) return;
        setActiveTab(tab);
        router.replace(`?tab=${tab}`, { scroll: false });
    }, [activeTab, router]);

    // Open modal with pre-configured domain reports
    const openReportModal = useCallback((reportType: string, extraData?: any) => {
        const config = buildExecutiveModalConfig(reportType, data, extraData);
        if (config) {
            setActiveModalRequest({ reportType, extraData });
        }
    }, [data]);

    return (
        <div className="space-y-5">
            {/* Tab Navigation */}
            <div className="flex items-center justify-between">
                <div className={`${NEU_WELL} p-1.5 rounded-2xl inline-flex items-center gap-1 max-w-full overflow-x-auto no-scrollbar touch-pan-x`}>
                    {TABS.map((tab) => {
                        const isActive = activeTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => handleTabChange(tab.key)}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs transition-all duration-200 cursor-pointer whitespace-nowrap active:scale-[0.98] shrink-0 select-none ${
                                    isActive
                                        ? 'bg-pink-500 text-white font-bold shadow-[3px_3px_8px_rgba(236,72,153,0.28)]'
                                        : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80'
                                }`}
                            >
                                <i className={`fas ${tab.icon} text-xs ${isActive ? 'text-white' : 'text-slate-400'}`} />
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Tab Views */}
            {activeTab === 'overview' && (
                <OverviewTab data={data} onOpenModal={openReportModal} />
            )}

            {activeTab === 'issued-pos' && (
                <IssuedPurchaseOrdersSection data={data.issuedPOsAnalytics} />
            )}

            {activeTab === 'defects-replacements' && (
                <DefectiveAndReplacementSection data={data} />
            )}

            {activeTab === 'operations' && (
                <OperationsTab data={data} onOpenModal={openReportModal} />
            )}

            {activeTab === 'kpis' && (
                <KpisTab data={data} onOpenModal={openReportModal} />
            )}

            {activeTab === 'ai-charts' && (
                <AiChartGeneratorTab data={data} onOpenModal={openReportModal} />
            )}

            {activeTab === 'forecast' && (
                <ForecastTab data={data} onOpenModal={openReportModal} realtimeVersion={realtimeVersion} />
            )}

            {activeTab === 'reports' && (
                <ReportsTab
                    data={data}
                    onOpenModal={openReportModal}
                    activeDateRange={activeDateRange}
                    isParentLoading={isParentLoading}
                />
            )}

            {/* Chart Detail / Manifest Modal */}
            {activeChartModal && (
                <ExecutiveChartModal
                    isOpen={!!activeChartModal}
                    onClose={() => setActiveModalRequest(null)}
                    {...activeChartModal}
                />
            )}
        </div>
    );
}