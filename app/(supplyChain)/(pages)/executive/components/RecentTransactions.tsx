"use client";

import { useState } from "react";
import ViewLink from "../../../components/global/Links";
import { StatusBadge } from "../../../components/ui/StatusBadge";
import { CrudActionButton } from "../../../components/ui/CrudActionButton";
import { ExecutiveTransaction } from "../hooks/useExecutiveData";
import ItemDetailModal, { ItemDetailRecord } from "./modals/ItemDetailModal";
import { NEU_SURFACE, NEU_WELL, NEU_ICON_WELL } from "../lib/executiveNeuStyles";

interface RecentTransactionsProps {
    transactions?: ExecutiveTransaction[];
}

const getTxTone = (status: string): "pink" | "amber" | "emerald" | "purple" | "neutral" => {
    const s = status.toLowerCase();
    if (s.includes("delivered") || s.includes("completed") || s.includes("approved")) return "emerald";
    if (s.includes("pending") || s.includes("ordered") || s.includes("sent") || s.includes("processing")) return "amber";
    if (s.includes("draft") || s.includes("created")) return "purple";
    if (s.includes("cancel") || s.includes("rejected")) return "pink";
    return "neutral";
};

export default function RecentTransactions({ transactions }: RecentTransactionsProps) {
    const [selectedItem, setSelectedItem] = useState<ItemDetailRecord | null>(null);

    const list = transactions || [];

    const handleViewItem = (tx: ExecutiveTransaction) => {
        setSelectedItem({
            title: `Purchase Order #${tx.id}`,
            referenceId: tx.id,
            barcode: tx.id,
            status: tx.status,
            supplier: tx.supplier,
            category: tx.department,
            amount: tx.amount,
            timestamp: tx.date,
            description: `Purchase order issued to ${tx.supplier} for ${tx.department} department. Value: ${tx.amount}.`,
        });
    };

    return (
        <div className={`xl:col-span-2 ${NEU_SURFACE} p-5 space-y-4 overflow-hidden transition-all`}>
            {/* Card Header */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 font-bold text-slate-900 dark:text-white text-sm">
                    <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                        <i className="fas fa-file-invoice-dollar" />
                    </div>
                    <span>Recent Purchase Orders</span>
                </div>
                <ViewLink link="?tab=issued-pos" name="View All Issued POs" />
            </div>

            {/* Table Container */}
            <div className={`${NEU_WELL} rounded-2xl overflow-x-auto`}>
                <table className="table-pro w-full text-xs text-left border-collapse">
                    <thead className="bg-[#e6ecf5] dark:bg-[#10121a] text-slate-600 dark:text-slate-400 uppercase text-[10px] tracking-wider font-bold border-b border-slate-200/70 dark:border-white/[0.06]">
                        <tr>
                            <th className="px-4 py-3">PO Number</th>
                            <th className="px-4 py-3">Supplier</th>
                            <th className="px-4 py-3">Department</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Amount</th>
                            <th className="px-4 py-3">Date</th>
                            <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/50 dark:divide-white/[0.05] font-medium">
                        {list.length === 0 ? (
                            <tr>
                                <td colSpan={7} className="px-4 py-8 text-center text-slate-400 font-medium text-xs">
                                    No purchase order records found in database.
                                </td>
                            </tr>
                        ) : (
                            list.slice(0, 8).map((tx, index) => (
                                <tr
                                    key={tx.id || index}
                                    className="hover:bg-[#f0f3f8]/70 dark:hover:bg-[#191b27]/70 transition-colors"
                                >
                                    <td data-label="PO Number" className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                        {tx.id}
                                    </td>
                                    <td data-label="Supplier" className="px-4 py-3 text-slate-900 dark:text-white font-medium sm:max-w-[180px]">
                                        <span className="block truncate" title={tx.supplier}>
                                            {tx.supplier}
                                        </span>
                                    </td>
                                    <td data-label="Department" className="px-4 py-3 text-slate-500 dark:text-slate-400 sm:max-w-[140px]">
                                        <span className="block truncate" title={tx.department}>
                                            {tx.department}
                                        </span>
                                    </td>
                                    <td data-label="Status" className="px-4 py-3">
                                        <StatusBadge tone={getTxTone(tx.status)} dot size="xs">
                                            {tx.status}
                                        </StatusBadge>
                                    </td>
                                    <td data-label="Amount" className="px-4 py-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200 text-xs whitespace-nowrap">
                                        {tx.amount}
                                    </td>
                                    <td data-label="Date" className="px-4 py-3 text-slate-500 dark:text-slate-400 font-mono text-[11px] whitespace-nowrap">
                                        {tx.date}
                                    </td>
                                    <td data-label="Action" className="px-4 py-3 text-right">
                                        <div className="flex items-center justify-end">
                                            <CrudActionButton
                                                action="view"
                                                ariaLabel="View PO details"
                                                onClick={() => handleViewItem(tx)}
                                            />
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {selectedItem && (
                <ItemDetailModal
                    item={selectedItem}
                    onClose={() => setSelectedItem(null)}
                />
            )}
        </div>
    );
}