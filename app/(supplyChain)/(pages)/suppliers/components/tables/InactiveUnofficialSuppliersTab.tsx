"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { 
    Building2, 
    Search, 
    Filter, 
    MapPin, 
    Phone, 
    Mail, 
    Calendar, 
    Clock, 
    CheckCircle2, 
    AlertTriangle, 
    Eye, 
    Video, 
    RefreshCw, 
    ShoppingBag, 
    FileText, 
    Sparkles, 
    Check, 
    ShieldAlert, 
    ShieldCheck, 
    SlidersHorizontal,
    ArrowUpDown,
    Tag,
    X,
    ExternalLink,
    Pencil
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../../lib/services/client/supabase";
import { Supplier, PurchaseOrder, isAdminOrExecutiveRole } from "../../types";
import { user } from "../../../../lib/services/Class/user";
import { SearchableDropdown, SearchableDropdownOption } from "../../../../components/ui/SearchableDropdown";
import { Pagination } from "../../../../components/global/pagination";
import { useConfirm } from "../../../../components/ui/ConfirmModal";
import { SetSupplierMeetingModal } from "../../../procurement/components/SetSupplierMeetingModal";
import { fetchSupplierMeetingsAction } from "../../../procurement/server/meeting-actions";
import { SupplierViewModal } from "../modals/SupplierViewModal";
import { SupplierEditModal } from "../modals/SupplierEditModal";
import { SupplierReviewModal } from "../modals/SupplierReviewModal";
import type { PotentialSupplierItem } from "./PotentialSuppliersTab";

export interface InactiveSupplierItem extends Supplier {
    poCount?: number;
    quoteCount?: number;
    lastTransactionDate?: string | null;
    classification?: "inactive" | "unofficial_lead" | "pending_verification";
}

interface InactiveUnofficialSuppliersTabProps {
    onRefreshParent?: () => void;
    onViewPurchaseOrder?: (po: any) => void;
}

const ITEMS_PER_PAGE = 10;

