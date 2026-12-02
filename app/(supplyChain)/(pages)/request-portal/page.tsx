'use client';

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { ShoppingCart, Package, LogOut, Building2, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { SkeletonBlock } from '../../components/ui/SkeletonLoader';
import { useDebounce } from '../../hooks/useDebounce';
import {
    TOKEN_KEY,
    NEU_CARD,
    NEU_INSET,
    NEU_BTN,
    RequesterProfile,
    InventoryItem,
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

    const [user, setUser] = useState<RequesterProfile | null>(null);
    const [isAuthLoading, setIsAuthLoading] = useState(true);
    const [isDataLoading, setIsDataLoading] = useState(true);

    const urlTab = searchParams?.get('tab');
    const [activeTab, setActiveTab] = useState<'browse' | 'requests'>(
        urlTab === 'requests' ? 'requests' : 'browse'
    );
    const [viewingRequest, setViewingRequest] = useState<any | null>(null);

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
    const [isSubmitting, setIsSubmitting] = useState(false);

    const todayStr = new Date().toISOString().split('T')[0];

    useEffect(() => {
        if (urlTab === 'requests') setActiveTab('requests');
        else if (urlTab === 'browse') setActiveTab('browse');
    }, [urlTab]);

    const handleTabChange = useCallback(
        (tab: 'browse' | 'requests') => {
            setActiveTab(tab);
            try {
                const params = new URLSearchParams(searchParams?.toString() || '');
                params.set('tab', tab);
                window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
            } catch {
                // ignore
            }
        },
        [pathname, searchParams]
    );

    const loadPortalData = useCallback(async (token: string) => {
        setIsDataLoading(true);
        try {
            const res = await fetch('/api/request-portal/data', {
                headers: { Authorization: `Bearer ${token}` },
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to load portal data');
            setInventoryItems(data.items || []);
            setCategories(data.categories || []);
            setMyRequests(data.myRequests || []);
        } catch (err: any) {
            toast.error(err?.message || 'Could not load inventory catalog.');
        } finally {
            setIsDataLoading(false);
        }
    }, []);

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
            })
            .catch(() => {
                localStorage.removeItem(TOKEN_KEY);
                router.replace('/request-login');
            });
    }, [router, loadPortalData]);

    const handleSignOut = useCallback(() => {
        localStorage.removeItem(TOKEN_KEY);
        toast.success('Signed out');
        router.push('/request-login');
    }, [router]);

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
                await loadPortalData(token);
                handleTabChange('requests');
            } catch (err: any) {
                toast.error(err?.message || 'Submission failed.', { id: toastId });
            } finally {
                setIsSubmitting(false);
            }
        },
        [cart, priority, urgencyReason, neededByDate, todayStr, purpose, router, loadPortalData, handleTabChange]
    );

    if (isAuthLoading) {
        return (
            <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] p-4 sm:p-6 lg:p-8">
                <div className="max-w-[1440px] mx-auto space-y-6">
                    <div className={`${NEU_CARD} p-5 flex items-center justify-between gap-4`}>
                        <div className="flex items-center gap-3.5">
                            <SkeletonBlock variant="rounded" width={48} height={48} className="rounded-2xl" />
                            <div className="space-y-2">
                                <SkeletonBlock variant="text" width={220} height={18} />
                                <SkeletonBlock variant="text" width={160} height={12} />
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <SkeletonBlock variant="rounded" width={180} height={38} className="rounded-2xl" />
                            <SkeletonBlock variant="rounded" width={90} height={38} className="rounded-2xl" />
                        </div>
                    </div>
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
        <div className="min-h-screen bgCard bg-[#ebf0f7] dark:bg-[#0f111a] text-slate-800 dark:text-slate-100 p-4 sm:p-6 lg:p-8">
            <div className="max-w-[1440px] mx-auto space-y-6">
                <header className={`${NEU_CARD} p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4`}>
                    <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-pink-600 text-white flex items-center justify-center shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.4)] shrink-0">
                            <ShoppingCart className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                                Department Item Request Portal
                            </h1>
                            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap mt-0.5">
                                <span className="font-bold text-slate-700 dark:text-slate-200">{user?.display_name}</span>
                                <span>•</span>
                                <span className="inline-flex items-center gap-1 text-pink-600 dark:text-pink-400 font-bold">
                                    <Building2 className="w-3 h-3" />
                                    {user?.department || 'General'}
                                </span>
                                {user?.position && (
                                    <>
                                        <span>•</span>
                                        <span>{user.position}</span>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        <div className={`${NEU_INSET} p-1.5 rounded-2xl flex items-center gap-1`}>
                            <button
                                type="button"
                                onClick={() => handleTabChange('browse')}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                                    activeTab === 'browse'
                                        ? 'bg-pink-600 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <Package className="w-3.5 h-3.5" />
                                <span>Browse &amp; Request</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => handleTabChange('requests')}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                                    activeTab === 'requests'
                                        ? 'bg-pink-600 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <FileText className="w-3.5 h-3.5" />
                                <span>My Dept Requests ({myRequests.length})</span>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleSignOut}
                            className={`${NEU_BTN} px-3.5 py-2.5 rounded-2xl text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5 cursor-pointer`}
                        >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Sign Out</span>
                        </button>
                    </div>
                </header>

                {activeTab === 'browse' ? (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pb-24 lg:pb-0">
                        <InventoryCatalogPanel
                            isDataLoading={isDataLoading}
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
                            todayStr={todayStr}
                            isSubmitting={isSubmitting}
                            onSubmit={handleSubmitRequest}
                        />
                    </div>
                ) : (
                    <MyRequestsTable
                        departmentLabel={user?.department || 'Department'}
                        isDataLoading={isDataLoading}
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
