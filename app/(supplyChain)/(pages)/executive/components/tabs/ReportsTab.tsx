'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    Calendar,
    Lock,
    ShieldCheck,
    Search,
    ArrowRight,
    RefreshCw,
    Box,
    Truck,
    AlertOctagon,
    ShoppingCart,
    Users,
    FileSpreadsheet,
    ShieldAlert,
    ChevronLeft,
    ChevronRight,
    RotateCcw,
} from 'lucide-react';
import { ExecutiveDataPayload } from '../../hooks/useExecutiveData';
import { ExecutiveVerificationModal } from '../modals/ExecutiveVerificationModal';
import { ReportDetailView } from '../reports/ReportDetailView';
import { user } from '../../../../lib/services/Class/user';
import { supabase } from '../../../../lib/services/client/supabase';
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
} from '../../lib/executiveNeuStyles';

const REPORT_CATEGORY_TABLES: Record<string, string[]> = {
    inventory: ['inventory_items'],
    'stock-movements': ['stock_movements'],
    'defectives-replacements': ['warehouse_damage_incidents', 'supplier_return_requests'],
    procurement: ['purchase_requests'],
    suppliers: ['suppliers', 'purchase_orders', 'warehouse_damage_incidents'],
    'purchase-orders': ['purchase_orders'],
    'po-financial': ['purchase_orders'],
    'confidential-sc': ['stock_movements', 'supplier_return_requests', 'user_activity'],
};

const DEFAULT_REPORT_CATEGORIES = [
    {
        id: 'inventory',
        title: 'Inventory Report',
        description: 'Usable stock balances, valuation, and stock health thresholds.',
        badge: 'Operational',
        indicators: [
            'Tracked Inventory Items',
            'Usable Stock Balance',
            'Inventory Valuation',
            'Low-Stock Threshold Alerts',
            'Out-of-Stock SKUs',
            'Quarantined Defective Stock',
        ],
        periodNote: 'Live Catalog Cutoff',
    },
    {
        id: 'stock-movements',
        title: 'Stock Movement Report',
        description: 'Inbound receipts, outbound issuance, adjustments, and supplier returns.',
        badge: 'Logistics',
        indicators: [
            'Total Movement Transactions',
            'Stock Received Units',
            'Stock Issued Units',
            'Cycle Count Adjustments',
            'Recorded Supplier Returns',
        ],
        periodNote: 'Monthly Ledger',
    },
    {
        id: 'defectives-replacements',
        title: 'Defective Items and Replacements Report',
        description: 'Damaged shipments, supplier replacement claims, and fulfillment status.',
        badge: 'Quality Assurance',
        indicators: [
            'Warehouse Damage Incidents',
            'Affected Defective Units',
            'Replacements Received & Restocked',
            'Outstanding Replacement Claims',
            'Unresolved Defect Investigations',
        ],
        periodNote: 'Monthly Quality Audit',
    },
    {
        id: 'procurement',
        title: 'Procurement Report',
        description: 'Purchase requests, departmental requisitions, and sourcing status.',
        badge: 'Procurement',
        indicators: [
            'Total Purchase Requests',
            'Estimated Requisition Budget',
            'Approved Requisitions',
            'Pending Executive Approvals',
            'Vendor Sourcing & RFQ Status',
        ],
        periodNote: 'Requisition Ledger',
    },
    {
        id: 'suppliers',
        title: 'Supplier Performance Report',
        description: 'Active vendor engagement, procurement spend, and defect incidence.',
        badge: 'Vendor Management',
        indicators: [
            'Registered Supplier Directory',
            'Suppliers with Active Monthly Orders',
            'Suppliers with Defect / Quality Claims',
            'Vendor Reliability Indicators',
        ],
        periodNote: 'Monthly Partner Review',
    },
    {
        id: 'purchase-orders',
        title: 'Purchase Order Report',
        description: 'Issued purchase orders and delivery fulfillment stages.',
        badge: 'Purchasing',
        indicators: [
            'Total Issued Purchase Orders',
            'Orders Awaiting Delivery',
            'Partially Received Orders',
            'Fully Received / Fulfilled POs',
            'Cancelled / Voided Orders',
        ],
        periodNote: 'Purchase Order Log',
    },
    {
        id: 'po-financial',
        title: 'Purchase Order Financial Report',
        description: 'Gross commitments, disbursements, tax, discounts, and accounts payable.',
        badge: 'Financial Audit',
        indicators: [
            'Total Issued Commitments',
            'Approved Capital Commitments',
            'Recorded Disbursed Payments',
            'Outstanding Accounts Payable',
            'Negotiated Discounts Savings',
            'Applicable VAT & Freight Charges',
        ],
        periodNote: 'Fiscal Disbursement Audit',
    },
    {
        id: 'confidential-sc',
        title: 'Supply Chain Confidential Report',
        description: 'Operational variances, unusual adjustments, disputes, and access audit anomalies.',
        badge: 'Confidential Internal Audit',
        indicators: [
            'Warehouse Stock Variances',
            'Unusual / Forced Inventory Adjustments',
            'Active Vendor RMA Disputes',
            'Security & Access Governance Alerts',
        ],
        periodNote: 'Confidential Internal Review',
    },
];