export function InactiveUnofficialSuppliersTab({
    onRefreshParent,
    onViewPurchaseOrder,
}: InactiveUnofficialSuppliersTabProps) {
    const { confirm } = useConfirm();
    const [suppliersList, setSuppliersList] = useState<InactiveSupplierItem[]>([]);
    const [allPurchaseOrders, setAllPurchaseOrders] = useState<PurchaseOrder[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [statusTypeFilter, setStatusTypeFilter] = useState<"all" | "inactive" | "unofficial_lead" | "pending_verification">("all");
    const [sortBy, setSortBy] = useState<"name" | "last_transaction" | "po_count">("last_transaction");
    const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
    const [currentPage, setCurrentPage] = useState(1);

    // Modals
    const [selectedViewSupplier, setSelectedViewSupplier] = useState<Supplier | null>(null);
    const [isViewModalOpen, setIsViewModalOpen] = useState(false);

    // Edit Supplier & SOW Modal State
    const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

    // Supplier Review & Activation Modal State (Stage 3 equivalent)
    const [reviewActivationSupplier, setReviewActivationSupplier] = useState<PotentialSupplierItem | null>(null);

    const [selectedMeetingSupplier, setSelectedMeetingSupplier] = useState<any | null>(null);
    const [selectedMeetingForEdit, setSelectedMeetingForEdit] = useState<any | null>(null);
    const [meetingsList, setMeetingsList] = useState<any[]>([]);
    const [isMeetingModalOpen, setIsMeetingModalOpen] = useState(false);

    const [isUpdatingStatusId, setIsUpdatingStatusId] = useState<number | null>(null);
    const [canManageSuppliers, setCanManageSuppliers] = useState(false);

    useEffect(() => {
        const syncRole = () => setCanManageSuppliers(isAdminOrExecutiveRole(user.getRole()));
        syncRole();
        window.addEventListener("storage", syncRole);
        return () => window.removeEventListener("storage", syncRole);
    }, []);

    // Handle updating supplier details and SOW in database
    const handleUpdateSupplier = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingSupplier) return;
        const trimmedName = editingSupplier.name?.trim();
        if (!trimmedName) {
            toast.error("Supplier name is required.");
            return;
        }

        setIsSubmittingEdit(true);
        try {
            const updatePayload: any = {
                name: trimmedName,
                category: editingSupplier.category || "General Supplies",
                contact_person: editingSupplier.contact_person?.trim() || "Store Contact",
                phone: editingSupplier.phone?.trim() || "+63 2 8000 0000",
                email: editingSupplier.email?.trim() || null,
                location: editingSupplier.location || "Metro Manila, Philippines",
                products: editingSupplier.products || "",
                notes: editingSupplier.notes || "",
                fb_link: editingSupplier.fb_link || "",
                is_active: editingSupplier.is_active,
                updated_at: new Date().toISOString(),
            };

            if (editingSupplier.payment_terms !== undefined) updatePayload.payment_terms = editingSupplier.payment_terms;
            if (editingSupplier.payment_method !== undefined) updatePayload.payment_method = editingSupplier.payment_method;
            if (editingSupplier.delivery_terms !== undefined) updatePayload.delivery_terms = editingSupplier.delivery_terms;
            if (editingSupplier.warranty !== undefined) updatePayload.warranty = editingSupplier.warranty;
            if (editingSupplier.lead_time !== undefined) updatePayload.lead_time = editingSupplier.lead_time;
            if (editingSupplier.moq !== undefined) updatePayload.moq = editingSupplier.moq;
            if (editingSupplier.return_policy !== undefined) updatePayload.return_policy = editingSupplier.return_policy;
            if (editingSupplier.terms_and_conditions !== undefined) updatePayload.terms_and_conditions = editingSupplier.terms_and_conditions;
            if (editingSupplier.tin !== undefined) updatePayload.tin = editingSupplier.tin;
            if (editingSupplier.tax_id !== undefined) updatePayload.tax_id = editingSupplier.tax_id;
            if (editingSupplier.tax_type !== undefined) updatePayload.tax_type = editingSupplier.tax_type;
            if (editingSupplier.bank_name !== undefined) updatePayload.bank_name = editingSupplier.bank_name;
            if (editingSupplier.bank_account_name !== undefined) updatePayload.bank_account_name = editingSupplier.bank_account_name;
            if (editingSupplier.bank_account_number !== undefined) updatePayload.bank_account_number = editingSupplier.bank_account_number;
            if (editingSupplier.other_products_offer !== undefined) {
                updatePayload.other_products_offer = Array.isArray(editingSupplier.other_products_offer) 
                    ? editingSupplier.other_products_offer 
                    : [];
            }

            const { error } = await supabase
                .from("suppliers")
                .update(updatePayload)
                .eq("id", editingSupplier.id);

            if (error) throw error;

            toast.success(`Supplier "${trimmedName}" updated successfully!`);
            setIsEditModalOpen(false);
            setEditingSupplier(null);
            if (selectedViewSupplier && selectedViewSupplier.id === editingSupplier.id) {
                setSelectedViewSupplier({ ...selectedViewSupplier, ...updatePayload });
            }
            loadInactiveSuppliersData(true);
            onRefreshParent?.();
        } catch (error: any) {
            console.error("Error updating supplier:", error);
            toast.error(error.message || "Failed to update supplier.");
        } finally {
            setIsSubmittingEdit(false);
        }
    };

    // Fetch inactive and unofficial suppliers alongside POs and Quotations
    const loadInactiveSuppliersData = async (silent = false) => {
        try {
            if (!silent) setIsLoading(true);

            // Fetch suppliers, purchase orders, quotations, and meetings in parallel
            const [suppliersRes, posRes, quotesRes, serverMeetingsRes] = await Promise.allSettled([
                supabase.from("suppliers").select("*").order("name"),
                supabase.from("purchase_orders").select("*").order("created_at", { ascending: false }),
                supabase.from("supplier_quotations").select("id, supplier_id, supplier_name, created_at").order("created_at", { ascending: false }),
                fetchSupplierMeetingsAction(),
            ]);

            const allSuppliers: Supplier[] = (suppliersRes.status === "fulfilled" && suppliersRes.value?.data) ? suppliersRes.value.data : [];
            const pos: PurchaseOrder[] = (posRes.status === "fulfilled" && posRes.value?.data) ? posRes.value.data : [];
            const quotes: any[] = (quotesRes.status === "fulfilled" && quotesRes.value?.data) ? quotesRes.value.data : [];

            let fetchedMeetings: any[] = [];
            if (serverMeetingsRes.status === "fulfilled" && serverMeetingsRes.value?.success && Array.isArray(serverMeetingsRes.value.data)) {
                fetchedMeetings = serverMeetingsRes.value.data;
            } else {
                try {
                    const { data: clientMeetings } = await supabase
                        .from("supplier_meetings")
                        .select("*")
                        .order("meeting_date", { ascending: false });
                    if (clientMeetings && Array.isArray(clientMeetings)) {
                        fetchedMeetings = clientMeetings;
                    }
                } catch (cErr) {
                    console.warn("Client fallback for supplier_meetings notice:", cErr);
                }
            }
            setMeetingsList(fetchedMeetings);

            setAllPurchaseOrders(pos);

            // Filter inactive OR unofficial/unverified suppliers (Section 6), excluding archived rows
            // Active verified suppliers must appear in Active Suppliers directory, not in Inactive & Unofficial Suppliers tab.
            const filtered = allSuppliers.filter((s) => {
                if (s.is_archived === true) return false;
                const isInactive = s.is_active === false || (s.status || "").toLowerCase() === "inactive";
                const notesLower = (s.notes || "").toLowerCase();
                
                // Explicit lead markers (do NOT match commercial term "Lead Time:")
                const hasExplicitLeadMarker = 
                    notesLower.includes("[manual potential supplier lead]") ||
                    notesLower.includes("[potential supplier lead]") ||
                    /(?<!\b(?:lead\s*time|leadtime))\b(potential lead|unofficial lead|sales lead|raw lead)\b/i.test(notesLower) ||
                    notesLower.includes("pending evaluation") ||
                    notesLower.includes("openstreetmap") ||
                    (s as any).verification_status === "unverified" ||
                    (s as any).verification_status === "lead";

                // Active and officially verified suppliers belong in active directory only
                if (!isInactive && !hasExplicitLeadMarker) {
                    return false;
                }

                return isInactive || hasExplicitLeadMarker;
            });

            // Pre-index POs and quotations in O(P + Q) so per-supplier enrichment runs in O(1)
            const poBySupId = new Map<number, PurchaseOrder[]>();
            const poBySupName = new Map<string, PurchaseOrder[]>();
            for (const po of pos) {
                const poSupId = po.supplier_id ? Number(po.supplier_id) : null;
                if (poSupId) {
                    const list = poBySupId.get(poSupId) || [];
                    list.push(po);
                    poBySupId.set(poSupId, list);
                }
                const poSupName = (po.supplier_name || "").toLowerCase().trim();
                if (poSupName) {
                    const list = poBySupName.get(poSupName) || [];
                    list.push(po);
                    poBySupName.set(poSupName, list);
                }
            }

            const quoteBySupId = new Map<number, any[]>();
            const quoteBySupName = new Map<string, any[]>();
            for (const q of quotes) {
                const qSupId = q.supplier_id ? Number(q.supplier_id) : null;
                if (qSupId) {
                    const list = quoteBySupId.get(qSupId) || [];
                    list.push(q);
                    quoteBySupId.set(qSupId, list);
                }
                const qSupName = (q.supplier_name || "").toLowerCase().trim();
                if (qSupName) {
                    const list = quoteBySupName.get(qSupName) || [];
                    list.push(q);
                    quoteBySupName.set(qSupName, list);
                }
            }

            const dedupRecords = <T extends { id?: any; created_at?: string | null }>(a: T[] = [], b: T[] = []): T[] => {
                if (b.length === 0) return a;
                if (a.length === 0) return b;
                const seen = new Set<any>();
                const out: T[] = [];
                for (const item of a) {
                    const key = item.id ?? item;
                    if (!seen.has(key)) {
                        seen.add(key);
                        out.push(item);
                    }
                }
                for (const item of b) {
                    const key = item.id ?? item;
                    if (!seen.has(key)) {
                        seen.add(key);
                        out.push(item);
                    }
                }
                return out;
            };

            // Map stats: PO count, Quote count, last transaction date, classification
            const enriched: InactiveSupplierItem[] = filtered.map((s) => {
                const sName = (s.name || "").toLowerCase().trim();
                const sId = Number(s.id);

                const matchedPOs = dedupRecords(
                    sId ? poBySupId.get(sId) : undefined,
                    sName ? poBySupName.get(sName) : undefined
                );
                const matchedQuotes = dedupRecords(
                    sId ? quoteBySupId.get(sId) : undefined,
                    sName ? quoteBySupName.get(sName) : undefined
                );

                // Determine last transaction date
                let lastTimestamp: number | null = s.created_at ? new Date(s.created_at).getTime() : null;
                for (const po of matchedPOs) {
                    if (po.created_at) {
                        const t = new Date(po.created_at).getTime();
                        if (lastTimestamp === null || t > lastTimestamp) lastTimestamp = t;
                    }
                }
                for (const q of matchedQuotes) {
                    if (q.created_at) {
                        const t = new Date(q.created_at).getTime();
                        if (lastTimestamp === null || t > lastTimestamp) lastTimestamp = t;
                    }
                }

                const lastDateStr = lastTimestamp ? new Date(lastTimestamp).toISOString() : null;

                // Determine classification:
                // Active verified suppliers are never classified as unofficial leads
                const notesLower = (s.notes || "").toLowerCase();
                const isInactive = s.is_active === false || (s.status || "").toLowerCase() === "inactive";
                const hasLeadMarker = 
                    notesLower.includes("[manual potential supplier lead]") ||
                    notesLower.includes("[potential supplier lead]") ||
                    /(?<!\b(?:lead\s*time|leadtime))\b(potential lead|unofficial lead|sales lead|raw lead)\b/i.test(notesLower) ||
                    notesLower.includes("openstreetmap") ||
                    (s as any).verification_status === "unverified" ||
                    (s as any).verification_status === "lead";

                let classification: "inactive" | "unofficial_lead" | "pending_verification" = "inactive";
                if (notesLower.includes("pending evaluation") || (s as any).verification_status === "pending_verification") {
                    classification = "pending_verification";
                } else if (hasLeadMarker) {
                    classification = "unofficial_lead";
                } else if (isInactive) {
                    classification = "inactive";
                }

                return {
                    ...s,
                    poCount: matchedPOs.length,
                    quoteCount: matchedQuotes.length,
                    lastTransactionDate: lastDateStr,
                    classification,
                };
            });

            setSuppliersList(enriched);
        } catch (err: any) {
            console.error("Error loading inactive and unofficial suppliers:", err);
            toast.error("Failed to load inactive and unofficial suppliers.");
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadInactiveSuppliersData();

        const channel = supabase
            .channel("inactive_suppliers_and_meetings_changes")
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "supplier_meetings" },
                () => {
                    loadInactiveSuppliersData(true);
                }
            )
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "suppliers" },
                () => {
                    loadInactiveSuppliersData(true);
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, []);

    // Helper to check if there is an active (pending or scheduled) meeting for a supplier
    const getSupplierActiveMeeting = useCallback((supplier: Supplier | InactiveSupplierItem) => {
        const activeMeetings = (meetingsList || []).filter((m) => {
            const st = (m.status || "").toLowerCase().trim();
            return st === "scheduled" || st === "pending";
        });

        if (activeMeetings.length === 0) return null;

        const sIdNum = supplier.id && !isNaN(Number(supplier.id)) ? Number(supplier.id) : null;
        const sEmail = (supplier.email || "").toLowerCase().trim();
        const sName = (supplier.name || "").toLowerCase().trim();
        const sClean = sName.split(" - ")[0].split(" (")[0].trim();

        return activeMeetings.find((m) => {
            const mIdNum = m.supplier_id ? Number(m.supplier_id) : null;
            const matchesId = Boolean(sIdNum && mIdNum && sIdNum === mIdNum);
            const mEmail = (m.supplier_email || "").toLowerCase().trim();
            const matchesEmail = Boolean(sEmail && mEmail && sEmail === mEmail);
            const mName = (m.supplier_name || "").toLowerCase().trim();
            const mClean = mName.split(" - ")[0].split(" (")[0].trim();
            const matchesName = Boolean(
                (sName && mName && sName === mName) ||
                (sClean && mClean && (sClean === mClean || mName.includes(sClean) || sName.includes(mClean)))
            );
            return matchesId || matchesEmail || matchesName;
        }) || null;
    }, [meetingsList]);

    // Unique categories from list
    const categories = useMemo(() => {
        const set = new Set<string>();
        suppliersList.forEach((s) => {
            if (s.category) set.add(s.category);
        });
        return Array.from(set).sort();
    }, [suppliersList]);

    const categoryOptions: SearchableDropdownOption[] = useMemo(() => {
        return categories.map((cat) => ({
            value: cat,
            label: cat,
            icon: "fas fa-tags",
        }));
    }, [categories]);

    // Filter and Sort
    const filteredAndSortedSuppliers = useMemo(() => {
        const query = searchTerm.toLowerCase().trim();

        return suppliersList
            .filter((s) => {
                // Search filter
                if (query) {
                    const name = (s.name || "").toLowerCase();
                    const category = (s.category || "").toLowerCase();
                    const contact = (s.contact_person || "").toLowerCase();
                    const email = (s.email || "").toLowerCase();
                    const phone = (s.phone || "").toLowerCase();
                    const location = (s.location || "").toLowerCase();
                    const products = (s.products || "").toLowerCase();
                    const notes = (s.notes || "").toLowerCase();

                    const matches =
                        name.includes(query) ||
                        category.includes(query) ||
                        contact.includes(query) ||
                        email.includes(query) ||
                        phone.includes(query) ||
                        location.includes(query) ||
                        products.includes(query) ||
                        notes.includes(query);

                    if (!matches) return false;
                }

                // Category filter
                if (categoryFilter !== "all" && s.category !== categoryFilter) {
                    return false;
                }

                // Classification / statusType filter
                if (statusTypeFilter !== "all" && s.classification !== statusTypeFilter) {
                    return false;
                }

                return true;
            })
            .sort((a, b) => {
                let comparison = 0;
                if (sortBy === "name") {
                    comparison = (a.name || "").localeCompare(b.name || "");
                } else if (sortBy === "last_transaction") {
                    const timeA = a.lastTransactionDate ? new Date(a.lastTransactionDate).getTime() : 0;
                    const timeB = b.lastTransactionDate ? new Date(b.lastTransactionDate).getTime() : 0;
                    comparison = timeA - timeB;
                } else if (sortBy === "po_count") {
                    comparison = (a.poCount || 0) - (b.poCount || 0);
                }

                return sortOrder === "asc" ? comparison : -comparison;
            });
    }, [suppliersList, searchTerm, categoryFilter, statusTypeFilter, sortBy, sortOrder]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSortedSuppliers.length / ITEMS_PER_PAGE));
    const paginatedSuppliers = useMemo(() => {
        const start = (currentPage - 1) * ITEMS_PER_PAGE;
        return filteredAndSortedSuppliers.slice(start, start + ITEMS_PER_PAGE);
    }, [filteredAndSortedSuppliers, currentPage]);

    const kpiCounts = useMemo(() => {
        let inactive = 0;
        let leads = 0;
        let pending = 0;
        for (const s of suppliersList) {
            if (s.classification === "inactive") inactive++;
            else if (s.classification === "unofficial_lead") leads++;
            else if (s.classification === "pending_verification") pending++;
        }
        return {
            total: suppliersList.length,
            inactive,
            leads,
            pending,
        };
    }, [suppliersList]);

    const hasActiveFilters = Boolean(searchTerm.trim() || categoryFilter !== "all" || statusTypeFilter !== "all");

    const handleResetFilters = () => {
        setSearchTerm("");
        setCategoryFilter("all");
        setStatusTypeFilter("all");
        setCurrentPage(1);
    };

    // Toggle active status (Supplier Activation & Verification Workflow)
    const handleToggleActivation = async (supplier: InactiveSupplierItem) => {
        try {
            setIsUpdatingStatusId(supplier.id);
            const newActiveState = !supplier.is_active;

            // Clean notes if activating from potential/lead
            let updatedNotes = supplier.notes || "";
            if (newActiveState) {
                updatedNotes = updatedNotes
                    .replace(/\[Status:\s*Potential[^\]]*\]/gi, "")
                    .replace(/Status:\s*Potential\s*\|\s*/gi, "")
                    .trim();
            }

            const { error } = await supabase
                .from("suppliers")
                .update({ 
                    is_active: newActiveState,
                    notes: updatedNotes,
                    updated_at: new Date().toISOString()
                })
                .eq("id", supplier.id);

            if (error) throw error;

            toast.success(
                newActiveState
                    ? `Supplier "${supplier.name}" has been activated and verified as an official vendor.`
                    : `Supplier "${supplier.name}" is now marked inactive.`
            );

            loadInactiveSuppliersData(true);
            onRefreshParent?.();
        } catch (err: any) {
            console.error("Error updating supplier activation:", err);
            toast.error(err.message || "Failed to update supplier status.");
        } finally {
            setIsUpdatingStatusId(null);
        }
    };

    return (
        <div className="space-y-5 animate-in fade-in duration-200">
            {/* 4-Card Neumorphic KPI Summary Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                {[
                    {
                        key: "all" as const,
                        label: "Total Tracked",
                        value: kpiCounts.total,
                        sub: "Inactive & unofficial",
                        icon: Building2,
                        color: "text-pink-500",
                    },
                    {
                        key: "inactive" as const,
                        label: "Inactive Vendors",
                        value: kpiCounts.inactive,
                        sub: "Deactivated partners",
                        icon: AlertTriangle,
                        color: "text-rose-500",
                    },
                    {
                        key: "unofficial_lead" as const,
                        label: "Unofficial Leads",
                        value: kpiCounts.leads,
                        sub: "Prospective vendors",
                        icon: Sparkles,
                        color: "text-blue-500",
                    },
                    {
                        key: "pending_verification" as const,
                        label: "Pending Verification",
                        value: kpiCounts.pending,
                        sub: "Awaiting evaluation",
                        icon: Clock,
                        color: "text-amber-500",
                    },
                ].map((card) => {
                    const Icon = card.icon;
                    const isActive = statusTypeFilter === card.key;
                    return (
                        <button
                            key={card.key}
                            type="button"
                            onClick={() => {
                                setStatusTypeFilter((prev) => (prev === card.key && card.key !== "all" ? "all" : card.key));
                                setCurrentPage(1);
                            }}
                            className={`text-left p-4 rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border transition-all cursor-pointer active:scale-[0.99] flex flex-col justify-between gap-2.5 ${
                                isActive
                                    ? "border-pink-400/70 dark:border-pink-500/50 shadow-[inset_2px_2px_6px_rgba(166,175,195,0.35),inset_-2px_-2px_6px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.65)]"
                                    : "border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] hover:-translate-y-0.5"
                            }`}
                        >
                            <div className="flex items-center justify-between gap-2 w-full">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                                    {card.label}
                                </span>
                                <div className={`w-8 h-8 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] flex items-center justify-center shrink-0 ${card.color}`}>
                                    <Icon className="w-4 h-4" />
                                </div>
                            </div>
                            {isLoading ? (
                                <div className="h-7 w-14 rounded-lg bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
                            ) : (
                                <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                                    {card.value}
                                </div>
                            )}
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {card.sub}
                            </span>
                        </button>
                    );
                })}
            </div>

            {/* Header Card & Filter Bar */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[8px_8px_18px_rgba(166,175,195,0.34),-8px_-8px_18px_rgba(255,255,255,0.92)] dark:shadow-[8px_8px_18px_rgba(0,0,0,0.55),-5px_-5px_14px_rgba(255,255,255,0.03)] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200/60 dark:border-slate-800/80">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] flex items-center justify-center text-pink-500">
                            <ShieldAlert className="w-4 h-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                                Inactive &amp; Unofficial Suppliers Directory
                            </h2>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Review deactivated partners, evaluate unofficial leads, schedule meetings, or verify to active status.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-center">
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-pink-600 dark:text-pink-400 border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] text-xs font-bold active:scale-[0.98] transition-all cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                                <span>Reset Filters</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => loadInactiveSuppliersData(false)}
                            disabled={isLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] text-xs font-bold active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                            title="Refresh inactive & unofficial suppliers"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-pink-500" : ""}`} />
                            <span>Refresh</span>
                        </button>
                    </div>
                </div>

                {/* Filter and Search Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* Search Bar */}
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                            type="text"
                            placeholder="Search inactive/unofficial suppliers..."
                            value={searchTerm}
                            onChange={(e) => {
                                setSearchTerm(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="w-full py-2 pl-9 pr-3 bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.05] shadow-[inset_2.5px_2.5px_6px_rgba(166,175,195,0.36),inset_-2.5px_-2.5px_6px_rgba(255,255,255,0.9)] dark:shadow-[inset_2.5px_2.5px_6px_rgba(0,0,0,0.6),inset_-2px_-2px_5px_rgba(255,255,255,0.025)] rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-pink-500/70 transition-all"
                        />
                    </div>

                    {/* Category Filter */}
                    <div>
                        <SearchableDropdown
                            value={categoryFilter}
                            onChange={(val) => {
                                setCategoryFilter(val || "all");
                                setCurrentPage(1);
                            }}
                            options={categoryOptions}
                            placeholder="All Categories"
                            emptyValue="all"
                            hideAllOption={true}
                        />
                    </div>

                    {/* Sub-status Classification Filter */}
                    <div className="flex items-center gap-1 bg-[#ebf0f7] dark:bg-[#12131b] p-1 rounded-xl border border-white/60 dark:border-white/[0.04] shadow-[inset_3px_3px_7px_rgba(166,175,195,0.36),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[inset_3px_3px_7px_rgba(0,0,0,0.6),inset_-2px_-2px_6px_rgba(255,255,255,0.025)]">
                        <button
                            type="button"
                            onClick={() => {
                                setStatusTypeFilter("all");
                                setCurrentPage(1);
                            }}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all text-center cursor-pointer ${
                                statusTypeFilter === "all"
                                    ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            All
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setStatusTypeFilter("inactive");
                                setCurrentPage(1);
                            }}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all text-center cursor-pointer ${
                                statusTypeFilter === "inactive"
                                    ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            Inactive
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setStatusTypeFilter("unofficial_lead");
                                setCurrentPage(1);
                            }}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all text-center cursor-pointer ${
                                statusTypeFilter === "unofficial_lead"
                                    ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            Leads
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setStatusTypeFilter("pending_verification");
                                setCurrentPage(1);
                            }}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all text-center cursor-pointer ${
                                statusTypeFilter === "pending_verification"
                                    ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            Verification
                        </button>
                    </div>

                    {/* Sorting Dropdown */}
                    <div className="flex items-center gap-1.5">
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value as any)}
                            className="flex-1 py-2 px-3 bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.05] shadow-[inset_2.5px_2.5px_6px_rgba(166,175,195,0.36),inset_-2.5px_-2.5px_6px_rgba(255,255,255,0.9)] dark:shadow-[inset_2.5px_2.5px_6px_rgba(0,0,0,0.6)] rounded-xl text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-pink-500/70 cursor-pointer"
                        >
                            <option value="last_transaction">Sort: Last Transaction</option>
                            <option value="po_count">Sort: Orders Count</option>
                            <option value="name">Sort: Supplier Name</option>
                        </select>
                        <button
                            type="button"
                            onClick={() => setSortOrder(prev => prev === "asc" ? "desc" : "asc")}
                            className="p-2.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] active:scale-95 cursor-pointer transition-all"
                            title={`Toggle Order (${sortOrder.toUpperCase()})`}
                        >
                            <ArrowUpDown className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Suppliers Table Pro Container */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[8px_8px_18px_rgba(166,175,195,0.34),-8px_-8px_18px_rgba(255,255,255,0.92)] dark:shadow-[8px_8px_18px_rgba(0,0,0,0.55),-5px_-5px_14px_rgba(255,255,255,0.03)] flex flex-col">
                {isLoading ? (
                    <div className="rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shadow-[inset_3px_3px_7px_rgba(166,175,195,0.36),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[inset_3px_3px_7px_rgba(0,0,0,0.6)] p-4 space-y-3 animate-pulse" aria-label="Loading suppliers table">
                        <div className="grid grid-cols-6 gap-4 pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                            <div className="h-3 w-20 rounded bg-slate-300/70 dark:bg-slate-700/70" />
                            <div className="h-3 w-16 rounded bg-slate-300/70 dark:bg-slate-700/70" />
                            <div className="h-3 w-28 rounded bg-slate-300/70 dark:bg-slate-700/70" />
                            <div className="h-3 w-20 rounded bg-slate-300/70 dark:bg-slate-700/70" />
                            <div className="h-3 w-16 rounded bg-slate-300/70 dark:bg-slate-700/70" />
                            <div className="h-3 w-20 rounded bg-slate-300/70 dark:bg-slate-700/70 ml-auto" />
                        </div>
                        {Array.from({ length: 6 }).map((_, rIdx) => (
                            <div key={rIdx} className="grid grid-cols-6 gap-4 py-2.5 items-center border-b border-slate-200/50 dark:border-slate-800/50 last:border-b-0">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-xl bg-slate-200/90 dark:bg-slate-800/90 shrink-0" />
                                    <div className="space-y-1.5 flex-1">
                                        <div className="h-3.5 w-28 rounded bg-slate-200/90 dark:bg-slate-800/90" />
                                        <div className="h-2.5 w-16 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                    </div>
                                </div>
                                <div className="h-5 w-20 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
                                <div className="space-y-1.5">
                                    <div className="h-3 w-24 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                    <div className="h-2.5 w-32 rounded bg-slate-200/60 dark:bg-slate-800/60" />
                                </div>
                                <div className="h-5 w-20 rounded-full bg-slate-200/80 dark:bg-slate-800/80" />
                                <div className="h-3.5 w-16 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                <div className="flex items-center justify-end gap-1.5">
                                    <div className="h-7 w-14 rounded-xl bg-slate-200/80 dark:bg-slate-800/80" />
                                    <div className="h-7 w-16 rounded-xl bg-pink-500/20 dark:bg-pink-500/15" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : filteredAndSortedSuppliers.length === 0 ? (
                    <div className="text-center py-12 px-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shadow-[inset_3px_3px_7px_rgba(166,175,195,0.36),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[inset_3px_3px_7px_rgba(0,0,0,0.6)] text-slate-500 dark:text-slate-400 space-y-3">
                        <div className="w-12 h-12 rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5)] flex items-center justify-center mx-auto">
                            <Building2 className="w-6 h-6 text-slate-400" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
                            No inactive or unofficial suppliers found
                        </h3>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                            No suppliers match your current search and filter criteria. Try resetting the filters above.
                        </p>
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-pink-600 dark:text-pink-400 border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5)] text-xs font-bold cursor-pointer active:scale-[0.98] transition-all"
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Reset Filters</span>
                            </button>
                        )}
                    </div>
                ) : (
                    <>
                        <div className="overflow-x-auto rounded-2xl border border-white/60 dark:border-white/[0.04] bg-[#ebf0f7]/70 dark:bg-[#12131b]/70 shadow-[inset_3px_3px_7px_rgba(166,175,195,0.32),inset_-3px_-3px_7px_rgba(255,255,255,0.85)] dark:shadow-[inset_3px_3px_7px_rgba(0,0,0,0.6)]">
                            <table className="table-pro w-full text-left text-xs border-collapse p-1" id="inactiveSuppliersTableId">
                                <thead className="bg-[#e4ebf5] dark:bg-[#14151c] border-b border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                                    <tr>
                                        <th className="py-3.5 px-4">Supplier</th>
                                        <th className="py-3.5 px-4">Category</th>
                                        <th className="py-3.5 px-4">Contact &amp; Location</th>
                                        <th className="py-3.5 px-4">Classification</th>
                                        <th className="py-3.5 px-4 text-center">Orders &amp; Quotes</th>
                                        <th className="py-3.5 px-4">Last Activity</th>
                                        <th className="py-3.5 px-4 text-right! sm:w-[230px] sm:min-w-[230px]">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                                    {paginatedSuppliers.map((supplier) => {
                                        const isInactive = supplier.is_active === false;
                                        const isLead = supplier.classification === "unofficial_lead";
                                        const isPending = supplier.classification === "pending_verification";
                                        const existingMeeting = getSupplierActiveMeeting(supplier);

                                        return (
                                            <tr
                                                key={supplier.id}
                                                onClick={() => {
                                                    setSelectedViewSupplier(supplier);
                                                    setIsViewModalOpen(true);
                                                }}
                                                className="hover:bg-white/50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                                            >
                                                {/* Supplier */}
                                                <td data-label="Supplier" className="py-3 px-4">
                                                    <div className="flex items-center gap-2.5">
                                                        <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/25 shadow-[-1px_-1px_3px_rgba(255,255,255,0.8),_1px_1px_3px_rgba(163,177,198,0.3)]">
                                                            <Building2 className="w-3.5 h-3.5" />
                                                        </div>
                                                        <div className="min-w-0 max-w-[200px] sm:max-w-none">
                                                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                                {supplier.name}
                                                            </div>
                                                            <div className="font-mono text-[10px] text-pink-600 dark:text-pink-400 font-bold">
                                                                SUP-{String(supplier.id).padStart(3, "0")}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>

                                                {/* Category */}
                                                <td data-label="Category" className="py-3 px-4 text-slate-700 dark:text-slate-300 font-medium text-right sm:text-left">
                                                    <span className="inline-block px-2 py-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-800/80 text-[11px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-300/40 dark:border-slate-700/50">
                                                        {supplier.category || "General Supplies"}
                                                    </span>
                                                </td>

                                                {/* Contact & Location */}
                                                <td data-label="Contact & Location" className="py-3 px-4">
                                                    <div className="text-right sm:text-left min-w-0 max-w-[220px] sm:max-w-none ml-auto sm:ml-0 space-y-0.5">
                                                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                                            {supplier.contact_person || "No contact person"}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 justify-end sm:justify-start">
                                                            {supplier.phone && <span>{supplier.phone}</span>}
                                                            {supplier.phone && supplier.email && <span>•</span>}
                                                            {supplier.email && <span className="truncate">{supplier.email}</span>}
                                                            {!supplier.phone && !supplier.email && <span>{supplier.location || "Metro Manila, PH"}</span>}
                                                        </div>
                                                    </div>
                                                </td>

                                                {/* Classification / Status Badges */}
                                                <td data-label="Classification" className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex items-center gap-1.5 flex-wrap justify-end sm:justify-start">
                                                        {isInactive ? (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 inline-flex items-center gap-1">
                                                                <AlertTriangle className="w-2.5 h-2.5" />
                                                                Inactive
                                                            </span>
                                                        ) : (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1">
                                                                <CheckCircle2 className="w-2.5 h-2.5" />
                                                                Active
                                                            </span>
                                                        )}

                                                        {isPending ? (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 inline-flex items-center gap-1">
                                                                <Clock className="w-2.5 h-2.5" />
                                                                Pending
                                                            </span>
                                                        ) : isLead ? (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30 inline-flex items-center gap-1">
                                                                <Sparkles className="w-2.5 h-2.5" />
                                                                Lead
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                </td>

                                                {/* Orders & Quotes */}
                                                <td data-label="Orders & Quotes" className="py-3 px-4 text-center">
                                                    <div className="inline-flex items-center gap-2 justify-end sm:justify-center">
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pink-50 dark:bg-pink-950/40 text-pink-600 dark:text-pink-300 text-[11px] font-bold border border-pink-200/60 dark:border-pink-900/40" title={`${supplier.poCount || 0} Purchase Orders`}>
                                                            <ShoppingBag className="w-3 h-3" />
                                                            {supplier.poCount || 0}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold border border-slate-200 dark:border-slate-700" title={`${supplier.quoteCount || 0} Quotations`}>
                                                            <FileText className="w-3 h-3" />
                                                            {supplier.quoteCount || 0}
                                                        </span>
                                                    </div>
                                                </td>

                                                {/* Last Activity */}
                                                <td data-label="Last Activity" className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400 text-right sm:text-left">
                                                    {supplier.lastTransactionDate
                                                        ? new Date(supplier.lastTransactionDate).toLocaleDateString()
                                                        : "None Recorded"}
                                                </td>

                                                {/* Actions */}
                                                <td data-label="Actions" className="py-3 px-4 text-right!" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex items-center gap-1.5 justify-end">
                                                        {/* Details */}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedViewSupplier(supplier);
                                                                setIsViewModalOpen(true);
                                                            }}
                                                            className="px-2.5 py-1.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 text-xs font-bold transition-all shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] active:scale-[0.98] flex items-center gap-1 cursor-pointer border border-white/80 dark:border-white/[0.06]"
                                                            title="View Details & Full History"
                                                        >
                                                            <Eye className="w-3.5 h-3.5 text-pink-500" />
                                                            <span className="hidden xl:inline">Details</span>
                                                        </button>

                                                        {/* Edit Supplier & SOW (Admin / Executive Only) */}
                                                        {canManageSuppliers && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingSupplier({ ...supplier });
                                                                    setIsEditModalOpen(true);
                                                                }}
                                                                className="px-2.5 py-1.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 text-xs font-bold transition-all shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] active:scale-[0.98] flex items-center gap-1 cursor-pointer border border-white/80 dark:border-white/[0.06]"
                                                                title="Edit Supplier Details & SOW Contract"
                                                            >
                                                                <Pencil className="w-3.5 h-3.5 text-pink-500" />
                                                                <span className="hidden xl:inline">Edit</span>
                                                            </button>
                                                        )}

                                                        {/* Meeting */}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedMeetingSupplier({
                                                                    id: supplier.id,
                                                                    name: supplier.name,
                                                                    email: supplier.email,
                                                                    phone: supplier.phone,
                                                                    contact_person: supplier.contact_person,
                                                                });
                                                                setSelectedMeetingForEdit(existingMeeting);
                                                                setIsMeetingModalOpen(true);
                                                            }}
                                                            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-[0.98] ${
                                                                existingMeeting
                                                                    ? "bg-[#ebf0f7] dark:bg-[#12131b] text-pink-600 dark:text-pink-300 border border-pink-400/50 dark:border-pink-500/40 shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)]"
                                                                    : "bg-pink-500 hover:bg-pink-600 text-white border border-pink-400/50 dark:border-pink-400/30 shadow-[4px_4px_10px_rgba(236,72,153,0.28),-2px_-2px_6px_rgba(255,255,255,0.7)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.55)]"
                                                            }`}
                                                            title={
                                                                existingMeeting
                                                                    ? `Update scheduled meeting (${existingMeeting.meeting_date} @ ${existingMeeting.start_time})`
                                                                    : "Schedule verification meeting"
                                                            }
                                                        >
                                                            <Video className={`w-3.5 h-3.5 ${existingMeeting ? "text-pink-600 dark:text-pink-400" : "text-white"}`} />
                                                            <span className="hidden xl:inline">{existingMeeting ? "Update" : "Meeting"}</span>
                                                        </button>

                                                        {/* Activate */}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const mappedPotentialSupplier: PotentialSupplierItem = {
                                                                    id: String(supplier.id),
                                                                    dbSupplierId: Number(supplier.id),
                                                                    name: supplier.name,
                                                                    category: supplier.category || "General",
                                                                    location: supplier.location || (supplier as any).address || "Manila, Philippines",
                                                                    phone: supplier.phone || "",
                                                                    email: supplier.email || "",
                                                                    website: supplier.website || "",
                                                                    contact_person: supplier.contact_person || "",
                                                                    products: supplier.products || (Array.isArray((supplier as any).other_products_offer) ? (supplier as any).other_products_offer.map((p: any) => p.item_name).join(", ") : ""),
                                                                    notes: supplier.notes || "",
                                                                    coords: { lat: 14.5995, lng: 120.9842, displayName: supplier.location || "Metro Manila" },
                                                                    distanceKm: 0,
                                                                    source: "inactive-suppliers",
                                                                    matchLevel: "exact",
                                                                    isSavedInDB: true,
                                                                };
                                                                setReviewActivationSupplier(mappedPotentialSupplier);
                                                            }}
                                                            className="px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-[0.98] bg-pink-500 hover:bg-pink-600 text-white border border-pink-400/50 dark:border-pink-400/30 shadow-[4px_4px_10px_rgba(236,72,153,0.28),-2px_-2px_6px_rgba(255,255,255,0.7)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.55)]"
                                                            title="Review & Activate Supplier"
                                                        >
                                                            <ShieldCheck className="w-3.5 h-3.5 text-white" />
                                                            <span>Activate</span>
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination footer */}
                        {totalPages > 0 && (
                            <div className="flex-shrink-0 pt-3.5 mt-3 border-t border-slate-200/60 dark:border-slate-800/80 flex flex-col sm:flex-row items-center justify-center sm:justify-between gap-3 text-xs text-slate-600 dark:text-slate-400 text-center sm:text-left">
                                <div className="w-full sm:w-auto text-center sm:text-left">
                                    Showing{" "}
                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {paginatedSuppliers.length > 0 ? (currentPage - 1) * ITEMS_PER_PAGE + 1 : 0}
                                    </span>{" "}
                                    to{" "}
                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {Math.min(currentPage * ITEMS_PER_PAGE, filteredAndSortedSuppliers.length)}
                                    </span>{" "}
                                    of{" "}
                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {filteredAndSortedSuppliers.length}
                                    </span>{" "}
                                    suppliers
                                </div>
                                <div className="flex justify-center w-full sm:w-auto">
                                    <Pagination
                                        currentPage={currentPage}
                                        totalPages={totalPages}
                                        onPageChange={setCurrentPage}
                                    />
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* View Supplier Modal (Enhanced with Full Transaction History) */}
            {isViewModalOpen && selectedViewSupplier && (
                <SupplierViewModal
                    isOpen={isViewModalOpen}
                    supplier={selectedViewSupplier}
                    purchaseOrders={allPurchaseOrders}
                    canEditDelete={canManageSuppliers}
                    onClose={() => {
                        setIsViewModalOpen(false);
                        setSelectedViewSupplier(null);
                    }}
                    onEdit={(supplier) => {
                        setIsViewModalOpen(false);
                        setEditingSupplier({ ...supplier });
                        setIsEditModalOpen(true);
                    }}
                    onDelete={async (id, name) => {
                        const confirmed = await confirm({
                            title: "Archive Supplier",
                            message: `Are you sure you want to archive "${name}"?`,
                            confirmText: "Archive",
                            cancelText: "Cancel",
                            confirmVariant: "danger",
                        });
                        if (!confirmed) return;
                        try {
                            const { error } = await supabase
                                .from("suppliers")
                                .update({
                                    is_archived: true,
                                    is_active: false,
                                    updated_at: new Date().toISOString(),
                                })
                                .eq("id", id);
                            if (error) throw error;
                            toast.success(`Supplier "${name}" archived.`);
                            setIsViewModalOpen(false);
                            setSelectedViewSupplier(null);
                            loadInactiveSuppliersData(true);
                            onRefreshParent?.();
                        } catch (err: any) {
                            toast.error(err.message || "Failed to archive supplier.");
                        }
                    }}
                    onScheduleMeeting={(sup) => {
                        const existing = getSupplierActiveMeeting(sup);
                        setSelectedMeetingSupplier({
                            id: sup.id,
                            name: sup.name,
                            email: sup.email,
                            phone: sup.phone,
                            contact_person: sup.contact_person,
                        });
                        setSelectedMeetingForEdit(existing);
                        setIsMeetingModalOpen(true);
                    }}
                />
            )}

            {/* Supplier Review & Activation Modal (Same as Stage 3) */}
            <SupplierReviewModal
                isOpen={!!reviewActivationSupplier}
                onClose={() => setReviewActivationSupplier(null)}
                supplier={reviewActivationSupplier}
                onSupplierActivated={() => {
                    setReviewActivationSupplier(null);
                    loadInactiveSuppliersData(true);
                    onRefreshParent?.();
                }}
            />

            {/* Set Supplier Meeting Modal (Does NOT auto-activate supplier) */}
            {isMeetingModalOpen && selectedMeetingSupplier && (
                <SetSupplierMeetingModal
                    isOpen={isMeetingModalOpen}
                    supplier={selectedMeetingSupplier}
                    meeting={selectedMeetingForEdit}
                    onClose={() => {
                        setIsMeetingModalOpen(false);
                        setSelectedMeetingSupplier(null);
                        setSelectedMeetingForEdit(null);
                    }}
                    onMeetingScheduled={() => {
                        setIsMeetingModalOpen(false);
                        setSelectedMeetingSupplier(null);
                        setSelectedMeetingForEdit(null);
                        toast.success("Supplier verification meeting scheduled successfully.");
                        loadInactiveSuppliersData(true);
                    }}
                    onMeetingRemoved={() => {
                        setIsMeetingModalOpen(false);
                        setSelectedMeetingSupplier(null);
                        setSelectedMeetingForEdit(null);
                        toast.success("Scheduled meeting removed successfully.");
                        loadInactiveSuppliersData(true);
                    }}
                />
            )}

            {/* Edit Supplier Modal (Includes SOW Contract Terms & Specifications) */}
            <SupplierEditModal
                isOpen={isEditModalOpen}
                isSubmitting={isSubmittingEdit}
                editingSupplier={editingSupplier}
                categories={categories}
                setEditingSupplier={setEditingSupplier}
                onClose={() => {
                    setIsEditModalOpen(false);
                    setEditingSupplier(null);
                }}
                onSubmit={handleUpdateSupplier}
            />
        </div>
    );
}
