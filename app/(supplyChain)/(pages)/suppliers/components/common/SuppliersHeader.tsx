// header component for supplier and vendor management

"use client";

import React from "react";
import { RefreshCw, Trash2, MessageSquare } from "lucide-react";

interface SuppliersHeaderProps {
    totalSuppliers: number;
    activeSuppliers: number;
    selectedCount: number;
    totalUnreadMessages?: number;
    canDelete?: boolean;
    onBulkDelete: () => void;
    onNewSupplier?: () => void;
    onRefresh?: () => void;
    isRefreshing?: boolean;
}

export function SuppliersHeader({
    totalSuppliers,
    activeSuppliers,
    selectedCount,
    totalUnreadMessages = 0,
    canDelete = false,
    onBulkDelete,
    onRefresh,
    isRefreshing = false,
}: SuppliersHeaderProps) {
    return (
        <div className="rounded-3xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[8px_8px_18px_rgba(166,175,195,0.34),-8px_-8px_18px_rgba(255,255,255,0.92)] dark:shadow-[8px_8px_18px_rgba(0,0,0,0.55),-5px_-5px_14px_rgba(255,255,255,0.03)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] flex items-center justify-center text-pink-500 text-lg shrink-0">
                    <i className="fa-solid fa-truck-ramp-box" />
                </div>

                <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-2">
                        <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight leading-snug">
                            Supplier &amp; Vendor Management
                        </h1>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.3),inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.55)] text-emerald-600 dark:text-emerald-400 font-mono">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {activeSuppliers} / {totalSuppliers} Active
                        </span>
                        {totalUnreadMessages > 0 && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.3),inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.55)] text-pink-600 dark:text-pink-400">
                                <MessageSquare className="w-3 h-3" />
                                {totalUnreadMessages} Unread
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        Track registered vendors, purchase order frequency, and procurement spend.
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0 flex-wrap">
                {onRefresh && (
                    <button
                        type="button"
                        onClick={onRefresh}
                        disabled={isRefreshing}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] active:scale-[0.98] transition-all px-3.5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                        title="Refresh suppliers data"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-pink-500" : ""}`} />
                        <span>Refresh</span>
                    </button>
                )}

                {canDelete && selectedCount > 0 && (
                    <button
                        type="button"
                        onClick={onBulkDelete}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white border border-rose-400/50 shadow-[4px_4px_10px_rgba(244,63,94,0.28),-2px_-2px_6px_rgba(255,255,255,0.7)] active:scale-[0.98] transition-all px-3.5 py-2 text-xs font-bold cursor-pointer"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Selected ({selectedCount})</span>
                    </button>
                )}
            </div>
        </div>
    );
}
