// app/(supplyChain)/(pages)/forecast/components/ItemHistoryModal.tsx
"use client";

import { useEffect, useState, useMemo } from "react";
import Portal from "../../../components/client/Portal";
import { supabase } from "../../../lib/services/client/supabase";
import {
    NEU_MODAL_SHELL,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_BTN,
    NEU_ICON_WELL,
} from "../lib/forecastNeuStyles";

interface ItemHistoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    item: any | null;
    historicalPeriodDays: number;
}

export default function ItemHistoryModal({
    isOpen,
    onClose,
    item,
    historicalPeriodDays
}: ItemHistoryModalProps) {
    const [movements, setMovements] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [movementFilter, setMovementFilter] = useState<"all" | "out" | "in">("all");

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen || !item) return;

        let isMounted = true;
        setLoading(true);
        setMovementFilter("all");

        const fetchHistory = async () => {
            try {
                const startDate = new Date(Date.now() - historicalPeriodDays * 24 * 60 * 60 * 1000).toISOString();
                const idStr = String(item.id);
                const codeStr = String(item.item_code);

                const { data, error } = await supabase
                    .from("stock_movements")
                    .select("*")
                    .or(`item_id.eq.${idStr},item_code.eq.${codeStr}`)
                    .gte("created_at", startDate)
                    .order("created_at", { ascending: false });

                if (error) throw error;
                if (isMounted) {
                    setMovements(data || []);
                }
            } catch (err) {
                console.warn("Failed to fetch item stock movements:", err);
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        fetchHistory();

        return () => {
            isMounted = false;
        };
    }, [isOpen, item, historicalPeriodDays]);

    const filteredMovements = useMemo(() => {
        if (movementFilter === "out") {
            return movements.filter((m) => m.movement_type === "Stock Out");
        }
        if (movementFilter === "in") {
            return movements.filter((m) => m.movement_type === "Stock In");
        }
        return movements;
    }, [movements, movementFilter]);

    if (!isOpen || !item) return null;

    return (
        <Portal>
            <div
                className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-200"
                onClick={(e) => {
                    if (e.target === e.currentTarget) onClose();
                }}
            >
                <div
                    className={`${NEU_MODAL_SHELL} max-w-2xl w-full flex flex-col max-h-[86vh] animate-in zoom-in-95 duration-150`}
                    data-lenis-prevent
                >
                    {/* Header */}
                    <div className="p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-10 h-10 ${NEU_ICON_WELL} text-blue-500 text-base`}>
                                <i className="fas fa-clock-rotate-left" />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                    Usage History
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    {item.item_name} ({item.item_code}) · Past {historicalPeriodDays} days
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className={`${NEU_BTN} w-9 h-9`}
                            aria-label="Close modal"
                            title="Close"
                        >
                            <i className="fas fa-times text-xs" />
                        </button>
                    </div>

                    {/* Summary Metrics & Filter Strip */}
                    <div className="p-4 sm:p-5 border-b border-slate-200/60 dark:border-white/[0.06] space-y-3 shrink-0">
                        <div className="grid grid-cols-3 gap-3">
                            <div className={`${NEU_SUBCARD} p-3 text-center`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                    Total Issued
                                </span>
                                <div className="text-sm sm:text-base font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                                    {item.total_consumed_period} {item.unit}
                                </div>
                            </div>

                            <div className={`${NEU_SUBCARD} p-3 text-center`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                    Active Days
                                </span>
                                <div className="text-sm sm:text-base font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                                    {item.consumption_events_count} / {historicalPeriodDays}d
                                </div>
                            </div>

                            <div className={`${NEU_SUBCARD} p-3 text-center`}>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                    Demand Trend
                                </span>
                                <div className="text-sm sm:text-base font-bold font-mono mt-0.5 flex items-center justify-center gap-1">
                                    {item.demand_trend === "Increasing" ? (
                                        <span className="text-emerald-600 dark:text-emerald-400">
                                            <i className="fas fa-arrow-up text-xs mr-1" />
                                            +{item.trend_percentage}%
                                        </span>
                                    ) : item.demand_trend === "Decreasing" ? (
                                        <span className="text-amber-600 dark:text-amber-400">
                                            <i className="fas fa-arrow-down text-xs mr-1" />
                                            {item.trend_percentage}%
                                        </span>
                                    ) : (
                                        <span className="text-slate-600 dark:text-slate-300">Stable</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {movements.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                                <div className={`${NEU_WELL} p-1 rounded-xl inline-flex items-center gap-1`}>
                                    {[
                                        { key: "all", label: "All" },
                                        { key: "out", label: "Stock Out" },
                                        { key: "in", label: "Stock In" },
                                    ].map((opt) => (
                                        <button
                                            key={opt.key}
                                            type="button"
                                            onClick={() => setMovementFilter(opt.key as "all" | "out" | "in")}
                                            className={`px-3 py-1 rounded-lg text-xs transition-all cursor-pointer ${
                                                movementFilter === opt.key
                                                    ? "bg-pink-500 text-white font-bold shadow-[2px_2px_6px_rgba(236,72,153,0.28)]"
                                                    : "text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                                <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                                    {filteredMovements.length} logs
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Movement List */}
                    <div className="p-5 sm:p-6 overflow-y-auto space-y-2.5">
                        {loading ? (
                            <div className="py-12 flex flex-col items-center justify-center text-slate-400">
                                <div className={`w-10 h-10 ${NEU_SUBCARD} text-pink-500 flex items-center justify-center animate-spin mb-2`}>
                                    <i className="fas fa-circle-notch text-base" />
                                </div>
                                <span className="text-xs font-medium">Loading usage records...</span>
                            </div>
                        ) : filteredMovements.length === 0 ? (
                            <div className={`${NEU_WELL} py-10 rounded-2xl text-center text-slate-400`}>
                                <i className="fas fa-inbox text-2xl mb-2 opacity-50 block" />
                                <p className="text-xs font-medium">No stock movement records match this filter.</p>
                            </div>
                        ) : (
                            filteredMovements.map((m) => {
                                const isOut = m.movement_type === "Stock Out";
                                const isIn = m.movement_type === "Stock In";
                                return (
                                    <div
                                        key={m.id}
                                        className={`${NEU_WELL} p-3.5 rounded-2xl flex items-center justify-between gap-3`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div
                                                className={`w-9 h-9 ${NEU_ICON_WELL} text-xs font-bold ${
                                                    isOut
                                                        ? "text-amber-600 dark:text-amber-400"
                                                        : isIn
                                                        ? "text-emerald-600 dark:text-emerald-400"
                                                        : "text-blue-600 dark:text-blue-400"
                                                }`}
                                            >
                                                <i
                                                    className={`fas ${
                                                        isOut
                                                            ? "fa-arrow-up-right"
                                                            : isIn
                                                            ? "fa-arrow-down-left"
                                                            : "fa-sliders"
                                                    }`}
                                                />
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                        {m.reason || (isOut ? "Stock Issuance" : m.movement_type)}
                                                    </span>
                                                    {m.reference_number && (
                                                        <span className={`${NEU_SUBCARD} text-[10px] font-mono px-2 py-0.5 rounded-md text-slate-600 dark:text-slate-300 font-bold`}>
                                                            {m.reference_number}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium truncate">
                                                    {m.department || "Operations"} · {new Date(m.created_at).toLocaleString()}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <span
                                                className={`text-sm font-bold font-mono ${
                                                    isOut ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
                                                }`}
                                            >
                                                {isOut ? `-${Math.abs(m.quantity)}` : `+${Math.abs(m.quantity)}`} {item.unit}
                                            </span>
                                            <div className="text-[10px] font-mono text-slate-400">
                                                {m.previous_stock} → {m.new_stock}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-5 py-4 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-end shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            className={`${NEU_BTN} px-4 py-2 text-xs font-bold`}
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
