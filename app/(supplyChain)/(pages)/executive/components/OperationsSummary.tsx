"use client";

import { useState } from "react";
import ViewLink from "../../../components/global/Links";
import { CrudActionButton } from "../../../components/ui/CrudActionButton";
import { OperationsSummaryData } from "../hooks/useExecutiveData";
import ItemDetailModal, { ItemDetailRecord } from "./modals/ItemDetailModal";
import { NEU_SURFACE, NEU_WELL, NEU_ICON_WELL } from "../lib/executiveNeuStyles";

interface OperationsSummaryProps {
    data?: OperationsSummaryData;
}

export default function OperationsSummary({ data }: OperationsSummaryProps) {
    const [selectedItem, setSelectedItem] = useState<ItemDetailRecord | null>(null);

    const pendingInbound = data?.pendingInboundOrders ?? 0;
    const totalUnits = data?.totalStockUnits ?? 0;
    const activeSuppliers = data?.activeSuppliersCount ?? 0;
    const anomalies = data?.anomaliesCount ?? 0;

    const rows = [
        {
            key: 'inbound',
            label: 'Pending Inbound Orders',
            valStr: `${pendingInbound.toLocaleString()} orders`,
            badgeText: `${pendingInbound} pending`,
            badgeStyle: 'bg-[#ebf0f7] dark:bg-[#12131b] border-white/80 dark:border-white/[0.05] text-slate-700 dark:text-slate-300 shadow-[inset_1px_1px_2px_rgba(166,175,195,0.25)]',
            infoText: 'Purchase orders awaiting fulfillment and warehouse receiving from suppliers.',
            modalDetail: {
                title: 'Inbound Orders Inspection',
                referenceId: 'PO-INBOUND-STAGE',
                status: 'Pending Fulfillment',
                locationOrArea: 'Receiving Dock / Supplier Transit',
                description: `Currently ${pendingInbound} purchase orders are awaiting delivery and verification at the warehouse.`,
            }
        },
        {
            key: 'stock_units',
            label: 'Warehouse Stock In-Bin',
            valStr: `${totalUnits.toLocaleString()} units`,
            badgeText: `${totalUnits.toLocaleString()} units`,
            badgeStyle: 'bg-[#ebf0f7] dark:bg-[#12131b] border-indigo-300/80 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-400 shadow-[inset_1px_1px_2px_rgba(166,175,195,0.25),0_1px_3px_rgba(99,102,241,0.1)]',
            infoText: 'Physical stock units currently stored across warehouse bins and racks.',
            modalDetail: {
                title: 'Warehouse Storage Capacity Audit',
                referenceId: 'WH-STORAGE-CAPACITY',
                status: 'Active Warehousing',
                locationOrArea: 'Warehouse Storage Bins & Racks',
                description: `Currently ${totalUnits.toLocaleString()} total units across ${data?.activeInventorySkus ?? 0} SKUs are stocked and ready in warehouse facilities.`,
            }
        },
        {
            key: 'suppliers',
            label: 'Approved Vendor Partners',
            valStr: `${activeSuppliers} vendors`,
            badgeText: `${activeSuppliers} active`,
            badgeStyle: 'bg-[#ebf0f7] dark:bg-[#12131b] border-emerald-300/80 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 shadow-[inset_1px_1px_2px_rgba(166,175,195,0.25),0_1px_3px_rgba(16,185,129,0.1)]',
            infoText: 'Active verified suppliers available for procurement and inventory fulfillment.',
            modalDetail: {
                title: 'Approved Suppliers Network Audit',
                referenceId: 'SUPPLIERS-ACTIVE-NET',
                status: 'Verified Vendors',
                locationOrArea: 'Supply Chain Registry',
                description: `${activeSuppliers} active vendor partners are registered for purchase requisitions and stock replenishment.`,
            }
        },
        {
            key: 'anomalies',
            label: 'Stock Shortage Alerts',
            valStr: `${anomalies} items`,
            badgeText: `${anomalies} flagged`,
            badgeStyle: anomalies > 0
                ? 'bg-[#ebf0f7] dark:bg-[#12131b] border-rose-300/80 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 shadow-[inset_1px_1px_2px_rgba(166,175,195,0.25),0_1px_3px_rgba(244,63,94,0.15)]'
                : 'bg-[#ebf0f7] dark:bg-[#12131b] border-white/80 dark:border-white/[0.05] text-slate-700 dark:text-slate-300 shadow-[inset_1px_1px_2px_rgba(166,175,195,0.25)]',
            infoText: 'Inventory items at or below safety minimum stock threshold.',
            modalDetail: {
                title: 'Stock Shortage Audit',
                referenceId: 'INV-ALERT-THRESHOLD',
                status: anomalies > 0 ? 'Low Stock Warning' : 'Healthy Stock',
                locationOrArea: 'Warehouse Storage Rack',
                description: `${anomalies} SKUs in inventory_items require restocking purchase requests.`,
            }
        }
    ];

    return (
        <div className={`${NEU_SURFACE} p-5 flex flex-col justify-between transition-all`}>
            <div>
                <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/60 dark:border-white/[0.06]">
                    <div className="flex items-center gap-2.5 font-bold text-slate-900 dark:text-white text-sm">
                        <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 text-xs`}>
                            <i className="fas fa-warehouse" />
                        </div>
                        <span>Operations Summary</span>
                    </div>
                    <ViewLink link="?tab=operations" name="view" />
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
                                <span className={`${NEU_WELL} font-bold font-mono text-[11px] px-2.5 py-1 rounded-xl text-slate-700 dark:text-slate-200`}>
                                    {row.badgeText}
                                </span>
                                <CrudActionButton
                                    action="view"
                                    ariaLabel={`View details for ${row.label}`}
                                    onClick={() => setSelectedItem(row.modalDetail)}
                                />
                            </div>
                        </li>
                    ))}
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