// app/(supplyChain)/inventory/components/tabs/InventoryTab.tsx

'use client';

import { useState, memo } from 'react';
import { InventoryItem } from '../../types';
import { calculateItemStatus } from '../../utils/helpers';
import { sanitizeSearch } from '../../../../components/global/sanitize';
import { Pagination } from '../../../../components/global/pagination';
import { TableContentLoader } from '../../../../components/global/Loader';
import { TableRowsSkeleton } from '../../../../components/ui/SkeletonLoader';
import { CrudActionButton } from '../../../../components/ui/CrudActionButton';
import { AppButton } from '../../../../components/ui/AppButton';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import Portal from '../../../../components/client/Portal';
import { StatsCards } from '../common/StatsCards';

interface InventoryTabProps {
    items: InventoryItem[];
    totalItems: number;
    currentPage: number;
    totalPages: number;
    searchTerm: string;
    categoryFilter: string;
    statusFilter: string;
    selectedIds: Set<string>;
    itemsPerPage: number;
    isLoading?: boolean;
    stats?: {
        totalItems?: number;
        lowStock?: number;
        outOfStock?: number;
        categoryCounts?: Record<string, number>;
        lowStockItems?: any[];
    } | null;
    isLoadingStats?: boolean;
    userRole?: string;
    suppliers?: any[];
    onSearchChange: (value: string) => void;
    onCategoryChange: (value: string) => void;
    onStatusChange: (value: string) => void;
    onPageChange: (page: number) => void;
    onSelectAll: () => void;
    onSelect: (id: string) => void;
    onClearFilters: () => void;
    onEdit: (item: InventoryItem) => void;
    onDelete: (id: string, name: string) => void;
    onDeleteMultiple?: () => void;
    onStockIn?: (itemName: string, item?: InventoryItem) => void;
    onStockOut?: (itemName: string) => void;
    onAddItem?: () => void;
    onOrderPO?: (item: InventoryItem) => void;
    onViewPurchaseRequest?: (requestId: string, requestNumber?: string) => void;
}

