"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import { 
    Truck, 
    CheckCircle2, 
    Clock, 
    Search, 
    Filter, 
    Plus, 
    Boxes, 
    ArrowDownToLine, 
    FileText, 
    Building2, 
    Calendar, 
    PackageCheck,
    Barcode,
    MapPin,
    AlertCircle,
    X,
    ChevronDown,
    ChevronUp,
    RefreshCw,
    Eye,
    ShieldCheck,
    Sparkles,
    RotateCcw
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../../lib/services/client/supabase";
import Portal from "../../../../components/client/Portal";
import { useDebounce } from "../../../../hooks/useDebounce";
import Cards from "../../../../components/global/Cards";
import { InboundShipmentItem } from "../../types";
import { processDeliveredPurchaseOrdersAction } from "../../../purchase-orders/server/actions/delivery-inventory";
import { logStockMovement } from "../../../inventory/server/stock-movements";
import { DigitalReceiptModal } from "../../../../components/modals/DigitalReceiptModal";
import { Pagination } from "../../../../components/global/pagination";
import { user } from "../../../../lib/services/Class/user";
import { ReportDefectiveItemsModal } from "../modals/ReportDefectiveItemsModal";
import { ReceiveReplacementModal } from "../modals/ReceiveReplacementModal";
import { 
    fetchApprovedReplacementReturnsAction, 
    SupplierReturnRequestRecord 
} from "../../server/supplier-returns-actions";
import { StorageLocationZone } from "../../types";
import { fetchStorageZonesFromDB } from "../../server/warehouse-db";
import {
    NEU_TABLE_SHELL,
    NEU_TABLE_WELL,
    NEU_EMPTY_WELL,
    NEU_ICON_WELL,
    NEU_PILL_INSET,
    NEU_PILL_RAISED,
    NEU_ACTION_BTN_BASE,
    NEU_ACTION_PRIMARY_BASE,
    NEU_ACTION_EMERALD_BASE,
    NEU_ACTION_STATUS_INSET_BASE,
} from "../../lib/warehousingNeuStyles";

interface ReceiveSuppliesTabProps {
    inventoryItems: any[];
    purchaseOrders: any[];
    onRefresh: () => void;
}