interface ReportsTabProps {
    data: ExecutiveDataPayload;
    onOpenModal?: (reportType: string) => void;
    activeDateRange?: { from: string; to: string } | null;
    isParentLoading?: boolean;
}

const MONTH_OPTIONS = [
    { num: 1, name: 'January', short: 'Jan' },
    { num: 2, name: 'February', short: 'Feb' },
    { num: 3, name: 'March', short: 'Mar' },
    { num: 4, name: 'April', short: 'Apr' },
    { num: 5, name: 'May', short: 'May' },
    { num: 6, name: 'June', short: 'Jun' },
    { num: 7, name: 'July', short: 'Jul' },
    { num: 8, name: 'August', short: 'Aug' },
    { num: 9, name: 'September', short: 'Sep' },
    { num: 10, name: 'October', short: 'Oct' },
    { num: 11, name: 'November', short: 'Nov' },
    { num: 12, name: 'December', short: 'Dec' },
];

const YEAR_OPTIONS = [2022, 2023, 2024, 2025, 2026, 2027, 2028];

export default function ReportsTab({ data, activeDateRange, isParentLoading }: ReportsTabProps) {
    // Current date default (Asia/Manila aligned)
    const now = new Date();
    const defaultYear = now.getFullYear();
    const defaultMonth = now.getMonth() + 1;

    const [filterMode, setFilterMode] = useState<'monthly' | 'range'>('monthly');
    const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
    const [selectedMonth, setSelectedMonth] = useState<number>(defaultMonth);
    const [startYear, setStartYear] = useState<number>(defaultYear);
    const [startMonth, setStartMonth] = useState<number>(defaultMonth);
    const [endYear, setEndYear] = useState<number>(defaultYear);
    const [endMonth, setEndMonth] = useState<number>(defaultMonth);
    const [focusedMonthKey, setFocusedMonthKey] = useState<string>('ALL');

    // Sync with global Executive Date Filter Bar whenever it changes
    useEffect(() => {
        if (activeDateRange?.from) {
            const fromParts = activeDateRange.from.split('-');
            const toParts = (activeDateRange.to || activeDateRange.from).split('-');
            const fY = parseInt(fromParts[0], 10);
            const fM = parseInt(fromParts[1], 10);
            const tY = parseInt(toParts[0], 10);
            const tM = parseInt(toParts[1], 10);

            if (!Number.isNaN(fY) && !Number.isNaN(fM) && !Number.isNaN(tY) && !Number.isNaN(tM)) {
                const isSingle = fY === tY && fM === tM;
                if (isSingle) {
                    setFilterMode('monthly');
                    setSelectedYear(fY);
                    setSelectedMonth(fM);
                    setStartYear(fY);
                    setStartMonth(fM);
                    setEndYear(fY);
                    setEndMonth(fM);
                    setFocusedMonthKey('ALL');
                } else {
                    const startGreater = fY > tY || (fY === tY && fM > tM);
                    const sY = startGreater ? tY : fY;
                    const sM = startGreater ? tM : fM;
                    const eY = startGreater ? fY : tY;
                    const eM = startGreater ? fM : tM;
                    setFilterMode('range');
                    setStartYear(sY);
                    setStartMonth(sM);
                    setEndYear(eY);
                    setEndMonth(eM);
                    setSelectedYear(eY);
                    setSelectedMonth(eM);
                    setFocusedMonthKey('ALL');
                }
                return;
            }
        }

        // Reset back to current Manila month when global filter is cleared
        setFilterMode('monthly');
        setSelectedYear(defaultYear);
        setSelectedMonth(defaultMonth);
        setStartYear(defaultYear);
        setStartMonth(defaultMonth);
        setEndYear(defaultYear);
        setEndMonth(defaultMonth);
        setFocusedMonthKey('ALL');
    }, [activeDateRange, defaultYear, defaultMonth]);

    const handleRangeBoundChange = (which: 'startYear' | 'startMonth' | 'endYear' | 'endMonth', val: number) => {
        let sY = which === 'startYear' ? val : startYear;
        let sM = which === 'startMonth' ? val : startMonth;
        let eY = which === 'endYear' ? val : endYear;
        let eM = which === 'endMonth' ? val : endMonth;

        if (sY > eY || (sY === eY && sM > eM)) {
            if (which === 'startYear' || which === 'startMonth') {
                eY = sY;
                eM = sM;
            } else {
                sY = eY;
                sM = eM;
            }
        }

        setStartYear(sY);
        setStartMonth(sM);
        setEndYear(eY);
        setEndMonth(eM);
        setFocusedMonthKey('ALL');
    };

    const handleStepMonth = (delta: -1 | 1) => {
        let nextM = selectedMonth + delta;
        let nextY = selectedYear;
        if (nextM < 1) {
            nextM = 12;
            nextY = Math.max(2020, nextY - 1);
        } else if (nextM > 12) {
            nextM = 1;
            nextY = Math.min(2035, nextY + 1);
        }
        setSelectedYear(nextY);
        setSelectedMonth(nextM);
    };

    const handleSwitchMode = (mode: 'monthly' | 'range') => {
        if (mode === filterMode) return;
        setFocusedMonthKey('ALL');
        if (mode === 'range') {
            setStartYear(selectedYear);
            setStartMonth(selectedMonth);
            setEndYear(selectedYear);
            setEndMonth(selectedMonth);
        } else {
            setSelectedYear(endYear);
            setSelectedMonth(endMonth);
        }
        setFilterMode(mode);
    };

    const handleResetToCurrentMonth = () => {
        setFilterMode('monthly');
        setSelectedYear(defaultYear);
        setSelectedMonth(defaultMonth);
        setStartYear(defaultYear);
        setStartMonth(defaultMonth);
        setEndYear(defaultYear);
        setEndMonth(defaultMonth);
        setFocusedMonthKey('ALL');
    };

    // Overview state
    const [overviewData, setOverviewData] = useState<any>(null);
    const [isOverviewLoading, setIsOverviewLoading] = useState<boolean>(true);
    const [overviewError, setOverviewError] = useState<string | null>(null);
    const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
    const overviewAbortRef = React.useRef<AbortController | null>(null);
    const overviewReqIdRef = React.useRef<number>(0);
    const hasFetchedInitialOverviewRef = React.useRef<boolean>(false);

    // Debounce search query by 300ms
    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedSearchQuery(searchQuery);
        }, 300);
        return () => clearTimeout(handler);
    }, [searchQuery]);

    // Verification state
    const [verificationToken, setVerificationToken] = useState<string | null>(null);
    const [isVerifyModalOpen, setIsVerifyModalOpen] = useState<boolean>(false);
    const [pendingCategory, setPendingCategory] = useState<any>(null);

    // Active detail view state
    const [activeCategory, setActiveCategory] = useState<string | null>(null);
    const [detailReportData, setDetailReportData] = useState<any>(null);
    const [isDetailLoading, setIsDetailLoading] = useState<boolean>(false);
    const [realtimeReportCategory, setRealtimeReportCategory] = useState<string | null>(null);
    const detailReqIdRef = useRef<number>(0);

    // Helper: get current user session token
    const getSessionToken = () => {
        return (
            user.getSessionToken() ||
            (typeof window !== 'undefined'
                ? localStorage.getItem('session_token') || localStorage.getItem('sc_session_token')
                : '') ||
            ''
        );
    };

    const getPeriodQueryParams = useCallback(
        (respectFocus: boolean) => {
            if (filterMode === 'range') {
                if (respectFocus && focusedMonthKey !== 'ALL') {
                    const [fy, fm] = focusedMonthKey.split('-').map((v) => parseInt(v, 10));
                    if (!Number.isNaN(fy) && !Number.isNaN(fm)) {
                        return `year=${fy}&month=${fm}&startYear=${fy}&startMonth=${fm}&endYear=${fy}&endMonth=${fm}`;
                    }
                }
                return `year=${endYear}&month=${endMonth}&startYear=${startYear}&startMonth=${startMonth}&endYear=${endYear}&endMonth=${endMonth}`;
            }
            return `year=${selectedYear}&month=${selectedMonth}&startYear=${selectedYear}&startMonth=${selectedMonth}&endYear=${selectedYear}&endMonth=${selectedMonth}`;
        },
        [filterMode, focusedMonthKey, selectedYear, selectedMonth, startYear, startMonth, endYear, endMonth]
    );

    // 1. Fetch Overview Structure
    const fetchOverview = useCallback(async () => {
        if (overviewAbortRef.current) {
            overviewAbortRef.current.abort();
        }
        const controller = new AbortController();
        overviewAbortRef.current = controller;
        const reqId = ++overviewReqIdRef.current;

        setIsOverviewLoading(true);
        setOverviewError(null);
        try {
            const token = getSessionToken();
            const qs = getPeriodQueryParams(false);
            const res = await fetch(`/api/executive/reports/overview?${qs}`, {
                headers: {
                    'x-session-token': token,
                },
                signal: controller.signal,
            });

            const json = await res.json();
            if (reqId !== overviewReqIdRef.current) return;

            if (!res.ok || !json.success) {
                setOverviewError(json.error || 'Failed to load report overview.');
                return;
            }

            setOverviewData(json);
        } catch (err: any) {
            if (err?.name === 'AbortError' || reqId !== overviewReqIdRef.current) return;
            setOverviewError('Network error loading monthly report summary.');
        } finally {
            if (reqId === overviewReqIdRef.current) {
                setIsOverviewLoading(false);
            }
        }
    }, [getPeriodQueryParams]);

    useEffect(() => {
        if (!hasFetchedInitialOverviewRef.current) {
            hasFetchedInitialOverviewRef.current = true;
            fetchOverview();
            return () => {
                overviewAbortRef.current?.abort();
            };
        }

        // Show skeleton immediately while debouncing rapid month/range changes
        setIsOverviewLoading(true);
        const timer = setTimeout(() => {
            fetchOverview();
        }, 200);

        return () => {
            clearTimeout(timer);
            overviewAbortRef.current?.abort();
        };
    }, [fetchOverview]);

    // 2. Fetch Detailed Report Data (Triggered only after verification)
    const fetchDetailReport = useCallback(
        async (catId: string, customToken?: string, options?: { silent?: boolean }) => {
            const tokenToUse = customToken || verificationToken;
            if (!tokenToUse) {
                // Must verify password first
                return;
            }

            const isSilent = Boolean(options?.silent);
            const reqId = ++detailReqIdRef.current;

            if (!isSilent) {
                // Open modal immediately in skeleton loading state
                setActiveCategory(catId);
                setDetailReportData(null);
                setIsDetailLoading(true);
            }

            try {
                const sessionToken = getSessionToken();
                const qs = getPeriodQueryParams(true);
                const res = await fetch(
                    `/api/executive/reports/detail?category=${catId}&${qs}`,
                    {
                        headers: {
                            'x-session-token': sessionToken,
                            'x-executive-verification': tokenToUse,
                        },
                    }
                );

                const json = await res.json();
                if (reqId !== detailReqIdRef.current) return;

                if (!res.ok || !json.success) {
                    if (json.needsVerification || res.status === 403) {
                        // Verification expired or missing -> trigger modal
                        setVerificationToken(null);
                        setPendingCategory(overviewData?.categories?.find((c: any) => c.id === catId));
                        setIsVerifyModalOpen(true);
                        setActiveCategory(null);
                        setDetailReportData(null);
                        return;
                    }
                    if (isSilent) {
                        console.warn('Silent report refresh failed:', json.error);
                        return;
                    }
                    setActiveCategory(null);
                    setDetailReportData(null);
                    alert(json.error || 'Failed to fetch confidential report data.');
                    return;
                }

                setDetailReportData(json.report);
            } catch (err) {
                if (reqId !== detailReqIdRef.current) return;
                if (isSilent) {
                    console.warn('Network error during silent report refresh:', err);
                    return;
                }
                setActiveCategory(null);
                setDetailReportData(null);
                alert('Network error retrieving detailed report.');
            } finally {
                if (!isSilent && reqId === detailReqIdRef.current) {
                    setIsDetailLoading(false);
                }
            }
        },
        [getPeriodQueryParams, verificationToken, overviewData]
    );

    // If period changes while viewing a detailed report, refresh it
    useEffect(() => {
        if (activeCategory && verificationToken) {
            fetchDetailReport(activeCategory);
        }
    }, [filterMode, focusedMonthKey, selectedYear, selectedMonth, startYear, startMonth, endYear, endMonth]);

    // Realtime subscription for whichever confidential report modal is currently open
    useEffect(() => {
        if (!activeCategory || !verificationToken) {
            return;
        }

        const tables = REPORT_CATEGORY_TABLES[activeCategory] || [];
        if (tables.length === 0) {
            return;
        }

        let isEffectActive = true;
        let debounceTimer: ReturnType<typeof setTimeout> | null = null;

        const handleTableChange = () => {
            if (!isEffectActive) return;
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                if (isEffectActive) {
                    fetchDetailReport(activeCategory, verificationToken, { silent: true });
                }
            }, 600);
        };

        let channel = supabase.channel(`executive_report_${activeCategory}_${Date.now()}`);
        for (const table of tables) {
            channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, handleTableChange);
        }

        channel.subscribe((status) => {
            if (!isEffectActive) return;
            if (status === 'SUBSCRIBED') {
                setRealtimeReportCategory(activeCategory);
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                setRealtimeReportCategory(null);
            }
        });

        return () => {
            isEffectActive = false;
            if (debounceTimer) clearTimeout(debounceTimer);
            setRealtimeReportCategory(null);
            supabase.removeChannel(channel);
        };
    }, [activeCategory, verificationToken, fetchDetailReport]);

    const isReportRealtimeActive = Boolean(
        activeCategory && verificationToken && realtimeReportCategory === activeCategory
    );

    // 3. Handle Click on Report Card or "Open Report" button:
    // ALWAYS prompts for Executive password verification before releasing report data
    const handleOpenReportClick = (categoryItem: any) => {
        setPendingCategory(categoryItem);
        setIsVerifyModalOpen(true);
    };

    // 4. Handle Successful Verification Callback
    const handleVerificationSuccess = (token: string) => {
        setVerificationToken(token);
        setIsVerifyModalOpen(false);

        if (pendingCategory) {
            fetchDetailReport(pendingCategory.id, token);
        }
    };

    // 5. Handle Returning Back to Overview: clear token so next open prompts for password again
    const handleBackToOverview = () => {
        setActiveCategory(null);
        setDetailReportData(null);
        setPendingCategory(null);
        setVerificationToken(null);
    };

    // Category icon mapper
    const getCategoryIcon = (id: string) => {
        switch (id) {
            case 'inventory':
                return <Box className="w-5 h-5 text-amber-500" />;
            case 'stock-movements':
                return <Truck className="w-5 h-5 text-blue-500" />;
            case 'defectives-replacements':
                return <AlertOctagon className="w-5 h-5 text-rose-500" />;
            case 'procurement':
                return <ShoppingCart className="w-5 h-5 text-purple-500" />;
            case 'suppliers':
                return <Users className="w-5 h-5 text-emerald-500" />;
            case 'purchase-orders':
                return <FileSpreadsheet className="w-5 h-5 text-indigo-500" />;
            case 'po-financial':
                return <span className="w-5 h-5 flex items-center justify-center font-black text-pink-500 text-lg leading-none select-none">₱</span>;
            case 'confidential-sc':
            default:
                return <ShieldAlert className="w-5 h-5 text-rose-600" />;
        }
    };

    // Filter categories for display (using live overview or robust fallback categories)
    const rawCategories = (overviewData?.categories && overviewData.categories.length > 0)
        ? overviewData.categories
        : DEFAULT_REPORT_CATEGORIES;

    const displayedCategories = rawCategories.filter((cat: any) => {
        if (categoryFilter !== 'ALL' && cat.badge !== categoryFilter) {
            return false;
        }
        if (debouncedSearchQuery.trim()) {
            const query = debouncedSearchQuery.toLowerCase().trim();
            const matchesTitle = cat.title.toLowerCase().includes(query);
            const matchesDesc = cat.description.toLowerCase().includes(query);
            const matchesBadge = cat.badge.toLowerCase().includes(query);
            const matchesIndicators = cat.indicators?.some((ind: string) => ind.toLowerCase().includes(query));
            return matchesTitle || matchesDesc || matchesBadge || matchesIndicators;
        }
        return true;
    });

    const showOverviewSkeleton = isOverviewLoading || Boolean(isParentLoading);
    const periodMonths: any[] = overviewData?.period?.months || [];
    const activeFocusedMonthObj = focusedMonthKey !== 'ALL'
        ? periodMonths.find((m) => m.key === focusedMonthKey)
        : null;
    const effectivePeriodLabel = activeFocusedMonthObj?.periodLabel
        || overviewData?.period?.periodLabel
        || (filterMode === 'range'
            ? `${MONTH_OPTIONS[startMonth - 1]?.name} ${startYear} – ${MONTH_OPTIONS[endMonth - 1]?.name} ${endYear} (Asia/Manila)`
            : `${MONTH_OPTIONS[selectedMonth - 1]?.name} ${selectedYear} (Monthly · Asia/Manila)`);
    const activeCardTitle =
        rawCategories.find((c: any) => c.id === activeCategory)?.title ||
        pendingCategory?.title ||
        'Confidential Report';

    // OVERVIEW VIEW: Render Month/Range Selector, Coverage Strip, Skeletons & Summary Cards
    return (
        <div className="space-y-5">
            {/* 1. Header Banner & Monthly / Range Selector */}
            <div className={`${NEU_SURFACE} p-4 sm:p-5 space-y-4`}>
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    {/* Title & Description */}
                    <div className="flex items-start gap-3.5">
                        <div className={`${NEU_ICON_WELL} w-11 h-11 text-pink-500 shrink-0`}>
                            <Lock className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-center flex-wrap gap-2">
                                <h1 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                                    Confidential Monthly Supply Chain Report Center
                                </h1>
                                <span className={`${NEU_WELL} inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold text-pink-600 dark:text-pink-300`}>
                                    <ShieldCheck className="w-3 h-3 text-emerald-500" />
                                    Executive Classified
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Detailed figures, stock movements, and financial statements unlock after Executive password verification.
                            </p>
                        </div>
                    </div>

                    {/* Mode Toggle + Month / Range Selectors */}
                    <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-center">
                        {/* Segmented Control: Monthly vs Month & Year Range */}
                        <div className={`${NEU_WELL} inline-flex items-center p-1 rounded-2xl gap-1`}>
                            <button
                                type="button"
                                onClick={() => handleSwitchMode('monthly')}
                                className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                                    filterMode === 'monthly'
                                        ? 'bg-pink-500 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                Monthly
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSwitchMode('range')}
                                className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                                    filterMode === 'range'
                                        ? 'bg-pink-500 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                Month Range
                            </button>
                        </div>

                        {filterMode === 'monthly' ? (
                            <div className={`${NEU_WELL} flex items-center gap-1 px-2 py-1.5 rounded-2xl`}>
                                <button
                                    type="button"
                                    onClick={() => handleStepMonth(-1)}
                                    className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-pink-600 dark:hover:text-pink-400 cursor-pointer transition-colors"
                                    title="Previous month"
                                    aria-label="Previous month"
                                >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <Calendar className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                                <select
                                    value={selectedMonth}
                                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                                    className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
                                    aria-label="Select reporting month"
                                >
                                    {MONTH_OPTIONS.map((m) => (
                                        <option key={m.num} value={m.num} className="dark:bg-[#161722]">
                                            {m.name}
                                        </option>
                                    ))}
                                </select>

                                <select
                                    value={selectedYear}
                                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                                    className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer border-l border-slate-200/80 dark:border-slate-700/80 pl-1.5"
                                    aria-label="Select reporting year"
                                >
                                    {YEAR_OPTIONS.map((yr) => (
                                        <option key={yr} value={yr} className="dark:bg-[#161722]">
                                            {yr}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    onClick={() => handleStepMonth(1)}
                                    className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-pink-600 dark:hover:text-pink-400 cursor-pointer transition-colors"
                                    title="Next month"
                                    aria-label="Next month"
                                >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        ) : (
                            <div className="flex flex-wrap items-center gap-2">
                                <div className={`${NEU_WELL} flex items-center gap-1.5 px-3 py-1.5 rounded-2xl`}>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">From</span>
                                    <select
                                        value={startMonth}
                                        onChange={(e) => handleRangeBoundChange('startMonth', Number(e.target.value))}
                                        className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
                                        aria-label="Range start month"
                                    >
                                        {MONTH_OPTIONS.map((m) => (
                                            <option key={m.num} value={m.num} className="dark:bg-[#161722]">
                                                {m.short}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        value={startYear}
                                        onChange={(e) => handleRangeBoundChange('startYear', Number(e.target.value))}
                                        className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer border-l border-slate-200/80 dark:border-slate-700/80 pl-1.5"
                                        aria-label="Range start year"
                                    >
                                        {YEAR_OPTIONS.map((yr) => (
                                            <option key={yr} value={yr} className="dark:bg-[#161722]">
                                                {yr}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <span className="text-xs font-bold text-slate-400">→</span>

                                <div className={`${NEU_WELL} flex items-center gap-1.5 px-3 py-1.5 rounded-2xl`}>
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">To</span>
                                    <select
                                        value={endMonth}
                                        onChange={(e) => handleRangeBoundChange('endMonth', Number(e.target.value))}
                                        className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
                                        aria-label="Range end month"
                                    >
                                        {MONTH_OPTIONS.map((m) => (
                                            <option key={m.num} value={m.num} className="dark:bg-[#161722]">
                                                {m.short}
                                            </option>
                                        ))}
                                    </select>
                                    <select
                                        value={endYear}
                                        onChange={(e) => handleRangeBoundChange('endYear', Number(e.target.value))}
                                        className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer border-l border-slate-200/80 dark:border-slate-700/80 pl-1.5"
                                        aria-label="Range end year"
                                    >
                                        {YEAR_OPTIONS.map((yr) => (
                                            <option key={yr} value={yr} className="dark:bg-[#161722]">
                                                {yr}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleResetToCurrentMonth}
                                    className={`${NEU_BTN} px-2.5 py-2 text-[11px] font-bold`}
                                    title="Reset to current month"
                                >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Current Month</span>
                                </button>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={() => fetchOverview()}
                            disabled={showOverviewSkeleton}
                            className={`${NEU_BTN} p-2.5 text-slate-600 dark:text-slate-300 disabled:opacity-50`}
                            title="Refresh period data"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${showOverviewSkeleton ? 'animate-spin text-pink-500' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Reporting Period Label, Monthly Coverage Strip & Category Summary Badge */}
                <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800/80 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-slate-400 dark:text-slate-500 font-medium">Reporting Window:</span>
                            {showOverviewSkeleton ? (
                                <span className="inline-block h-4 w-56 rounded-md bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
                            ) : (
                                <strong className="text-slate-800 dark:text-slate-200 font-mono text-[11px]">
                                    {effectivePeriodLabel}
                                </strong>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            {showOverviewSkeleton ? (
                                <span className="inline-block h-6 w-36 rounded-full bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
                            ) : (
                                <span className={`${NEU_WELL} inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold text-pink-600 dark:text-pink-300`}>
                                    {overviewData?.totalCategories || 8} Categories Available
                                </span>
                            )}
                            {verificationToken && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                                    <ShieldCheck className="w-3 h-3" />
                                    Verified Session Active
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Monthly Coverage Strip */}
                    {showOverviewSkeleton ? (
                        <div className="flex items-center gap-2 flex-wrap pt-1 animate-pulse">
                            <div className="h-6 w-32 rounded-xl bg-slate-200/80 dark:bg-slate-800/80" />
                            <div className="h-6 w-20 rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
                            <div className="h-6 w-20 rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
                            <div className="h-6 w-20 rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
                        </div>
                    ) : filterMode === 'monthly' ? (
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className={`${NEU_WELL} inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-bold text-pink-600 dark:text-pink-300`}>
                                <span className="w-1.5 h-1.5 rounded-full bg-pink-500" />
                                Monthly Report · {MONTH_OPTIONS[selectedMonth - 1]?.name} {selectedYear}
                            </span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                                type="button"
                                onClick={() => setFocusedMonthKey('ALL')}
                                className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                                    focusedMonthKey === 'ALL'
                                        ? 'bg-pink-500 text-white shadow-sm'
                                        : `${NEU_WELL} text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400`
                                }`}
                            >
                                All in Range ({periodMonths.length || 1} {periodMonths.length === 1 ? 'Month' : 'Months'})
                            </button>
                            {periodMonths.map((m: any) => {
                                const isFocused = focusedMonthKey === m.key;
                                return (
                                    <button
                                        key={m.key}
                                        type="button"
                                        onClick={() => setFocusedMonthKey(isFocused ? 'ALL' : m.key)}
                                        className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer ${
                                            isFocused
                                                ? 'bg-pink-500 text-white font-bold shadow-sm'
                                                : `${NEU_WELL} text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400`
                                        }`}
                                        title={isFocused ? 'Show full range' : `Focus reports on ${m.monthName} ${m.year}`}
                                    >
                                        {m.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* 2. Search & Filter Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search report categories..."
                        className={`${NEU_INPUT} w-full pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400`}
                    />
                </div>

                <div className={`${NEU_WELL} inline-flex items-center gap-1 p-1 rounded-2xl overflow-x-auto max-w-full`}>
                    {['ALL', 'Operational', 'Logistics', 'Quality Assurance', 'Procurement', 'Financial Audit', 'Confidential Internal Audit'].map(
                        (badge) => (
                            <button
                                key={badge}
                                type="button"
                                onClick={() => setCategoryFilter(badge)}
                                className={`px-3 py-1.5 rounded-xl text-[10px] font-bold tracking-wider uppercase transition-all whitespace-nowrap cursor-pointer ${
                                    categoryFilter === badge
                                        ? 'bg-pink-500 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {badge === 'ALL' ? 'All Categories' : badge}
                            </button>
                        )
                    )}
                </div>
            </div>

            {overviewError && (
                <div className={`${NEU_WELL} p-3.5 rounded-2xl text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between`}>
                    <p><span className="font-bold">Offline Notice:</span> Showing standard category scope. {overviewError}</p>
                </div>
            )}

            {/* 4. Category Cards Grid (Metadata & Scope Only — No Raw Data Revealed) */}
            {showOverviewSkeleton ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Loading report categories">
                    {Array.from({ length: 8 }).map((_, idx) => (
                        <div
                            key={idx}
                            className={`${NEU_SUBCARD} p-5 flex flex-col justify-between space-y-4 animate-pulse`}
                        >
                            <div className="space-y-3">
                                <div className="flex items-start gap-3">
                                    <div className={`${NEU_ICON_WELL} w-10 h-10 shrink-0`}>
                                        <div className="w-5 h-5 rounded-md bg-slate-200/90 dark:bg-slate-800/90" />
                                    </div>
                                    <div className="flex-1 min-w-0 space-y-2">
                                        <div className="h-2.5 w-20 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                        <div className="h-4 w-3/4 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                                    </div>
                                </div>
                                <div className="space-y-1.5">
                                    <div className="h-3 w-full rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                    <div className="h-3 w-5/6 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                </div>
                                <div className={`${NEU_WELL} p-2.5 rounded-xl flex items-center justify-between`}>
                                    <div className="h-3 w-28 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                    <div className="h-4 w-16 rounded-full bg-slate-200/80 dark:bg-slate-800/80" />
                                </div>
                                <div className="pt-1 space-y-2">
                                    <div className="h-2.5 w-24 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                    <div className="flex flex-wrap gap-1.5">
                                        <div className="h-5 w-24 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
                                        <div className="h-5 w-28 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
                                        <div className="h-5 w-20 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
                                    </div>
                                </div>
                            </div>
                            <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between">
                                <div className="h-3 w-28 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                <div className="h-7 w-24 rounded-xl bg-pink-500/20 dark:bg-pink-500/15" />
                            </div>
                        </div>
                    ))}
                </div>
            ) : displayedCategories.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {displayedCategories.map((card: any) => (
                        <div
                            key={card.id}
                            onClick={() => handleOpenReportClick(card)}
                            className={`${NEU_SUBCARD} p-5 flex flex-col justify-between group space-y-4 cursor-pointer hover:border-pink-300/60 dark:hover:border-pink-800/50 transition-all`}
                        >
                            <div className="space-y-3">
                                {/* Card Header */}
                                <div className="flex items-start gap-3">
                                    <div className={`${NEU_ICON_WELL} w-10 h-10 shrink-0`}>
                                        {getCategoryIcon(card.id)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <span className="text-[9px] font-bold uppercase tracking-wider text-pink-600 dark:text-pink-400 block truncate">
                                            {card.badge}
                                        </span>
                                        <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">
                                            {card.title}
                                        </h2>
                                    </div>
                                </div>

                                {/* Short Scope Description */}
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                                    {card.description}
                                </p>

                                {/* Protected Data Banner */}
                                <div className={`${NEU_WELL} p-2.5 rounded-xl flex items-center justify-between`}>
                                    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                        <Lock className="w-3.5 h-3.5 text-pink-500" />
                                        <span>Figures Classified</span>
                                    </div>
                                    <span className="text-[9px] font-bold uppercase tracking-wider text-pink-600 dark:text-pink-400 bg-pink-500/10 px-2 py-0.5 rounded-full">
                                        Protected
                                    </span>
                                </div>

                                {/* Scope of Covered Metrics */}
                                <div className="pt-1 space-y-1.5">
                                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                        Covered Metrics:
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {card.indicators?.slice(0, 4).map((ind: string, idx: number) => (
                                            <span
                                                key={idx}
                                                className={`${NEU_WELL} inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-lg text-slate-600 dark:text-slate-300`}
                                            >
                                                <span className="w-1 h-1 rounded-full bg-pink-500 shrink-0" />
                                                <span className="truncate max-w-[130px]">{ind}</span>
                                            </span>
                                        ))}
                                        {(card.indicators?.length || 0) > 4 && (
                                            <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 px-1 py-0.5">
                                                +{card.indicators.length - 4} more
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Card Footer: Protected Open Action */}
                            <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between">
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate mr-2">
                                    {activeFocusedMonthObj
                                        ? (card.id === 'inventory' ? activeFocusedMonthObj.cutoffLabel : activeFocusedMonthObj.periodLabel)
                                        : card.periodNote}
                                </span>

                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenReportClick(card);
                                    }}
                                    disabled={isDetailLoading}
                                    className={`${NEU_BTN_PRIMARY} inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs group/btn shrink-0 disabled:opacity-50`}
                                >
                                    <span>Open Report</span>
                                    <ArrowRight className="w-3 h-3 group-hover/btn:translate-x-0.5 transition-transform" />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <div className={`${NEU_SURFACE} py-16 text-center space-y-2`}>
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-300">No report categories match &ldquo;{debouncedSearchQuery}&rdquo;</p>
                    <p className="text-xs text-slate-400">Try searching for keywords like inventory, procurement, defectives, or suppliers.</p>
                    <button
                        type="button"
                        onClick={() => { setSearchQuery(''); setCategoryFilter('ALL'); }}
                        className={`${NEU_BTN} mt-2 px-4 py-1.5 text-xs text-pink-600 dark:text-pink-400`}
                    >
                        Clear search &amp; filters
                    </button>
                </div>
            )}

            {/* 5. Executive Verification Password Modal */}
            <ExecutiveVerificationModal
                isOpen={isVerifyModalOpen}
                onClose={() => {
                    setIsVerifyModalOpen(false);
                    setPendingCategory(null);
                }}
                reportTitle={pendingCategory?.title || 'Confidential Report'}
                onSuccess={handleVerificationSuccess}
            />

            {/* 6. Detailed Confidential Report Table Modal (Viewable after password verification or while loading skeleton) */}
            {activeCategory && (detailReportData || isDetailLoading) && (
                <ReportDetailView
                    reportData={detailReportData}
                    pendingTitle={activeCardTitle}
                    pendingPeriodLabel={effectivePeriodLabel}
                    onBack={handleBackToOverview}
                    onRefresh={() => fetchDetailReport(activeCategory)}
                    isLoading={isDetailLoading}
                    isRealtimeActive={isReportRealtimeActive}
                />
            )}
        </div>
    );
}
