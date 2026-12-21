'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import Image from 'next/image';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { Package, LogOut, Building2, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { SkeletonBlock } from '../../components/ui/SkeletonLoader';
import { useConfirm } from '../../components/ui/ConfirmModal';
import {
    Navbar,
    NavBody,
    MobileNav,
    MobileNavHeader,
    MobileNavMenu,
    MobileNavToggle,
} from '../../components/ui/resizable-navbar';
import ThemeToggle from '../../../components/ThemeToggle';
import { cn } from '../../lib/utils';
import { useDebounce } from '../../hooks/useDebounce';
import { supabase } from '../../lib/services/client/supabase';
import {
    TOKEN_KEY,
    NEU_CARD,
    NEU_INSET,
    NEU_BTN,
    RequesterProfile,
    InventoryItem,
    FtmBranchOption,
    RequestCartItem,
    getAvailability,
    getRequestStatusBucket,
} from './types';
import { InventoryCatalogPanel } from './components/InventoryCatalogPanel';
import { RequestCartSidebar } from './components/RequestCartSidebar';
import { MyRequestsTable } from './components/MyRequestsTable';
import { RequestDetailModal } from './components/RequestDetailModal';

function RequestPortalContent() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { confirm } = useConfirm();

    const [user, setUser] = useState<RequesterProfile | null>(null);
    const [isAuthLoading, setIsAuthLoading] = useState(true);
    const [isDataLoading, setIsDataLoading] = useState(true);

    const urlTab = searchParams?.get('tab');
    const [activeTab, setActiveTab] = useState<'browse' | 'requests'>(
        urlTab === 'requests' ? 'requests' : 'browse'
    );
    const [viewingRequest, setViewingRequest] = useState<any | null>(null);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isRealtimeLive, setIsRealtimeLive] = useState(false);

    const latestFetchIdRef = useRef(0);
    const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const getInitials = (name?: string | null): string => {
        if (!name || !name.trim()) return 'U';
        const parts = name.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
        return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    };

    const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
    const [categories, setCategories] = useState<string[]>([]);
    const [myRequests, setMyRequests] = useState<any[]>([]);

    // Catalog filters & pagination
    const [searchQuery, setSearchQuery] = useState('');
    const debouncedSearchQuery = useDebounce(searchQuery, 300);
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock'>('all');
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(12);

    // My Requests search, status filter & pagination
    const [myReqSearch, setMyReqSearch] = useState('');
    const debouncedMyReqSearch = useDebounce(myReqSearch, 300);
    const [myReqStatusFilter, setMyReqStatusFilter] = useState<'all' | 'pending' | 'po_created' | 'rejected' | 'completed'>('all');
    const [myReqPage, setMyReqPage] = useState(1);
    const myReqPageSize = 8;

    // Request Cart & Form state
    const [cart, setCart] = useState<RequestCartItem[]>([]);
    const [priority, setPriority] = useState<'Normal' | 'Urgent' | 'Critical'>('Normal');
    const [urgencyReason, setUrgencyReason] = useState('');
    const [neededByDate, setNeededByDate] = useState('');
    const [purpose, setPurpose] = useState('');
    const [branch, setBranch] = useState('');
    const [deliveryLocation, setDeliveryLocation] = useState('');
    const [branches, setBranches] = useState<FtmBranchOption[]>([]);
    const [isBranchesLoading, setIsBranchesLoading] = useState(false);
    const [branchesError, setBranchesError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const todayStr = new Date().toISOString().split('T')[0];

    useEffect(() => {
        if (urlTab === 'requests') setActiveTab('requests');
        else if (urlTab === 'browse') setActiveTab('browse');
    }, [urlTab]);

    const loadPortalData = useCallback(async (token: string, options?: { silent?: boolean }) => {
        const silent = Boolean(options?.silent);
        const reqId = ++latestFetchIdRef.current;

        if (!silent) {
            setIsDataLoading(true);
        }

        try {
            const res = await fetch('/api/request-portal/data', {
                headers: { Authorization: `Bearer ${token}` },
                cache: 'no-store',
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to load portal data');

            if (reqId !== latestFetchIdRef.current) return;

            const nextRequests: Array<Record<string, unknown>> = Array.isArray(data.myRequests) ? data.myRequests : [];
            setInventoryItems(data.items || []);
            setCategories(data.categories || []);
            setMyRequests(nextRequests);
            setViewingRequest((prev: Record<string, unknown> | null) => {
                if (!prev?.id) return prev;
                return nextRequests.find((r) => r.id === prev.id) || prev;
            });
        } catch (err: unknown) {
            if (!silent) {
                const msg = err instanceof Error ? err.message : 'Could not load inventory catalog.';
                toast.error(msg || 'Could not load inventory catalog.');
            }
        } finally {
            if (reqId === latestFetchIdRef.current) {
                setIsDataLoading(false);
            }
        }
    }, []);

    const loadBranches = useCallback(async (token: string) => {
        setIsBranchesLoading(true);
        setBranchesError(null);
        try {
            const res = await fetch('/api/request-portal/branches', {
                headers: { Authorization: `Bearer ${token}` },
                cache: 'no-store',
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to load branches.');
            setBranches(Array.isArray(data.branches) ? data.branches : []);
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Unable to load branches.';
            setBranchesError(msg);
        } finally {
            setIsBranchesLoading(false);
        }
    }, []);

    const handleRetryBranches = useCallback(() => {
        const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
        if (token) {
            loadBranches(token);
        }
    }, [loadBranches]);

    const scheduleSilentRefresh = useCallback(() => {
        if (realtimeTimerRef.current) {
            clearTimeout(realtimeTimerRef.current);
        }
        realtimeTimerRef.current = setTimeout(() => {
            const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
            if (token) {
                loadPortalData(token, { silent: true });
            }
        }, 300);
    }, [loadPortalData]);

    const handleTabChange = useCallback(
        (tab: 'browse' | 'requests', options?: { skipRefresh?: boolean }) => {
            setActiveTab(tab);
            try {
                const params = new URLSearchParams(searchParams?.toString() || '');
                params.set('tab', tab);
                window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
            } catch {
                // ignore
            }
            if (!options?.skipRefresh) {
                const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
                if (token) {
                    loadPortalData(token, { silent: true });
                }
            }
        },
        [pathname, searchParams, loadPortalData]
    );

    useEffect(() => {
        const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
        if (!token) {
            router.replace('/request-login');
            return;
        }

        fetch('/api/request-portal/auth', {
            headers: { Authorization: `Bearer ${token}` },
        })
            .then((res) => res.json())
            .then((data) => {
                if (!data.authenticated || !data.user) {
                    localStorage.removeItem(TOKEN_KEY);
                    router.replace('/request-login');
                    return;
                }
                setUser(data.user);
                setIsAuthLoading(false);
                loadPortalData(token);
                loadBranches(token);
            })
            .catch(() => {
                localStorage.removeItem(TOKEN_KEY);
                router.replace('/request-login');
            });
    }, [router, loadPortalData, loadBranches]);

    // Realtime updates for catalog items, categories, and department purchase requests
    useEffect(() => {
        if (!user) return;

        const channelName = `request_portal_realtime_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const channel = supabase
            .channel(channelName)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'inventory_items' },
                () => {
                    scheduleSilentRefresh();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'suppliers' },
                () => {
                    scheduleSilentRefresh();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'purchase_requests' },
                () => {
                    scheduleSilentRefresh();
                }
            )
            .subscribe((status) => {
                setIsRealtimeLive(status === 'SUBSCRIBED');
            });

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                scheduleSilentRefresh();
            }
        };

        const handleOnline = () => {
            scheduleSilentRefresh();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('online', handleOnline);

        return () => {
            if (realtimeTimerRef.current) {
                clearTimeout(realtimeTimerRef.current);
                realtimeTimerRef.current = null;
            }
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('online', handleOnline);
            setIsRealtimeLive(false);
            supabase.removeChannel(channel);
        };
    }, [user, scheduleSilentRefresh]);

    const handleSignOut = useCallback(async () => {
        const confirmed = await confirm({
            title: 'Sign Out',
            message: 'Are you sure you want to sign out of the Request Portal?',
            confirmText: 'Sign Out',
            cancelText: 'Cancel',
            confirmVariant: 'danger',
        });
        if (!confirmed) return;

        localStorage.removeItem(TOKEN_KEY);
        toast.success('Signed out');
        router.push('/request-login');
    }, [confirm, router]);

    const filteredItems = useMemo(() => {
        return inventoryItems.filter((item) => {
            if (categoryFilter !== 'all' && (item.category || '').trim() !== categoryFilter) {
                return false;
            }
            const avail = getAvailability(item);
            if (stockFilter !== 'all' && avail !== stockFilter) {
                return false;
            }
            if (debouncedSearchQuery.trim()) {
                const q = debouncedSearchQuery.toLowerCase();
                return (
                    (item.item_name || '').toLowerCase().includes(q) ||
                    (item.item_code || '').toLowerCase().includes(q) ||
                    (item.category || '').toLowerCase().includes(q) ||
                    (item.description || '').toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [inventoryItems, categoryFilter, stockFilter, debouncedSearchQuery]);

    useEffect(() => {
        setCurrentPage(1);
    }, [debouncedSearchQuery, categoryFilter, stockFilter, pageSize]);

    const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedItems = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return filteredItems.slice(start, start + pageSize);
    }, [filteredItems, safePage, pageSize]);

    const filteredMyRequests = useMemo(() => {
        return myRequests.filter((req) => {
            const bucket = getRequestStatusBucket(req.status);
            if (myReqStatusFilter !== 'all' && bucket !== myReqStatusFilter) return false;

            if (debouncedMyReqSearch.trim()) {
                const q = debouncedMyReqSearch.toLowerCase();
                const itemsText = Array.isArray(req.items)
                    ? req.items.map((i: any) => i.name || '').join(' ').toLowerCase()
                    : '';
                return (
                    (req.request_number || '').toLowerCase().includes(q) ||
                    (req.requested_by || '').toLowerCase().includes(q) ||
                    (req.department || '').toLowerCase().includes(q) ||
                    (req.branch || '').toLowerCase().includes(q) ||
                    (req.delivery_location || '').toLowerCase().includes(q) ||
                    (req.requested_for || '').toLowerCase().includes(q) ||
                    (req.status || '').toLowerCase().includes(q) ||
                    (req.purpose || '').toLowerCase().includes(q) ||
                    itemsText.includes(q)
                );
            }
            return true;
        });
    }, [myRequests, myReqStatusFilter, debouncedMyReqSearch]);

    useEffect(() => {
        setMyReqPage(1);
    }, [debouncedMyReqSearch, myReqStatusFilter]);

    const myReqTotalPages = Math.max(1, Math.ceil(filteredMyRequests.length / myReqPageSize));
    const safeMyReqPage = Math.min(myReqPage, myReqTotalPages);
    const paginatedMyRequests = useMemo(() => {
        const start = (safeMyReqPage - 1) * myReqPageSize;
        return filteredMyRequests.slice(start, start + myReqPageSize);
    }, [filteredMyRequests, safeMyReqPage]);

    const handleAddInventoryItem = useCallback((item: InventoryItem) => {
        const key = `inv_${item.id}`;
        setCart((prev) => {
            const existing = prev.find((c) => c.key === key);
            if (existing) {
                return prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + 1 } : c));
            }
            return [
                ...prev,
                {
                    key,
                    inventory_item_id: item.id,
                    name: item.item_name,
                    category: item.category || 'General',
                    quantity: 1,
                    unit: item.unit || 'pcs',
                    specs: '',
                    isCustom: false,
                },
            ];
        });
        toast.success(`Added "${item.item_name}" to your request`);
    }, []);

    const handleAddCustomCartItem = useCallback((item: RequestCartItem) => {
        setCart((prev) => [...prev, item]);
    }, []);

    const handleUpdateCartQty = useCallback((key: string, delta: number) => {
        setCart((prev) =>
            prev
                .map((c) => (c.key === key ? { ...c, quantity: Math.max(0, c.quantity + delta) } : c))
                .filter((c) => c.quantity > 0)
        );
    }, []);

    const handleUpdateCartSpecs = useCallback((key: string, specs: string) => {
        setCart((prev) => prev.map((c) => (c.key === key ? { ...c, specs } : c)));
    }, []);

    const handleRemoveCartItem = useCallback((key: string) => {
        setCart((prev) => prev.filter((c) => c.key !== key));
    }, []);

    const handleClearCart = useCallback(() => setCart([]), []);

    const handleRefreshRequests = useCallback(() => {
        const token = localStorage.getItem(TOKEN_KEY);
        if (token) loadPortalData(token);
    }, [loadPortalData]);

    const handleSubmitRequest = useCallback(
        async (e: React.FormEvent) => {
            e.preventDefault();
            if (cart.length === 0) {
                toast.warning('Add at least one item from the inventory or the unlisted item form.');
                return;
            }
            if (!branch.trim()) {
                toast.warning('Please select a branch.');
                return;
            }
            if (!deliveryLocation.trim()) {
                toast.warning('Please enter the location.');
                return;
            }
            if (priority !== 'Normal' && !urgencyReason.trim()) {
                toast.warning('Please provide an urgency reason for Urgent/Critical requests.');
                return;
            }
            if (neededByDate && neededByDate < todayStr) {
                toast.warning('Needed By Date cannot be in the past.');
                return;
            }

            const token = localStorage.getItem(TOKEN_KEY);
            if (!token) {
                router.replace('/request-login');
                return;
            }

            const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
            const confirmed = await confirm({
                title: 'Submit Department Request',
                message: `Submit ${cart.length} item${cart.length === 1 ? '' : 's'} (${totalQty} total qty) with ${priority} priority?`,
                confirmText: 'Submit Request',
                cancelText: 'Review',
                confirmVariant: 'pink',
            });
            if (!confirmed) return;

            setIsSubmitting(true);
            const toastId = toast.loading('Submitting department request...');
            try {
                const res = await fetch('/api/request-portal/data', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                        items: cart.map((c) => ({
                            name: c.name,
                            category: c.category,
                            quantity: c.quantity,
                            unit: c.unit,
                            specs: c.specs,
                        })),
                        priority,
                        urgency_reason: urgencyReason.trim(),
                        needed_by_date: neededByDate || undefined,
                        purpose: purpose.trim(),
                        branch: branch.trim(),
                        delivery_location: deliveryLocation.trim(),
                    }),
                });

                const data = await res.json();
                if (!res.ok) throw new Error(data.message || 'Failed to submit request');

                toast.success(data.message || 'Request submitted successfully!', { id: toastId });
                setCart([]);
                setPriority('Normal');
                setUrgencyReason('');
                setNeededByDate('');
                setPurpose('');
                setBranch('');
                setDeliveryLocation('');
                if (realtimeTimerRef.current) {
                    clearTimeout(realtimeTimerRef.current);
                    realtimeTimerRef.current = null;
                }
                await loadPortalData(token, { silent: true });
                handleTabChange('requests', { skipRefresh: true });
            } catch (err: any) {
                toast.error(err?.message || 'Submission failed.', { id: toastId });
            } finally {
                setIsSubmitting(false);
            }
        },
        [cart, priority, urgencyReason, neededByDate, todayStr, purpose, branch, deliveryLocation, confirm, router, loadPortalData, handleTabChange]
    );

    if (isAuthLoading) {
        return (
            <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] px-4 pb-4 pt-20 sm:px-6 sm:pb-6 sm:pt-24 lg:px-8 lg:pb-8 lg:pt-24">
                <div className="fixed inset-x-0 top-0 z-40 px-2 sm:px-6">
                    <div className={`${NEU_CARD} max-w-[1440px] mx-auto px-4 xl:px-6 py-2.5 flex items-center justify-between gap-4 rounded-[1.25rem]`}>
                        <div className="flex items-center gap-2.5">
                            <SkeletonBlock variant="rounded" width={36} height={36} className="rounded-xl" />
                            <SkeletonBlock variant="text" width={110} height={16} />
                        </div>
                        <div className="hidden lg:flex items-center gap-2">
                            <SkeletonBlock variant="rounded" width={150} height={34} className="rounded-full" />
                            <SkeletonBlock variant="rounded" width={160} height={34} className="rounded-full" />
                        </div>
                        <div className="flex items-center gap-2">
                            <SkeletonBlock variant="rounded" width={90} height={34} className="rounded-full" />
                        </div>
                    </div>
                </div>
                <div className="max-w-[1440px] mx-auto space-y-6">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
                            <div className={`${NEU_CARD} p-4 space-y-3`}>
                                <div className="flex gap-3">
                                    <SkeletonBlock variant="rounded" className="flex-1 h-10 rounded-2xl" />
                                    <SkeletonBlock variant="rounded" width={210} height={40} className="rounded-2xl" />
                                </div>
                                <SkeletonBlock variant="rounded" width={280} height={30} className="rounded-xl" />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                                {Array.from({ length: 6 }).map((_, i) => (
                                    <div key={i} className={`${NEU_CARD} p-4 space-y-3`}>
                                        <div className="flex justify-between">
                                            <SkeletonBlock variant="badge" width={60} />
                                            <SkeletonBlock variant="badge" width={72} />
                                        </div>
                                        <SkeletonBlock variant="text" width="80%" height={16} />
                                        <SkeletonBlock variant="text" width="55%" height={12} />
                                        <SkeletonBlock variant="button" className="w-full h-9 rounded-2xl" />
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="lg:col-span-5 xl:col-span-4 space-y-4">
                            <div className={`${NEU_CARD} p-5 space-y-3`}>
                                <SkeletonBlock variant="text" width="60%" height={16} />
                                <SkeletonBlock variant="rounded" className="w-full h-10 rounded-xl" />
                                <SkeletonBlock variant="rounded" className="w-full h-10 rounded-xl" />
                                <SkeletonBlock variant="button" className="w-full h-10 rounded-xl" />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] text-slate-800 dark:text-slate-100 px-4 pb-4 pt-24 sm:px-6 sm:pb-6 sm:pt-24 lg:px-8 lg:pb-8 lg:pt-24">
            <Navbar className="top-0">
                <NavBody visible={false}>
                    <button
                        type="button"
                        onClick={() => handleTabChange('browse')}
                        className="flex items-center gap-2.5 group shrink-0 focus:outline-none cursor-pointer"
                    >
                        <Image
                            src="/images/logo-remove-bg.png"
                            alt="Airship Express"
                            width={40}
                            height={40}
                            priority
                            className="transition-all duration-300 object-contain dark:brightness-0 dark:invert"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm tracking-tight whitespace-nowrap">
                            Airship <span className="text-pink-500 dark:text-pink-400">Express</span>
                        </span>
                    </button>

                    <div className="hidden lg:flex items-center justify-center gap-1.5 p-1 rounded-full bg-[#ebf0f7]/90 dark:bg-[#14151c]/90 shadow-[inset_2px_2px_5px_rgba(166,175,195,0.4),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.65),inset_-1px_-1px_4px_rgba(255,255,255,0.05)] border border-slate-200/50 dark:border-slate-800/60 shrink-0">
                        <button
                            type="button"
                            onClick={() => handleTabChange('browse')}
                            className={cn(
                                'flex items-center gap-1.5 px-4 py-1.5 text-xs xl:text-sm font-semibold transition-all duration-200 rounded-full border whitespace-nowrap cursor-pointer active:scale-95',
                                activeTab === 'browse'
                                    ? 'text-white bg-gradient-to-b from-pink-500 to-pink-600 border-pink-400/80 dark:border-pink-500/80 shadow-[0_4px_14px_rgba(236,72,153,0.45),inset_0_1px_1.5px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.25)] font-bold'
                                    : 'text-slate-700 dark:text-slate-200 bg-[#f0f3f8] dark:bg-[#1d1e28] border-white/70 dark:border-[#2a2b38] hover:bg-[#e8edf5] dark:hover:bg-[#232533] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9),inset_0_1px_1px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04),inset_0_1px_1px_rgba(255,255,255,0.06)]'
                            )}
                        >
                            <Package className={cn('w-3.5 h-3.5', activeTab === 'browse' ? 'text-white' : 'text-slate-400 dark:text-slate-400')} />
                            <span>Browse &amp; Request</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTabChange('requests')}
                            className={cn(
                                'flex items-center gap-1.5 px-4 py-1.5 text-xs xl:text-sm font-semibold transition-all duration-200 rounded-full border whitespace-nowrap cursor-pointer active:scale-95',
                                activeTab === 'requests'
                                    ? 'text-white bg-gradient-to-b from-pink-500 to-pink-600 border-pink-400/80 dark:border-pink-500/80 shadow-[0_4px_14px_rgba(236,72,153,0.45),inset_0_1px_1.5px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.25)] font-bold'
                                    : 'text-slate-700 dark:text-slate-200 bg-[#f0f3f8] dark:bg-[#1d1e28] border-white/70 dark:border-[#2a2b38] hover:bg-[#e8edf5] dark:hover:bg-[#232533] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9),inset_0_1px_1px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04),inset_0_1px_1px_rgba(255,255,255,0.06)]'
                            )}
                        >
                            <FileText className={cn('w-3.5 h-3.5', activeTab === 'requests' ? 'text-white' : 'text-slate-400 dark:text-slate-400')} />
                            <span>My Dept Requests ({myRequests.length})</span>
                        </button>
                    </div>

                    <div className="hidden lg:flex items-center gap-2 xl:gap-2.5 shrink-0">
                        <div className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-[#f0f3f8] dark:bg-[#1d1e28] border border-white/80 dark:border-[#2a2b38] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04)]">
                            <span className="flex items-center justify-center h-7 w-7 rounded-full bg-gradient-to-tr from-pink-500 to-rose-400 text-white text-[11px] font-bold select-none shrink-0">
                                {getInitials(user?.display_name)}
                            </span>
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 max-w-[120px] truncate">
                                    {user?.display_name}
                                </span>
                                {user?.department && user.department.trim().toLowerCase() !== 'general' && (
                                    <span className="text-[11px] font-semibold text-pink-600 dark:text-pink-400 whitespace-nowrap">
                                        • {user.department}
                                    </span>
                                )}
                            </div>
                        </div>

                        <ThemeToggle />

                        <button
                            type="button"
                            onClick={handleSignOut}
                            title="Sign Out"
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold text-white bg-pink-500 hover:bg-pink-600 active:bg-pink-700 border border-pink-400/80 dark:border-pink-500/80 shadow-[0_3px_10px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.4)] transition-all duration-200 cursor-pointer active:scale-95"
                        >
                            <LogOut className="h-3.5 w-3.5 shrink-0" />
                            <span>Sign Out</span>
                        </button>
                    </div>
                </NavBody>

                <MobileNav visible={false}>
                    <MobileNavHeader>
                        <button
                            type="button"
                            onClick={() => {
                                handleTabChange('browse');
                                setIsMobileMenuOpen(false);
                            }}
                            className="flex items-center gap-2.5 group cursor-pointer"
                        >
                            <Image
                                src="/images/logo-remove-bg.png"
                                alt="Airship Express"
                                width={36}
                                height={36}
                                priority
                                className="h-auto w-auto transition-all duration-300 object-contain dark:brightness-0 dark:invert"
                            />
                            <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm tracking-tight whitespace-nowrap">
                                Airship <span className="text-pink-500 dark:text-pink-400">Express</span>
                            </span>
                        </button>

                        <div className="flex items-center gap-2">
                            <ThemeToggle />
                            <MobileNavToggle
                                isOpen={isMobileMenuOpen}
                                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                            />
                        </div>
                    </MobileNavHeader>

                    <MobileNavMenu isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)}>
                        <div className="flex flex-col h-full bg-[#f0f3f8] dark:bg-[#191a24]">
                            <div className="flex-shrink-0 px-4 py-3 border-b border-slate-200/60 dark:border-slate-800">
                                <div className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] border border-white/80 dark:border-[#2c2d3c] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.65),inset_-1px_-1px_4px_rgba(255,255,255,0.05)]">
                                    <div className="flex items-center justify-center h-10 w-10 rounded-full bg-gradient-to-tr from-pink-500 to-rose-400 text-white text-sm font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] select-none shrink-0">
                                        {getInitials(user?.display_name)}
                                    </div>
                                    <div className="flex flex-col min-w-0">
                                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                            {user?.display_name}
                                        </span>
                                        {(user?.department || user?.position) && (
                                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                                                {user?.department && user.department.trim().toLowerCase() !== 'general' && (
                                                    <span className="inline-flex items-center gap-1 text-pink-600 dark:text-pink-400 font-semibold">
                                                        <Building2 className="w-3 h-3" />
                                                        {user.department}
                                                    </span>
                                                )}
                                                {user?.department && user.department.trim().toLowerCase() !== 'general' && user?.position && (
                                                    <span>•</span>
                                                )}
                                                {user?.position && <span>{user.position}</span>}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleTabChange('browse');
                                        setIsMobileMenuOpen(false);
                                    }}
                                    className={cn(
                                        'flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer',
                                        activeTab === 'browse'
                                            ? 'text-white bg-gradient-to-r from-pink-500 to-pink-600 border border-pink-400/80 shadow-[0_3px_10px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.45)] font-semibold'
                                            : 'text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-[#f0f3f8]/70 dark:bg-[#1d1e28]/70 border border-white/60 dark:border-[#2a2b38]/60 shadow-[2px_2px_5px_rgba(166,175,195,0.25),-2px_-2px_5px_rgba(255,255,255,0.8)] dark:shadow-[2px_2px_5px_rgba(0,0,0,0.5),-1px_-1px_3px_rgba(255,255,255,0.03)]'
                                    )}
                                >
                                    <Package className={cn('w-4 h-4', activeTab === 'browse' ? 'text-white' : 'text-slate-500 dark:text-slate-400')} />
                                    <span>Browse &amp; Request</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        handleTabChange('requests');
                                        setIsMobileMenuOpen(false);
                                    }}
                                    className={cn(
                                        'flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer',
                                        activeTab === 'requests'
                                            ? 'text-white bg-gradient-to-r from-pink-500 to-pink-600 border border-pink-400/80 shadow-[0_3px_10px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.45)] font-semibold'
                                            : 'text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-[#f0f3f8]/70 dark:bg-[#1d1e28]/70 border border-white/60 dark:border-[#2a2b38]/60 shadow-[2px_2px_5px_rgba(166,175,195,0.25),-2px_-2px_5px_rgba(255,255,255,0.8)] dark:shadow-[2px_2px_5px_rgba(0,0,0,0.5),-1px_-1px_3px_rgba(255,255,255,0.03)]'
                                    )}
                                >
                                    <FileText className={cn('w-4 h-4', activeTab === 'requests' ? 'text-white' : 'text-slate-500 dark:text-slate-400')} />
                                    <span>My Dept Requests ({myRequests.length})</span>
                                </button>
                            </div>

                            <div className="flex-shrink-0 p-4 border-t border-slate-200/60 dark:border-slate-800 bg-[#f0f3f8]/95 dark:bg-[#191a24]/95 backdrop-blur-sm">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsMobileMenuOpen(false);
                                        handleSignOut();
                                    }}
                                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-xs sm:text-sm font-bold text-white bg-pink-500 hover:bg-pink-600 active:bg-pink-700 border border-pink-400/80 dark:border-pink-500/80 shadow-[0_3px_10px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.4)] transition-all duration-200 cursor-pointer active:scale-95"
                                >
                                    <LogOut className="h-4 w-4 shrink-0" />
                                    <span>Sign Out</span>
                                </button>
                            </div>
                        </div>
                    </MobileNavMenu>
                </MobileNav>
            </Navbar>

            <div className="max-w-[1440px] mx-auto space-y-6">

                {activeTab === 'browse' ? (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pb-24 lg:pb-0">
                        <InventoryCatalogPanel
                            isDataLoading={isDataLoading}
                            isRealtimeLive={isRealtimeLive}
                            searchQuery={searchQuery}
                            onSearchChange={setSearchQuery}
                            categoryFilter={categoryFilter}
                            onCategoryChange={setCategoryFilter}
                            stockFilter={stockFilter}
                            onStockFilterChange={setStockFilter}
                            categories={categories}
                            filteredItems={filteredItems}
                            paginatedItems={paginatedItems}
                            cart={cart}
                            currentPage={safePage}
                            totalPages={totalPages}
                            pageSize={pageSize}
                            onPageChange={setCurrentPage}
                            onPageSizeChange={setPageSize}
                            onAddItem={handleAddInventoryItem}
                        />
                        <RequestCartSidebar
                            inventoryItems={inventoryItems}
                            categories={categories}
                            cart={cart}
                            onAddInventoryItem={handleAddInventoryItem}
                            onAddCustomCartItem={handleAddCustomCartItem}
                            onUpdateCartQty={handleUpdateCartQty}
                            onUpdateCartSpecs={handleUpdateCartSpecs}
                            onRemoveCartItem={handleRemoveCartItem}
                            onClearCart={handleClearCart}
                            priority={priority}
                            onPriorityChange={setPriority}
                            urgencyReason={urgencyReason}
                            onUrgencyReasonChange={setUrgencyReason}
                            neededByDate={neededByDate}
                            onNeededByDateChange={setNeededByDate}
                            purpose={purpose}
                            onPurposeChange={setPurpose}
                            branch={branch}
                            onBranchChange={setBranch}
                            deliveryLocation={deliveryLocation}
                            onDeliveryLocationChange={setDeliveryLocation}
                            branches={branches}
                            isBranchesLoading={isBranchesLoading}
                            branchesError={branchesError}
                            onRetryBranches={handleRetryBranches}
                            todayStr={todayStr}
                            isSubmitting={isSubmitting}
                            onSubmit={handleSubmitRequest}
                        />
                    </div>
                ) : (
                    <MyRequestsTable
                        departmentLabel={user?.department || 'Department'}
                        isDataLoading={isDataLoading}
                        isRealtimeLive={isRealtimeLive}
                        searchQuery={myReqSearch}
                        onSearchChange={setMyReqSearch}
                        statusFilter={myReqStatusFilter}
                        onStatusFilterChange={setMyReqStatusFilter}
                        filteredRequests={filteredMyRequests}
                        paginatedRequests={paginatedMyRequests}
                        currentPage={safeMyReqPage}
                        totalPages={myReqTotalPages}
                        pageSize={myReqPageSize}
                        onPageChange={setMyReqPage}
                        onRefresh={handleRefreshRequests}
                        onViewRequest={setViewingRequest}
                    />
                )}
            </div>

            <RequestDetailModal
                request={viewingRequest}
                onClose={() => setViewingRequest(null)}
            />
        </div>
    );
}

export default function RequestPortalPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] p-6 flex items-center justify-center">
                    <div className="w-8 h-8 rounded-full border-2 border-pink-600 border-t-transparent animate-spin" />
                </div>
            }
        >
            <RequestPortalContent />
        </Suspense>
    );
}