export function ReceiveSuppliesTab({
    inventoryItems,
    purchaseOrders,
    onRefresh,
}: ReceiveSuppliesTabProps) {
    const [searchTerm, setSearchTerm] = useState("");
    const debouncedSearchTerm = useDebounce(searchTerm, 300);
    const [statusFilter, setStatusFilter] = useState<"All" | "Pending" | "Delivered">("All");
    const [expandedPOId, setExpandedPOId] = useState<string | null>(null);

    // Pagination state
    const [currentPage, setCurrentPage] = useState<number>(1);
    const pageSize = 8;

    // Modal state for Viewing PO Details (view-only)
    const [viewingPO, setViewingPO] = useState<any | null>(null);

    // Modal state for Receiving a PO
    const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false);
    const [selectedPO, setSelectedPO] = useState<any | null>(null);
    const [receiptForm, setReceiptForm] = useState({
        deliveryReceiptNumber: "",
        invoiceNumber: "",
        storageLocation: "",
        condition: "Passed QC Inspection",
        receivedBy: "",
        notes: "",
        itemsReceived: {} as Record<string, number>, // itemId -> qty
        itemsMinStock: {} as Record<string, number>, // itemId -> minimum_stock threshold
    });

    // Direct Stock In modal (ad-hoc receiving)
    const [isDirectStockModalOpen, setIsDirectStockModalOpen] = useState(false);
    const [directStockForm, setDirectStockForm] = useState({
        itemId: "",
        quantity: 1,
        minimumStock: 0,
        supplierName: "",
        storageLocation: "",
        reason: "",
        drNumber: "",
    });

    const [isSubmitting, setIsSubmitting] = useState(false);

    // Modal state for Reporting Defective Items
    const [isDefectModalOpen, setIsDefectModalOpen] = useState(false);
    const [defectModalTargetPO, setDefectModalTargetPO] = useState<any | null>(null);

    // State for Receiving Approved Replacements
    const [approvedReplacements, setApprovedReplacements] = useState<SupplierReturnRequestRecord[]>([]);
    const [isLoadingReplacements, setIsLoadingReplacements] = useState<boolean>(false);
    const [isReplacementModalOpen, setIsReplacementModalOpen] = useState<boolean>(false);
    const [selectedReplacementClaim, setSelectedReplacementClaim] = useState<SupplierReturnRequestRecord | null>(null);

    const loadApprovedReplacements = useCallback(async () => {
        setIsLoadingReplacements(true);
        try {
            const res = await fetchApprovedReplacementReturnsAction();
            if (res.success && res.data) {
                setApprovedReplacements(res.data);
            }
        } catch (err) {
            console.error("Error fetching approved replacements:", err);
        } finally {
            setIsLoadingReplacements(false);
        }
    }, []);

    useEffect(() => {
        loadApprovedReplacements();

        const channel = supabase
            .channel(`warehouse_replacements_realtime_${Date.now()}`)
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "supplier_return_requests",
                },
                () => {
                    loadApprovedReplacements();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [loadApprovedReplacements]);

    // State for Storage Zones
    const [storageZones, setStorageZones] = useState<StorageLocationZone[]>([]);
    const [isLoadingZones, setIsLoadingZones] = useState<boolean>(false);

    const loadStorageZones = useCallback(async () => {
        setIsLoadingZones(true);
        try {
            const zones = await fetchStorageZonesFromDB();
            setStorageZones(zones);
        } catch (err) {
            console.error("Error loading storage zones in ReceiveSuppliesTab:", err);
        } finally {
            setIsLoadingZones(false);
        }
    }, []);

    useEffect(() => {
        loadStorageZones();

        const channel = supabase
            .channel(`warehouse_receive_zones_realtime_${Math.random().toString(36).substring(2, 9)}`)
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "warehouse_storage_zones",
                },
                () => {
                    loadStorageZones();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [loadStorageZones]);

    // Live Realtime Subscription for Purchase Orders & Inventory Items
    useEffect(() => {
        const channelId = `warehouse_receive_po_realtime_${Math.random().toString(36).substring(2, 9)}`;
        const channel = supabase
            .channel(channelId)
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "purchase_orders" },
                () => {
                    onRefresh();
                }
            )
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "inventory_items" },
                () => {
                    onRefresh();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [onRefresh]);

    // Keep viewingPO in sync when live purchase order data updates
    useEffect(() => {
        if (viewingPO) {
            const updated = purchaseOrders.find((p) => String(p.id) === String(viewingPO.id));
            if (updated) {
                setViewingPO(updated);
            }
        }
    }, [purchaseOrders]);

    // Filter purchase orders strictly: ONLY get those with status Issued (or Delivered/received) AND approved by financial AND approved by admin
    const eligibleOrders = useMemo(() => {
        return purchaseOrders.filter((po) => {
            const finApproved = String(po.financial_approval || "").trim().toLowerCase() === "approved";
            const admApproved = String(po.admin_approval || "").trim().toLowerCase() === "approved";
            const st = String(po.status || "").trim().toLowerCase();
            const isIssuedOrDelivered = st === "issued" || st === "delivered" || st === "received";
            return finApproved && admApproved && isIssuedOrDelivered;
        });
    }, [purchaseOrders]);

    // Filter eligible purchase orders using debouncedSearchTerm and statusFilter
    const filteredOrders = useMemo(() => {
        return eligibleOrders.filter((po) => {
            const matchesSearch = 
                (po.po_number || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase()) ||
                (po.supplier_name || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase()) ||
                (Array.isArray(po.items) && po.items.some((i: any) => (i.item_name || i.name || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase())));

            const isDelivered = (po.status || "").toLowerCase() === "delivered" || (po.status || "").toLowerCase() === "received";
            const matchesStatus = 
                statusFilter === "All" ||
                (statusFilter === "Delivered" && isDelivered) ||
                (statusFilter === "Pending" && !isDelivered);

            return matchesSearch && matchesStatus;
        });
    }, [eligibleOrders, debouncedSearchTerm, statusFilter]);

    // Reset pagination on filter or search term change
    React.useEffect(() => {
        setCurrentPage(1);
    }, [debouncedSearchTerm, statusFilter]);

    // Paginated slice
    const totalPages = Math.ceil(filteredOrders.length / pageSize) || 1;
    const paginatedOrders = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filteredOrders.slice(start, start + pageSize);
    }, [filteredOrders, currentPage, pageSize]);

    // Quick Stats based on eligible orders
    const stats = useMemo(() => {
        const pendingCount = eligibleOrders.filter((po) => {
            const st = (po.status || "").toLowerCase();
            return st !== "delivered" && st !== "received";
        }).length;
        const deliveredCount = eligibleOrders.filter((po) => {
            const st = (po.status || "").toLowerCase();
            return st === "delivered" || st === "received";
        }).length;
        const totalItemsInPending = eligibleOrders
            .filter((po) => {
                const st = (po.status || "").toLowerCase();
                return st !== "delivered" && st !== "received";
            })
            .reduce((acc, po) => acc + (Array.isArray(po.items) ? po.items.length : 1), 0);

        return {
            pendingOrders: pendingCount,
            deliveredOrders: deliveredCount,
            itemsAwaiting: totalItemsInPending,
            totalStockUnits: inventoryItems.reduce((acc, item) => acc + (Number(item.current_stock) || 0), 0),
        };
    }, [eligibleOrders, inventoryItems]);

    // Open Receive Modal for a PO (no hardcoded fallback strings)
    const handleOpenReceiveModal = (po: any) => {
        setSelectedPO(po);
        const initialItemsMap: Record<string, number> = {};
        const initialMinStockMap: Record<string, number> = {};
        const poSup = String(po.supplier_name || "").toLowerCase().trim();
        if (Array.isArray(po.items)) {
            po.items.forEach((item: any, idx: number) => {
                const key = item.id || `item-${idx}`;
                const qty = Number(item.quantity || item.quantity_ordered) || 1;
                initialItemsMap[key] = qty;

                const rawName = String(item.item_name || item.name || "").toLowerCase().trim();
                const matchedInv =
                    inventoryItems.find(
                        (inv) =>
                            inv.item_name &&
                            String(inv.item_name).toLowerCase().trim() === rawName &&
                            inv.supplier &&
                            poSup &&
                            String(inv.supplier).toLowerCase().trim() === poSup
                    ) ||
                    inventoryItems.find(
                        (inv) => inv.item_name && String(inv.item_name).toLowerCase().trim() === rawName
                    );
                initialMinStockMap[key] = matchedInv ? Math.max(0, Number(matchedInv.minimum_stock) || 0) : 0;
            });
        }
        const defaultZone = storageZones.length > 0 ? storageZones[0].zone_code : "";
        setReceiptForm({
            deliveryReceiptNumber: "",
            invoiceNumber: po.po_number || `PO-${po.id}`,
            storageLocation: defaultZone,
            condition: "Passed QC Inspection",
            receivedBy: "",
            notes: "",
            itemsReceived: initialItemsMap,
            itemsMinStock: initialMinStockMap,
        });
        setIsReceiveModalOpen(true);
    };

    // Confirm Receiving & Restocking
    const handleConfirmReceiving = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedPO) return;

        if (!receiptForm.storageLocation || !receiptForm.storageLocation.trim()) {
            toast.error("Please select a valid Storage Location Destination zone.");
            return;
        }

        setIsSubmitting(true);
        try {
            const deliveryRes = await processDeliveredPurchaseOrdersAction(
                [selectedPO.id],
                {
                    name: receiptForm.receivedBy || user.getName() || "Warehouse Staff",
                    role: user.getRole() || "Warehouse Officer",
                    id: user.getId() || undefined,
                },
                {
                    storageLocation: receiptForm.storageLocation.trim(),
                    deliveryReceiptNumber: receiptForm.deliveryReceiptNumber || undefined,
                    invoiceNumber: receiptForm.invoiceNumber || undefined,
                    notes: receiptForm.notes || undefined,
                    condition: receiptForm.condition || undefined,
                    customQuantities: receiptForm.itemsReceived,
                    customMinimumStocks: receiptForm.itemsMinStock,
                }
            );

            if (!deliveryRes.success) {
                throw new Error(deliveryRes.error || "Failed to process warehouse delivery.");
            }

            const { totalUpdated, totalCreated } = deliveryRes.summary;
            const details: string[] = [];
            if (totalCreated > 0) details.push(`${totalCreated} new item(s) created in inventory`);
            if (totalUpdated > 0) details.push(`${totalUpdated} stock updated`);
            const detailStr = details.length > 0 ? ` (${details.join(", ")})` : "";

            toast.success(`Purchase Order #${selectedPO.po_number} received!${detailStr} & stock movement recorded.`);
            setIsReceiveModalOpen(false);
            onRefresh();
        } catch (err: any) {
            console.error("Error receiving supplies:", err);
            toast.error(err.message || "Failed to complete receiving.");
        } finally {
            setIsSubmitting(false);
        }
    };

    // Direct Stock In confirmation
    const handleConfirmDirectStock = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!directStockForm.itemId || directStockForm.quantity <= 0) {
            toast.error("Please select an item and enter a valid quantity.");
            return;
        }

        setIsSubmitting(true);
        try {
            const matchedInv = inventoryItems.find((inv) => String(inv.id) === String(directStockForm.itemId));
            if (!matchedInv) throw new Error("Item not found");

            const qty = Number(directStockForm.quantity);
            const previousStock = Number(matchedInv.current_stock) || 0;
            const newStock = previousStock + qty;
            const minStock = Math.max(0, Math.floor(Number(directStockForm.minimumStock) || 0));
            const newStatus = newStock <= 0 ? "out-of-stock" : (minStock > 0 && newStock <= minStock) ? "low-stock" : "available";

            const { error: invErr } = await supabase
                .from("inventory_items")
                .update({
                    current_stock: newStock,
                    minimum_stock: minStock,
                    status: newStatus,
                    storage_location: directStockForm.storageLocation || matchedInv.storage_location,
                    supplier: directStockForm.supplierName || matchedInv.supplier,
                    updated_at: new Date().toISOString(),
                })
                .eq("id", matchedInv.id);

            if (invErr) throw invErr;

            // Log Stock Movement
            await logStockMovement({
                item_id: matchedInv.id,
                item_code: matchedInv.item_code || `ITM-${matchedInv.id}`,
                item_name: matchedInv.item_name,
                movement_type: "Stock In",
                quantity: qty,
                previous_stock: previousStock,
                new_stock: newStock,
                reference_number: directStockForm.drNumber || "DIRECT-STOCK-IN",
                reason: directStockForm.reason || "Direct warehouse replenishment",
                notes: `Direct stock-in +${qty} ${matchedInv.unit || "units"} | ${directStockForm.storageLocation || matchedInv.storage_location || "Warehouse"}`,
                department: "Warehouse",
                performed_by: user.getName() || "Warehouse Staff",
                performed_by_id: user.getId() || null,
                metadata: {
                    dr_number: directStockForm.drNumber || null,
                    supplier: directStockForm.supplierName || matchedInv.supplier || null,
                    action: "DIRECT_STOCK_IN",
                },
            });

            toast.success(`Restocked ${qty} units of "${matchedInv.item_name}" & recorded stock movement!`);
            setIsDirectStockModalOpen(false);
            onRefresh();
        } catch (err: any) {
            console.error("Error direct stock:", err);
            toast.error(err.message || "Failed to stock item.");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="space-y-6">
            {/* 1. Header Overview & Metrics - Cards Component */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <Cards
                    frontIcon="fas fa-clock mr-1"
                    header="Inbound Orders"
                    data={stats.pendingOrders.toString()}
                    arrow="fas fa-arrow-down mr-1"
                    description="Awaiting Delivery"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Inbound Deliveries"
                    backIcon="fas fa-truck"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.pendingOrders} purchase orders currently awaiting receipt, dock check-in, or vendor dispatch.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />

                <Cards
                    frontIcon="fas fa-boxes-stacked mr-1"
                    header="Items Expected"
                    data={stats.itemsAwaiting.toString()}
                    arrow="fas fa-arrow-right mr-1"
                    description="Line Items"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Expected Line Items"
                    backIcon="fas fa-boxes-stacked"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.itemsAwaiting} line items expected across all pending vendor purchase orders.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />

                <Cards
                    frontIcon="fas fa-circle-check mr-1"
                    header="Received & Stocked"
                    data={stats.deliveredOrders.toString()}
                    arrow="fas fa-arrow-up mr-1"
                    description="Orders Processed"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Received Orders"
                    backIcon="fas fa-circle-check"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.deliveredOrders} purchase orders completed, verified through quality control, and stocked.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />

                <Cards
                    frontIcon="fas fa-box mr-1"
                    header="Warehouse Stock"
                    data={stats.totalStockUnits.toLocaleString()}
                    arrow="fas fa-arrow-up mr-1"
                    description="Total Units"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Warehouse Inventory"
                    backIcon="fas fa-warehouse"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`Total inventory on hand: ${stats.totalStockUnits.toLocaleString()} physical units stored across warehouse zones.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />
            </div>

            {/* 2. Controls & Actions Bar */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#f0f3f8] dark:bg-[#1d1e28] border border-white/70 dark:border-[#2a2b38] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9),inset_0_1px_1px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04),inset_0_1px_1px_rgba(255,255,255,0.06)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Search by PO #, supplier name, or item..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-9 pr-3.5 py-2 text-xs rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 transition-colors"
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white text-xs cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    <div className="flex items-center rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] p-0.5 border border-slate-200/60 dark:border-slate-800 shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] shrink-0">
                        {(["All", "Pending", "Delivered"] as const).map((filter) => (
                            <button
                                key={filter}
                                type="button"
                                onClick={() => setStatusFilter(filter)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                    statusFilter === filter
                                        ? "bg-pink-500 text-white shadow-[0_2px_8px_rgba(236,72,153,0.35)]"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                {filter}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        disabled={eligibleOrders.length === 0}
                        onClick={() => {
                            if (eligibleOrders.length === 0) return;
                            setDefectModalTargetPO(null);
                            setIsDefectModalOpen(true);
                        }}
                        className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                            eligibleOrders.length === 0
                                ? "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-600 cursor-not-allowed opacity-60 shadow-none pointer-events-none"
                                : "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-[0_4px_14px_rgba(245,158,11,0.35),inset_0_1px_1.5px_rgba(255,255,255,0.4),inset_0_-2px_4px_rgba(0,0,0,0.2)] cursor-pointer active:scale-95"
                        }`}
                        title={
                            eligibleOrders.length === 0
                                ? "No receiving shipments available to report defective items"
                                : "Report damaged, nonconforming, or defective items during receiving or inspection"
                        }
                    >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Report Defective Items</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsDirectStockModalOpen(true)}
                        className="px-4 py-2 rounded-2xl bg-pink-500 hover:bg-pink-600 text-white shadow-[0_4px_14px_rgba(236,72,153,0.45),inset_0_1px_1.5px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.25)] text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Ad-hoc Stock In</span>
                    </button>

                    <button
                        type="button"
                        onClick={onRefresh}
                        className="p-2 rounded-2xl bg-[#f0f3f8] dark:bg-[#1d1e28] border border-white/70 dark:border-[#2a2b38] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9),inset_0_1px_1px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04)] text-slate-600 dark:text-slate-300 hover:text-pink-600 text-xs font-bold transition-all cursor-pointer active:scale-95"
                        title="Refresh Supplier Shipments"
                    >
                        <RefreshCw className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Approved Supplier Replacements Ready for Warehouse Intake */}
            {approvedReplacements.length > 0 && (
                <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent border border-emerald-500/30 shadow-[3px_3px_7px_rgba(166,175,195,0.25),-3px_-3px_7px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.5)] space-y-3">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                <RotateCcw className="w-4 h-4" />
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                                        Approved Supplier Replacements Awaiting Intake ({approvedReplacements.length})
                                    </h4>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                        Dock Intake Ready
                                    </span>
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Approved defective return claims with Replacement resolution. Ready for dock verification and inventory restock.
                                </p>
                            </div>
                        </div>

                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                            {approvedReplacements.reduce((acc, r) => acc + (Number(r.defective_quantity) || 0), 0)} units total pending
                        </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-emerald-500/15">
                        {approvedReplacements.map((rep) => (
                            <div
                                key={`rep_card_${rep.id}`}
                                className="p-3 sm:p-3.5 rounded-2xl bg-white/70 dark:bg-slate-900/60 border border-emerald-500/20 flex items-center justify-between gap-3 shadow-xs"
                            >
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-black text-slate-900 dark:text-white truncate">
                                            {rep.item_name}
                                        </span>
                                        <span className="text-[10px] font-extrabold px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono">
                                            {rep.defective_quantity} {rep.unit}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                        PO #{rep.po_number} • Vendor: {rep.supplier_name} • RMA: {rep.resolution_details?.supplier_reference || "Assigned"}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedReplacementClaim(rep);
                                        setIsReplacementModalOpen(true);
                                    }}
                                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white text-xs font-black shadow-sm active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Receive Replacement</span>
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 3. Inbound Supplier Shipments Table */}
            <div className={NEU_TABLE_SHELL}>
                {filteredOrders.length === 0 ? (
                    <div className={`${NEU_EMPTY_WELL} p-12 text-center`}>
                        <div className={`${NEU_ICON_WELL} w-14 h-14 mx-auto mb-3 text-slate-400 dark:text-slate-500`}>
                            <Truck className="w-6 h-6" />
                        </div>
                        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">No Supplier Orders Found</h4>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                            No supplier orders match your search or filter. Issue purchase orders in Procurement or use Ad-hoc Stock In.
                        </p>
                    </div>
                ) : (
                    <div className={NEU_TABLE_WELL}>
                        <div className="overflow-x-auto">
                            <table className="table-pro w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                        <th className="px-4 py-3.5">PO Number</th>
                                        <th className="px-4 py-3.5">Supplier</th>
                                        <th className="px-4 py-3.5">Items</th>
                                        <th className="px-4 py-3.5">Approvals</th>
                                        <th className="px-4 py-3.5">Status</th>
                                        <th className="px-4 py-3.5 !text-right whitespace-nowrap">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {paginatedOrders.map((po) => {
                                        const isDelivered = po.status === "Delivered" || po.status === "received";
                                        const isExpanded = expandedPOId === po.id;
                                        const itemsList = Array.isArray(po.items) ? po.items : [];
                                        const poReplacements = approvedReplacements.filter(
                                            (r) => r.po_number === po.po_number || r.purchase_order_id === po.id
                                        );

                                        return (
                                            <React.Fragment key={po.id}>
                                                <tr className="transition-colors">
                                                    <td data-label="PO Number" className="px-4 py-3.5 align-middle">
                                                        <div className="flex items-center gap-3">
                                                            <div
                                                                className={`${NEU_ICON_WELL} ${
                                                                    isDelivered
                                                                        ? "text-emerald-600 dark:text-emerald-400"
                                                                        : "text-pink-600 dark:text-pink-400"
                                                                }`}
                                                            >
                                                                <Truck className="w-4 h-4" />
                                                            </div>
                                                            <div>
                                                                <span className="font-black text-slate-900 dark:text-white font-mono text-xs">
                                                                    #{po.po_number || `PO-${po.id}`}
                                                                </span>
                                                                <div className="text-[10px] text-slate-400">
                                                                    Ordered: {new Date(po.created_at || Date.now()).toLocaleDateString()}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>

                                                    <td data-label="Supplier" className="px-4 py-3.5 align-middle">
                                                        <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                            <Building2 className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                                                            <span className="truncate max-w-[180px]">{po.supplier_name || "Assigned Supplier"}</span>
                                                        </div>
                                                        {po.delivery_date && (
                                                            <div className="text-[10px] text-slate-400">
                                                                Delivered: {new Date(po.delivery_date).toLocaleDateString()}
                                                            </div>
                                                        )}
                                                    </td>

                                                    <td data-label="Items" className="px-4 py-3.5 align-middle">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className={`${NEU_PILL_INSET} px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center whitespace-nowrap`}>
                                                                {itemsList.length} {itemsList.length === 1 ? "item" : "items"}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedPOId(isExpanded ? null : po.id)}
                                                                className={`${NEU_ACTION_BTN_BASE} !h-7 px-2.5 text-[10px] text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400`}
                                                            >
                                                                <span>{isExpanded ? "Hide" : "Details"}</span>
                                                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                                            </button>
                                                        </div>
                                                    </td>

                                                    <td data-label="Approvals" className="px-4 py-3.5 align-middle">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className={`${NEU_PILL_INSET} inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400`}>
                                                                <ShieldCheck className="w-3 h-3 text-emerald-500 shrink-0" />
                                                                <span>Admin</span>
                                                            </span>
                                                            <span className={`${NEU_PILL_INSET} inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold text-blue-600 dark:text-blue-400`}>
                                                                <CheckCircle2 className="w-3 h-3 text-blue-500 shrink-0" />
                                                                <span>Finance</span>
                                                            </span>
                                                            {poReplacements.length > 0 && (
                                                                <span className={`${NEU_PILL_INSET} inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 animate-pulse`}>
                                                                    <RotateCcw className="w-3 h-3 text-emerald-500 shrink-0" />
                                                                    <span>RMA ({poReplacements.length})</span>
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>

                                                    <td data-label="Status" className="px-4 py-3.5 align-middle whitespace-nowrap">
                                                        <span
                                                            className={`${NEU_PILL_RAISED} px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap ${
                                                                isDelivered
                                                                    ? "text-emerald-600 dark:text-emerald-400"
                                                                    : "text-pink-600 dark:text-pink-400"
                                                            }`}
                                                        >
                                                            <span
                                                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                                    isDelivered ? "bg-emerald-500" : "bg-pink-500"
                                                                }`}
                                                            />
                                                            <span>{isDelivered ? "Received" : "Issued"}</span>
                                                        </span>
                                                    </td>

                                                    <td data-label="Actions" className="px-4 py-3.5 !text-right align-middle whitespace-nowrap">
                                                        <div className="inline-flex items-center justify-end gap-2 flex-wrap xl:flex-nowrap">
                                                            <button
                                                                type="button"
                                                                onClick={() => setViewingPO(po)}
                                                                className={`${NEU_ACTION_BTN_BASE} w-[84px] px-2.5 text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400`}
                                                                title="View complete purchase order details (view only)"
                                                            >
                                                                <FileText className="w-3 h-3 text-pink-500 shrink-0" />
                                                                <span>View PO</span>
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setDefectModalTargetPO(po);
                                                                    setIsDefectModalOpen(true);
                                                                }}
                                                                className={`${NEU_ACTION_BTN_BASE} w-[118px] px-2.5 text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300`}
                                                                title="Report Defective / Damaged items for this purchase order"
                                                            >
                                                                <AlertCircle className="w-3 h-3 shrink-0" />
                                                                <span>Report Defect</span>
                                                            </button>

                                                            {poReplacements.map((rep) => (
                                                                <button
                                                                    key={`btn_rep_${rep.id}`}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedReplacementClaim(rep);
                                                                        setIsReplacementModalOpen(true);
                                                                    }}
                                                                    className={`${NEU_ACTION_EMERALD_BASE} px-3`}
                                                                    title={`Receive approved replacement for Claim #${rep.return_request_number} (${rep.item_name})`}
                                                                >
                                                                    <RotateCcw className="w-3 h-3 shrink-0" />
                                                                    <span>Receive Replacement ({rep.defective_quantity})</span>
                                                                </button>
                                                            ))}

                                                            {!isDelivered ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleOpenReceiveModal(po)}
                                                                    className={`${NEU_ACTION_PRIMARY_BASE} min-w-[144px] px-3`}
                                                                >
                                                                    <ArrowDownToLine className="w-3 h-3 shrink-0" />
                                                                    <span>Receive Supplies</span>
                                                                </button>
                                                            ) : (
                                                                <span className={`${NEU_ACTION_STATUS_INSET_BASE} min-w-[144px] px-3 text-emerald-600 dark:text-emerald-400`}>
                                                                    <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                                                                    <span>Stocked</span>
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>

                                                {/* Collapsible Line Items Sub-Row */}
                                                {isExpanded && (
                                                    <tr>
                                                        <td colSpan={6} className="p-0">
                                                            <div className="p-4 bg-[#e4ebf5]/60 dark:bg-[#11121b]/80 border-t border-slate-200/60 dark:border-white/[0.06]">
                                                                <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                                                                    <Boxes className="w-3.5 h-3.5 text-pink-500" />
                                                                    <span>Ordered Items Breakdown:</span>
                                                                </h5>
                                                                <div className={NEU_EMPTY_WELL}>
                                                                    <div className="overflow-x-auto">
                                                                        <table className="table-pro w-full text-left text-xs border-collapse">
                                                                            <thead>
                                                                                <tr className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                                                                    <th className="py-2.5 px-3.5">Item Name</th>
                                                                                    <th className="py-2.5 px-3.5">SKU / Code</th>
                                                                                    <th className="py-2.5 px-3.5 !text-right">Quantity Ordered</th>
                                                                                    <th className="py-2.5 px-3.5 !text-right">Unit Price</th>
                                                                                    <th className="py-2.5 px-3.5 !text-right">Current Warehouse Stock</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {itemsList.map((item: any, idx: number) => {
                                                                                    const matchedInv = inventoryItems.find(
                                                                                        (inv) =>
                                                                                            inv.item_name &&
                                                                                            (item.item_name || item.name) &&
                                                                                            inv.item_name.toLowerCase() === (item.item_name || item.name).toLowerCase()
                                                                                    );

                                                                                    return (
                                                                                        <tr key={idx}>
                                                                                            <td data-label="Item Name" className="py-2.5 px-3.5 font-bold text-slate-800 dark:text-slate-200">
                                                                                                {item.item_name || item.name || "Supplies"}
                                                                                            </td>
                                                                                            <td data-label="SKU / Code" className="py-2.5 px-3.5 font-mono text-[11px] text-slate-400">
                                                                                                {item.item_code || matchedInv?.item_code || "—"}
                                                                                            </td>
                                                                                            <td data-label="Quantity" className="py-2.5 px-3.5 !text-right font-black text-pink-600 dark:text-pink-400 font-mono">
                                                                                                {item.quantity || item.quantity_ordered || 1} {item.unit || "units"}
                                                                                            </td>
                                                                                            <td data-label="Unit Price" className="py-2.5 px-3.5 !text-right text-slate-600 dark:text-slate-300 font-mono">
                                                                                                ₱{Number(item.unit_price || item.price || 0).toLocaleString()}
                                                                                            </td>
                                                                                            <td data-label="Warehouse Stock" className="py-2.5 px-3.5 !text-right font-bold text-slate-700 dark:text-slate-300">
                                                                                                {matchedInv ? `${matchedInv.current_stock} ${matchedInv.unit}` : "Not in inventory"}
                                                                                            </td>
                                                                                        </tr>
                                                                                    );
                                                                                })}
                                                                            </tbody>
                                                                        </table>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Pagination Controls */}
                {filteredOrders.length > 0 && (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 px-1 mt-4">
                        <p className={`${NEU_PILL_INSET} px-3.5 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-medium`}>
                            Showing <span className="font-bold text-slate-800 dark:text-slate-200">{(currentPage - 1) * pageSize + 1}</span> to{" "}
                            <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * pageSize, filteredOrders.length)}</span> of{" "}
                            <span className="font-bold text-slate-800 dark:text-slate-200">{filteredOrders.length}</span> purchase orders
                        </p>
                        <Pagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            onPageChange={setCurrentPage}
                        />
                    </div>
                )}
            </div>

            {/* 4. Modal: Receive Shipment from Supplier */}
            {isReceiveModalOpen && selectedPO && (
                <Portal>
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                        <div className="w-full max-w-xl rounded-3xl bg-[#f0f3f8] dark:bg-[#1a1c29] border border-white/80 dark:border-white/10 shadow-[12px_12px_36px_rgba(166,175,195,0.5),-12px_-12px_36px_rgba(255,255,255,0.95),inset_0_1px_1.5px_rgba(255,255,255,0.9)] dark:shadow-[14px_14px_40px_rgba(0,0,0,0.85),-8px_-8px_24px_rgba(255,255,255,0.03),inset_0_1px_1px_rgba(255,255,255,0.07)] p-6 overflow-hidden">
                            <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-white/[0.06] pb-4">
                                <div>
                                    <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                        <ArrowDownToLine className="w-5 h-5 text-pink-500" />
                                        <span>Receive Inbound Supplies</span>
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        PO #{selectedPO.po_number} • Supplier: {selectedPO.supplier_name}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsReceiveModalOpen(false)}
                                    className="w-8 h-8 rounded-full bg-[#f0f3f8] dark:bg-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmReceiving} className="mt-5 space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Delivery Receipt (DR) #
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={receiptForm.deliveryReceiptNumber}
                                            onChange={(e) => setReceiptForm({ ...receiptForm, deliveryReceiptNumber: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-mono"
                                            placeholder="Enter DR #"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            PO Number
                                        </label>
                                        <input
                                            type="text"
                                            readOnly
                                            value={selectedPO?.po_number ? `#${selectedPO.po_number}` : (receiptForm.invoiceNumber ? `#${receiptForm.invoiceNumber}` : "—")}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#101118] shadow-[inset_1px_1px_3px_rgba(166,175,195,0.25),inset_-1px_-1px_3px_rgba(255,255,255,0.6)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5)] border border-slate-200/60 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-mono font-bold cursor-not-allowed select-none opacity-90"
                                            placeholder="PO Number"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Storage Location Destination <span className="text-pink-500 font-black">*</span>
                                        </label>
                                        <select
                                            required
                                            value={receiptForm.storageLocation}
                                            onChange={(e) => setReceiptForm({ ...receiptForm, storageLocation: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-bold"
                                        >
                                            <option value="">-- Select Destination Storage Zone (Required) --</option>
                                            {storageZones.map((zone) => (
                                                <option key={zone.id || zone.zone_code} value={zone.zone_code}>
                                                    {zone.zone_code} — {zone.zone_name} ({zone.building_or_hub || "Main Hub"})
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Quality Inspection Result
                                        </label>
                                        <select
                                            value={receiptForm.condition}
                                            onChange={(e) => setReceiptForm({ ...receiptForm, condition: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                        >
                                            <option value="Passed QC Inspection">Passed QC Inspection (100% Good)</option>
                                            <option value="Minor Packaging Wear">Minor Packaging Wear (Acceptable)</option>
                                            <option value="Partial Delivery">Partial Delivery (Follow-up Needed)</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Line items quantity & minimum stock confirmation */}
                                <div>
                                    <div className="flex items-center justify-between flex-wrap gap-1 mb-1.5">
                                        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                                            Verify Received Quantities &amp; Minimum Stock Thresholds:
                                        </label>
                                        <span className="text-[10px] text-slate-400">
                                            0 = Out of Stock · &le; Min Stock = Low Stock (0 disables alert)
                                        </span>
                                    </div>
                                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                        {Array.isArray(selectedPO.items) && selectedPO.items.map((item: any, idx: number) => {
                                            const key = item.id || `item-${idx}`;
                                            const curVal = receiptForm.itemsReceived[key] ?? Number(item.quantity || item.quantity_ordered || 1);
                                            const curMin = receiptForm.itemsMinStock[key] ?? 0;
                                            const rawName = String(item.item_name || item.name || "").toLowerCase().trim();
                                            const poSup = String(selectedPO.supplier_name || "").toLowerCase().trim();
                                            const existingInv =
                                                inventoryItems.find(
                                                    (inv) =>
                                                        inv.item_name &&
                                                        String(inv.item_name).toLowerCase().trim() === rawName &&
                                                        inv.supplier &&
                                                        poSup &&
                                                        String(inv.supplier).toLowerCase().trim() === poSup
                                                ) ||
                                                inventoryItems.find(
                                                    (inv) => inv.item_name && String(inv.item_name).toLowerCase().trim() === rawName
                                                );
                                            const projectedStock = (Number(existingInv?.current_stock) || 0) + Math.max(0, Number(curVal) || 0);
                                            const previewStatus =
                                                projectedStock <= 0
                                                    ? "out-of-stock"
                                                    : curMin > 0 && projectedStock <= curMin
                                                    ? "low-stock"
                                                    : "available";

                                            return (
                                                <div
                                                    key={key}
                                                    className="p-3 rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] border border-slate-200/60 dark:border-slate-800 shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                                                {item.item_name || item.name}
                                                            </span>
                                                            <span
                                                                className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase ${
                                                                    previewStatus === "out-of-stock"
                                                                        ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                                                                        : previewStatus === "low-stock"
                                                                        ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                                                                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                                                                }`}
                                                            >
                                                                {previewStatus === "out-of-stock"
                                                                    ? "Out of Stock"
                                                                    : previewStatus === "low-stock"
                                                                    ? "Low Stock"
                                                                    : "Available"}
                                                            </span>
                                                        </div>
                                                        <div className="text-[10px] text-slate-400">
                                                            Ordered: {item.quantity || item.quantity_ordered} {item.unit || "units"} · Projected stock: {projectedStock}
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px] text-slate-500 font-bold">Qty Received:</span>
                                                            <input
                                                                type="number"
                                                                min={1}
                                                                value={curVal}
                                                                onChange={(e) => {
                                                                    const val = parseInt(e.target.value, 10) || 0;
                                                                    setReceiptForm({
                                                                        ...receiptForm,
                                                                        itemsReceived: {
                                                                            ...receiptForm.itemsReceived,
                                                                            [key]: val,
                                                                        },
                                                                    });
                                                                }}
                                                                className="w-16 px-2 py-1 text-xs text-right font-black rounded-lg bg-white dark:bg-[#1a1c29] border border-slate-300 dark:border-slate-700 text-pink-600 dark:text-pink-400 focus:outline-none focus:border-pink-500"
                                                            />
                                                        </div>

                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px] text-slate-500 font-bold" title="Low stock threshold (0 disables low-stock alert)">
                                                                Min Stock:
                                                            </span>
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                value={curMin}
                                                                onChange={(e) => {
                                                                    const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                                                                    setReceiptForm({
                                                                        ...receiptForm,
                                                                        itemsMinStock: {
                                                                            ...receiptForm.itemsMinStock,
                                                                            [key]: val,
                                                                        },
                                                                    });
                                                                }}
                                                                title="Stock <= Min triggers Low Stock; 0 = Out of Stock"
                                                                className="w-16 px-2 py-1 text-xs text-right font-black rounded-lg bg-white dark:bg-[#1a1c29] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-pink-500"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        Receiving Notes &amp; Inspector Remarks
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={receiptForm.notes}
                                        onChange={(e) => setReceiptForm({ ...receiptForm, notes: e.target.value })}
                                        className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                        placeholder="Add inspection remarks or notes..."
                                    />
                                </div>

                                <div className="pt-3 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-end gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setIsReceiveModalOpen(false)}
                                        className="px-4 py-2 rounded-xl bg-[#f0f3f8] dark:bg-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-200 text-xs font-bold transition-all shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSubmitting}
                                        className="px-5 py-2 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-black shadow-[0_4px_14px_rgba(236,72,153,0.45),inset_0_1px_1.5px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.25)] active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
                                    >
                                        {isSubmitting ? (
                                            <>
                                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                <span>Restocking Inventory...</span>
                                            </>
                                        ) : (
                                            <>
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                <span>Confirm &amp; Restock</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </Portal>
            )}

            {/* 5. Modal: Ad-hoc Direct Stock In */}
            {isDirectStockModalOpen && (
                <Portal>
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                        <div className="w-full max-w-lg rounded-3xl bg-[#f0f3f8] dark:bg-[#1a1c29] border border-white/80 dark:border-white/10 shadow-[12px_12px_36px_rgba(166,175,195,0.5),-12px_-12px_36px_rgba(255,255,255,0.95),inset_0_1px_1.5px_rgba(255,255,255,0.9)] dark:shadow-[14px_14px_40px_rgba(0,0,0,0.85),-8px_-8px_24px_rgba(255,255,255,0.03),inset_0_1px_1px_rgba(255,255,255,0.07)] p-6 overflow-hidden">
                            <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-white/[0.06] pb-4">
                                <div>
                                    <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                        <Plus className="w-5 h-5 text-pink-500" />
                                        <span>Ad-hoc Warehouse Stock In</span>
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        Directly increase warehouse stock without an existing Purchase Order.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsDirectStockModalOpen(false)}
                                    className="w-8 h-8 rounded-full bg-[#f0f3f8] dark:bg-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmDirectStock} className="mt-5 space-y-4">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        Select Inventory Item to Restock
                                    </label>
                                    <select
                                        required
                                        value={directStockForm.itemId}
                                        onChange={(e) => {
                                            const selectedId = e.target.value;
                                            const matched = inventoryItems.find((inv) => String(inv.id) === String(selectedId));
                                            setDirectStockForm({
                                                ...directStockForm,
                                                itemId: selectedId,
                                                minimumStock: matched ? Math.max(0, Number(matched.minimum_stock) || 0) : 0,
                                                storageLocation: directStockForm.storageLocation || matched?.storage_location || "",
                                            });
                                        }}
                                        className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                    >
                                        <option value="">-- Choose Item from Inventory --</option>
                                        {inventoryItems.map((item) => (
                                            <option key={item.id} value={item.id}>
                                                {item.item_name} ({item.item_code}) - Current: {item.current_stock} {item.unit}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Quantity to Add
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            required
                                            value={directStockForm.quantity}
                                            onChange={(e) => setDirectStockForm({ ...directStockForm, quantity: parseInt(e.target.value, 10) || 1 })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-bold"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Minimum Stock (Alert)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={directStockForm.minimumStock}
                                            onChange={(e) => setDirectStockForm({ ...directStockForm, minimumStock: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                                            title="Stock <= Min triggers Low Stock; 0 = Out of Stock"
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-bold"
                                        />
                                        <span className="text-[10px] text-slate-400 mt-0.5 block">
                                            &le; Min = Low Stock (0 disables)
                                        </span>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Supplier / Source Name
                                        </label>
                                        <input
                                            type="text"
                                            value={directStockForm.supplierName}
                                            onChange={(e) => setDirectStockForm({ ...directStockForm, supplierName: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                            placeholder="Enter supplier name"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Storage Bin / Location <span className="text-pink-500 font-black">*</span>
                                        </label>
                                        <select
                                            required
                                            value={directStockForm.storageLocation}
                                            onChange={(e) => setDirectStockForm({ ...directStockForm, storageLocation: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-bold"
                                        >
                                            <option value="">-- Select Destination Storage Zone (Required) --</option>
                                            {storageZones.map((zone) => (
                                                <option key={zone.id || zone.zone_code} value={zone.zone_code}>
                                                    {zone.zone_code} — {zone.zone_name} ({zone.building_or_hub || "Main Hub"})
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            DR or Reference #
                                        </label>
                                        <input
                                            type="text"
                                            value={directStockForm.drNumber}
                                            onChange={(e) => setDirectStockForm({ ...directStockForm, drNumber: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-mono"
                                            placeholder="Enter reference #"
                                        />
                                    </div>
                                </div>

                                <div className="pt-3 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-end gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setIsDirectStockModalOpen(false)}
                                        className="px-4 py-2 rounded-xl bg-[#f0f3f8] dark:bg-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-200 text-xs font-bold transition-all shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSubmitting}
                                        className="px-5 py-2 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-black shadow-[0_4px_14px_rgba(236,72,153,0.45),inset_0_1px_1.5px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.25)] active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
                                    >
                                        {isSubmitting ? (
                                            <>
                                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                <span>Processing...</span>
                                            </>
                                        ) : (
                                            <>
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                <span>Confirm Stock In</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </Portal>
            )}

            {/* View-Only Purchase Order Details Modal */}
            <DigitalReceiptModal
                isOpen={Boolean(viewingPO)}
                onClose={() => setViewingPO(null)}
                order={viewingPO}
            />

            {/* Modal for Reporting Defective Items & Initiating Supplier Return */}
            <ReportDefectiveItemsModal
                isOpen={isDefectModalOpen}
                onClose={() => {
                    setIsDefectModalOpen(false);
                    setDefectModalTargetPO(null);
                }}
                purchaseOrders={eligibleOrders}
                initialPO={defectModalTargetPO}
                onSuccess={() => {
                    onRefresh();
                }}
            />

            {/* Modal for Receiving Approved Supplier Replacements */}
            <ReceiveReplacementModal
                isOpen={isReplacementModalOpen}
                onClose={() => {
                    setIsReplacementModalOpen(false);
                    setSelectedReplacementClaim(null);
                }}
                returnRequest={selectedReplacementClaim}
                inventoryItems={inventoryItems}
                onSuccess={() => {
                    loadApprovedReplacements();
                    onRefresh();
                }}
            />
        </div>
    );
}
