"use client";

import React, { useState, useMemo, useEffect } from "react";
import { 
    Send, 
    CheckCircle2, 
    Clock, 
    Search, 
    Filter, 
    Share2, 
    Boxes, 
    ArrowUpFromLine, 
    FileText, 
    Building2, 
    User, 
    AlertTriangle,
    Printer,
    BadgeAlert,
    X,
    ChevronDown,
    ChevronUp,
    RefreshCw,
    Eye,
    ArrowUpDown,
    Truck
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../../lib/services/client/supabase";
import Portal from "../../../../components/client/Portal";
import { useDebounce } from "../../../../hooks/useDebounce";
import Cards from "../../../../components/global/Cards";
import { logStockMovement } from "../../../inventory/server/stock-movements";
import { user } from "../../../../lib/services/Class/user";
import { PurchaseRequestFormModal } from "../../../inventory/components/modals/PurchaseRequestFormModal";
import { issueRequisitionSupplies } from "../../../inventory/server/query";
import { Pagination } from "../../../../components/global/pagination";
import {
    checkRequestHasAvailableStock,
    getItemAvailableStock,
    getItemFleetStage,
    getRequestApprovalInfo,
    getRequestFleetStage,
    isItemInFleetDelivery,
} from "../../server/warehouse-stock-utils";
import {
    NEU_TABLE_SHELL,
    NEU_TABLE_WELL,
    NEU_EMPTY_WELL,
    NEU_ICON_WELL,
    NEU_PILL_INSET,
    NEU_PILL_RAISED,
    NEU_ACTION_BTN_BASE,
    NEU_ACTION_PRIMARY_BASE,
    NEU_ACTION_STATUS_INSET_BASE,
} from "../../lib/warehousingNeuStyles";

interface IssueRequestsTabProps {
    requests: any[];
    inventoryItems: any[];
    onRefresh: () => void;
}

const NEU_ACTION_BTN = `${NEU_ACTION_BTN_BASE} w-[76px] px-2.5 text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400`;
const NEU_ACTION_PRIMARY = `${NEU_ACTION_PRIMARY_BASE} min-w-[156px] px-3`;
const NEU_ACTION_STATUS_INSET = `${NEU_ACTION_STATUS_INSET_BASE} min-w-[156px] px-3`;

export function IssueRequestsTab({
    requests,
    inventoryItems,
    onRefresh,
}: IssueRequestsTabProps) {
    const [searchTerm, setSearchTerm] = useState("");
    const debouncedSearchTerm = useDebounce(searchTerm, 300);
    const [departmentFilter, setDepartmentFilter] = useState("All");
    const [statusFilter, setStatusFilter] = useState<"All" | "Approved" | "Completed">("All");
    const [sortBy, setSortBy] = useState<"approved_date" | "approver" | "department" | "priority" | "created_at">("approved_date");

    // Pagination state
    const [currentPage, setCurrentPage] = useState<number>(1);
    const pageSize = 8;

    // Modal state for Issuing Supplies
    const [isIssueModalOpen, setIsIssueModalOpen] = useState(false);
    const [selectedRequest, setSelectedRequest] = useState<any | null>(null);
    const [issueForm, setIssueForm] = useState({
        recipientName: "",
        recipientEmployeeId: "",
        releasingOfficer: "",
        handoverLocation: "",
        issuedItems: {} as Record<string, number>, // itemId -> qtyToIssue
        handoverNotes: "",
    });

    // Digital Issuance Pass / Receipt modal
    const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
    const [completedVoucher, setCompletedVoucher] = useState<any | null>(null);

    // Track locally issued/released requests initialized from localStorage
    const [issuedRequestIds, setIssuedRequestIds] = useState<Set<string>>(() => {
        if (typeof window !== "undefined") {
            try {
                const saved = localStorage.getItem("airship_issued_requisitions");
                if (saved) return new Set(JSON.parse(saved));
            } catch {}
        }
        return new Set();
    });

    const markRequestAsIssued = (reqId: string, reqNumber?: string) => {
        setIssuedRequestIds((prev) => {
            const next = new Set(prev);
            if (reqId) next.add(String(reqId));
            if (reqNumber) next.add(String(reqNumber));
            if (typeof window !== "undefined") {
                try {
                    localStorage.setItem("airship_issued_requisitions", JSON.stringify(Array.from(next)));
                } catch {}
            }
            return next;
        });
    };

    // View Request Details Modal
    const [selectedRequestForView, setSelectedRequestForView] = useState<any | null>(null);

    // Live Realtime Subscription for Requests, Inventory Items & Stock Movements
    useEffect(() => {
        const channelId = `warehouse_issue_requests_realtime_${Math.random().toString(36).substring(2, 9)}`;
        const channel = supabase
            .channel(channelId)
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "purchase_requests" },
                () => {
                    onRefresh();
                }
            )
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "inventory_requests" },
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
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "stock_movements" },
                () => {
                    onRefresh();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [onRefresh]);

    // Keep selectedRequestForView in sync when requests update in realtime
    useEffect(() => {
        if (selectedRequestForView) {
            const updated = requests.find((r) => 
                (r.id && selectedRequestForView.id && String(r.id) === String(selectedRequestForView.id)) ||
                (r.request_number && selectedRequestForView.request_number && r.request_number === selectedRequestForView.request_number)
            );
            if (updated) {
                setSelectedRequestForView(updated);
            }
        }
    }, [requests]);

    const [isSubmitting, setIsSubmitting] = useState(false);

    // Extract unique departments for filter tabs
    const departments = useMemo(() => {
        const set = new Set<string>();
        requests.forEach((r) => {
            if (r.department) set.add(r.department);
        });
        return ["All", ...Array.from(set)];
    }, [requests]);

    const isRejectedItem = (it: any) => String(it?.status || "").trim().toLowerCase() === "rejected" || it?.is_rejected === true;
    const getFleetDeliveryStage = (r: any): "delivery_requested" | "on_the_way" | "picked_up" | null => {
        return getRequestFleetStage(r);
    };
    // Helper to evaluate if a requisition is 100% completed/released (no deficit remaining)
    const checkIsCompleted = (r: any) => {
        if (getFleetDeliveryStage(r) !== null) return false;
        const rawItems = Array.isArray(r.items) ? r.items : (typeof r.items === "string" ? JSON.parse(r.items || "[]") : []);
        const st = String(r.status || "").trim().toLowerCase();

        if (rawItems.length > 0) {
            const activeItems = rawItems.filter((it: any) => !isRejectedItem(it)); if (activeItems.length === 0) return false;
            const hasRemainingDeficit = activeItems.some((it: any) => {
                const reqQ = Number(it.quantity || it.quantity_requested || 0);
                const isQ = Number(it.issued_quantity) || 0;
                const defQ = it.deficit_quantity !== undefined ? Number(it.deficit_quantity) : Math.max(0, reqQ - isQ);
                return defQ > 0;
            });
            if (hasRemainingDeficit) return false;

            const allItemsFullyIssued = activeItems.every((it: any) => {
                if (isItemInFleetDelivery(it)) return false;
                const reqQ = Number(it.quantity || it.quantity_requested || 0);
                const isQ = Number(it.issued_quantity) || 0;
                return (isQ >= reqQ && reqQ > 0) || String(it.status || "").toLowerCase() === "released" || it.status === "Delivered" || it.is_released === true || it.is_issued === true;
            });
            return allItemsFullyIssued;
        }

        const isStatusCompleted = st === "delivered" || st === "completed" || st === "fulfilled" || st === "received";
        return isStatusCompleted || Boolean(r.fulfilled_at) || Boolean(r.fulfilled_by);
    };

    // Helper to check if a requisition is partially released (some units issued, deficit still remains)
    const checkIsPartiallyReleased = (r: any) => {
        const rawItems = Array.isArray(r.items) ? r.items : (typeof r.items === "string" ? JSON.parse(r.items || "[]") : []);
        const activePartialItems = rawItems.filter((it: any) => !isRejectedItem(it)); if (activePartialItems.length === 0) return false;
        const totalIssued = activePartialItems.reduce((acc: number, it: any) => acc + (Number(it.issued_quantity) || 0), 0);
        const totalDeficit = activePartialItems.reduce((acc: number, it: any) => {
            const reqQ = Number(it.quantity || it.quantity_requested || 0);
            const isQ = Number(it.issued_quantity) || 0;
            return acc + (it.deficit_quantity !== undefined ? Number(it.deficit_quantity) : Math.max(0, reqQ - isQ));
        }, 0);
        return totalIssued > 0 && totalDeficit > 0;
    };

    // Filter requests
    const filteredRequests = useMemo(() => {
        const filtered = requests.filter((r) => {
            const rawItems = Array.isArray(r.items) ? r.items : (typeof r.items === "string" ? JSON.parse(r.items || "[]") : []);
            const matchesSearch =
                (r.request_number || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase()) ||
                (r.department || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase()) ||
                (r.requested_by || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase()) ||
                rawItems.some((i: any) => (i.item_name || i.name || "").toLowerCase().includes(debouncedSearchTerm.toLowerCase()));

            const st = String(r.status || "").trim().toLowerCase();
            const fleetStage = getFleetDeliveryStage(r);
            const isFleetActive = fleetStage !== null;
            const isCompleted = checkIsCompleted(r);
            const isPartial = !isFleetActive && checkIsPartiallyReleased(r);
            const isRejected = st === "rejected" || st === "cancelled";

            const hasApprovedItems = rawItems.some((i: any) => 
                i.is_approved === true || 
                i.is_approve === true || 
                isItemInFleetDelivery(i) ||
                String(i.status || "").toLowerCase() === "approved" ||
                String(i.status || "").toLowerCase() === "released" ||
                String(i.status || "").toLowerCase() === "partially released" ||
                String(i.status || "").toLowerCase() === "delivered" ||
                String(i.action || "").toLowerCase().includes("warehousing") ||
                Number(i.approved_quantity) > 0 ||
                Number(i.available_quantity) > 0 ||
                Number(i.exported_quantity) > 0
            );

            // A request is only considered purely pending if NO item in it has been approved or released
            const isPending = (st === "pending" || st === "review pending") && !isCompleted && !isPartial && !isFleetActive && !hasApprovedItems;
            if (isRejected || isPending) return false;

            const isApproved = (
                st === "approved" || 
                st.includes("approved") || 
                st === "partially approved" || 
                st === "partially released" ||
                isFleetActive ||
                hasApprovedItems
            ) && !isRejected;

            // Strict requirement: Approved requisitions must have available warehouse stocks to be displayed for issuing
            const hasAvailableStock = checkRequestHasAvailableStock(r, inventoryItems);
            if (!isCompleted && !isFleetActive && !hasAvailableStock) {
                return false;
            }

            const matchesStatus =
                statusFilter === "All"
                    ? (isCompleted || isFleetActive || (isApproved && hasAvailableStock))
                    : statusFilter === "Approved"
                    ? (!isCompleted && (isFleetActive || hasAvailableStock))
                    : isCompleted;

            const matchesDept = departmentFilter === "All" || r.department === departmentFilter;

            return matchesSearch && matchesStatus && matchesDept;
        });

        // Sort requests: defaults to who approved / approval timestamp (newest first)
        return [...filtered].sort((a, b) => {
            const infoA = getRequestApprovalInfo(a);
            const infoB = getRequestApprovalInfo(b);

            if (sortBy === "approver") {
                const comp = (infoA.approverName || "Z").localeCompare(infoB.approverName || "Z");
                if (comp !== 0) return comp;
                return infoB.approvalDate - infoA.approvalDate;
            }

            if (sortBy === "priority") {
                const getPriorityRank = (p?: string) => {
                    const low = (p || "").toLowerCase().trim();
                    if (low === "critical") return 1;
                    if (low === "urgent" || low === "high") return 2;
                    return 3;
                };
                const rankDiff = getPriorityRank(a.priority) - getPriorityRank(b.priority);
                if (rankDiff !== 0) return rankDiff;
                return infoB.approvalDate - infoA.approvalDate;
            }

            if (sortBy === "department") {
                const deptComp = (a.department || "").localeCompare(b.department || "");
                if (deptComp !== 0) return deptComp;
                return infoB.approvalDate - infoA.approvalDate;
            }

            if (sortBy === "created_at") {
                const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
                const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
                return dateB - dateA;
            }

            // Default: "approved_date" - Sort by who approved / when approved (newest approvals first)
            if (infoA.approvalDate !== infoB.approvalDate) {
                return infoB.approvalDate - infoA.approvalDate;
            }
            const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
            const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
            return dateB - dateA;
        });
    }, [requests, inventoryItems, debouncedSearchTerm, statusFilter, departmentFilter, sortBy, issuedRequestIds]);

    // Reset pagination on filter or search term change
    React.useEffect(() => {
        setCurrentPage(1);
    }, [debouncedSearchTerm, statusFilter, departmentFilter, sortBy]);

    // Paginated slice
    const totalPages = Math.ceil(filteredRequests.length / pageSize) || 1;
    const paginatedRequests = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filteredRequests.slice(start, start + pageSize);
    }, [filteredRequests, currentPage, pageSize]);

    // Quick Stats
    const stats = useMemo(() => {
        const approvedCount = requests.filter((r) => {
            if (getFleetDeliveryStage(r) !== null) return false;
            const isCompleted = checkIsCompleted(r);
            if (isCompleted) return false;
            const st = String(r.status || "").trim().toLowerCase();
            const isRejected = st === "rejected" || st === "cancelled";
            const rawItems = Array.isArray(r.items) ? r.items : (typeof r.items === "string" ? JSON.parse(r.items || "[]") : []);
            const hasApprovedItems = rawItems.some((i: any) => 
                i.is_approved === true || 
                i.is_approve === true || 
                isItemInFleetDelivery(i) ||
                String(i.status || "").toLowerCase() === "approved" ||
                Number(i.approved_quantity) > 0 ||
                Number(i.available_quantity) > 0
            );
            const isPending = (st === "pending" || st === "review pending") && !hasApprovedItems;
            if (isRejected || isPending) return false;
            return checkRequestHasAvailableStock(r, inventoryItems);
        }).length;

        const completedCount = requests.filter((r) => {
            return checkIsCompleted(r);
        }).length;
        
        return {
            readyForIssuance: approvedCount,
            totalCompleted: completedCount,
            totalDepartments: new Set(requests.map((r) => r.department).filter(Boolean)).size,
            totalInventoryItems: inventoryItems.length,
        };
    }, [requests, inventoryItems, issuedRequestIds]);

    // Open Issue Modal
    const handleOpenIssueModal = (req: any) => {
        if (getFleetDeliveryStage(req) !== null && !checkRequestHasAvailableStock(req, inventoryItems)) {
            toast.warning("Direct issue is disabled while Fleet delivery is active for this request.");
            return;
        }
        setSelectedRequest(req);
        const initialMap: Record<string, number> = {};
        const itemsList = Array.isArray(req.items) ? req.items : (typeof req.items === "string" ? JSON.parse(req.items || "[]") : []);

        if (Array.isArray(itemsList)) {
            itemsList.forEach((item: any, idx: number) => {
                if (isRejectedItem(item)) return; const key = item.id || `item-${idx}`;
                if (isItemInFleetDelivery(item)) {
                    initialMap[key] = 0;
                    return;
                }
                const stockInfo = getItemAvailableStock(item, inventoryItems);
                const isApproved = item.is_approved === true || item.is_approve === true || String(item.status || "").toLowerCase() === "approved" || Number(item.available_quantity) > 0 || Number(item.approved_quantity) > 0 || (String(req.status || "").toLowerCase().includes("approved") && item.status !== "Rejected" && item.status !== "Pending");
                
                const availQty = stockInfo.availableToIssue;

                // Default to available units to dispense if approved, or 0 if unapproved/pending/rejected
                initialMap[key] = (isApproved && availQty > 0) ? availQty : 0;
            });
        }
        const activeCustodian = user.getName() || (typeof window !== "undefined" ? localStorage.getItem("user_name") || localStorage.getItem("logged_in_name") : "") || "Warehouse Custodian";

        setIssueForm({
            recipientName: req.requested_by || "",
            recipientEmployeeId: req.requested_by_id || req.requester_contact || "",
            releasingOfficer: activeCustodian,
            handoverLocation: "Central Warehouse Dispatch Bay 1",
            issuedItems: initialMap,
            handoverNotes: "",
        });
        setIsIssueModalOpen(true);
    };

    // Confirm Issue & Decrement Inventory via reliable Server Action
    const handleConfirmIssue = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedRequest) return;

        setIsSubmitting(true);
        try {
            const rawItems = Array.isArray(selectedRequest.items) ? selectedRequest.items : (typeof selectedRequest.items === "string" ? JSON.parse(selectedRequest.items || "[]") : []);
            const itemsList = rawItems.map((it: any) => {
                const itemName = it.item_name || it.name;
                const matched = inventoryItems.find((inv) =>
                    (inv.item_name && itemName && inv.item_name.toLowerCase().trim() === itemName.toLowerCase().trim()) ||
                    (it.item_code && inv.item_code === it.item_code)
                );
                return {
                    ...it,
                    catalog_item_id: it.catalog_item_id || matched?.id,
                };
            });

            // Execute server action for decrementing inventory and updating request status
            const res = await issueRequisitionSupplies({
                requestId: String(selectedRequest.id),
                requestNumber: selectedRequest.request_number,
                department: selectedRequest.department,
                recipientName: issueForm.recipientName,
                recipientEmployeeId: issueForm.recipientEmployeeId,
                releasingOfficer: issueForm.releasingOfficer,
                handoverLocation: issueForm.handoverLocation,
                handoverNotes: issueForm.handoverNotes,
                issuedItems: issueForm.issuedItems,
                items: itemsList,
            });

            if (!res.success) {
                throw new Error(res.error || "Failed to complete supply issuance.");
            }

            // Mark locally & in localStorage if 100% fulfilled
            if (res.data?.isFullyFulfilled) {
                markRequestAsIssued(String(selectedRequest.id), selectedRequest.request_number);
            }

            // Prepare voucher pass
            setCompletedVoucher({
                voucherNumber: `VOUCHER-${Date.now().toString().slice(-6)}`,
                requestNumber: selectedRequest.request_number,
                department: selectedRequest.department,
                recipientName: issueForm.recipientName,
                recipientEmployeeId: issueForm.recipientEmployeeId,
                releasingOfficer: issueForm.releasingOfficer,
                date: new Date().toLocaleDateString(),
                time: new Date().toLocaleTimeString(),
                items: (res.data?.items || itemsList).filter((it: any) => !isRejectedItem(it)),
                issuedItemsQty: issueForm.issuedItems,
                notes: issueForm.handoverNotes,
            });

            toast.success(res.message || `Supplies successfully issued to ${selectedRequest.department}! Stock updated.`);
            setIsIssueModalOpen(false);
            setIsVoucherModalOpen(true);
            onRefresh();
        } catch (err: any) {
            console.error("Error issuing supplies:", err);
            toast.error(err.message || "Failed to issue supplies.");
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
                    header="Approved Requisitions"
                    data={stats.readyForIssuance.toString()}
                    arrow="fas fa-arrow-down mr-1"
                    description="Ready to Dispense"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Ready for Issuance"
                    backIcon="fas fa-dolly-flatbed"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.readyForIssuance} requisitions approved by authorities and ready for material issuance.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />

                <Cards
                    frontIcon="fas fa-circle-check mr-1"
                    header="Issued & Fulfilled"
                    data={stats.totalCompleted.toString()}
                    arrow="fas fa-arrow-up mr-1"
                    description="Vouchers Released"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Fulfilled Requisitions"
                    backIcon="fas fa-receipt"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.totalCompleted} material issuance vouchers processed and released to departments.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />

                <Cards
                    frontIcon="fas fa-building mr-1"
                    header="Departments Served"
                    data={stats.totalDepartments.toString()}
                    arrow="fas fa-arrow-right mr-1"
                    description="Divisions"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Receiving Departments"
                    backIcon="fas fa-building"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.totalDepartments} organizational divisions receiving warehouse material dispatches.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />

                <Cards
                    frontIcon="fas fa-boxes-stacked mr-1"
                    header="Catalog SKUs"
                    data={stats.totalInventoryItems.toString()}
                    arrow="fas fa-arrow-up mr-1"
                    description="Tracked Items"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Available Inventory"
                    backIcon="fas fa-boxes-stacked"
                    headerTextColor="text-muted dark:text-white/80"
                    backDescription={`${stats.totalInventoryItems} unique stock-keeping units maintained in warehouse storage.`}
                    tooltip="Click to flip card"
                    frontTextColor="text-pink-600 dark:text-pink-400"
                    descriptionTextColor="text-slate-500 dark:text-slate-400"
                />
            </div>

            {/* 2. Controls & Actions Bar */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#f0f3f8] dark:bg-[#1d1e28] border border-white/70 dark:border-[#2a2b38] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9),inset_0_1px_1px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04),inset_0_1px_1px_rgba(255,255,255,0.06)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-1 min-w-[260px] flex-wrap">
                    <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Search by request #, department, or requester..."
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

                    {/* Department dropdown */}
                    <select
                        value={departmentFilter}
                        onChange={(e) => setDepartmentFilter(e.target.value)}
                        className="px-3 py-2 text-xs rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] border border-slate-200/60 dark:border-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-pink-500 cursor-pointer"
                    >
                        {departments.map((dept) => (
                            <option key={dept} value={dept}>
                                {dept === "All" ? "All Departments" : dept}
                            </option>
                        ))}
                    </select>

                    {/* Sort by dropdown */}
                    <div className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] border border-slate-200/60 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                        <ArrowUpDown className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as any)}
                            className="bg-transparent text-xs text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer pr-1"
                        >
                            <option value="approved_date">Sort: Approved Date (Newest)</option>
                            <option value="approver">Sort: Who Approved (A-Z)</option>
                            <option value="department">Sort: Department</option>
                            <option value="priority">Sort: Priority</option>
                            <option value="created_at">Sort: Request Date</option>
                        </select>
                    </div>

                    {/* Status filter */}
                    <div className="flex items-center rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] p-0.5 border border-slate-200/60 dark:border-slate-800 shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] shrink-0">
                        {(["All", "Approved", "Completed"] as const).map((filter) => (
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
                        onClick={onRefresh}
                        className="p-2 rounded-2xl bg-[#f0f3f8] dark:bg-[#1d1e28] border border-white/70 dark:border-[#2a2b38] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9),inset_0_1px_1px_rgba(255,255,255,0.8)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55),-2px_-2px_6px_rgba(255,255,255,0.04)] text-slate-600 dark:text-slate-300 hover:text-pink-600 text-xs font-bold transition-all cursor-pointer active:scale-95"
                        title="Refresh Approved Requests"
                    >
                        <RefreshCw className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* 3. Approved Department Requisitions Table */}
            <div className={NEU_TABLE_SHELL}>
                {filteredRequests.length === 0 ? (
                    <div className={`${NEU_EMPTY_WELL} p-12 text-center`}>
                        <div className={`${NEU_ICON_WELL} w-14 h-14 mx-auto mb-3 text-slate-400 dark:text-slate-500`}>
                            <Share2 className="w-6 h-6" />
                        </div>
                        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">No Department Requests Found</h4>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                            No approved requisitions match your criteria. Approved requests from departments will appear here ready for warehouse issuing.
                        </p>
                    </div>
                ) : (
                    <div className={NEU_TABLE_WELL}>
                        <div className="overflow-x-auto">
                            <table className="table-pro w-full text-left text-xs border-collapse">
                                <thead>
                                    <tr className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                        <th className="px-4 py-3.5">Request #</th>
                                        <th className="px-4 py-3.5">Department &amp; Requester</th>
                                        <th className="px-4 py-3.5">Requested Items</th>
                                        <th className="px-4 py-3.5">Stock Readiness</th>
                                        <th className="px-4 py-3.5">Status</th>
                                        <th className="px-4 py-3.5 !text-right whitespace-nowrap w-[256px]">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                {paginatedRequests.map((req) => {
                                    const fleetStage = getFleetDeliveryStage(req);
                                    const isFleetActive = fleetStage !== null;
                                    const isCompleted = checkIsCompleted(req);
                                    const isPartial = !isFleetActive && checkIsPartiallyReleased(req);
                                    const itemsList = Array.isArray(req.items) ? req.items : (typeof req.items === "string" ? JSON.parse(req.items || "[]") : []);

                                    // Approver info for the card
                                    const { approvalDate, approverName } = getRequestApprovalInfo(req);
                                    const formattedApprovalDate = approvalDate > 0 
                                        ? new Date(approvalDate).toLocaleDateString() 
                                        : (req.created_at ? new Date(req.created_at).toLocaleDateString() : "Recently");

                                    // Identify approved items vs items pending / routed to procurement
                                    const approvedItems = itemsList.filter((item: any) => {
                                        return (
                                            item.is_approved === true ||
                                            item.is_approve === true ||
                                            isItemInFleetDelivery(item) ||
                                            item.status === "Approved" ||
                                            String(item.status || "").toLowerCase() === "approved" ||
                                            Number(item.approved_quantity) > 0 ||
                                            (String(req.status || "").toLowerCase().includes("approved") && item.status !== "Pending" && item.status !== "Rejected")
                                        ) && item.status !== "Pending" && item.status !== "Rejected";
                                    });

                                    const approvedItemsCount = approvedItems.length;

                                    // Target items for warehouse issuing stock assessment:
                                    // If specific items are approved, assess readiness on those approved items.
                                    // Otherwise assess all non-rejected items.
                                    const targetList = approvedItems.length > 0 
                                        ? approvedItems 
                                        : itemsList.filter((it: any) => it.status !== "Rejected");
                                    const activeList = targetList.length > 0 ? targetList : itemsList;

                                    // Check stock feasibility across items
                                    let totalReqQty = 0;
                                    let totalIssuedQty = 0;
                                    let totalDeficitQty = 0;
                                    let totalAvailQty = 0;
                                    let totalAvailForDeficit = 0;
                                    let releasedItemsCount = 0;

                                    itemsList.forEach((item: any) => {
                                        const stockInfo = getItemAvailableStock(item, inventoryItems);
                                        const inStock = stockInfo.inStock;
                                        const reqQty = Number(item.quantity || item.quantity_requested) || 1;
                                        const itemIssued = Number(item.issued_quantity) || 0;
                                        const itemDeficit = stockInfo.remainingDeficit;

                                        totalReqQty += reqQty;
                                        totalIssuedQty += itemIssued;
                                        totalDeficitQty += itemDeficit;

                                        const availQty = stockInfo.availableToIssue;
                                        totalAvailQty += availQty;

                                        if (!isItemInFleetDelivery(item) && (item.is_released || item.status === "Released" || item.status === "Delivered" || (itemIssued >= reqQty && reqQty > 0))) {
                                            releasedItemsCount++;
                                        }

                                        if (itemDeficit > 0) {
                                            totalAvailForDeficit += Math.min(inStock, itemDeficit);
                                        }
                                    });

                                    // Calculate stock readiness specifically for targetList (approved items ready to issue)
                                    let targetFullCount = 0;
                                    let targetPartialCount = 0;
                                    let targetNoStockCount = 0;
                                    let targetTotalAvail = 0;
                                    let targetTotalReq = 0;

                                    activeList.forEach((item: any) => {
                                        const stockInfo = getItemAvailableStock(item, inventoryItems);
                                        const reqQty = Number(item.quantity || item.quantity_requested) || 1;
                                        const avail = stockInfo.availableToIssue;
                                        targetTotalAvail += avail;
                                        targetTotalReq += reqQty;

                                        if (avail >= reqQty && reqQty > 0) {
                                            targetFullCount++;
                                        } else if (avail > 0) {
                                            targetPartialCount++;
                                        } else {
                                            targetNoStockCount++;
                                        }
                                    });

                                    const isAllAvailable = activeList.length > 0 && targetFullCount === activeList.length;
                                    const isPartialAvailable = targetFullCount > 0 || targetPartialCount > 0;
                                    const hasStockForRemaining = totalAvailForDeficit > 0;
                                    const isSingleItem = activeList.length <= 1;

                                    return (
                                        <React.Fragment key={req.id}>
                                            <tr className="transition-colors">
                                                <td data-label="Request #" className="px-4 py-3.5 align-middle">
                                                    <div className="flex items-center gap-3">
                                                        <div
                                                            className={`${NEU_ICON_WELL} ${
                                                                isCompleted
                                                                    ? "text-emerald-600 dark:text-emerald-400"
                                                                    : fleetStage === "delivery_requested"
                                                                    ? "text-indigo-600 dark:text-indigo-400"
                                                                    : isFleetActive
                                                                    ? "text-sky-600 dark:text-sky-400"
                                                                    : isPartial
                                                                    ? "text-amber-600 dark:text-amber-400"
                                                                    : "text-pink-600 dark:text-pink-400"
                                                            }`}
                                                        >
                                                            {isCompleted ? <CheckCircle2 className="w-4 h-4" /> : isFleetActive ? <Truck className="w-4 h-4" /> : isPartial ? <AlertTriangle className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                                                        </div>
                                                        <div>
                                                            <span className="font-black text-slate-900 dark:text-white font-mono text-xs">
                                                                #{req.request_number || `REQ-${req.id}`}
                                                            </span>
                                                            <div className="text-[10px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                                                                <span>Needed: {new Date(req.needed_by_date || req.created_at || Date.now()).toLocaleDateString()}</span>
                                                                {req.priority && (
                                                                    <span className="font-bold text-pink-600 dark:text-pink-400">
                                                                        • {req.priority}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>

                                                <td data-label="Department" className="px-4 py-3.5 align-middle">
                                                    <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                        <Building2 className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                                                        <span>{req.department || "General Operations"}</span>
                                                    </div>
                                                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                                                        <span>By: {req.requested_by || "Requester"}</span>
                                                        <span>• Approver: {approverName}</span>
                                                    </div>
                                                </td>

                                                <td data-label="Items" className="px-4 py-3.5 align-middle">
                                                    <span className={`${NEU_PILL_INSET} px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center whitespace-nowrap`}>
                                                        {activeList.length} {activeList.length === 1 ? "item" : "items"}
                                                        {approvedItemsCount > 0 && approvedItemsCount < itemsList.length ? ` (${itemsList.length} req)` : ""}
                                                    </span>
                                                </td>

                                                <td data-label="Stock Readiness" className="px-4 py-3.5 align-middle whitespace-nowrap">
                                                    {isCompleted ? (
                                                        <span className={`${NEU_PILL_INSET} px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5`}>
                                                            <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                                                            <span>All Fulfilled</span>
                                                        </span>
                                                    ) : isFleetActive ? (
                                                        <span
                                                            className={`${NEU_PILL_INSET} px-2.5 py-1 text-[10px] font-bold inline-flex items-center gap-1.5 ${
                                                                fleetStage === "delivery_requested"
                                                                    ? "text-indigo-600 dark:text-indigo-400"
                                                                    : "text-sky-600 dark:text-sky-400"
                                                            }`}
                                                        >
                                                            <Truck className="w-3 h-3 shrink-0" />
                                                            <span>
                                                                {fleetStage === "delivery_requested"
                                                                    ? "Reserved for Fleet"
                                                                    : "Stock Deducted (Fleet)"}
                                                            </span>
                                                        </span>
                                                    ) : isPartial ? (
                                                        <span
                                                            className={`${NEU_PILL_INSET} px-2.5 py-1 text-[10px] font-extrabold inline-flex items-center gap-1.5 ${
                                                                hasStockForRemaining
                                                                    ? "text-amber-600 dark:text-amber-400"
                                                                    : "text-amber-700 dark:text-amber-300"
                                                            }`}
                                                        >
                                                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasStockForRemaining ? "bg-amber-500" : "bg-amber-400"}`} />
                                                            <span>
                                                                {hasStockForRemaining
                                                                    ? `Restocked (${totalAvailForDeficit} Ready)`
                                                                    : `Awaiting (${totalDeficitQty} Deficit)`}
                                                            </span>
                                                        </span>
                                                    ) : (
                                                        <span
                                                            className={`${NEU_PILL_INSET} px-2.5 py-1 text-[10px] font-extrabold inline-flex items-center gap-1.5 ${
                                                                isAllAvailable
                                                                    ? "text-pink-600 dark:text-pink-400"
                                                                    : isPartialAvailable
                                                                    ? "text-amber-600 dark:text-amber-400"
                                                                    : "text-rose-600 dark:text-rose-400"
                                                            }`}
                                                        >
                                                            <span
                                                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                                    isAllAvailable
                                                                        ? "bg-pink-500"
                                                                        : isPartialAvailable
                                                                        ? "bg-amber-500"
                                                                        : "bg-rose-500"
                                                                }`}
                                                            />
                                                            <span>
                                                                {isAllAvailable
                                                                    ? `In Stock (${targetFullCount}/${activeList.length})`
                                                                    : isPartialAvailable
                                                                    ? `Partial (${targetFullCount}/${activeList.length})`
                                                                    : `0/${activeList.length} In Stock`}
                                                            </span>
                                                        </span>
                                                    )}
                                                </td>

                                                <td data-label="Status" className="px-4 py-3.5 align-middle whitespace-nowrap">
                                                    <span
                                                        className={`${NEU_PILL_RAISED} px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap ${
                                                            isCompleted
                                                                ? "text-emerald-600 dark:text-emerald-400"
                                                                : fleetStage === "delivery_requested"
                                                                ? "text-indigo-600 dark:text-indigo-400"
                                                                : isFleetActive
                                                                ? "text-sky-600 dark:text-sky-400"
                                                                : isPartial
                                                                ? "text-amber-600 dark:text-amber-400"
                                                                : "text-pink-600 dark:text-pink-400"
                                                        }`}
                                                    >
                                                        <span
                                                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                                isCompleted
                                                                    ? "bg-emerald-500"
                                                                    : fleetStage === "delivery_requested"
                                                                    ? "bg-indigo-500"
                                                                    : isFleetActive
                                                                    ? "bg-sky-500"
                                                                    : isPartial
                                                                    ? "bg-amber-500"
                                                                    : "bg-pink-500"
                                                            }`}
                                                        />
                                                        <span>
                                                            {isCompleted
                                                                ? "Released"
                                                                : fleetStage === "delivery_requested"
                                                                ? "Delivery Requested"
                                                                : fleetStage === "on_the_way"
                                                                ? "On the Way"
                                                                : fleetStage === "picked_up"
                                                                ? "Picked Up"
                                                                : isPartial
                                                                ? "Partially Released"
                                                                : approvedItemsCount > 0
                                                                ? "Approved"
                                                                : "Ready to Issue"}
                                                        </span>
                                                    </span>
                                                </td>

                                                <td data-label="Actions" className="px-4 py-3.5 !text-right align-middle whitespace-nowrap">
                                                    <div className="inline-flex items-center justify-end gap-2 flex-wrap sm:flex-nowrap">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const enrichedReq = isCompleted
                                                                    ? {
                                                                        ...req,
                                                                        status: "Delivered",
                                                                        is_released: true,
                                                                        is_issued: true,
                                                                        items: itemsList.map((it: any) => ({
                                                                            ...it,
                                                                            is_released: true,
                                                                            is_issued: true,
                                                                            status: "Delivered",
                                                                        })),
                                                                    }
                                                                    : req;
                                                                setSelectedRequestForView(enrichedReq);
                                                            }}
                                                            className={NEU_ACTION_BTN}
                                                            title="View Full Requisition Details"
                                                        >
                                                            <Eye className="w-3 h-3 text-pink-500 shrink-0" />
                                                            <span>View</span>
                                                        </button>

                                                        {isCompleted ? (
                                                            <span
                                                                className={`${NEU_ACTION_STATUS_INSET} text-emerald-600 dark:text-emerald-400`}
                                                                title="Supplies have already been completely issued to department"
                                                            >
                                                                <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                                                                <span>Released</span>
                                                            </span>
                                                        ) : isFleetActive && !isPartialAvailable ? (
                                                            <button
                                                                type="button"
                                                                disabled
                                                                className={`${NEU_ACTION_STATUS_INSET} cursor-not-allowed opacity-85 ${
                                                                    fleetStage === "delivery_requested"
                                                                        ? "text-indigo-600 dark:text-indigo-400"
                                                                        : "text-sky-600 dark:text-sky-400"
                                                                }`}
                                                                title={
                                                                    fleetStage === "delivery_requested"
                                                                        ? "Direct warehouse issue is disabled because Fleet delivery has been requested for this requisition."
                                                                        : "Direct warehouse issue is disabled while Fleet delivery is in transit (stock already deducted)."
                                                                }
                                                            >
                                                                <Truck className="w-3 h-3 shrink-0" />
                                                                <span>
                                                                    {fleetStage === "delivery_requested"
                                                                        ? "Fleet Requested"
                                                                        : fleetStage === "picked_up"
                                                                        ? "Picked Up (Fleet)"
                                                                        : "On the Way (Fleet)"}
                                                                </span>
                                                            </button>
                                                        ) : isPartial ? (
                                                            hasStockForRemaining ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleOpenIssueModal(req)}
                                                                    className={NEU_ACTION_PRIMARY}
                                                                    title={`Issue restocked supplies (${totalAvailForDeficit} ready)`}
                                                                >
                                                                    <ArrowUpFromLine className="w-3 h-3 shrink-0" />
                                                                    <span>Issue Remaining ({totalAvailForDeficit}/{totalDeficitQty})</span>
                                                                </button>
                                                            ) : (
                                                                <span
                                                                    className={`${NEU_ACTION_STATUS_INSET} text-amber-600 dark:text-amber-400`}
                                                                    title={`Remaining unfulfilled deficit: ${totalDeficitQty}. Waiting for warehouse inventory restock from procurement.`}
                                                                >
                                                                    <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                                                                    <span>Awaiting Stock ({totalDeficitQty})</span>
                                                                </span>
                                                            )
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenIssueModal(req)}
                                                                className={NEU_ACTION_PRIMARY}
                                                            >
                                                                <ArrowUpFromLine className="w-3 h-3 shrink-0" />
                                                                <span>Issue Supplies</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>

                                            </React.Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                        </div>
                    </div>
                )}

                {/* Pagination Controls */}
                {filteredRequests.length > 0 && (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 px-1 mt-4">
                        <p className={`${NEU_PILL_INSET} px-3.5 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-medium`}>
                            Showing <span className="font-bold text-slate-800 dark:text-slate-200">{(currentPage - 1) * pageSize + 1}</span> to{" "}
                            <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * pageSize, filteredRequests.length)}</span> of{" "}
                            <span className="font-bold text-slate-800 dark:text-slate-200">{filteredRequests.length}</span> requisitions
                        </p>
                        <Pagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            onPageChange={setCurrentPage}
                        />
                    </div>
                )}
            </div>


            {/* 4. Modal: Issue Supplies Form */}
            {isIssueModalOpen && selectedRequest && (
                <Portal>
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                        <div className="w-full max-w-xl rounded-3xl bg-[#f0f3f8] dark:bg-[#1a1c29] border border-white/80 dark:border-white/10 shadow-[12px_12px_36px_rgba(166,175,195,0.5),-12px_-12px_36px_rgba(255,255,255,0.95),inset_0_1px_1.5px_rgba(255,255,255,0.9)] dark:shadow-[14px_14px_40px_rgba(0,0,0,0.85),-8px_-8px_24px_rgba(255,255,255,0.03),inset_0_1px_1px_rgba(255,255,255,0.07)] p-6 overflow-hidden">
                            <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-white/[0.06] pb-4">
                                <div>
                                    <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                        <ArrowUpFromLine className="w-5 h-5 text-pink-500" />
                                        <span>Issue Supplies to Department</span>
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        Requisition #{selectedRequest.request_number} • {selectedRequest.department}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsIssueModalOpen(false)}
                                    className="w-8 h-8 rounded-full bg-[#f0f3f8] dark:bg-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <form onSubmit={handleConfirmIssue} className="mt-5 space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Receiving Personnel (Recipient)
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={issueForm.recipientName}
                                            onChange={(e) => setIssueForm({ ...issueForm, recipientName: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                            placeholder="Enter recipient name"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Recipient Employee ID
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={issueForm.recipientEmployeeId}
                                            onChange={(e) => setIssueForm({ ...issueForm, recipientEmployeeId: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-mono"
                                            placeholder="Enter employee ID"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                                                Releasing Warehouse Custodian
                                            </label>
                                            <span className="text-[10px] font-bold text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-950/50 px-2 py-0.5 rounded-full border border-pink-200 dark:border-pink-800/40">
                                                Auto-filled
                                            </span>
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                required
                                                readOnly
                                                value={issueForm.releasingOfficer || user.getName() || "Warehouse Custodian"}
                                                onChange={(e) => setIssueForm({ ...issueForm, releasingOfficer: e.target.value })}
                                                className="w-full px-3.5 py-2 pr-28 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500 font-semibold cursor-default"
                                                placeholder="Auto-assigned Custodian"
                                            />
                                            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[10px] text-pink-600 dark:text-pink-400 font-bold pointer-events-none">
                                                <CheckCircle2 className="w-3.5 h-3.5 text-pink-500" />
                                                <span>Active User</span>
                                            </div>
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                            Handover Location
                                        </label>
                                        <input
                                            type="text"
                                            value={issueForm.handoverLocation}
                                            onChange={(e) => setIssueForm({ ...issueForm, handoverLocation: e.target.value })}
                                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                            placeholder="Enter handover counter / location"
                                        />
                                    </div>
                                </div>

                                {/* Quantities to Dispense */}
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1.5">
                                        Quantities to Dispense (Will Deduct From Warehouse Stock):
                                    </label>
                                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                        {(Array.isArray(selectedRequest.items) ? selectedRequest.items : (typeof selectedRequest.items === "string" ? JSON.parse(selectedRequest.items || "[]") : [])).map((item: any, idx: number) => {
                                            if (isRejectedItem(item)) return; const key = item.id || `item-${idx}`;
                                            const itemName = item.item_name || item.name;
                                            const matchedInv = inventoryItems.find(
                                                (inv) => 
                                                    (inv.item_name && itemName && inv.item_name.toLowerCase().trim() === itemName.toLowerCase().trim()) ||
                                                    (item.item_code && inv.item_code === item.item_code) ||
                                                    (item.catalog_item_id && String(inv.id) === String(item.catalog_item_id))
                                            );
                                            const inStock = Number(matchedInv?.current_stock) || 0;
                                            const reqQty = Number(item.quantity || item.quantity_requested) || 1;
                                            const prevIssued = Number(item.issued_quantity) || 0;
                                            const remainingDeficit = item.deficit_quantity !== undefined 
                                                ? Number(item.deficit_quantity) 
                                                : Math.max(0, reqQty - prevIssued);
                                            const targetDeficit = remainingDeficit > 0 ? remainingDeficit : reqQty;
                                            const isPartialHandover = prevIssued > 0;
                                            const itemFleetStage = getItemFleetStage(item);
                                            const isItemFleet = itemFleetStage !== null;
                                            const isItemApproved = !isItemFleet && (item.is_approved === true || item.is_approve === true || item.status === "Approved" || String(item.status || "").toLowerCase() === "approved" || Number(item.approved_quantity) > 0 || (String(selectedRequest.status || "").toLowerCase().includes("approved") && item.status !== "Rejected")) && item.status !== "Pending" && item.status !== "Rejected";
                                            const maxAllowedToDispense = isItemApproved ? Math.min(inStock, targetDeficit) : 0;
                                            const curVal = issueForm.issuedItems[key] ?? maxAllowedToDispense;

                                            return (
                                                <div
                                                    key={key}
                                                    className="p-3 rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] border border-slate-200/60 dark:border-slate-800 shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] flex items-center justify-between gap-3"
                                                >
                                                    <div>
                                                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                                                            <span>{itemName}</span>
                                                            {isPartialHandover && !isItemFleet && (
                                                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold uppercase">
                                                                    {prevIssued}/{reqQty} Given
                                                                </span>
                                                            )}
                                                            {item.is_new_item && (
                                                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 font-bold uppercase">New Item</span>
                                                            )}
                                                            {isItemFleet && (
                                                                <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${
                                                                    itemFleetStage === "delivery_requested"
                                                                        ? "bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                                                                        : "bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300"
                                                                }`}>
                                                                    {itemFleetStage === "delivery_requested"
                                                                        ? "Delivery Requested • Handled by Fleet"
                                                                        : itemFleetStage === "picked_up"
                                                                        ? "Picked Up • Handled by Fleet"
                                                                        : "On the Way • Handled by Fleet"}
                                                                </span>
                                                            )}
                                                            {!isItemApproved && !isItemFleet && (
                                                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold uppercase">
                                                                    Pending Review • Cannot Dispense
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap mt-0.5">
                                                            <span>Requested: <strong className="text-slate-700 dark:text-slate-300">{reqQty} {item.unit || "units"}</strong></span>
                                                            {isPartialHandover ? (
                                                                <>
                                                                    <span>• Deficit: <strong className="text-amber-600 dark:text-amber-400">{remainingDeficit} {item.unit || "units"}</strong></span>
                                                                    <span>• In Stock: <strong className="text-slate-700 dark:text-slate-300">{inStock}</strong></span>
                                                                    <span>• Restocked Ready: <strong className="text-pink-600 dark:text-pink-400">{maxAllowedToDispense}/{remainingDeficit}</strong></span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <span>• In Stock: <strong className="text-slate-700 dark:text-slate-300">{inStock}</strong></span>
                                                                    <span>• Available to Dispense: <strong className="text-pink-600 dark:text-pink-400">{maxAllowedToDispense}/{reqQty}</strong></span>
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="text-[11px] text-slate-500 font-bold">Qty Dispense:</span>
                                                        <input
                                                            type="number"
                                                            value={curVal}
                                                            readOnly
                                                            disabled={maxAllowedToDispense === 0}
                                                            className="w-20 px-2 py-1 text-xs text-right font-black rounded-lg bg-slate-100 dark:bg-[#14151f] border border-slate-300/80 dark:border-slate-700 text-pink-600 dark:text-pink-400 focus:outline-none cursor-default select-none disabled:opacity-50 disabled:cursor-not-allowed shadow-[inset_1px_1px_2px_rgba(0,0,0,0.06)]"
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        Issuance Remarks &amp; Handover Notes
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={issueForm.handoverNotes}
                                        onChange={(e) => setIssueForm({ ...issueForm, handoverNotes: e.target.value })}
                                        className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#ebf0f7] dark:bg-[#14151c] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.8)] dark:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.5),inset_-1px_-1px_3px_rgba(255,255,255,0.04)] border border-slate-200/60 dark:border-slate-800 text-slate-800 dark:text-white focus:outline-none focus:border-pink-500"
                                        placeholder="Enter handover notes or inspector remarks..."
                                    />
                                </div>

                                <div className="pt-3 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-end gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setIsIssueModalOpen(false)}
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
                                                <span>Dispensing...</span>
                                            </>
                                        ) : (
                                            <>
                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                <span>Confirm &amp; Dispense Supplies</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </Portal>
            )}

            {/* 5. Modal: Digital Issuance Pass / Voucher */}
            {isVoucherModalOpen && completedVoucher && (
                <Portal>
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
                        <div className="w-full max-w-lg rounded-3xl bg-[#f0f3f8] dark:bg-[#1a1c29] border border-white/80 dark:border-white/10 shadow-[12px_12px_36px_rgba(166,175,195,0.5),-12px_-12px_36px_rgba(255,255,255,0.95),inset_0_1px_1.5px_rgba(255,255,255,0.9)] dark:shadow-[14px_14px_40px_rgba(0,0,0,0.85),-8px_-8px_24px_rgba(255,255,255,0.03),inset_0_1px_1px_rgba(255,255,255,0.07)] p-6 overflow-hidden">
                            <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-white/[0.06] pb-4">
                                <div>
                                    <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                        <FileText className="w-5 h-5 text-pink-500" />
                                        <span>Material Release Voucher</span>
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                        {completedVoucher.voucherNumber}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setIsVoucherModalOpen(false)}
                                    className="w-8 h-8 rounded-full bg-[#f0f3f8] dark:bg-white/10 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="mt-4 p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] border border-slate-200/60 dark:border-slate-800 shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] space-y-2.5 text-xs">
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Requisition:</span>
                                    <span className="font-bold text-slate-800 dark:text-white font-mono">{completedVoucher.requestNumber}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Department:</span>
                                    <span className="font-bold text-slate-800 dark:text-white">{completedVoucher.department}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Recipient Employee:</span>
                                    <span className="font-bold text-slate-800 dark:text-white">{completedVoucher.recipientName} {completedVoucher.recipientEmployeeId ? `(${completedVoucher.recipientEmployeeId})` : ""}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Releasing Custodian:</span>
                                    <span className="font-bold text-slate-800 dark:text-white">{completedVoucher.releasingOfficer}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Date &amp; Time Released:</span>
                                    <span className="font-bold text-slate-800 dark:text-white">{completedVoucher.date} • {completedVoucher.time}</span>
                                </div>
                            </div>

                            <div className="mt-4">
                                <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">
                                    Dispensed Inventory Items:
                                </h5>
                                <div className="p-3 rounded-2xl bg-[#ebf0f7] dark:bg-[#14151c] border border-slate-200/60 dark:border-slate-800 shadow-[inset_1px_1px_3px_rgba(166,175,195,0.3),inset_-1px_-1px_3px_rgba(255,255,255,0.8)] dark:shadow-[inset_1px_1px_3px_rgba(0,0,0,0.5)] space-y-1.5 text-xs">
                                    {Array.isArray(completedVoucher.items) && completedVoucher.items.map((item: any, idx: number) => {
                                        if (isRejectedItem(item)) return; const key = item.id || `item-${idx}`;
                                        const qty = completedVoucher.issuedItemsQty[key] ?? item.quantity;
                                        return (
                                            <div key={idx} className="flex justify-between items-center py-1 border-b last:border-b-0 border-slate-200/60 dark:border-slate-800">
                                                <span className="font-bold text-slate-800 dark:text-slate-200">{item.item_name || item.name}</span>
                                                <span className="font-black text-pink-600 dark:text-pink-400">{qty} {item.unit || "units"}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="mt-5 pt-3 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between gap-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        window.print();
                                    }}
                                    className="px-4 py-2 rounded-xl bg-[#f0f3f8] dark:bg-white/10 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_6px_rgba(0,0,0,0.55)] cursor-pointer flex items-center gap-1.5 active:scale-95"
                                >
                                    <Printer className="w-3.5 h-3.5 text-pink-500" />
                                    <span>Print Voucher</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setIsVoucherModalOpen(false)}
                                    className="px-5 py-2 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-black shadow-[0_4px_14px_rgba(236,72,153,0.45),inset_0_1px_1.5px_rgba(255,255,255,0.5),inset_0_-2px_4px_rgba(0,0,0,0.25)] active:scale-95 transition-all cursor-pointer"
                                >
                                    Done
                                </button>
                            </div>
                        </div>
                    </div>
                </Portal>
            )}

            {/* 6. View Full Requisition Details Modal */}
            {selectedRequestForView && (
                <PurchaseRequestFormModal
                    isOpen={Boolean(selectedRequestForView)}
                    onClose={() => setSelectedRequestForView(null)}
                    request={selectedRequestForView}
                    inventoryItems={inventoryItems}
                    canManageRequests={false}
                    userRole={user.getRole() || "Admin"}
                />
            )}
        </div>
    );
}