export const InventoryTab = memo(function InventoryTab({
    items,
    totalItems,
    currentPage,
    totalPages,
    searchTerm,
    categoryFilter,
    statusFilter,
    selectedIds,
    itemsPerPage,
    isLoading = false,
    stats,
    isLoadingStats = false,
    userRole = '',
    suppliers = [],
    onSearchChange,
    onCategoryChange,
    onStatusChange,
    onPageChange,
    onSelectAll,
    onSelect,
    onClearFilters,
    onEdit,
    onDelete,
    onDeleteMultiple,
    onStockIn,
    onStockOut,
    onAddItem,
    onOrderPO,
    onViewPurchaseRequest,
}: InventoryTabProps) {
    const [activeMessageModal, setActiveMessageModal] = useState<{
        title: string;
        itemCode?: string;
        itemName?: string;
        content: string;
        author?: string;
        timestamp?: string;
        type: 'description' | 'override_reason';
    } | null>(null);

    const allSelected = items.length > 0 && selectedIds.size === items.length;
    const someSelected = selectedIds.size > 0 && selectedIds.size < items.length;

    // calculate range
    const startIndex = totalItems === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
    const endIndex = Math.min(currentPage * itemsPerPage, totalItems);

    return (
        <div className="space-y-6">
            <StatsCards
                totalItems={stats?.totalItems ?? totalItems}
                lowStockItems={stats?.lowStock ?? items.filter(i => calculateItemStatus(i.current_stock, i.minimum_stock) === 'low-stock').length}
                outOfStockItems={stats?.outOfStock ?? items.filter(i => calculateItemStatus(i.current_stock, i.minimum_stock) === 'out-of-stock').length}
                availableItems={stats?.totalItems !== undefined
                    ? Math.max(0, (stats.totalItems || 0) - (stats.lowStock || 0) - (stats.outOfStock || 0))
                    : undefined}
                isLoading={isLoadingStats}
                onStatusClick={(status) => {
                    if (statusFilter === status) {
                        onStatusChange('all');
                    } else {
                        onStatusChange(status);
                    }
                }}
                activeStatus={statusFilter}
            />

            <div className="bg-[#f0f3f8] dark:bg-[#161722] rounded-3xl border border-white/90 dark:border-white/[0.08] dark:shadow-[14px_14px_40px_rgba(0,0,0,0.8),-4px_-4px_12px_rgba(255,255,255,0.03)] overflow-hidden transition-colors flex flex-col">
            {/* filter bar */}
            <div className="flex-shrink-0 p-4 sm:p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex flex-wrap items-center gap-3 bg-[#ebf0f7]/70 dark:bg-[#14151e]/60 backdrop-blur-md">
                {/* search bar */}
                <div className="relative flex-1 min-w-[220px] max-w-xs group">
                    <i className="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-pink-500 text-xs pointer-events-none transition-colors"></i>
                    <input
                        className="w-full bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] rounded-2xl px-3.5 py-2.5 pl-9 text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.35),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] focus:outline-none focus:border-pink-500/80 dark:focus:border-pink-500/80 focus:ring-2 focus:ring-pink-500/20 transition-all"
                        placeholder="Search by item name or code..."
                        value={searchTerm}
                        onChange={(e) => onSearchChange(sanitizeSearch(e.target.value))}
                    />
                </div>

                {/* category filter */}
                <div className="relative min-w-[170px] group">
                    <i className="fas fa-filter absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-pink-500 text-xs pointer-events-none transition-colors"></i>
                    <select
                        className="w-full appearance-none bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] rounded-2xl px-3.5 py-2.5 pl-9 pr-8 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.35),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] focus:outline-none focus:border-pink-500/80 dark:focus:border-pink-500/80 focus:ring-2 focus:ring-pink-500/20 transition-all cursor-pointer"
                        value={categoryFilter}
                        onChange={(e) => onCategoryChange(e.target.value)}
                    >
                        <option value="all" className="dark:bg-slate-900">All Categories</option>
                        <option value="Packaging Materials" className="dark:bg-slate-900">Packaging Materials</option>
                        <option value="Warehouse Supplies" className="dark:bg-slate-900">Warehouse Supplies</option>
                        <option value="Equipment" className="dark:bg-slate-900">Equipment</option>
                        <option value="Warehouse Equipment" className="dark:bg-slate-900">Warehouse Equipment</option>
                    </select>
                    <i className="fas fa-chevron-down absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 text-[10px] pointer-events-none"></i>
                </div>

                {/* status filter */}
                <div className="relative min-w-[150px] group">
                    <i className="fas fa-tag absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 group-focus-within:text-pink-500 text-xs pointer-events-none transition-colors"></i>
                    <select
                        className="w-full appearance-none bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] rounded-2xl px-3.5 py-2.5 pl-9 pr-8 text-xs font-semibold text-slate-800 dark:text-slate-100 shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.35),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] focus:outline-none focus:border-pink-500/80 dark:focus:border-pink-500/80 focus:ring-2 focus:ring-pink-500/20 transition-all cursor-pointer"
                        value={statusFilter}
                        onChange={(e) => onStatusChange(e.target.value)}
                    >
                        <option value="all" className="dark:bg-slate-900">All Statuses</option>
                        <option value="available" className="dark:bg-slate-900">Available</option>
                        <option value="low-stock" className="dark:bg-slate-900">Low Stock</option>
                        <option value="out-of-stock" className="dark:bg-slate-900">Out of Stock</option>
                    </select>
                    <i className="fas fa-chevron-down absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 text-[10px] pointer-events-none"></i>
                </div>

                {/* select all button */}
                <button
                    type="button"
                    onClick={onSelectAll}
                    className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer active:scale-95 border ${
                        allSelected
                            ? 'bg-gradient-to-b from-pink-500 to-pink-600 text-white border-pink-400/80 shadow-[0_4px_12px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.4)]'
                            : someSelected
                                ? 'bg-[#ebf0f7] dark:bg-[#14151e] text-pink-600 dark:text-pink-400 border-pink-300/80 dark:border-pink-500/30 shadow-[3px_3px_6px_rgba(166,175,195,0.35),-3px_-3px_6px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_6px_rgba(0,0,0,0.6)]'
                                : 'bg-[#ebf0f7] dark:bg-[#14151e] text-slate-700 dark:text-slate-200 border-white/80 dark:border-white/[0.06] hover:bg-[#e4ebf5] dark:hover:bg-[#1a1b26] shadow-[3px_3px_6px_rgba(166,175,195,0.35),-3px_-3px_6px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_6px_rgba(0,0,0,0.6),-2px_-2px_4px_rgba(255,255,255,0.03)]'
                    }`}
                    title={allSelected ? "Deselect all items" : "Select all items"}
                >
                    <input
                        type="checkbox"
                        checked={allSelected}
                        ref={(input) => {
                            if (input) {
                                input.indeterminate = someSelected;
                            }
                        }}
                        onChange={() => {}}
                        className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-700 text-pink-500 focus:ring-pink-500/20 cursor-pointer pointer-events-none accent-pink-500"
                    />
                    <span>{allSelected ? 'Deselect All' : 'Select All'}</span>
                </button>

                {/* reset filters button */}
                <AppButton
                    type="button"
                    variant="neutral"
                    size="sm"
                    className="ml-auto"
                    onClick={onClearFilters}
                >
                    <i className="fas fa-rotate-left text-xs" />
                    <span>Reset</span>
                </AppButton>

                {selectedIds.size > 0 && (
                    <div className="flex items-center gap-2 animate-in fade-in duration-150">
                        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#14151e] border border-pink-300/80 dark:border-pink-500/40 text-xs font-bold text-pink-600 dark:text-pink-400 shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.25),0_2px_8px_rgba(236,72,153,0.15)]">
                            <i className="fas fa-check-circle text-pink-500"></i>
                            <span>{selectedIds.size} selected</span>
                        </div>
                        {onDeleteMultiple && (
                            <button
                                type="button"
                                onClick={onDeleteMultiple}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 text-xs font-bold transition-colors cursor-pointer shadow-xs active:scale-95"
                                title={`Delete ${selectedIds.size} selected item(s)`}
                            >
                                <i className="fas fa-trash-can text-xs" />
                                <span>Delete Selected</span>
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* table container */}
            <div className="flex-1 overflow-x-auto overflow-y-auto md:max-h-[620px] relative">
                {isLoading && <TableContentLoader />}

                <table className="w-full table-pro border-collapse text-left">
                    <thead className="sticky top-0 z-10 bg-[#ebf0f7]/95 dark:bg-[#14151e]/95 backdrop-blur-md border-b border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 font-extrabold uppercase tracking-wider text-[11px] select-none shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                        <tr>
                            <th className="w-10 px-3.5 py-3.5 text-center">
                                <input
                                    type="checkbox"
                                    checked={allSelected}
                                    ref={(input) => {
                                        if (input) {
                                            input.indeterminate = someSelected;
                                        }
                                    }}
                                    onChange={onSelectAll}
                                    aria-label="Select all inventory items"
                                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-pink-500 focus:ring-pink-500/20 cursor-pointer accent-pink-500 transition-colors"
                                />
                            </th>
                            <th className="hidden md:table-cell w-10 px-2 py-3.5">#</th>
                            <th className="px-3.5 py-3.5 min-w-[110px]">Item Code</th>
                            <th className="px-4 py-3.5 min-w-[200px]">Item Name</th>
                            <th className="px-3.5 py-3.5 min-w-[130px]">Category</th>
                            <th className="px-3.5 py-3.5 min-w-[110px]">Location</th>
                            <th className="px-4 py-3.5 min-w-[120px]">Physical Stock</th>
                            <th className="px-3.5 py-3.5 min-w-[100px] text-center">Exporting</th>
                            <th className="px-3.5 py-3.5 min-w-[120px]">Status</th>
                            <th className="px-4 py-3.5 min-w-[160px]">Latest Activity / PO</th>
                            <th className="px-4 py-3.5 text-right sm:min-w-[110px] sm:w-[110px]">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.04] text-xs">
                        {isLoading ? (
                            <TableRowsSkeleton
                                rows={8}
                                columns={[
                                    { type: 'checkbox', width: 'w-10' },
                                    { type: 'mono', width: 'w-8' },
                                    { type: 'mono', width: 'w-20' },
                                    { type: 'text', width: 'w-40' },
                                    { type: 'badge' },
                                    { type: 'text', width: 'w-20' },
                                    { type: 'mono', width: 'w-20' },
                                    { type: 'badge' },
                                    { type: 'badge' },
                                    { type: 'badge' },
                                    { type: 'actions', align: 'right', width: 'w-[110px]' },
                                ]}
                            />
                        ) : items.length === 0 ? (
                            <tr>
                                <td colSpan={11} className="py-20 text-center text-slate-400 dark:text-slate-500">
                                    <div className="flex flex-col items-center justify-center gap-3">
                                        <div className="w-14 h-14 rounded-2xl bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 flex items-center justify-center text-slate-400 dark:text-slate-500 shadow-inner">
                                            <i className="fas fa-box-open text-2xl"></i>
                                        </div>
                                        <div>
                                            <p className="font-bold text-slate-700 dark:text-slate-200 text-sm">No inventory items found</p>
                                            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Try adjusting your search keywords or active filters</p>
                                        </div>
                                    </div>
                                </td>
                            </tr>
                        ) : (
                            items.map((item, index) => {
                                const isSelected = selectedIds.has(item.id);
                                const po = item.latest_po;
                                const isForced = Boolean(item.force_updated_at || item.force_updated_by || item.force_reason);

                                return (
                                    <tr
                                        key={item.id}
                                        onClick={() => onEdit(item)}
                                        className={`transition-colors duration-150 group cursor-pointer ${isSelected
                                            ? 'bg-pink-50/40 dark:bg-pink-950/20'
                                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                                            }`}
                                    >
                                        {/* checkbox */}
                                        <td data-label="Select" className="px-3.5 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                                            <div className="flex items-center justify-between md:justify-center w-full">
                                                <label className="inline-flex items-center gap-2 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => onSelect(item.id)}
                                                        aria-label={`Select ${item.item_name}`}
                                                        className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-pink-500 focus:ring-pink-500/20 cursor-pointer accent-pink-500 transition-colors"
                                                    />
                                                    <span className="md:hidden text-xs font-semibold text-slate-700 dark:text-slate-200">Select Item</span>
                                                </label>
                                                <span className="md:hidden px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300/60 dark:border-slate-700/60">
                                                    #{(currentPage - 1) * itemsPerPage + index + 1}
                                                </span>
                                            </div>
                                        </td>

                                        {/* row index */}
                                        <td data-label="#" className="hidden md:table-cell px-2 py-3 text-slate-400 dark:text-slate-500 font-mono text-[11px]">
                                            {(currentPage - 1) * itemsPerPage + index + 1}
                                        </td>

                                        {/* item code */}
                                        <td data-label="Item Code" className="px-3.5 py-3 whitespace-nowrap">
                                            <span className="font-mono bg-[#ebf0f7] dark:bg-[#12131b] px-2 py-0.5 rounded-md text-[11px] font-semibold text-slate-700 dark:text-slate-300 border border-white/80 dark:border-white/[0.05] shadow-[inset_1px_1px_2px_rgba(166,175,195,0.25)]">
                                                {item.item_code}
                                            </span>
                                        </td>

                                        {/* item name */}
                                        <td data-label="Item Name" className="px-4 py-3 sm:whitespace-nowrap">
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-slate-900 dark:text-slate-100 hover:text-pink-600 transition-colors">
                                                    {item.item_name}
                                                </span>
                                                {isForced && (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300/60 dark:border-slate-700/60 cursor-help shrink-0"
                                                        title={`OVERRIDE AUDIT:\n• Performed by: ${item.force_updated_by_name || 'Admin'}\n• Timestamp: ${item.force_updated_at ? new Date(item.force_updated_at).toLocaleString() : 'N/A'}\n• Reason: "${item.force_reason || 'Manual override'}"`}
                                                    >
                                                        <i className="fas fa-shield-halved text-[8px] text-slate-500"></i>
                                                        <span>FORCED</span>
                                                    </span>
                                                )}
                                            </div>
                                        </td>

                                        {/* category */}
                                        <td data-label="Category" className="px-3.5 py-3 sm:whitespace-nowrap">
                                            <StatusBadge tone="neutral" size="xs">
                                                {item.category}
                                            </StatusBadge>
                                        </td>

                                        {/* location */}
                                        <td data-label="Location" className="px-3.5 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400 text-xs">
                                            {item.storage_location ? (
                                                <span className="flex items-center gap-1">
                                                    <i className="fas fa-location-dot text-[9px] text-slate-400"></i>
                                                    <span>{item.storage_location}</span>
                                                </span>
                                            ) : (
                                                <span className="text-slate-400 dark:text-slate-500 font-mono text-[11px]">-</span>
                                            )}
                                        </td>

                                        {/* physical stock */}
                                        <td data-label="Physical Stock" className="px-4 py-3 whitespace-nowrap font-mono text-xs">
                                            <span className="font-extrabold text-slate-900 dark:text-slate-100">
                                                {item.current_stock} {item.unit}
                                            </span>
                                            <span className="text-[10px] text-slate-400 dark:text-slate-500 ml-1.5 font-sans">
                                                (Min: {Number(item.minimum_stock) || 0})
                                            </span>
                                        </td>

                                        {/* exporting allocation */}
                                        <td data-label="Exporting" className="px-3.5 py-3 whitespace-nowrap text-center">
                                            {(item.exporting_stock || 0) > 0 ? (
                                                <span 
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#ebf0f7] dark:bg-[#12131b] text-slate-700 dark:text-slate-300 border border-white/80 dark:border-white/[0.05] shadow-inner font-mono"
                                                    title={`Allocated for export: ${item.exporting_stock} ${item.unit}`}
                                                >
                                                    <i className="fas fa-dolly text-[8px] text-slate-400"></i>
                                                    <span>{item.exporting_stock} {item.unit}</span>
                                                </span>
                                            ) : (
                                                <span className="text-slate-400 dark:text-slate-500 font-mono text-[11px]">-</span>
                                            )}
                                        </td>

                                        {/* stock status */}
                                        <td data-label="Status" className="px-3.5 py-3 whitespace-nowrap">
                                            {(() => {
                                                const computedStatus = calculateItemStatus(item.current_stock, item.minimum_stock);
                                                return (
                                                    <StatusBadge
                                                        tone={
                                                            computedStatus === 'available'
                                                                ? 'emerald'
                                                                : computedStatus === 'low-stock'
                                                                    ? 'amber'
                                                                    : 'rose'
                                                        }
                                                        dot
                                                        size="xs"
                                                    >
                                                        {computedStatus === 'available'
                                                            ? 'Available'
                                                            : computedStatus === 'low-stock'
                                                                ? 'Low Stock'
                                                                : 'Out of Stock'}
                                                    </StatusBadge>
                                                );
                                            })()}
                                        </td>

                                        {/* po */}
                                        <td data-label="Latest Activity / PO" className="px-4 py-3 sm:whitespace-nowrap">
                                            {po ? (
                                                po.is_request ? (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (po.request_id && onViewPurchaseRequest) {
                                                                onViewPurchaseRequest(po.request_id, po.request_number);
                                                            }
                                                        }}
                                                        className="group/pr cursor-pointer focus:outline-none inline-flex"
                                                        title="Click to view purchase request details"
                                                    >
                                                        <StatusBadge
                                                            tone="neutral"
                                                            size="xs"
                                                        >
                                                            <span className="font-mono">{po.request_number}</span>
                                                            <span className="opacity-75">({po.status})</span>
                                                            <i className="fas fa-external-link-alt text-[8px] ml-1 opacity-60 group-hover/pr:opacity-100 transition-opacity"></i>
                                                        </StatusBadge>
                                                    </button>
                                                ) : (
                                                    <div className="flex items-center gap-2">
                                                        <StatusBadge
                                                            tone="neutral"
                                                            size="xs"
                                                        >
                                                            <span className="font-mono">{po.po_number}</span>
                                                            <span className="opacity-75">• {po.status}</span>
                                                        </StatusBadge>
                                                        {po.quantity_ordered && po.quantity_ordered > 0 && (
                                                            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                                                {po.quantity_received || 0}/{po.quantity_ordered}
                                                            </span>
                                                        )}
                                                    </div>
                                                )
                                            ) : (
                                                <span className="text-slate-400 dark:text-slate-500 font-mono text-[11px]">-</span>
                                            )}
                                        </td>

                                        {/* actions */}
                                        <td data-label="Actions" className="px-4 py-3 text-right sm:whitespace-nowrap sm:min-w-[110px] sm:w-[110px] w-full" onClick={(e) => e.stopPropagation()}>
                                            <div className="flex items-center justify-end gap-1.5 flex-nowrap w-full">
                                                <CrudActionButton
                                                    action="edit"
                                                    ariaLabel={`Edit ${item.item_name}`}
                                                    title="Edit Item"
                                                    onClick={() => onEdit(item)}
                                                />
                                                <CrudActionButton
                                                    action="delete"
                                                    ariaLabel={`Delete ${item.item_name}`}
                                                    title="Delete Item"
                                                    onClick={() => onDelete(item.id, item.item_name)}
                                                />
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* pagination */}
            <div className="flex-shrink-0 p-4 border-t border-slate-200/60 dark:border-white/[0.06] bg-[#ebf0f7]/70 dark:bg-[#14151e]/60 backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Showing <span className="font-extrabold text-slate-900 dark:text-slate-100">{startIndex}</span> to{' '}
                    <span className="font-extrabold text-slate-900 dark:text-slate-100">{endIndex}</span> of{' '}
                    <span className="font-extrabold text-slate-900 dark:text-slate-100">{totalItems}</span> items
                </span>
                <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    onPageChange={onPageChange}
                />
            </div>

            {/* message modal */}
            {activeMessageModal && (
                <Portal>
                    <div
                        className="fixed inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md z-[100] flex items-center justify-center p-4 animate-in fade-in duration-200"
                        onClick={() => setActiveMessageModal(null)}
                    >
                        <div
                            className="bg-[#f0f3f8] dark:bg-[#161722] border border-white/90 dark:border-white/[0.08] rounded-3xl max-w-md w-full p-6 animate-in zoom-in-95 duration-200 space-y-4"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between pb-3 border-b border-slate-200/60 dark:border-white/[0.06]">
                                <div className="flex items-center gap-3">
                                    <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-sm border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.35),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.9)] ${
                                        activeMessageModal.type === 'override_reason'
                                            ? 'bg-[#ebf0f7] dark:bg-[#14151e] text-amber-600 dark:text-amber-400'
                                            : 'bg-[#ebf0f7] dark:bg-[#14151e] text-pink-600 dark:text-pink-400'
                                    }`}>
                                        <i className={`fas ${activeMessageModal.type === 'override_reason' ? 'fa-shield-alt' : 'fa-comment-alt'}`}></i>
                                    </div>
                                    <div>
                                        <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                                            {activeMessageModal.title}
                                        </h3>
                                        {activeMessageModal.itemName && (
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                                {activeMessageModal.itemName} <span className="font-mono text-pink-600 dark:text-pink-400">({activeMessageModal.itemCode})</span>
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <AppButton
                                    type="button"
                                    variant="neutral"
                                    size="icon-sm"
                                    onClick={() => setActiveMessageModal(null)}
                                    aria-label="Close modal"
                                >
                                    <i className="fas fa-times text-xs"></i>
                                </AppButton>
                            </div>

                            <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.3),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] space-y-3">
                                {activeMessageModal.author && (
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200/60 dark:border-slate-800/80 pb-2">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                            <i className="fas fa-user-shield text-amber-500"></i>
                                            {activeMessageModal.author}
                                        </span>
                                        {activeMessageModal.timestamp && (
                                            <span className="font-mono text-[10px] text-slate-400">
                                                {activeMessageModal.timestamp}
                                            </span>
                                        )}
                                    </div>
                                )}
                                <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap font-medium">
                                    {activeMessageModal.content}
                                </p>
                            </div>

                            <div className="flex justify-end pt-1">
                                <AppButton
                                    type="button"
                                    variant="neutral"
                                    size="md"
                                    onClick={() => setActiveMessageModal(null)}
                                >
                                    Close
                                </AppButton>
                            </div>
                        </div>
                    </div>
                </Portal>
            )}
            </div>
        </div>
    );
});
