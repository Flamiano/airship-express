'use client';

import React, { memo, useMemo, useState } from 'react';
import { Search, Plus, Package, X, LayoutGrid, List } from 'lucide-react';
import { SearchableDropdown, SearchableDropdownOption } from '../../../components/ui/SearchableDropdown';
import { Pagination } from '../../../components/global/pagination';
import { SkeletonBlock } from '../../../components/ui/SkeletonLoader';
import {
    InventoryItem,
    RequestCartItem,
    NEU_CARD,
    NEU_INSET,
    getAvailability,
} from '../types';

interface InventoryCatalogPanelProps {
    isDataLoading: boolean;
    isRealtimeLive?: boolean;
    searchQuery: string;
    onSearchChange: (val: string) => void;
    categoryFilter: string;
    onCategoryChange: (val: string) => void;
    stockFilter: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';
    onStockFilterChange: (val: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock') => void;
    categories: string[];
    filteredItems: InventoryItem[];
    paginatedItems: InventoryItem[];
    cart: RequestCartItem[];
    currentPage: number;
    totalPages: number;
    pageSize: number;
    onPageChange: (page: number) => void;
    onPageSizeChange: (size: number) => void;
    onAddItem: (item: InventoryItem) => void;
}

export const InventoryCatalogPanel = memo(function InventoryCatalogPanel({
    isDataLoading,
    isRealtimeLive = false,
    searchQuery,
    onSearchChange,
    categoryFilter,
    onCategoryChange,
    stockFilter,
    onStockFilterChange,
    categories,
    filteredItems,
    paginatedItems,
    cart,
    currentPage,
    totalPages,
    pageSize,
    onPageChange,
    onPageSizeChange,
    onAddItem,
}: InventoryCatalogPanelProps) {
    const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
    const categoryFilterOptions: SearchableDropdownOption[] = useMemo(() => {
        return categories.map((c) => ({
            value: c,
            label: c,
            icon: 'fas fa-layer-group',
            badgeTone: 'pink',
        }));
    }, [categories]);

    const cartMap = useMemo(() => {
        const map = new Map<string, RequestCartItem>();
        cart.forEach((c) => map.set(c.key, c));
        return map;
    }, [cart]);

    return (
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* Search & Filters */}
            <div className={`${NEU_CARD} p-4 space-y-3`}>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => onSearchChange(e.target.value)}
                            placeholder="Search inventory items (e.g. Laptop, Bond Paper, Tape)..."
                            className={`${NEU_INSET} w-full pl-10 pr-9 py-2.5 rounded-2xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/40`}
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => onSearchChange('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    <div className="min-w-[220px]">
                        <SearchableDropdown
                            value={categoryFilter}
                            onChange={(val) => onCategoryChange(val || 'all')}
                            options={categoryFilterOptions}
                            allOptionLabel="All Categories"
                            placeholder="All Categories"
                            searchPlaceholder="Search category..."
                            icon="fas fa-layer-group"
                            tone="pink"
                            emptyValue="all"
                            className="w-full"
                        />
                    </div>
                </div>

                <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className={`${NEU_INSET} p-1 rounded-xl flex items-center gap-1 overflow-x-auto`}>
                        {(['all', 'in_stock', 'low_stock', 'out_of_stock'] as const).map((st) => (
                            <button
                                key={st}
                                type="button"
                                onClick={() => onStockFilterChange(st)}
                                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                                    stockFilter === st
                                        ? 'bg-pink-600 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {st === 'all' ? 'All Items' : st === 'in_stock' ? 'Available' : st === 'low_stock' ? 'Low Stock' : 'Out of Stock'}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-center gap-2.5">
                        {isRealtimeLive && (
                            <span
                                className={`${NEU_INSET} inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold text-emerald-600 dark:text-emerald-400`}
                                title="Realtime inventory updates active"
                            >
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                <span>Live</span>
                            </span>
                        )}
                        <span className="text-[11px] font-semibold text-slate-500">
                            {filteredItems.length} item{filteredItems.length === 1 ? '' : 's'} found
                        </span>
                        <div className={`${NEU_INSET} p-1 rounded-xl flex items-center gap-1`}>
                            <button
                                type="button"
                                onClick={() => setViewMode('grid')}
                                title="Grid View"
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    viewMode === 'grid'
                                        ? 'bg-pink-600 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <LayoutGrid className="w-3.5 h-3.5" />
                                <span>Grid</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('table')}
                                title="Table View"
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    viewMode === 'table'
                                        ? 'bg-pink-600 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <List className="w-3.5 h-3.5" />
                                <span>Table</span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Inventory Grid or Table */}
            {isDataLoading ? (
                viewMode === 'grid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                        {Array.from({ length: 6 }).map((_, idx) => (
                            <div key={idx} className={`${NEU_CARD} p-4 flex flex-col justify-between gap-3`}>
                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <SkeletonBlock variant="badge" width={64} />
                                        <SkeletonBlock variant="badge" width={74} />
                                    </div>
                                    <SkeletonBlock variant="text" width="82%" height={16} />
                                    <div className="flex items-center gap-2">
                                        <SkeletonBlock variant="badge" width={88} />
                                        <SkeletonBlock variant="text" width={68} height={12} />
                                    </div>
                                    <SkeletonBlock variant="text" width="95%" height={11} />
                                </div>
                                <SkeletonBlock variant="button" className="w-full h-9 rounded-2xl" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className={`${NEU_CARD} p-4 space-y-2.5`}>
                        {Array.from({ length: 6 }).map((_, idx) => (
                            <div key={idx} className={`${NEU_INSET} p-3 rounded-2xl flex items-center justify-between gap-3`}>
                                <SkeletonBlock variant="text" width="35%" height={14} />
                                <SkeletonBlock variant="badge" width={90} />
                                <SkeletonBlock variant="text" width={70} height={14} />
                                <SkeletonBlock variant="button" width={90} height={30} />
                            </div>
                        ))}
                    </div>
                )
            ) : paginatedItems.length === 0 ? (
                <div className={`${NEU_CARD} p-10 text-center space-y-2`}>
                    <Package className="w-10 h-10 text-slate-400 mx-auto" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                        No matching inventory items found.
                    </p>
                    <p className="text-xs text-slate-500">
                        Can&apos;t find what you need? Use the <strong>&ldquo;Item Not in Inventory?&rdquo;</strong> form on the right side.
                    </p>
                </div>
            ) : (
                <>
                    {viewMode === 'grid' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                            {paginatedItems.map((item) => {
                                const avail = getAvailability(item);
                                const inCartItem = cartMap.get(`inv_${item.id}`);

                                return (
                                    <div key={item.id} className={`${NEU_CARD} p-4 flex flex-col justify-between gap-3`}>
                                        <div className="space-y-2">
                                            <div className="flex items-start justify-between gap-2">
                                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/70 dark:bg-white/5 text-slate-500 border border-slate-200/70 dark:border-white/10">
                                                    {item.item_code || 'ITEM'}
                                                </span>
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                        avail === 'in_stock'
                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                            : avail === 'low_stock'
                                                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                    }`}
                                                >
                                                    {avail === 'in_stock' ? 'Available' : avail === 'low_stock' ? 'Low Stock' : 'Out of Stock'}
                                                </span>
                                            </div>

                                            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white line-clamp-2">
                                                {item.item_name}
                                            </h3>

                                            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                                                <span
                                                    title={item.category || 'General'}
                                                    className="px-2 py-0.5 rounded-full bg-pink-100/80 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300 font-semibold max-w-[140px] sm:max-w-none truncate inline-block"
                                                >
                                                    {item.category || 'General'}
                                                </span>
                                                <span>
                                                    Stock:{' '}
                                                    <strong
                                                        className={
                                                            avail === 'in_stock'
                                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                                : avail === 'low_stock'
                                                                ? 'text-amber-600 dark:text-amber-400'
                                                                : 'text-rose-600 dark:text-rose-400'
                                                        }
                                                    >
                                                        {Number(item.current_stock ?? 0)} {item.unit || 'pcs'}
                                                    </strong>
                                                </span>
                                            </div>

                                            {item.description && (
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                                    {item.description}
                                                </p>
                                            )}
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => onAddItem(item)}
                                            className={`w-full py-2 px-3 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                                                inCartItem
                                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                                                    : 'bg-pink-600 hover:bg-pink-700 text-white shadow-[-1px_-1px_4px_rgba(255,255,255,0.4),_2px_2px_6px_rgba(219,39,119,0.3)]'
                                            }`}
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            <span>
                                                {inCartItem
                                                    ? `Add More (${inCartItem.quantity} in request)`
                                                    : 'Request'}
                                            </span>
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className={`${NEU_CARD} overflow-hidden`}>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse">
                                    <thead className="bg-[#dce3ee]/80 dark:bg-[#121422] border-b border-slate-300/70 dark:border-white/10 text-slate-600 dark:text-slate-400 uppercase text-[10px] font-extrabold tracking-wider">
                                        <tr>
                                            <th className="px-4 py-3.5">Item</th>
                                            <th className="px-4 py-3.5">Category</th>
                                            <th className="px-4 py-3.5">Current Stock</th>
                                            <th className="px-4 py-3.5">Availability</th>
                                            <th className="px-4 py-3.5 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                                        {paginatedItems.map((item) => {
                                            const avail = getAvailability(item);
                                            const inCartItem = cartMap.get(`inv_${item.id}`);

                                            return (
                                                <tr key={item.id} className="hover:bg-white/40 dark:hover:bg-white/[0.02] transition-colors">
                                                    <td className="px-4 py-3 align-middle max-w-[150px] sm:max-w-[240px] md:max-w-none">
                                                        <div
                                                            title={item.item_name}
                                                            className="font-bold text-slate-900 dark:text-white truncate"
                                                        >
                                                            {item.item_name}
                                                        </div>
                                                        <div className="text-[10px] font-mono text-slate-400 truncate">
                                                            {item.item_code || 'ITEM'}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3 align-middle max-w-[120px] sm:max-w-[180px] md:max-w-none">
                                                        <span
                                                            title={item.category || 'General'}
                                                            className="px-2 py-0.5 rounded-full bg-pink-100/80 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300 text-[11px] font-semibold inline-block max-w-full truncate align-bottom"
                                                        >
                                                            {item.category || 'General'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 align-middle whitespace-nowrap font-mono font-bold">
                                                        <span
                                                            className={
                                                                avail === 'in_stock'
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : avail === 'low_stock'
                                                                    ? 'text-amber-600 dark:text-amber-400'
                                                                    : 'text-rose-600 dark:text-rose-400'
                                                            }
                                                        >
                                                            {Number(item.current_stock ?? 0)} {item.unit || 'pcs'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 align-middle whitespace-nowrap">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                avail === 'in_stock'
                                                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                    : avail === 'low_stock'
                                                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                            }`}
                                                        >
                                                            {avail === 'in_stock' ? 'Available' : avail === 'low_stock' ? 'Low Stock' : 'Out of Stock'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                                                        <button
                                                            type="button"
                                                            onClick={() => onAddItem(item)}
                                                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                                                                inCartItem
                                                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                                                                    : 'bg-pink-600 hover:bg-pink-700 text-white shadow-xs'
                                                            }`}
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                            <span>
                                                                {inCartItem
                                                                    ? `Added (${inCartItem.quantity})`
                                                                    : 'Request'}
                                                            </span>
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    <div className={`${NEU_CARD} p-3.5 flex items-center justify-between flex-wrap gap-3`}>
                        <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-xs font-semibold text-slate-500">
                                Showing{' '}
                                <strong className="text-slate-800 dark:text-slate-200">
                                    {filteredItems.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}
                                </strong>
                                –
                                <strong className="text-slate-800 dark:text-slate-200">
                                    {Math.min(currentPage * pageSize, filteredItems.length)}
                                </strong>{' '}
                                of <strong className="text-slate-800 dark:text-slate-200">{filteredItems.length}</strong>
                            </span>
                            <select
                                value={pageSize}
                                onChange={(e) => onPageSizeChange(Number(e.target.value))}
                                className={`${NEU_INSET} px-2.5 py-1 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer`}
                            >
                                <option value={9}>9 / page</option>
                                <option value={12}>12 / page</option>
                                <option value={24}>24 / page</option>
                            </select>
                        </div>
                        <Pagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            onPageChange={onPageChange}
                        />
                    </div>
                </>
            )}
        </div>
    );
});
