'use client';

import React, { useState, useMemo, useEffect, memo } from 'react';
import {
    ShoppingCart,
    Plus,
    Minus,
    Trash2,
    Send,
    RefreshCw,
    AlertTriangle,
    PlusCircle,
    ChevronDown,
    ChevronUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { SearchableDropdown, SearchableDropdownOption } from '../../../components/ui/SearchableDropdown';
import { useDebounce } from '../../../hooks/useDebounce';
import {
    InventoryItem,
    FtmBranchOption,
    RequestCartItem,
    NEU_CARD,
    NEU_INSET,
    NEU_BTN,
    UNIT_OPTIONS,
} from '../types';

interface RequestCartSidebarProps {
    inventoryItems: InventoryItem[];
    categories: string[];
    cart: RequestCartItem[];
    onAddInventoryItem: (item: InventoryItem) => void;
    onAddCustomCartItem: (item: RequestCartItem) => void;
    onUpdateCartQty: (key: string, delta: number) => void;
    onUpdateCartSpecs: (key: string, specs: string) => void;
    onRemoveCartItem: (key: string) => void;
    onClearCart: () => void;
    priority: 'Normal' | 'Urgent' | 'Critical';
    onPriorityChange: (val: 'Normal' | 'Urgent' | 'Critical') => void;
    urgencyReason: string;
    onUrgencyReasonChange: (val: string) => void;
    neededByDate: string;
    onNeededByDateChange: (val: string) => void;
    purpose: string;
    onPurposeChange: (val: string) => void;
    branch: string;
    onBranchChange: (val: string) => void;
    deliveryLocation: string;
    onDeliveryLocationChange: (val: string) => void;
    branches: FtmBranchOption[];
    isBranchesLoading?: boolean;
    branchesError?: string | null;
    onRetryBranches?: () => void;
    todayStr: string;
    isSubmitting: boolean;
    onSubmit: (e: React.FormEvent) => void;
}

export const RequestCartSidebar = memo(function RequestCartSidebar({
    inventoryItems,
    categories,
    cart,
    onAddInventoryItem,
    onAddCustomCartItem,
    onUpdateCartQty,
    onUpdateCartSpecs,
    onRemoveCartItem,
    onClearCart,
    priority,
    onPriorityChange,
    urgencyReason,
    onUrgencyReasonChange,
    neededByDate,
    onNeededByDateChange,
    purpose,
    onPurposeChange,
    branch,
    onBranchChange,
    deliveryLocation,
    onDeliveryLocationChange,
    branches,
    isBranchesLoading = false,
    branchesError = null,
    onRetryBranches,
    todayStr,
    isSubmitting,
    onSubmit,
}: RequestCartSidebarProps) {
    const [isMobileOpen, setIsMobileOpen] = useState(false);

    // Prevent background page scrolling while the mobile floating form drawer is open
    useEffect(() => {
        if (!isMobileOpen) return;
        const prevBodyOverflow = document.body.style.overflow;
        const prevHtmlOverflow = document.documentElement.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prevBodyOverflow;
            document.documentElement.style.overflow = prevHtmlOverflow;
        };
    }, [isMobileOpen]);
    const [showCustomForm, setShowCustomForm] = useState(true);
    const [customName, setCustomName] = useState('');
    const debouncedCustomName = useDebounce(customName, 250);
    const [showCustomSuggestions, setShowCustomSuggestions] = useState(false);
    const [customCategory, setCustomCategory] = useState('');
    const [customCategoryText, setCustomCategoryText] = useState('');
    const [customQty, setCustomQty] = useState(1);
    const [customUnit, setCustomUnit] = useState('pcs');
    const [customSpecs, setCustomSpecs] = useState('');

    const branchOptions: SearchableDropdownOption[] = useMemo(() => {
        return branches.map((b) => ({
            value: b.branch_name,
            label: b.branch_name,
            subLabel: [
                b.branch_code,
                b.branch_address || [b.barangay, b.city_municipality].filter(Boolean).join(', '),
            ]
                .filter(Boolean)
                .join(' • '),
            icon: 'fas fa-building',
            badgeTone: 'pink' as const,
        }));
    }, [branches]);

    const handleBranchSelect = (selectedBranchName: string) => {
        onBranchChange(selectedBranchName);
        if (!selectedBranchName) {
            onDeliveryLocationChange('');
            return;
        }
        const matched = branches.find(
            (b) => b.branch_name.toLowerCase() === selectedBranchName.toLowerCase()
        );
        if (matched) {
            const autoLocation =
                matched.branch_address ||
                [matched.barangay, matched.city_municipality].filter(Boolean).join(', ');
            onDeliveryLocationChange(autoLocation);
        }
    };

    const customCategoryOptions: SearchableDropdownOption[] = useMemo(() => {
        return [
            ...categories.map((c) => ({
                value: c,
                label: c,
                icon: 'fas fa-layer-group',
                badgeTone: 'pink' as const,
            })),
            {
                value: '__other__',
                label: '+ Other (Custom Category)',
                icon: 'fas fa-plus-circle',
                badgeTone: 'amber' as const,
            },
        ];
    }, [categories]);

    const matchingInventorySuggestions = useMemo(() => {
        const q = debouncedCustomName.trim().toLowerCase();
        if (q.length < 2) return [];
        return inventoryItems
            .filter(
                (item) =>
                    (item.item_name || '').toLowerCase().includes(q) ||
                    (item.item_code || '').toLowerCase().includes(q)
            )
            .slice(0, 5);
    }, [debouncedCustomName, inventoryItems]);

    const handleAddCustomItem = () => {
        if (!customName.trim()) {
            toast.warning('Please enter the item name.');
            return;
        }
        const effectiveCat =
            customCategory === '__other__' ? customCategoryText.trim() : customCategory.trim();
        if (!effectiveCat) {
            toast.warning('Please select or specify a category.');
            return;
        }
        if (customQty <= 0) {
            toast.warning('Quantity must be at least 1.');
            return;
        }

        const key = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        onAddCustomCartItem({
            key,
            name: customName.trim(),
            category: effectiveCat,
            quantity: Number(customQty),
            unit: customUnit || 'pcs',
            specs: customSpecs.trim(),
            isCustom: true,
        });

        setCustomName('');
        setCustomCategory('');
        setCustomCategoryText('');
        setCustomQty(1);
        setCustomUnit('pcs');
        setCustomSpecs('');
        toast.success('Custom unlisted item added to your request!');
    };

    return (
        <>
            {/* Mobile Floating Minimized Bar (< lg) */}
            {!isMobileOpen && (
                <div className="fixed bottom-4 inset-x-4 z-40 lg:hidden animate-in slide-in-from-bottom-3 duration-200">
                    <button
                        type="button"
                        onClick={() => setIsMobileOpen(true)}
                        className="w-full px-4 py-3.5 rounded-2xl bg-pink-600 hover:bg-pink-700 text-white shadow-[0_8px_24px_rgba(219,39,119,0.4)] flex items-center justify-between gap-3 cursor-pointer transition-all active:scale-98"
                    >
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                                <ShoppingCart className="w-4 h-4" />
                            </div>
                            <div className="text-left">
                                <div className="text-xs font-black leading-tight">
                                    Request Form &amp; List
                                </div>
                                <div className="text-[10px] text-pink-100 font-medium">
                                    {cart.length === 0
                                        ? 'Tap to add unlisted item or view cart'
                                        : `${cart.length} item${cart.length === 1 ? '' : 's'} ready to submit`}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            {cart.length > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-white text-pink-600 text-[11px] font-black">
                                    {cart.length}
                                </span>
                            )}
                            <ChevronUp className="w-4 h-4" />
                        </div>
                    </button>
                </div>
            )}

            {/* Mobile Backdrop when expanded */}
            {isMobileOpen && (
                <div
                    onClick={() => setIsMobileOpen(false)}
                    className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden animate-in fade-in duration-150"
                />
            )}

            {/* Responsive Container: Floating Drawer on Mobile, Sticky Sidebar on Desktop */}
            <div
                data-lenis-prevent
                className={
                    isMobileOpen
                        ? 'fixed inset-0 z-50 bg-[#ebf0f7] dark:bg-[#0f111a] rounded-none p-4 sm:p-6 overflow-y-auto space-y-4 lg:static lg:inset-auto lg:z-auto lg:bg-transparent lg:dark:bg-transparent lg:p-0 lg:overflow-visible lg:col-span-5 xl:col-span-4 lg:sticky lg:top-6 animate-in slide-in-from-bottom-4 duration-200'
                        : 'hidden lg:block lg:col-span-5 xl:col-span-4 space-y-4 lg:sticky lg:top-6'
                }
            >
                {/* Mobile Drawer Header with Minimize Button */}
                <div className="flex items-center justify-between pb-2 border-b border-slate-300/60 dark:border-white/10 lg:hidden">
                    <div className="flex items-center gap-2">
                        <ShoppingCart className="w-4 h-4 text-pink-600" />
                        <span className="text-sm font-black text-slate-900 dark:text-white">
                            Request Form &amp; List ({cart.length})
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsMobileOpen(false)}
                        className={`${NEU_BTN} px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer`}
                    >
                        <ChevronDown className="w-4 h-4 text-pink-600" />
                        <span>Minimize</span>
                    </button>
                </div>
            {/* Unlisted / Custom Item Form */}
            <div className={`${NEU_CARD} p-4 sm:p-5 space-y-3`}>
                <button
                    type="button"
                    onClick={() => setShowCustomForm(!showCustomForm)}
                    className="w-full flex items-center justify-between text-left cursor-pointer"
                >
                    <div className="flex items-center gap-2">
                        <PlusCircle className="w-4 h-4 text-pink-600" />
                        <div>
                            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                                Item Not in Inventory?
                            </h3>
                            <p className="text-[10px] text-slate-500">
                                Request an unlisted or custom item
                            </p>
                        </div>
                    </div>
                    {showCustomForm ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                </button>

                {showCustomForm && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-300/60 dark:border-white/10">
                        <div className="relative">
                            <input
                                type="text"
                                value={customName}
                                onFocus={() => setShowCustomSuggestions(true)}
                                onBlur={() => setTimeout(() => setShowCustomSuggestions(false), 150)}
                                onChange={(e) => {
                                    setCustomName(e.target.value);
                                    setShowCustomSuggestions(true);
                                }}
                                placeholder="Item Name (e.g. Ergonomic Chair) *"
                                className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40`}
                            />

                            {showCustomSuggestions && matchingInventorySuggestions.length > 0 && (
                                <div className="absolute left-0 right-0 top-full mt-1 z-50 p-1.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#161826] border border-pink-300/80 dark:border-pink-800/60 shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_6px_14px_rgba(0,0,0,0.18)] dark:shadow-[0_10px_25px_rgba(0,0,0,0.6)] space-y-1 max-h-48 overflow-y-auto">
                                    <div className="px-2 py-1 text-[10px] font-bold text-pink-600 dark:text-pink-400 flex items-center gap-1">
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                        <span>Already in inventory — click to request:</span>
                                    </div>
                                    {matchingInventorySuggestions.map((match) => (
                                        <button
                                            key={match.id}
                                            type="button"
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                onAddInventoryItem(match);
                                                setCustomName('');
                                                setShowCustomSuggestions(false);
                                            }}
                                            className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-white/90 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                                    {match.item_name}
                                                </p>
                                                <p className="text-[10px] text-slate-500 truncate">
                                                    {match.category || 'General'} • Stock: <strong>{Number(match.current_stock ?? 0)} {match.unit || 'pcs'}</strong>
                                                </p>
                                            </div>
                                            <span className="px-2 py-0.5 rounded-lg bg-pink-600 text-white text-[10px] font-bold shrink-0">
                                                Request
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <SearchableDropdown
                            value={customCategory}
                            onChange={(val) => setCustomCategory(val)}
                            options={customCategoryOptions}
                            hideAllOption
                            placeholder="-- Select Category * --"
                            searchPlaceholder="Search category..."
                            icon="fas fa-layer-group"
                            tone="pink"
                            emptyValue=""
                            className="w-full"
                        />

                        {customCategory === '__other__' && (
                            <input
                                type="text"
                                value={customCategoryText}
                                onChange={(e) => setCustomCategoryText(e.target.value)}
                                placeholder="Specify Custom Category *"
                                className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-semibold border-pink-400 focus:outline-none`}
                            />
                        )}

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">Qty *</label>
                                <input
                                    type="number"
                                    min={1}
                                    value={customQty}
                                    onChange={(e) => setCustomQty(Math.max(1, Number(e.target.value) || 1))}
                                    className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none`}
                                />
                            </div>
                            <div>
                                <label className="text-[10px] font-bold text-slate-500 block mb-0.5">Unit</label>
                                <select
                                    value={customUnit}
                                    onChange={(e) => setCustomUnit(e.target.value)}
                                    className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none cursor-pointer`}
                                >
                                    {UNIT_OPTIONS.map((u) => (
                                        <option key={u} value={u}>{u}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <input
                            type="text"
                            value={customSpecs}
                            onChange={(e) => setCustomSpecs(e.target.value)}
                            placeholder="Specs / Brand / Notes (optional)"
                            className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none`}
                        />

                        <button
                            type="button"
                            onClick={handleAddCustomItem}
                            className={`${NEU_BTN} w-full py-2 rounded-xl text-xs font-bold text-pink-600 dark:text-pink-400 flex items-center justify-center gap-1.5 cursor-pointer`}
                        >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Unlisted Item to Request</span>
                        </button>
                    </div>
                )}
            </div>

            {/* Request Cart & Submission Form */}
            <form onSubmit={onSubmit} className={`${NEU_CARD} p-4 sm:p-5 space-y-4`}>
                <div className="flex items-center justify-between border-b border-slate-300/60 dark:border-white/10 pb-3">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <ShoppingCart className="w-4 h-4 text-pink-600" />
                        <span>Your Request List ({cart.length})</span>
                    </h3>
                    {cart.length > 0 && (
                        <button
                            type="button"
                            onClick={onClearCart}
                            className="text-[11px] font-bold text-rose-500 hover:text-rose-600 cursor-pointer"
                        >
                            Clear All
                        </button>
                    )}
                </div>

                {cart.length === 0 ? (
                    <div className={`${NEU_INSET} p-5 rounded-2xl text-center text-xs text-slate-500 space-y-1`}>
                        <p className="font-semibold">Your request list is empty.</p>
                        <p className="text-[11px]">Click <strong>Request</strong> on any inventory item or add an unlisted item above.</p>
                    </div>
                ) : (
                    <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                        {cart.map((c) => (
                            <div key={c.key} className={`${NEU_INSET} p-3 rounded-2xl space-y-2`}>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                                {c.name}
                                            </span>
                                            {c.isCustom && (
                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                                    Unlisted
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[10px] text-slate-500">{c.category} • {c.unit}</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onRemoveCartItem(c.key)}
                                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => onUpdateCartQty(c.key, -1)}
                                            className={`${NEU_BTN} w-6 h-6 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer`}
                                        >
                                            <Minus className="w-3 h-3" />
                                        </button>
                                        <span className="w-8 text-center font-mono text-xs font-black">
                                            {c.quantity}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => onUpdateCartQty(c.key, 1)}
                                            className={`${NEU_BTN} w-6 h-6 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer`}
                                        >
                                            <Plus className="w-3 h-3" />
                                        </button>
                                    </div>

                                    <input
                                        type="text"
                                        value={c.specs}
                                        onChange={(e) => onUpdateCartSpecs(c.key, e.target.value)}
                                        placeholder="Notes/specs..."
                                        className="flex-1 bg-white/60 dark:bg-black/20 rounded-lg px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none"
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                <div className="space-y-2.5 pt-2 border-t border-slate-300/60 dark:border-white/10">
                    <div className="space-y-2.5">
                        <div>
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">Branch *</label>
                            {!isBranchesLoading && branches.length === 0 && branchesError ? (
                                <div className="space-y-1.5">
                                    <input
                                        type="text"
                                        required
                                        value={branch}
                                        onChange={(e) => onBranchChange(e.target.value)}
                                        placeholder="e.g. Manila HQ"
                                        className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none`}
                                    />
                                    <div className="flex items-center justify-between gap-2 text-[10px] text-amber-600 dark:text-amber-400">
                                        <span className="truncate">Could not load branches list.</span>
                                        {onRetryBranches && (
                                            <button
                                                type="button"
                                                onClick={onRetryBranches}
                                                className="font-bold underline hover:text-amber-700 dark:hover:text-amber-300 shrink-0 cursor-pointer"
                                            >
                                                Retry loading branches
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <SearchableDropdown
                                    value={branch}
                                    onChange={handleBranchSelect}
                                    options={branchOptions}
                                    hideAllOption
                                    disabled={isBranchesLoading && branches.length === 0}
                                    placeholder={isBranchesLoading ? 'Loading branches...' : '-- Select Branch * --'}
                                    searchPlaceholder="Search branch, code, or address..."
                                    icon="fas fa-building"
                                    tone="pink"
                                    emptyValue=""
                                    className="w-full"
                                />
                            )}
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-0.5">
                                <label className="text-[10px] font-bold text-slate-500">Location *</label>
                                {branch && deliveryLocation && (
                                    <span className="text-[10px] font-semibold text-pink-600 dark:text-pink-400">
                                        (Auto-filled)
                                    </span>
                                )}
                            </div>
                            <input
                                type="text"
                                required
                                value={deliveryLocation}
                                onChange={(e) => onDeliveryLocationChange(e.target.value)}
                                placeholder={branch ? 'Branch address / location' : 'Select a branch to auto-fill location'}
                                className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none`}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <div>
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">Priority</label>
                            <select
                                value={priority}
                                onChange={(e) => onPriorityChange(e.target.value as any)}
                                className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer`}
                            >
                                <option value="Normal">Normal</option>
                                <option value="Urgent">Urgent</option>
                                <option value="Critical">Critical</option>
                            </select>
                        </div>
                        <div>
                            <label className="text-[10px] font-bold text-slate-500 block mb-0.5">Needed By</label>
                            <input
                                type="date"
                                min={todayStr}
                                value={neededByDate}
                                onChange={(e) => onNeededByDateChange(e.target.value)}
                                className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none`}
                            />
                        </div>
                    </div>

                    {priority !== 'Normal' && (
                        <input
                            type="text"
                            value={urgencyReason}
                            onChange={(e) => onUrgencyReasonChange(e.target.value)}
                            placeholder="Urgency Reason *"
                            required
                            className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs font-semibold border-amber-400 focus:outline-none`}
                        />
                    )}

                    <textarea
                        rows={2}
                        value={purpose}
                        onChange={(e) => onPurposeChange(e.target.value)}
                        placeholder="Purpose / Operational reason (optional)"
                        className={`${NEU_INSET} w-full px-3 py-2 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none resize-none`}
                    />

                    <button
                        type="submit"
                        disabled={isSubmitting || cart.length === 0}
                        className="w-full py-3 rounded-2xl bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-bold shadow-[-2px_-2px_6px_rgba(255,255,255,0.6),_3px_3px_10px_rgba(219,39,119,0.4)] flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer disabled:opacity-50"
                    >
                        {isSubmitting ? (
                            <>
                                <RefreshCw className="w-4 h-4 animate-spin" />
                                <span>Submitting...</span>
                            </>
                        ) : (
                            <>
                                <Send className="w-4 h-4" />
                                <span>Submit Request ({cart.length} item{cart.length === 1 ? '' : 's'})</span>
                            </>
                        )}
                    </button>
                </div>
            </form>
        </div>
        </>
    );
});
