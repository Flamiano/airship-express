"use client";

import { useState } from "react";
import ViewLink from "../../../components/global/Links";
import { CrudActionButton } from "../../../components/ui/CrudActionButton";
import { ProcurementSummaryData } from "../hooks/useExecutiveData";
import ItemDetailModal, { ItemDetailRecord } from "./modals/ItemDetailModal";
import { NEU_SURFACE, NEU_WELL, NEU_ICON_WELL } from "../lib/executiveNeuStyles";

interface ProcurementCardProps {
    data?: ProcurementSummaryData;
}

export default function ProcurementCard({ data }: ProcurementCardProps) {
    const [selectedItem, setSelectedItem] = useState<ItemDetailRecord | null>(null);

    const openPOs = data?.openPOs ?? 0;
    const pendingApprovals = data?.pendingApprovals ?? 0;
    const mtdSpendNum = data?.mtdSpend ?? 0;
    const mtdSpend = `₱ ${mtdSpendNum.toLocaleString()}`;
    const utilPct = data?.budgetUtilizationPct ?? 0;

    const rows = [
        {
            key: 'pos',
            label: 'Open POs',
            valStr: `${openPOs} orders`,
            infoText: 'Active purchase orders pending supplier fulfillment or delivery.',
            modalDetail: {
                title: 'Open Purchase Orders Audit',
                referenceId: 'PO-OPEN-STAGE',
                status: 'In Progress',
                amount: mtdSpend,
                description: `There are currently ${openPOs} open purchase orders registered in purchase_orders.`,
            }
        },
        {
            key: 'pending',
            label: 'Pending Approvals',
            valStr: `${pendingApprovals} pending`,
            infoText: 'Requisitions in purchase_requests awaiting manager sign-off.',
            modalDetail: {
                title: 'Pending Purchase Requisitions',
                referenceId: 'PR-PENDING-STAGE',
                status: 'Awaiting Sign-off',
                description: `${pendingApprovals} purchase requests in purchase_requests require approval.`,
            }
        },
        {
            key: 'spend',
            label: 'MTD Spend',
            valStr: mtdSpend,
            infoText: 'Total committed procurement financial outlay this month.',
            modalDetail: {
                title: 'Month-to-Date Spend Breakdown',
                referenceId: 'MTD-SPEND-COMMITTED',
                status: 'Recorded Financials',
                amount: mtdSpend,
                description: `Aggregated total from purchase_orders created in the current monthly period.`,
            }
        }
    ];

    return (
        <div className={`${NEU_SURFACE} p-5 flex flex-col justify-between transition-all`}>
            <div>
                <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/60 dark:border-white/[0.06]">
                    <div className="flex items-center gap-2.5 font-bold text-slate-900 dark:text-white text-sm">
                        <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                            <i className="fas fa-shopping-cart" />
                        </div>
                        <span>Procurement</span>
                    </div>
                    <ViewLink link="?tab=issued-pos" name="view" />
                </div>

                <ul className="mt-3 divide-y divide-slate-200/50 dark:divide-white/[0.04] text-xs">
                    {rows.map((row) => (
                        <li
                            key={row.key}
                            onClick={() => setSelectedItem(row.modalDetail)}
                            className="py-3 flex justify-between items-center group hover:bg-[#ebf0f7]/70 dark:hover:bg-[#12131b]/70 px-2.5 rounded-2xl transition-colors cursor-pointer"
                        >
                            <span className="font-semibold text-slate-700 dark:text-slate-300">{row.label}</span>

                            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                <span className={`${NEU_WELL} font-bold text-slate-900 dark:text-slate-100 font-mono text-[11px] px-2.5 py-1 rounded-xl`}>
                                    {row.valStr}
                                </span>
                                <CrudActionButton
                                    action="view"
                                    ariaLabel={`View details for ${row.label}`}
                                    onClick={() => setSelectedItem(row.modalDetail)}
                                />
                            </div>
                        </li>
                    ))}

                    {/* Progress bar section */}
                    <li className="pt-3.5 pb-1 px-2">
                        <div className="flex justify-between items-center text-xs mb-2">
                            <span className="font-semibold text-slate-600 dark:text-slate-400">Approval Rate</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">{utilPct}%</span>
                        </div>
                        <div className={`w-full h-2.5 ${NEU_WELL} rounded-full overflow-hidden p-0.5`}>
                            <div
                                className="h-full bg-pink-500 rounded-full transition-all duration-500"
                                style={{ width: `${Math.min(utilPct, 100)}%` }}
                            />
                        </div>
                    </li>
                </ul>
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