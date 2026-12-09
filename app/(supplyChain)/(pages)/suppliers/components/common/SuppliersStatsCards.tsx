// supplier statistics metric cards component

"use client";

import React from "react";
import { Building2, ShoppingCart, Trophy, Tags } from "lucide-react";
import { Supplier, SupplierStats } from "../../types";

interface SuppliersStatsCardsProps {
    isLoading: boolean;
    activeSuppliers: number;
    totalSuppliers: number;
    supplierStats: SupplierStats;
    topSupplier: (Supplier & { orderCount: number; totalSpent: number }) | null;
    topCategory: string;
}

export function SuppliersStatsCards({
    isLoading,
    activeSuppliers,
    totalSuppliers,
    supplierStats,
    topSupplier,
    topCategory,
}: SuppliersStatsCardsProps) {
    if (isLoading) {
        return (
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="Loading supplier statistics">
                {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                        key={idx}
                        className="rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 animate-pulse"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <div className="h-3 w-24 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                            <div className="w-8 h-8 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b]" />
                        </div>
                        <div className="h-7 w-20 rounded-lg bg-slate-200/90 dark:bg-slate-800/90" />
                        <div className="h-3 w-28 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                    </div>
                ))}
            </div>
        );
    }

    const cards = [
        {
            label: "Active Suppliers",
            value: activeSuppliers.toLocaleString(),
            sub: `${totalSuppliers} total registered vendors`,
            badge: `${activeSuppliers} Active`,
            icon: Building2,
            iconColor: "text-emerald-500",
        },
        {
            label: "Total Purchases",
            value: supplierStats.totalOrders.toLocaleString(),
            sub: "Orders placed across vendors",
            badge: `${supplierStats.totalOrders} POs`,
            icon: ShoppingCart,
            iconColor: "text-pink-500",
        },
        {
            label: "Top Supplier",
            value: supplierStats.topSupplierName || "None",
            sub: `${supplierStats.topSupplierOrders} orders placed`,
            badge: topSupplier ? "Top Partner" : "No Data",
            icon: Trophy,
            iconColor: "text-amber-500",
        },
        {
            label: "Top Category",
            value: topCategory || "General",
            sub: "Most common supplier category",
            badge: topCategory || "N/A",
            icon: Tags,
            iconColor: "text-blue-500",
        },
    ];

    return (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
            {cards.map((card) => {
                const Icon = card.icon;
                return (
                    <div
                        key={card.label}
                        className="rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 transition-transform hover:-translate-y-0.5"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                                {card.label}
                            </span>
                            <div className={`w-8 h-8 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] flex items-center justify-center shrink-0 ${card.iconColor}`}>
                                <Icon className="w-4 h-4" />
                            </div>
                        </div>

                        <div
                            className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white truncate"
                            title={String(card.value)}
                        >
                            {card.value}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-slate-500 dark:text-slate-400 truncate">
                                {card.sub}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.3)] text-slate-600 dark:text-slate-300 shrink-0 max-w-[90px] truncate">
                                {card.badge}
                            </span>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
