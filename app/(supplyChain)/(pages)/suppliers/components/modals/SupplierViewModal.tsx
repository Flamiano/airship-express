// modal component displaying detailed profile and history for a single supplier

"use client";

import React, { useState, useEffect, useMemo } from "react";
import Portal from "../../../../components/client/Portal";
import { AppButton } from "../../../../components/ui/AppButton";
import { Supplier, PurchaseOrder, isAdminOrExecutiveRole } from "../../types";
import { getStatusBadge, getPaidBadge } from "../../utils/formatters";
import { supabase } from "../../../../lib/services/client/supabase";
import {
    Building2,
    CreditCard,
    FileText,
    Store,
    Phone,
    Mail,
    MapPin,
    Globe,
    Shield,
    ShieldCheck,
    CheckCircle2,
    Clock,
    Package,
    Eye,
    Download,
    ExternalLink,
    FileCheck2,
    Sparkles,
    Edit3,
    Trash2,
    X,
    ShoppingBag,
    Video,
    AlertTriangle,
    Maximize2,
    Minimize2,
    Scale,
    FileSpreadsheet,
    ChevronDown,
    ChevronRight,
    Lock,
    Unlock,
    EyeOff,
    ShieldAlert,
    Loader2,
    ZoomIn,
    ZoomOut,
    Calendar,
} from "lucide-react";
import { toast } from "sonner";
import { user } from "../../../../lib/services/Class/user";
import {
    CONTRACT_ELEMENTS,
    CONTRACT_CATEGORIES,
    ContractCategory,
    ContractTerms,
    buildContractFromQuotation,
    getDefaultContractTerms,
} from "../../utils/contractElements";
import {
    exportContractPdf,
    exportContractWord,
} from "../../utils/contractExport";

interface SupplierViewModalProps {
    isOpen: boolean;
    supplier: Supplier | null;
    purchaseOrders: PurchaseOrder[];
    canEditDelete?: boolean;
    onClose: () => void;
    onEdit: (supplier: Supplier) => void;
    onDelete: (id: number, name: string) => void;
    onScheduleMeeting?: (supplier: Supplier) => void;
}

const DEFAULT_TERMS_AND_CONDITIONS = `1. Supplier shall deliver the items according to the quantity and specifications stated in the Purchase Order.
2. Delivered items are subject to inspection and verification.
3. Damaged, defective, or incorrect items may be rejected or returned.
4. Payment shall follow the agreed payment terms.
5. Supplier must provide the required delivery and supporting documents.`;

// Shadow-free soft neumorphic surfaces (depth via luminance layers & directional bevel borders, zero drop-shadow)
const NEU_SURFACE_FLAT =
    "bg-[#eaf0f8] dark:bg-[#161926] border border-t-white/95 border-l-white/90 border-b-slate-300/80 border-r-slate-300/80 dark:border-white/[0.08] shadow-none";
const NEU_WELL_FLAT =
    "bg-[#e1e7f2] dark:bg-[#10121d] border border-t-slate-300/80 border-l-slate-300/80 border-b-white/90 border-r-white/90 dark:border-white/[0.05] shadow-none";
const NEU_TILE_FLAT =
    "bg-[#f1f5fb] dark:bg-[#1b1e2e] border border-t-white border-l-white border-b-slate-300/75 border-r-slate-300/75 dark:border-white/[0.08] shadow-none";
const NEU_BTN_FLAT =
    "bg-[#edf1f8] dark:bg-[#1c1f30] border border-t-white border-l-white border-b-slate-300/80 border-r-slate-300/80 dark:border-white/[0.08] shadow-none hover:bg-[#e5ecf6] dark:hover:bg-[#23273b] active:bg-[#dfe6f2] dark:active:bg-[#141724] transition-colors cursor-pointer";

// Parse structured commercial parameters and terms from notes
function parseSupplierData(supplier: Supplier | null) {
    if (!supplier) {
        return {
            cleanNotes: "",
            termsAndConditions: DEFAULT_TERMS_AND_CONDITIONS,
            paymentMethod: "Bank Transfer",
            paymentTerms: "Net 30 Days",
            deliveryTerms: "FOB Destination / Direct Delivery",
            returnPolicy: "7-day return on defective/damaged items",
            warranty: "1 Year Standard Warranty",
            leadTime: "3-5 Business Days",
            moq: "No minimum / 1 unit",
        };
    }

    let rawNotes = supplier.notes || "";
    let cleanNotes = rawNotes;
    let termsAndConditions = "";
    let paymentMethod = "";
    let paymentTerms = "";
    let deliveryTerms = "";
    let returnPolicy = "";
    let warranty = "";
    let leadTime = "";
    let moq = "";

    // 1. Extract Terms & Conditions block
    if (cleanNotes.includes("--- Terms & Conditions ---")) {
        const parts = cleanNotes.split(/---+\s*Terms\s*&\s*Conditions\s*---+/i);
        cleanNotes = (parts[0] || "").trim();
        termsAndConditions = (parts[1] || "").trim();
    }

    // 2. Extract Commercial parameters
    const lines = cleanNotes.split("\n");
    const remainingNotes: string[] = [];

    for (const line of lines) {
        const trimmed = line.trim();
        if (/^Payment Method:\s*/i.test(trimmed)) {
            paymentMethod = trimmed.replace(/^Payment Method:\s*/i, "").trim();
        } else if (/^Payment Terms:\s*/i.test(trimmed)) {
            paymentTerms = trimmed.replace(/^Payment Terms:\s*/i, "").trim();
        } else if (/^Delivery Terms:\s*/i.test(trimmed)) {
            deliveryTerms = trimmed.replace(/^Delivery Terms:\s*/i, "").trim();
        } else if (/^Return Policy:\s*/i.test(trimmed)) {
            returnPolicy = trimmed.replace(/^Return Policy:\s*/i, "").trim();
        } else if (/^Warranty:\s*/i.test(trimmed)) {
            warranty = trimmed.replace(/^Warranty:\s*/i, "").trim();
        } else if (/^Lead Time:\s*/i.test(trimmed)) {
            leadTime = trimmed.replace(/^Lead Time:\s*/i, "").trim();
        } else if (/^MOQ:\s*/i.test(trimmed)) {
            moq = trimmed.replace(/^MOQ:\s*/i, "").trim();
        } else {
            remainingNotes.push(line);
        }
    }

    cleanNotes = remainingNotes.join("\n").trim();
    if (cleanNotes.startsWith("Notes: ")) {
        cleanNotes = cleanNotes.replace(/^Notes:\s*/i, "").trim();
    }

    return {
        cleanNotes,
        termsAndConditions: termsAndConditions || DEFAULT_TERMS_AND_CONDITIONS,
        paymentMethod: paymentMethod || "Bank Transfer",
        paymentTerms: paymentTerms || "Net 30 Days",
        deliveryTerms: deliveryTerms || "FOB Destination / Direct Delivery",
        returnPolicy: returnPolicy || "7-day return on defective/damaged items",
        warranty: warranty || "1 Year Standard Warranty",
        leadTime: leadTime || "3-5 Business Days",
        moq: moq || "No minimum / 1 unit",
    };
}

export function SupplierViewModal({
    isOpen,
    supplier,
    purchaseOrders,
    canEditDelete,
    onClose,
    onEdit,
    onDelete,
    onScheduleMeeting,
}: SupplierViewModalProps) {
    const [detectedCanEditDelete, setDetectedCanEditDelete] = useState(false);
    useEffect(() => {
        setDetectedCanEditDelete(isAdminOrExecutiveRole(user.getRole()));
    }, [isOpen]);
    const allowEditDelete = canEditDelete !== undefined ? canEditDelete : detectedCanEditDelete;
    const [documents, setDocuments] = useState<any[]>([]);
    const [isLoadingDocs, setIsLoadingDocs] = useState(false);
    const [activeTab, setActiveTab] = useState<"general" | "terms" | "products" | "contract_sow" | "docs" | "orders">("general");
    const [previewDoc, setPreviewDoc] = useState<{ url: string; name: string; type: string; summary?: string; extractedData?: any; isContract?: boolean } | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [supplierContract, setSupplierContract] = useState<any | null>(null);
    const [isLoadingContract, setIsLoadingContract] = useState(false);
    const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

    // SOW PDF Blur & Admin/Executive Password Gate State
    const [isSowUnlocked, setIsSowUnlocked] = useState(false);
    const [sowVerifiedBy, setSowVerifiedBy] = useState<{ displayName: string; role: string } | null>(null);
    const [sowPassword, setSowPassword] = useState("");
    const [showSowPassword, setShowSowPassword] = useState(false);
    const [isVerifyingSow, setIsVerifyingSow] = useState(false);
    const [sowAuthError, setSowAuthError] = useState<string | null>(null);
    const [sowIsLockedOut, setSowIsLockedOut] = useState(false);
    const [sowRemainingSeconds, setSowRemainingSeconds] = useState(0);
    const [sowPdfZoom, setSowPdfZoom] = useState(100);
    const [selectedSowCategory, setSelectedSowCategory] = useState<ContractCategory | "all">("all");

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isFullscreen) {
                setIsFullscreen(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isFullscreen]);

    // Enhanced Transaction History State
    const [supplierFullOrders, setSupplierFullOrders] = useState<any[]>([]);
    const [supplierQuotations, setSupplierQuotations] = useState<any[]>([]);
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);
    const [historySubTab, setHistorySubTab] = useState<"all" | "active" | "completed" | "rejected" | "quotes">("all");

    const rawOtherProducts: any[] = useMemo(() => {
        if (!supplier) return [];
        let list: any[] = [];
        if (Array.isArray(supplier.other_products_offer) && supplier.other_products_offer.length > 0) {
            list = [...supplier.other_products_offer];
        } else if (typeof supplier.other_products_offer === 'string') {
            try {
                const parsed = JSON.parse(supplier.other_products_offer);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    list = [...parsed];
                }
            } catch {
                list = [];
            }
        }

        // If list is empty, aggregate from supplierQuotations (awarded item + other_products_offer)
        if (list.length === 0 && supplierQuotations && supplierQuotations.length > 0) {
            supplierQuotations.forEach((quote: any) => {
                // 1. Quoted / requested primary item
                const primaryItem = (quote?.item_name || quote?.products || "").trim();
                if (primaryItem) {
                    const existing = list.find((p) => (p.item_name || "").toLowerCase() === primaryItem.toLowerCase());
                    if (!existing) {
                        list.push({
                            id: `quote_${quote.id || Date.now()}`,
                            item_name: primaryItem,
                            unit: quote.unit || "unit",
                            unit_price: Number(quote.unit_price || 0),
                            discount: Number(quote.discount || 0),
                            shipping_fee: Number(quote.shipping_fee || 0),
                            tax_rate: Number(quote.tax_rate ?? 12),
                            tax_type: quote.tax_type || "vatable",
                            currency: quote.currency || "PHP",
                            source: "Quotation Item",
                        });
                    }
                }

                // 2. other_products_offer inside quote
                const quoteOthers = Array.isArray(quote?.other_products_offer)
                    ? quote.other_products_offer
                    : (typeof quote?.other_products_offer === 'string'
                        ? (() => { try { return JSON.parse(quote.other_products_offer); } catch { return []; } })()
                        : []);

                if (Array.isArray(quoteOthers)) {
                    quoteOthers.forEach((item: any, idx: number) => {
                        const itemName = (item?.item_name || item?.name || item?.product_name || "").trim();
                        if (itemName) {
                            const existing = list.find((p) => (p.item_name || "").toLowerCase() === itemName.toLowerCase());
                            if (!existing) {
                                list.push({
                                    id: item.id || `quote_other_${quote.id}_${idx}`,
                                    item_name: itemName,
                                    unit: item.unit || "unit",
                                    unit_price: Number(item.unit_price ?? item.price ?? 0),
                                    discount: Number(item.discount || 0),
                                    shipping_fee: Number(item.shipping_fee || 0),
                                    tax_rate: item.tax_rate !== undefined ? Number(item.tax_rate) : 12,
                                    tax_type: item.tax_type || item.tax_classification || "vatable",
                                    currency: item.currency || quote.currency || "PHP",
                                    source: "Quotation Offer",
                                });
                            }
                        }
                    });
                }
            });
        }

        // Also check if supplier has submittedQuote or quote attached directly
        const directQuote = (supplier as any).submittedQuote || (supplier as any).quote;
        if (list.length === 0 && directQuote) {
            const primaryItem = (directQuote?.item_name || directQuote?.products || "").trim();
            if (primaryItem) {
                list.push({
                    id: `quote_${directQuote.id || Date.now()}`,
                    item_name: primaryItem,
                    unit: directQuote.unit || "unit",
                    unit_price: Number(directQuote.unit_price || 0),
                    discount: Number(directQuote.discount || 0),
                    shipping_fee: Number(directQuote.shipping_fee || 0),
                    tax_rate: Number(directQuote.tax_rate ?? 12),
                    tax_type: directQuote.tax_type || "vatable",
                    currency: directQuote.currency || "PHP",
                    source: "Quotation Item",
                });
            }
            const directOthers = Array.isArray(directQuote?.other_products_offer)
                ? directQuote.other_products_offer
                : [];
            directOthers.forEach((item: any, idx: number) => {
                const itemName = (item?.item_name || item?.name || item?.product_name || "").trim();
                if (itemName) {
                    list.push({
                        id: item.id || `quote_other_${directQuote.id}_${idx}`,
                        item_name: itemName,
                        unit: item.unit || "unit",
                        unit_price: Number(item.unit_price ?? item.price ?? 0),
                        discount: Number(item.discount || 0),
                        shipping_fee: Number(item.shipping_fee || 0),
                        tax_rate: item.tax_rate !== undefined ? Number(item.tax_rate) : 12,
                        tax_type: item.tax_type || item.tax_classification || "vatable",
                        currency: item.currency || directQuote.currency || "PHP",
                        source: "Quotation Offer",
                    });
                }
            });
        }

        return list;
    }, [supplier, supplierQuotations]);

    useEffect(() => {
        if (sowRemainingSeconds <= 0) return;
        const timer = setInterval(() => {
            setSowRemainingSeconds((prev) => {
                if (prev <= 1) {
                    setSowIsLockedOut(false);
                    setSowAuthError(null);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [sowRemainingSeconds]);

    useEffect(() => {
        if (isOpen) {
            setIsSowUnlocked(false);
            setSowVerifiedBy(null);
            setSowPassword("");
            setShowSowPassword(false);
            setSowAuthError(null);
            setSowIsLockedOut(false);
            setSowRemainingSeconds(0);
            setSowPdfZoom(100);
            setSelectedSowCategory("all");
        }
    }, [isOpen, supplier?.id]);

    useEffect(() => {
        if (isOpen && supplier?.id) {
            setIsLoadingDocs(true);
            fetch(`/api/suppliers/documents?supplier_id=${supplier.id}`)
                .then((res) => res.json())
                .then((json) => {
                    setIsLoadingDocs(false);
                    if (json.success && Array.isArray(json.documents)) {
                        setDocuments(json.documents);
                    } else {
                        // Fallback to direct query if API had issues
                        supabase
                            .from("supplier_documents")
                            .select("*")
                            .eq("supplier_id", supplier.id)
                            .order("created_at", { ascending: false })
                            .then(({ data }) => setDocuments(data || []));
                    }
                })
                .catch(() => {
                    setIsLoadingDocs(false);
                    setDocuments([]);
                });
            setActiveTab("general");

            // Fetch comprehensive transaction history (orders and quotations)
            setIsLoadingHistory(true);
            const supName = (supplier.name || "").trim();
            const supId = supplier.id ? Number(supplier.id) : null;

            Promise.all([
                supabase
                    .from("purchase_orders")
                    .select("*")
                    .or(supId ? `supplier_id.eq.${supId},supplier_name.ilike.%${supName}%` : `supplier_name.ilike.%${supName}%`)
                    .order("created_at", { ascending: false }),
                supabase
                    .from("supplier_quotations")
                    .select("*")
                    .or(supId ? `supplier_id.eq.${supId},supplier_name.ilike.%${supName}%` : `supplier_name.ilike.%${supName}%`)
                    .order("created_at", { ascending: false }),
            ])
            .then(([posRes, quotesRes]) => {
                setSupplierFullOrders(posRes.data || []);
                setSupplierQuotations(quotesRes.data || []);
            })
            .catch((err) => {
                console.warn("Failed to load supplier transaction history:", err);
            })
            .finally(() => {
                setIsLoadingHistory(false);
            });
            // Fetch Master SOW Contract from supplier_contracts
            setIsLoadingContract(true);
            (async () => {
                try {
                    const { data } = await supabase
                        .from("supplier_contracts")
                        .select("*")
                        .eq("supplier_id", supplier.id)
                        .order("created_at", { ascending: false })
                        .limit(1)
                        .maybeSingle();
                    setSupplierContract(data || null);
                } catch {
                    setSupplierContract(null);
                } finally {
                    setIsLoadingContract(false);
                }
            })();
        } else {
            setDocuments([]);
            setPreviewDoc(null);
            setSupplierContract(null);
            setSupplierFullOrders([]);
            setSupplierQuotations([]);
        }
    }, [isOpen, supplier?.id, supplier?.name]);

    if (!isOpen || !supplier) return null;

    const handleVerifySowPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (sowIsLockedOut || isVerifyingSow) return;

        const trimmed = sowPassword.trim();
        if (!trimmed) {
            setSowAuthError("Please enter an Admin or Executive password to unlock the clear SOW PDF.");
            return;
        }

        setIsVerifyingSow(true);
        setSowAuthError(null);

        try {
            const sessionToken =
                user.getSessionToken() ||
                (typeof window !== "undefined"
                    ? localStorage.getItem("session_token") ||
                      localStorage.getItem("sc_session_token")
                    : "") ||
                "";

            const res = await fetch("/api/suppliers/documents/verify-admin", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-session-token": sessionToken,
                },
                body: JSON.stringify({
                    password: trimmed,
                    contractId: supplierContract?.id || `supplier-${supplier.id}`,
                }),
            });

            const data = await res.json().catch(() => ({}));

            if (!res.ok || !data.success) {
                if (res.status === 429 || data.locked) {
                    setSowIsLockedOut(true);
                    setSowRemainingSeconds(data.retryAfter || 60);
                    setSowAuthError(
                        data.error || "Too many failed attempts. Please wait before trying again."
                    );
                } else {
                    setSowAuthError(
                        data.error || "Incorrect Admin or Executive password. Please check your credentials."
                    );
                }
                return;
            }

            setIsSowUnlocked(true);
            setSowVerifiedBy(data.verifiedBy || { displayName: "Authorized Officer", role: "Admin" });
            setSowPassword("");
            setSowAuthError(null);
            toast.success("Verified. Clear Contract & SOW PDF unlocked.");
        } catch {
            setSowAuthError("Network error while verifying Admin / Executive credentials.");
        } finally {
            setIsVerifyingSow(false);
        }
    };

    const normalizeDocItem = (raw: any) => {
        const name = raw?.fileName || raw?.file_name || "Document Attachment";
        const type = raw?.documentType || raw?.document_type || "Verification Document";
        const storagePath = raw?.storagePath || raw?.storage_path;
        let url = raw?.fileUrl || raw?.publicUrl || raw?.file_url || "";
        if (!url && storagePath) {
            url = supabase.storage.from("supplier_documents").getPublicUrl(storagePath).data?.publicUrl || "";
        }
        const createdAt = raw?.createdAt || raw?.created_at || null;
        const extractedData = raw?.extractedData || raw?.extracted_data || null;
        const summary = raw?.summary || extractedData?.document_summary || "";
        const isContractDoc = Boolean(raw?.isContract || raw?.contractTerms);

        return {
            raw,
            id: String(raw?.id || name),
            name,
            type,
            url,
            createdAt,
            extractedData,
            summary,
            isContractDoc,
        };
    };

    const parsed = parseSupplierData(supplier);
    const supplierOrders = purchaseOrders.filter((po) => po.supplier_id === supplier.id);
    const normalizedDocs = documents.map(normalizeDocItem);
    const docsWithExtracted = normalizedDocs.filter((d) => Boolean(d.extractedData));

    return (
        <Portal>
            <div
                className={
                    isFullscreen
                        ? "fixed inset-0 z-[130] bg-slate-950/95 dark:bg-black/95 flex flex-col p-0 overflow-hidden"
                        : "fixed inset-0 z-[130] bg-slate-950/80 dark:bg-black/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 overflow-y-auto animate-in fade-in duration-200"
                }
                onClick={onClose}
            >
                <div
                    className={
                        isFullscreen
                            ? "fixed inset-0 w-full h-full max-w-none max-h-none rounded-none border-0 shadow-none overflow-hidden flex flex-col z-[135] bg-[#ebf0f7] dark:bg-[#141624]"
                            : "relative w-full max-w-5xl xl:max-w-6xl 2xl:max-w-7xl bg-[#ebf0f7] dark:bg-[#141624] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-none overflow-hidden my-auto flex flex-col max-h-[96vh] sm:max-h-[94vh] animate-in zoom-in-95 duration-200"
                    }
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="p-3.5 sm:px-6 sm:py-4 border-b border-slate-200/80 dark:border-white/10 flex items-start sm:items-center justify-between gap-2.5 bg-[#ebf0f7] dark:bg-[#141624] shrink-0">
                        <div className="flex items-start sm:items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center shrink-0 shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.45)] mt-0.5 sm:mt-0">
                                <Building2 className="w-4 h-4 sm:w-6 sm:h-6 drop-shadow" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap">
                                    <h3 className="font-black text-sm sm:text-lg text-slate-900 dark:text-white tracking-tight break-words">
                                        {supplier.name}
                                    </h3>
                                    <span className="font-mono text-[9px] sm:text-[11px] px-2.5 py-0.5 rounded-xl bg-[#e4eaf3] dark:bg-[#10121b] text-pink-600 dark:text-pink-400 font-bold border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35)] shrink-0">
                                        SUP-{String(supplier.id).padStart(3, "0")}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-black uppercase tracking-wider border shrink-0 ${
                                        supplier.is_active !== false
                                            ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60"
                                            : "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60"
                                    }`}>
                                        {supplier.is_active !== false ? "Active" : "Inactive"}
                                    </span>
                                </div>
                                <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    Category: <strong className="text-slate-700 dark:text-slate-300">{supplier.category || "General Supplies"}</strong> • Registered Supplier Profile
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => setIsFullscreen(prev => !prev)}
                                className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl sm:rounded-2xl bg-[#ebf0f7] dark:bg-[#161826] text-slate-600 hover:text-pink-600 dark:text-slate-300 dark:hover:text-pink-400 flex items-center gap-1.5 border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.8),_2px_2px_5px_rgba(163,177,198,0.35)] shrink-0 cursor-pointer transition-all active:scale-95 text-xs font-bold"
                                title={isFullscreen ? "Exit Fullscreen (Esc)" : "Full Screen Mode"}
                            >
                                {isFullscreen ? <Minimize2 className="w-4 h-4 text-pink-600" /> : <Maximize2 className="w-4 h-4 text-pink-600" />}
                                <span className="hidden sm:inline">{isFullscreen ? "Exit Fullscreen" : "Fullscreen"}</span>
                            </button>

                            <button
                                type="button"
                                onClick={onClose}
                                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl sm:rounded-2xl bg-[#ebf0f7] dark:bg-[#161826] text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.8),_2px_2px_5px_rgba(163,177,198,0.35)] shrink-0 cursor-pointer transition-all active:scale-95"
                                aria-label="Close modal"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Navigation Tabs Bar */}
                    <div className="px-3 sm:px-6 py-2 sm:py-2.5 bg-[#e4eaf4] dark:bg-[#10121c] border-b border-slate-300/70 dark:border-white/[0.06] overflow-x-auto no-scrollbar shrink-0">
                        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] flex-nowrap shrink-0 w-max">
                            <button
                                type="button"
                                onClick={() => setActiveTab("general")}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                                    activeTab === "general"
                                        ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-[0_3px_10px_rgba(236,72,153,0.35)]"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                1. General &amp; Info
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("terms")}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                                    activeTab === "terms"
                                        ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-[0_3px_10px_rgba(236,72,153,0.35)]"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                2. Commercial &amp; Terms
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("products")}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
                                    activeTab === "products"
                                        ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-[0_3px_10px_rgba(236,72,153,0.35)]"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                <Package className="w-3.5 h-3.5" />
                                <span>3. Products</span>
                                {rawOtherProducts.length > 0 && (
                                    <span className={`w-4 h-4 rounded-full text-[9px] flex items-center justify-center font-black ${
                                        activeTab === "products" ? "bg-white text-pink-700" : "bg-pink-600 text-white"
                                    }`}>
                                        {rawOtherProducts.length}
                                    </span>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("contract_sow")}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
                                    activeTab === "contract_sow"
                                        ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-[0_3px_10px_rgba(236,72,153,0.35)]"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                <Scale className="w-3.5 h-3.5" />
                                <span>4. Contract &amp; SOW</span>
                                <span className={`px-1.5 py-0.2 rounded-full text-[9px] flex items-center justify-center font-black ${
                                    activeTab === "contract_sow" ? "bg-white text-pink-700" : "bg-pink-600 text-white"
                                }`}>
                                    20
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("docs")}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
                                    activeTab === "docs"
                                        ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-[0_3px_10px_rgba(236,72,153,0.35)]"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                <span>5. Docs &amp; AI</span>
                                {documents.length > 0 && (
                                    <span className={`w-4 h-4 rounded-full text-[9px] flex items-center justify-center font-black ${
                                        activeTab === "docs" ? "bg-white text-pink-700" : "bg-pink-600 text-white"
                                    }`}>
                                        {documents.length}
                                    </span>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("orders")}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
                                    activeTab === "orders"
                                        ? "bg-emerald-600 text-white shadow-xs"
                                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                }`}
                            >
                                <ShoppingBag className="w-3.5 h-3.5" />
                                <span>6. Orders ({supplierFullOrders.length + supplierQuotations.length})</span>
                            </button>
                        </div>
                    </div>

                    {/* Scrollable Content */}
                    <div className="p-3.5 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 flex-1 text-xs">
                        {/* TAB 1: General & Profile Information */}
                        {activeTab === "general" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                <div className="p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.8),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)] space-y-4">
                                    <h4 className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2 border-b border-slate-300/70 dark:border-white/10 pb-2.5">
                                        <Building2 className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                        <span>Business Identity & Contact Profile</span>
                                    </h4>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Supplier Name</span>
                                            <p className="font-black text-slate-900 dark:text-white truncate">{supplier.name}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Category</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{supplier.category || "General Supplies"}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Contact Person</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{supplier.contact_person || "Not Provided"}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Phone</span>
                                            <p className="font-mono font-bold text-slate-900 dark:text-white truncate">{supplier.phone || "Not Provided"}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Email</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{supplier.email || "Not Provided"}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Website / Social</span>
                                            {supplier.fb_link ? (
                                                <a
                                                    href={supplier.fb_link}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="font-bold text-pink-600 dark:text-pink-400 hover:underline truncate block"
                                                >
                                                    {supplier.fb_link}
                                                </a>
                                            ) : (
                                                <p className="font-bold text-slate-400">Not Provided</p>
                                            )}
                                        </div>

                                        <div className="sm:col-span-2 md:col-span-3 p-3.5 rounded-2xl bg-[#e8ecf4] dark:bg-[#10121b] border border-slate-300/80 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-2.5">
                                            <div className="flex items-center justify-between border-b border-slate-300/60 dark:border-white/10 pb-1.5">
                                                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                                    <CreditCard className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                    Tax Identification &amp; Settlement Banking Profile
                                                </span>
                                                <span className="text-[10px] text-pink-600 dark:text-pink-400 font-semibold">
                                                    Official Payment Destination
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 text-xs">
                                                <div className="p-2.5 bg-[#ebf0f7] dark:bg-[#161826] rounded-xl border border-white/80 dark:border-white/5 shadow-[-2px_-2px_5px_rgba(255,255,255,0.7),_2px_2px_5px_rgba(163,177,198,0.3)] dark:shadow-none">
                                                    <span className="text-[10px] uppercase font-bold text-slate-400 block">TIN / Tax ID</span>
                                                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                                                        {supplier.tin || supplier.tax_id || "Not Registered"}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 bg-[#ebf0f7] dark:bg-[#161826] rounded-xl border border-white/80 dark:border-white/5 shadow-[-2px_-2px_5px_rgba(255,255,255,0.7),_2px_2px_5px_rgba(163,177,198,0.3)] dark:shadow-none">
                                                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Tax Classification</span>
                                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                                        {supplier.tax_type || "VAT Registered (12%)"}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 bg-[#ebf0f7] dark:bg-[#161826] rounded-xl border border-white/80 dark:border-white/5 shadow-[-2px_-2px_5px_rgba(255,255,255,0.7),_2px_2px_5px_rgba(163,177,198,0.3)] dark:shadow-none">
                                                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Bank Name</span>
                                                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate block">
                                                        {supplier.bank_name || "BDO / Standard B2B Bank"}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 bg-[#ebf0f7] dark:bg-[#161826] rounded-xl border border-white/80 dark:border-white/5 shadow-[-2px_-2px_5px_rgba(255,255,255,0.7),_2px_2px_5px_rgba(163,177,198,0.3)] dark:shadow-none sm:col-span-2">
                                                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Bank Account Name</span>
                                                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate block">
                                                        {supplier.bank_account_name || supplier.name || "Corporate Account"}
                                                    </span>
                                                </div>
                                                <div className="p-2.5 bg-[#ebf0f7] dark:bg-[#161826] rounded-xl border border-white/80 dark:border-white/5 shadow-[-2px_-2px_5px_rgba(255,255,255,0.7),_2px_2px_5px_rgba(163,177,198,0.3)] dark:shadow-none">
                                                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Bank Account Number</span>
                                                    <span className="font-mono font-bold text-pink-600 dark:text-pink-400">
                                                        {supplier.bank_account_number || "•••• •••• ••••"}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {supplier.products && (
                                            <div className="sm:col-span-2 md:col-span-3 p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-1">
                                                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Products &amp; Services Offered</span>
                                                <div className="flex flex-wrap gap-1.5 pt-1">
                                                    {supplier.products.split(",").map((product: string, idx: number) => (
                                                        <span
                                                            key={idx}
                                                            className="px-2.5 py-1 bg-[#ebf0f7] dark:bg-[#14151e] text-slate-800 dark:text-slate-200 border border-slate-300/70 dark:border-white/10 shadow-[-1.5px_-1.5px_3px_rgba(255,255,255,0.8),_1.5px_1.5px_3px_rgba(163,177,198,0.3)] rounded-none text-xs font-semibold"
                                                        >
                                                            {product.trim()}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {parsed.cleanNotes && (
                                            <div className="sm:col-span-2 md:col-span-3 p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Profile Remarks &amp; Notes</span>
                                                <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">{parsed.cleanNotes}</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* TAB 2: Commercial & Terms & Conditions */}
                        {activeTab === "terms" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                <div className="p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.8),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)] space-y-4">
                                    <h4 className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2 border-b border-slate-300/70 dark:border-white/10 pb-2.5">
                                        <CreditCard className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                        <span>Commercial &amp; Fulfillment Parameters</span>
                                    </h4>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Payment Method</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{parsed.paymentMethod}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Payment Terms</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{parsed.paymentTerms}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Delivery Terms</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{parsed.deliveryTerms}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Return Policy</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{parsed.returnPolicy}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Warranty Coverage</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{parsed.warranty}</p>
                                        </div>

                                        <div className="p-3 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-0.5">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Lead Time / MOQ</span>
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{parsed.leadTime} / {parsed.moq}</p>
                                        </div>

                                        <div className="sm:col-span-2 md:col-span-3 p-3.5 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121b] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.02)] space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider flex items-center gap-1.5">
                                                    <Shield className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                    Governing Terms and Conditions and Vendor Submitted Terms &amp; Special Clauses
                                                </span>
                                                <span className="text-[9px] font-bold text-pink-600 dark:text-pink-400">
                                                    Contractual Agreement
                                                </span>
                                            </div>
                                            <p className="font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line max-h-48 overflow-y-auto leading-relaxed p-2.5 rounded-none bg-white/70 dark:bg-black/30 border border-slate-300/60 dark:border-white/10">
                                                {parsed.termsAndConditions}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* TAB 3: Products to Supply (Catalog) */}
                        {activeTab === "products" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                <div className="p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.8),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)] space-y-4">
                                    <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-white/10 pb-2.5">
                                        <div className="flex items-center gap-2">
                                            <Package className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                            <h4 className="font-bold text-sm text-slate-800 dark:text-slate-100">
                                                Products to Supply Catalog ({rawOtherProducts.length})
                                            </h4>
                                        </div>
                                        <span className="text-[10px] font-bold text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-950/60 px-2.5 py-0.5 rounded-full border border-pink-200 dark:border-pink-800/60">
                                            Registered in Supplier Activation
                                        </span>
                                    </div>

                                    {rawOtherProducts.length === 0 ? (
                                        <div className="p-8 rounded-2xl bg-[#e8ecf4] dark:bg-[#10121b] border border-slate-300/80 dark:border-white/10 text-center text-slate-400 dark:text-slate-500 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] space-y-3">
                                            <Package className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                                            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                                No structured catalog items recorded in &ldquo;Products to Supply&rdquo;.
                                            </p>
                                            {supplier.products && (
                                                <div className="pt-2 text-xs">
                                                    <span className="text-slate-400 block mb-1">Standard Product List:</span>
                                                    <span className="font-bold text-slate-800 dark:text-slate-200">{supplier.products}</span>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                {rawOtherProducts.map((prod: any, idx: number) => {
                                                    const price = Number(prod.unit_price ?? prod.price ?? 0);
                                                    const disc = Number(prod.discount || 0);
                                                    const taxR = prod.tax_rate !== undefined ? Number(prod.tax_rate) : 12;
                                                    const netPrice = Math.max(0, price - disc);
                                                    return (
                                                        <div
                                                            key={prod.id || idx}
                                                            className="p-3.5 bg-white dark:bg-[#121420] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-sm flex flex-col justify-between gap-2.5"
                                                        >
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div>
                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                        <span className="font-bold text-xs text-slate-900 dark:text-white">
                                                                            {prod.item_name || prod.name || "Product Item"}
                                                                        </span>
                                                                        <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-pink-100 dark:bg-pink-950/80 text-pink-700 dark:text-pink-300">
                                                                            {prod.unit || "unit"}
                                                                        </span>
                                                                    </div>
                                                                    {prod.notes && (
                                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                                                                            {prod.notes}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                                <div className="text-right shrink-0">
                                                                    <span className="text-[10px] text-slate-400 block font-bold">Unit Price</span>
                                                                    <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                                                                        ₱{price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            <div className="pt-2 border-t border-slate-100 dark:border-white/5 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                                                                <div className="flex items-center gap-2">
                                                                    <span>Tax: <strong className="text-slate-700 dark:text-slate-300">{taxR}% {prod.tax_classification || "VAT"}</strong></span>
                                                                    {disc > 0 && (
                                                                        <span>Disc: <strong className="text-emerald-600">₱{disc.toFixed(2)}</strong></span>
                                                                    )}
                                                                </div>
                                                                <span className="font-mono font-bold text-pink-600 dark:text-pink-400 text-xs">
                                                                    Net: ₱{netPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* TAB 4: PMBOK / ISO 10845 Master SOW Contract (PDF Preview + Admin/Executive Password Gate) */}
                        {activeTab === "contract_sow" && (() => {
                            // Synthesize terms from contract or fallback from parsed notes
                            const effectiveTerms: ContractTerms = (supplierContract?.contract_terms && typeof supplierContract.contract_terms === "object")
                                ? supplierContract.contract_terms
                                : getDefaultContractTerms();

                            const contractNum = supplierContract?.contract_number || `AGR-${new Date().getFullYear()}-${String(supplier.id).padStart(4, "0")}`;
                            const effectiveDate = supplierContract?.effective_date || new Date().toISOString().split("T")[0];
                            const expirationDate = supplierContract?.expiration_date || "Open / 1-Year Baseline";
                            const status = supplierContract?.status || (supplier.is_active !== false ? "Active" : "Draft");
                            const signatories = supplierContract?.signatories || {
                                buyer: { name: "Airship Express Procurement Officer", title: "Head of Procurement" },
                                seller: { name: supplier.contact_person || supplier.name, title: "Authorized Representative" }
                            };

                            const handleExportPdf = async () => {
                                await exportContractPdf({
                                    contractNumber: contractNum,
                                    supplierName: supplier.name,
                                    supplierContact: supplier.contact_person,
                                    supplierPhone: supplier.phone,
                                    supplierEmail: supplier.email,
                                    supplierAddress: supplier.location,
                                    effectiveDate,
                                    expirationDate,
                                    terms: effectiveTerms,
                                    signatories,
                                });
                            };

                            const handleExportWord = async () => {
                                await exportContractWord({
                                    contractNumber: contractNum,
                                    supplierName: supplier.name,
                                    supplierContact: supplier.contact_person,
                                    supplierPhone: supplier.phone,
                                    supplierEmail: supplier.email,
                                    supplierAddress: supplier.location,
                                    effectiveDate,
                                    expirationDate,
                                    terms: effectiveTerms,
                                    signatories,
                                });
                            };

                            return (
                                <div className="space-y-4 animate-in fade-in duration-200">
                                    {/* Top Neumorphic SOW Header Bar (Zero Shadow) */}
                                    <div className={`p-4 sm:p-5 rounded-3xl ${NEU_SURFACE_FLAT} flex flex-col lg:flex-row lg:items-center justify-between gap-4`}>
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className={`w-12 h-12 rounded-2xl ${NEU_WELL_FLAT} text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0`}>
                                                <Scale className="w-6 h-6" />
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h4 className="font-black text-sm sm:text-base text-slate-900 dark:text-white">
                                                        Master Procurement Agreement &amp; SOW
                                                    </h4>
                                                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black ${NEU_WELL_FLAT} text-pink-700 dark:text-pink-300`}>
                                                        #{contractNum}
                                                    </span>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                                        {status}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                    PMBOK &amp; ISO 10845 Compliant • 20 Statutory Elements • Validity: {effectiveDate} &rarr; {expirationDate}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                                            {isSowUnlocked ? (
                                                <>
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-[11px] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                                        <ShieldCheck className="w-3.5 h-3.5" />
                                                        <span>Unlocked · {sowVerifiedBy?.displayName || "Admin"}</span>
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setIsSowUnlocked(false);
                                                            setSowVerifiedBy(null);
                                                        }}
                                                        className={`p-2 rounded-2xl ${NEU_BTN_FLAT} text-slate-600 dark:text-slate-300 hover:text-pink-600`}
                                                        title="Re-lock SOW PDF"
                                                    >
                                                        <Lock className="w-4 h-4" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={handleExportPdf}
                                                        className="px-3.5 py-2 rounded-2xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-none transition-colors cursor-pointer"
                                                    >
                                                        <Download className="w-3.5 h-3.5" />
                                                        <span>Export PDF</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={handleExportWord}
                                                        className={`px-3.5 py-2 rounded-2xl ${NEU_BTN_FLAT} text-indigo-600 dark:text-indigo-400 font-bold text-xs flex items-center gap-1.5`}
                                                    >
                                                        <FileSpreadsheet className="w-3.5 h-3.5" />
                                                        <span>Word (.doc)</span>
                                                    </button>
                                                </>
                                            ) : (
                                                <>
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-[11px] font-extrabold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                                                        <Lock className="w-3.5 h-3.5" />
                                                        <span>Admin / Executive Locked</span>
                                                    </span>
                                                    <button
                                                        type="button"
                                                        disabled
                                                        className={`px-3.5 py-2 rounded-2xl ${NEU_WELL_FLAT} text-slate-400 font-bold text-xs flex items-center gap-1.5 opacity-60 cursor-not-allowed`}
                                                        title="Unlock with Admin or Executive password to export"
                                                    >
                                                        <Download className="w-3.5 h-3.5" />
                                                        <span>Export PDF</span>
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {/* PDF Filter & Zoom Toolbar */}
                                    <div className={`p-2 rounded-2xl ${NEU_WELL_FLAT} flex flex-col lg:flex-row lg:items-center justify-between gap-2.5`}>
                                        {isSowUnlocked ? (
                                            <>
                                                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSelectedSowCategory("all")}
                                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shadow-none ${
                                                            selectedSowCategory === "all"
                                                                ? "bg-pink-600 text-white"
                                                                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                                        }`}
                                                    >
                                                        All Elements (20)
                                                    </button>
                                                    {CONTRACT_CATEGORIES.map((cat) => (
                                                        <button
                                                            key={cat}
                                                            type="button"
                                                            onClick={() => setSelectedSowCategory(cat)}
                                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shadow-none ${
                                                                selectedSowCategory === cat
                                                                    ? "bg-pink-600 text-white"
                                                                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                                            }`}
                                                        >
                                                            {cat}
                                                        </button>
                                                    ))}
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0 self-end lg:self-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSowPdfZoom((z) => Math.max(80, z - 10))}
                                                        className={`p-1.5 rounded-xl ${NEU_BTN_FLAT} text-slate-600 dark:text-slate-300 hover:text-pink-600`}
                                                        title="Zoom Out PDF"
                                                    >
                                                        <ZoomOut className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setSowPdfZoom(100)}
                                                        className={`px-2.5 py-1 rounded-xl ${NEU_BTN_FLAT} text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 min-w-[46px]`}
                                                        title="Reset PDF Zoom"
                                                    >
                                                        {sowPdfZoom}%
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setSowPdfZoom((z) => Math.min(120, z + 10))}
                                                        className={`p-1.5 rounded-xl ${NEU_BTN_FLAT} text-slate-600 dark:text-slate-300 hover:text-pink-600`}
                                                        title="Zoom In PDF"
                                                    >
                                                        <ZoomIn className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="flex items-center justify-between w-full px-2 py-1 text-xs">
                                                <span className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
                                                    <Lock className="w-3.5 h-3.5 text-pink-600" />
                                                    <span>Protected Contract &amp; SOW PDF Preview • Blurred Until Authorized</span>
                                                </span>
                                                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                                    #{contractNum} • 20 Clauses
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    {/* PDF Viewport Desk (Blurred PDF + Admin/Executive Password Overlay -> Clear PDF) */}
                                    <div
                                        className={`relative rounded-3xl ${NEU_WELL_FLAT} p-4 sm:p-6 ${
                                            !isSowUnlocked ? "max-h-[560px] overflow-hidden" : "overflow-x-auto"
                                        }`}
                                    >
                                        {isLoadingContract ? (
                                            <div className="py-16 text-center text-slate-500 text-xs">
                                                Loading Master SOW PDF specification...
                                            </div>
                                        ) : (
                                            <div
                                                aria-hidden={!isSowUnlocked}
                                                style={{ maxWidth: `${Math.round(794 * (sowPdfZoom / 100))}px` }}
                                                className={`w-full bg-white text-slate-900 mx-auto rounded-sm border border-slate-300/90 shadow-none p-6 sm:p-10 space-y-5 transition-all duration-300 ${
                                                    !isSowUnlocked ? "blur-[7px] select-none pointer-events-none opacity-90" : ""
                                                }`}
                                            >
                                                {/* 1. PDF Letterhead */}
                                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                                                    <div className="flex items-center gap-3">
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src="/images/logo-remove-bg.png"
                                                            alt="Airship Express Logo"
                                                            className="h-9 w-auto object-contain shrink-0"
                                                        />
                                                        <div>
                                                            <div className="text-xl font-black tracking-tight text-slate-900 leading-none">
                                                                Airship <span className="text-pink-600">Express</span>
                                                            </div>
                                                            <div className="text-[9px] font-bold tracking-wider uppercase text-slate-500 mt-1">
                                                                SUPPLY CHAIN &amp; PROCUREMENT LOGISTICS DIVISION
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="sm:text-right">
                                                        <div className="text-xs font-black tracking-wide uppercase text-slate-900">
                                                            MASTER PROCUREMENT CONTRACT
                                                        </div>
                                                        <div className="text-xs font-mono font-extrabold text-pink-600 mt-0.5">
                                                            {contractNum}
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 mt-0.5">
                                                            Effective: {effectiveDate} · Valid Until: {expirationDate}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* 2. Preamble */}
                                                <div className="space-y-1.5">
                                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                                        <h4 className="text-xs font-black uppercase tracking-wide text-slate-900">
                                                            STATEMENT OF WORK &amp; PROCUREMENT DELIVERABLES SPECIFICATION
                                                        </h4>
                                                        <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                            {status}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-600 leading-relaxed">
                                                        This Master Procurement Agreement &amp; Statement of Work is executed between <strong>Airship Express Logistics Corp.</strong> (&quot;Buyer&quot;) and <strong>{supplier.name}</strong> (&quot;Seller&quot;). Both parties agree to the 20 statutory procurement specifications, operational baselines, commercial terms, and governance standards set forth below pursuant to PMBOK and ISO 10845 procurement guidelines.
                                                    </p>
                                                </div>

                                                {/* 3. Buyer & Seller Party Cards */}
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                                                        <div className="text-[9px] font-black uppercase tracking-wider text-pink-600">
                                                            BUYER (CONSIGNEE &amp; REQUISITIONER)
                                                        </div>
                                                        <div className="text-xs font-extrabold text-slate-900">
                                                            Airship Express Logistics Corp.
                                                        </div>
                                                        <div className="text-[10px] text-slate-600">
                                                            Central Operations &amp; Sorting Hub, Metro Manila, PH
                                                        </div>
                                                        <div className="text-[10px] text-slate-600">
                                                            Authorized Officer: {signatories?.buyer?.name || "Procurement Division"}
                                                        </div>
                                                    </div>

                                                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                                                        <div className="text-[9px] font-black uppercase tracking-wider text-pink-600">
                                                            SELLER (ACCREDITED SUPPLIER)
                                                        </div>
                                                        <div className="text-xs font-extrabold text-slate-900 truncate">
                                                            {supplier.name}
                                                        </div>
                                                        <div className="text-[10px] text-slate-600 truncate">
                                                            Rep: {supplier.contact_person || signatories?.seller?.name || "Authorized Representative"} · {supplier.phone || supplier.email || "Contact on File"}
                                                        </div>
                                                        <div className="text-[10px] text-slate-600 truncate">
                                                            Location: {supplier.location || "Registered Commercial Facility"}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* 4. 20 Procurement Elements PDF Specification Table */}
                                                <div className="overflow-hidden border border-slate-200 rounded-sm">
                                                    <table className="w-full text-left border-collapse">
                                                        <thead>
                                                            <tr className="bg-pink-600 text-white text-[10px] font-bold">
                                                                <th className="py-2 px-2.5 w-9 text-center border-r border-pink-500">#</th>
                                                                <th className="py-2 px-3 w-[32%] border-r border-pink-500">Procurement Element &amp; Category</th>
                                                                <th className="py-2 px-3">Contractual Stipulations &amp; Specifications</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-200 text-[11px]">
                                                            {CONTRACT_ELEMENTS.filter(
                                                                (elem) => !isSowUnlocked || selectedSowCategory === "all" || elem.category === selectedSowCategory
                                                            ).map((elem, idx) => {
                                                                const clauseText = effectiveTerms[elem.key] || "";
                                                                return (
                                                                    <tr
                                                                        key={elem.number}
                                                                        className={idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"}
                                                                    >
                                                                        <td className="py-2.5 px-2.5 text-center font-mono font-bold text-slate-500 align-top border-r border-slate-200">
                                                                            {elem.number}
                                                                        </td>
                                                                        <td className="py-2.5 px-3 align-top border-r border-slate-200">
                                                                            <div className="font-bold text-slate-900 leading-snug">
                                                                                {elem.label}
                                                                            </div>
                                                                            <div className="text-[9px] font-bold uppercase tracking-wide text-pink-600 mt-0.5">
                                                                                [{elem.category}]
                                                                            </div>
                                                                        </td>
                                                                        <td className="py-2.5 px-3 align-top text-slate-700 whitespace-pre-wrap leading-relaxed font-mono text-[10.5px]">
                                                                            {clauseText.trim() || "Not specified / Standard commercial terms apply."}
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>

                                                {/* 5. Execution & Signatories */}
                                                <div className="space-y-2.5 pt-2">
                                                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-900">
                                                        EXECUTION &amp; SIGNATORIES
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                        <div className="p-3.5 rounded-sm border border-slate-300 bg-white space-y-6">
                                                            <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                                                                FOR BUYER: AIRSHIP EXPRESS LOGISTICS
                                                            </div>
                                                            <div>
                                                                <div className="border-b border-slate-400 w-4/5 mb-1.5" />
                                                                <div className="text-xs font-bold text-slate-900">
                                                                    {signatories?.buyer?.name || "Airship Express Procurement Officer"}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500">
                                                                    {signatories?.buyer?.title || "Head of Procurement & Supply Chain"}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="p-3.5 rounded-sm border border-slate-300 bg-white space-y-6">
                                                            <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 truncate">
                                                                FOR SELLER: {supplier.name.toUpperCase()}
                                                            </div>
                                                            <div>
                                                                <div className="border-b border-slate-400 w-4/5 mb-1.5" />
                                                                <div className="text-xs font-bold text-slate-900">
                                                                    {signatories?.seller?.name || supplier.contact_person || supplier.name}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500">
                                                                    {signatories?.seller?.title || "Authorized Representative"}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* 6. Official PDF Footer */}
                                                <div className="pt-3 border-t border-slate-200 text-center text-[9.5px] text-slate-400 font-medium">
                                                    Page 1 · Airship Express Supply Chain Management · PMBOK / ISO 10845 Compliant · Confidential
                                                </div>
                                            </div>
                                        )}

                                        {/* Floating Shadow-Free Neumorphic Admin / Executive Password Form */}
                                        {!isSowUnlocked && !isLoadingContract && (
                                            <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-900/15 dark:bg-black/45 backdrop-blur-[2px]">
                                                <div className={`max-w-md w-full rounded-3xl p-6 ${NEU_SURFACE_FLAT} space-y-4`}>
                                                    <div className="flex items-center gap-3.5">
                                                        <div className={`w-12 h-12 rounded-2xl ${NEU_WELL_FLAT} text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0`}>
                                                            <Lock className="w-5 h-5" />
                                                        </div>
                                                        <div>
                                                            <h4 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                                                Admin / Executive Verification
                                                            </h4>
                                                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                                                Enter an Admin or Executive password to view the clear SOW PDF.
                                                            </p>
                                                        </div>
                                                    </div>

                                                    {/* Contract Info Strip */}
                                                    <div className={`px-3.5 py-2.5 rounded-2xl ${NEU_WELL_FLAT} flex items-center justify-between gap-2 text-xs`}>
                                                        <span className="font-mono font-extrabold text-pink-600 dark:text-pink-400 truncate">
                                                            {contractNum}
                                                        </span>
                                                        <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                                            {supplier.name}
                                                        </span>
                                                    </div>

                                                    {/* Error Banner */}
                                                    {sowAuthError && (
                                                        <div
                                                            className="p-3 rounded-2xl bg-rose-500/10 border border-rose-400/35 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300 shadow-none"
                                                            role="alert"
                                                        >
                                                            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                                                            <div className="flex-1">
                                                                <p className="font-semibold">{sowAuthError}</p>
                                                                {sowIsLockedOut && sowRemainingSeconds > 0 && (
                                                                    <p className="mt-1 font-mono text-[11px]">
                                                                        Retry available in {sowRemainingSeconds}s
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {/* Password Form */}
                                                    <form onSubmit={handleVerifySowPassword} className="space-y-4">
                                                        <div>
                                                            <label
                                                                htmlFor="view-sow-admin-password"
                                                                className="block text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5"
                                                            >
                                                                Admin or Executive Password
                                                            </label>
                                                            <div className="relative">
                                                                <input
                                                                    id="view-sow-admin-password"
                                                                    type={showSowPassword ? "text" : "password"}
                                                                    value={sowPassword}
                                                                    onChange={(e) => setSowPassword(e.target.value)}
                                                                    placeholder="Enter Admin / Executive password..."
                                                                    disabled={isVerifyingSow || sowIsLockedOut}
                                                                    autoComplete="current-password"
                                                                    className={`w-full px-4 py-2.5 pr-10 rounded-2xl ${NEU_WELL_FLAT} text-sm font-semibold text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-500/40 disabled:opacity-50`}
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setShowSowPassword((prev) => !prev)}
                                                                    disabled={isVerifyingSow || sowIsLockedOut}
                                                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 cursor-pointer"
                                                                    aria-label={showSowPassword ? "Hide password" : "Show password"}
                                                                >
                                                                    {showSowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <div className="flex items-center justify-end gap-2.5 pt-1">
                                                            <button
                                                                type="submit"
                                                                disabled={isVerifyingSow || sowIsLockedOut || !sowPassword.trim()}
                                                                className="w-full py-2.5 px-5 rounded-2xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-black flex items-center justify-center gap-2 shadow-none transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                                                            >
                                                                {isVerifyingSow ? (
                                                                    <>
                                                                        <Loader2 className="w-4 h-4 animate-spin" />
                                                                        <span>Verifying Credentials...</span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Unlock className="w-4 h-4" />
                                                                        <span>Unlock Clear SOW PDF</span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        </div>
                                                    </form>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* TAB 5: Verification Documents & AI Data (Shadow-Free Neumorphic Redesign) */}
                        {activeTab === "docs" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                {/* Top Summary Strip */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className={`p-3.5 rounded-2xl ${NEU_SURFACE_FLAT} flex items-center gap-3`}>
                                        <div className={`w-10 h-10 rounded-xl ${NEU_WELL_FLAT} text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0`}>
                                            <FileText className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                                                Attached Files
                                            </span>
                                            <span className="text-base font-black text-slate-900 dark:text-white font-mono">
                                                {normalizedDocs.length}
                                            </span>
                                        </div>
                                    </div>

                                    <div className={`p-3.5 rounded-2xl ${NEU_SURFACE_FLAT} flex items-center gap-3`}>
                                        <div className={`w-10 h-10 rounded-xl ${NEU_WELL_FLAT} text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0`}>
                                            <Sparkles className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                                                AI-Indexed Docs
                                            </span>
                                            <span className="text-base font-black text-slate-900 dark:text-white font-mono">
                                                {docsWithExtracted.length}
                                            </span>
                                        </div>
                                    </div>

                                    <div className={`p-3.5 rounded-2xl ${NEU_SURFACE_FLAT} flex items-center gap-3`}>
                                        <div className={`w-10 h-10 rounded-xl ${NEU_WELL_FLAT} text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0`}>
                                            <ShieldCheck className="w-5 h-5" />
                                        </div>
                                        <div className="min-w-0">
                                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                                                Vault Status
                                            </span>
                                            <span className="text-xs font-black text-slate-900 dark:text-white truncate block">
                                                {normalizedDocs.length > 0 ? "Documents On Record" : "Pending Upload"}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Verification Documents Repository */}
                                <div className={`p-5 rounded-3xl ${NEU_SURFACE_FLAT} space-y-4`}>
                                    <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-white/10 pb-3">
                                        <h4 className="font-black text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                            <FileText className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                            <span>Attached Verification Documents ({normalizedDocs.length})</span>
                                        </h4>
                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${NEU_WELL_FLAT} text-slate-600 dark:text-slate-300`}>
                                            Click Preview to inspect file
                                        </span>
                                    </div>

                                    {isLoadingDocs ? (
                                        <div className={`p-8 rounded-2xl ${NEU_WELL_FLAT} text-center text-slate-400 text-xs flex flex-col items-center gap-2`}>
                                            <Loader2 className="w-5 h-5 animate-spin text-pink-600" />
                                            <span>Loading attached verification documents...</span>
                                        </div>
                                    ) : normalizedDocs.length === 0 ? (
                                        <div className={`p-8 rounded-2xl ${NEU_WELL_FLAT} text-center text-slate-400 dark:text-slate-500 space-y-2`}>
                                            <FileText className="w-7 h-7 mx-auto opacity-50" />
                                            <p className="text-xs font-semibold">No verification documents attached to this supplier record yet.</p>
                                        </div>
                                    ) : (
                                        <div className={`p-3.5 rounded-2xl ${NEU_WELL_FLAT} grid grid-cols-1 md:grid-cols-2 gap-3.5`}>
                                            {normalizedDocs.map((item) => {
                                                const dateLabel = item.createdAt
                                                    ? new Date(item.createdAt).toLocaleDateString("en-US", {
                                                          month: "short",
                                                          day: "numeric",
                                                          year: "numeric",
                                                      })
                                                    : "On file";
                                                const ext = item.name.includes(".")
                                                    ? item.name.split(".").pop()?.toUpperCase().slice(0, 4) || "DOC"
                                                    : item.isContractDoc
                                                    ? "SOW"
                                                    : "DOC";

                                                return (
                                                    <div
                                                        key={item.id}
                                                        className={`p-4 rounded-2xl ${NEU_TILE_FLAT} flex flex-col justify-between gap-3`}
                                                    >
                                                        <div className="space-y-2.5">
                                                            <div className="flex items-start justify-between gap-2.5">
                                                                <div className="flex items-center gap-3 min-w-0">
                                                                    <div className={`relative w-11 h-11 rounded-2xl ${NEU_WELL_FLAT} flex items-center justify-center shrink-0`}>
                                                                        {item.isContractDoc ? (
                                                                            <Scale className="w-5 h-5 text-pink-600 dark:text-pink-400" />
                                                                        ) : (
                                                                            <FileCheck2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                                                                        )}
                                                                        <span className={`absolute -bottom-1.5 px-1.5 py-[1px] rounded-md text-[8px] font-black ${NEU_TILE_FLAT} text-pink-600 dark:text-pink-400`}>
                                                                            {ext}
                                                                        </span>
                                                                    </div>

                                                                    <div className="min-w-0">
                                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-pink-500/10 text-pink-700 dark:text-pink-300 border border-pink-400/25">
                                                                            {item.type}
                                                                        </span>
                                                                        <div className="flex items-center gap-1.5 mt-1 text-[10px] text-slate-400 font-mono">
                                                                            <Calendar className="w-3 h-3 shrink-0" />
                                                                            <span>{dateLabel}</span>
                                                                        </div>
                                                                    </div>
                                                                </div>

                                                                {item.extractedData && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-400/25 inline-flex items-center gap-1 shrink-0">
                                                                        <Sparkles className="w-2.5 h-2.5" />
                                                                        AI Ready
                                                                    </span>
                                                                )}
                                                            </div>

                                                            <p className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white line-clamp-2 leading-snug">
                                                                {item.name}
                                                            </p>

                                                            {item.summary && (
                                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                                                                    {item.summary}
                                                                </p>
                                                            )}
                                                        </div>

                                                        <div className="pt-2.5 border-t border-slate-300/60 dark:border-white/[0.06] flex items-center justify-between gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    if (item.isContractDoc && !item.url) {
                                                                        setActiveTab("contract_sow");
                                                                    } else {
                                                                        setPreviewDoc({
                                                                            url: item.url,
                                                                            name: item.name,
                                                                            type: item.type,
                                                                            summary: item.summary,
                                                                            extractedData: item.extractedData,
                                                                            isContract: item.isContractDoc,
                                                                        });
                                                                    }
                                                                }}
                                                                className={`px-3.5 py-1.5 rounded-xl ${NEU_BTN_FLAT} text-pink-600 dark:text-pink-400 text-[11px] font-black flex items-center gap-1.5`}
                                                                title="Preview Document"
                                                            >
                                                                <Eye className="w-3.5 h-3.5" />
                                                                <span>{item.isContractDoc && !item.url ? "View SOW PDF" : "Preview"}</span>
                                                            </button>

                                                            <div className="flex items-center gap-1.5">
                                                                {item.url && (
                                                                    <a
                                                                        href={item.url}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        download={item.name}
                                                                        className={`w-8 h-8 rounded-xl ${NEU_BTN_FLAT} text-slate-600 dark:text-slate-300 hover:text-pink-600 flex items-center justify-center`}
                                                                        title="Download File"
                                                                    >
                                                                        <Download className="w-3.5 h-3.5" />
                                                                    </a>
                                                                )}
                                                                {item.url && (
                                                                    <a
                                                                        href={item.url}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className={`w-8 h-8 rounded-xl ${NEU_BTN_FLAT} text-slate-600 dark:text-slate-300 hover:text-pink-600 flex items-center justify-center`}
                                                                        title="Open in new tab"
                                                                    >
                                                                        <ExternalLink className="w-3.5 h-3.5" />
                                                                    </a>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                {/* AI-Extracted Document Intelligence Breakdown */}
                                <div className={`p-5 rounded-3xl ${NEU_SURFACE_FLAT} space-y-4`}>
                                    <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-white/10 pb-3">
                                        <h4 className="font-black text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                            <Sparkles className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                            <span>AI-Extracted Document Intelligence ({docsWithExtracted.length})</span>
                                        </h4>
                                        <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                            Gemini AI Parsed
                                        </span>
                                    </div>

                                    {docsWithExtracted.length === 0 ? (
                                        <div className={`p-6 rounded-2xl ${NEU_WELL_FLAT} text-center text-slate-400 dark:text-slate-500 text-xs`}>
                                            No AI-extracted structured metadata recorded for these attachments yet.
                                        </div>
                                    ) : (
                                        <div className="space-y-4">
                                            {docsWithExtracted.map((item) => {
                                                const ext = item.extractedData;
                                                const kvPairs = [
                                                    { label: "Extracted Name", val: ext?.supplier_name, mono: false },
                                                    { label: "TIN / Tax ID", val: ext?.tax_id, mono: true },
                                                    { label: "Contact", val: ext?.contact_person, mono: false },
                                                    { label: "Phone", val: ext?.phone, mono: true },
                                                    { label: "Email", val: ext?.email, mono: false },
                                                    { label: "Payment Terms", val: ext?.payment_terms, mono: false },
                                                    { label: "Delivery Terms", val: ext?.delivery_terms, mono: false },
                                                    { label: "Warranty", val: ext?.warranty, mono: false },
                                                ].filter((kv) => Boolean(kv.val));

                                                return (
                                                    <div
                                                        key={`ext-view-${item.id}`}
                                                        className={`p-4 rounded-2xl ${NEU_WELL_FLAT} space-y-3.5`}
                                                    >
                                                        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/60 dark:border-white/10 pb-2.5">
                                                            <div className="flex items-center gap-2 min-w-0">
                                                                <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                                                <span className="font-extrabold text-xs text-slate-900 dark:text-white truncate">{item.name}</span>
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-500/10 text-pink-600 dark:text-pink-400">
                                                                    {item.type}
                                                                </span>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setPreviewDoc({
                                                                        url: item.url,
                                                                        name: item.name,
                                                                        type: item.type,
                                                                        summary: item.summary,
                                                                        extractedData: item.extractedData,
                                                                        isContract: item.isContractDoc,
                                                                    })
                                                                }
                                                                className={`px-2.5 py-1 rounded-xl ${NEU_BTN_FLAT} text-[11px] font-bold text-pink-600 dark:text-pink-400 flex items-center gap-1`}
                                                            >
                                                                <Eye className="w-3 h-3" />
                                                                <span>Preview</span>
                                                            </button>
                                                        </div>

                                                        {kvPairs.length > 0 && (
                                                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 text-[11px]">
                                                                {kvPairs.map((kv) => (
                                                                    <div key={kv.label} className={`p-2.5 rounded-xl ${NEU_TILE_FLAT}`}>
                                                                        <span className="text-[10px] text-slate-400 block font-bold uppercase tracking-wider">
                                                                            {kv.label}
                                                                        </span>
                                                                        <span className={`font-bold text-slate-900 dark:text-white truncate block mt-0.5 ${kv.mono ? "font-mono" : ""}`}>
                                                                            {kv.val}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {ext?.terms_and_conditions && (
                                                            <div className={`p-3.5 rounded-2xl ${NEU_TILE_FLAT} space-y-1`}>
                                                                <span className="text-[10px] text-pink-600 dark:text-pink-400 font-black uppercase tracking-wider flex items-center gap-1">
                                                                    <Shield className="w-3 h-3" />
                                                                    Extracted Terms &amp; Conditions
                                                                </span>
                                                                <p className="text-[11px] text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed font-mono">
                                                                    {ext.terms_and_conditions}
                                                                </p>
                                                            </div>
                                                        )}

                                                        {item.summary && (
                                                            <p className="text-[11px] text-slate-600 dark:text-slate-300 italic pt-1.5 border-t border-slate-300/60 dark:border-white/10">
                                                                Document Summary: &ldquo;{item.summary}&rdquo;
                                                            </p>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* TAB 4: Transactions History (POs, Quotations, Separated Lifecycles) */}
                        {activeTab === "orders" && (() => {
                            const activeOrders = supplierFullOrders.filter((po) => {
                                const st = (po.status || "").toLowerCase().trim();
                                return ["pending", "draft", "issued", "sent", "confirmed", "in progress"].includes(st);
                            });

                            const completedOrders = supplierFullOrders.filter((po) => {
                                const st = (po.status || "").toLowerCase().trim();
                                return ["delivered", "completed", "fulfilled"].includes(st);
                            });

                            const rejectedOrders = supplierFullOrders.filter((po) => {
                                const st = (po.status || "").toLowerCase().trim();
                                return ["rejected", "cancelled"].includes(st);
                            });

                            return (
                                <div className="space-y-4 animate-in fade-in duration-200">
                                    <div className="p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.8),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)] space-y-4">
                                        <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-white/10 pb-3 flex-wrap gap-2">
                                            <h4 className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                                <ShoppingBag className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                                <span>Actual Transaction History ({supplierFullOrders.length + supplierQuotations.length})</span>
                                            </h4>

                                            {/* Subtab Switcher */}
                                            <div className="flex items-center gap-1 bg-[#e8ecf4] dark:bg-[#10121b] p-1 rounded-2xl border border-slate-300/70 dark:border-white/10 text-[11px] font-bold overflow-x-auto no-scrollbar max-w-full flex-nowrap">
                                                <button
                                                    type="button"
                                                    onClick={() => setHistorySubTab("all")}
                                                    className={`px-2.5 py-1 rounded-xl transition-all shrink-0 whitespace-nowrap ${
                                                        historySubTab === "all" ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
                                                    }`}
                                                >
                                                    All ({supplierFullOrders.length + supplierQuotations.length})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setHistorySubTab("active")}
                                                    className={`px-2.5 py-1 rounded-xl transition-all shrink-0 whitespace-nowrap ${
                                                        historySubTab === "active" ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
                                                    }`}
                                                >
                                                    Active ({activeOrders.length})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setHistorySubTab("completed")}
                                                    className={`px-2.5 py-1 rounded-xl transition-all shrink-0 whitespace-nowrap ${
                                                        historySubTab === "completed" ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
                                                    }`}
                                                >
                                                    Completed ({completedOrders.length})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setHistorySubTab("rejected")}
                                                    className={`px-2.5 py-1 rounded-xl transition-all shrink-0 whitespace-nowrap ${
                                                        historySubTab === "rejected" ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
                                                    }`}
                                                >
                                                    Rejected ({rejectedOrders.length})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setHistorySubTab("quotes")}
                                                    className={`px-2.5 py-1 rounded-xl transition-all shrink-0 whitespace-nowrap ${
                                                        historySubTab === "quotes" ? "bg-emerald-600 text-white shadow-xs" : "text-slate-600 dark:text-slate-400"
                                                    }`}
                                                >
                                                    Quotations ({supplierQuotations.length})
                                                </button>
                                            </div>
                                        </div>

                                        {isLoadingHistory ? (
                                            <div className="p-8 text-center text-xs text-slate-400">
                                                Loading transaction history...
                                            </div>
                                        ) : (
                                            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                                                {/* Quotations Subtab */}
                                                {historySubTab === "quotes" && (
                                                    supplierQuotations.length === 0 ? (
                                                        <p className="text-xs italic text-slate-400 p-4 text-center">No quotations recorded for this supplier.</p>
                                                    ) : (
                                                        supplierQuotations.map((q) => (
                                                            <div
                                                                key={`quote-${q.id}`}
                                                                className="p-3 rounded-2xl bg-[#e8ecf4] dark:bg-[#10121b] border border-slate-300/80 dark:border-white/10 flex items-center justify-between gap-3 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35)]"
                                                            >
                                                                <div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="font-bold text-xs text-slate-900 dark:text-white">
                                                                            {q.item_name || "Quoted Supplies"}
                                                                        </span>
                                                                        <span className="text-[10px] text-pink-600 font-mono">
                                                                            ({q.request_number || "Direct Submission"})
                                                                        </span>
                                                                    </div>
                                                                    <p className="text-[10px] text-slate-400 mt-0.5">
                                                                        Lead time: {q.lead_time_days || "3-5"} days • {q.availability || "In Stock"} • {new Date(q.created_at).toLocaleDateString()}
                                                                    </p>
                                                                </div>

                                                                <div className="flex items-center gap-3">
                                                                    <span className="font-mono text-xs font-bold text-pink-600 dark:text-pink-400">
                                                                        ₱{Number(q.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                    </span>
                                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                                                        (q.status || "").toLowerCase() === "accepted"
                                                                            ? "bg-emerald-500/15 text-emerald-600 border border-emerald-500/30"
                                                                            : (q.status || "").toLowerCase() === "rejected"
                                                                            ? "bg-rose-500/15 text-rose-600 border border-rose-500/30"
                                                                            : "bg-amber-500/15 text-amber-600 border border-amber-500/30"
                                                                    }`}>
                                                                        {q.status || "Pending"}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        ))
                                                    )
                                                )}

                                                {/* Purchase Orders Subtabs */}
                                                {historySubTab !== "quotes" && (() => {
                                                    const displayOrders = 
                                                        historySubTab === "active" ? activeOrders :
                                                        historySubTab === "completed" ? completedOrders :
                                                        historySubTab === "rejected" ? rejectedOrders :
                                                        supplierFullOrders;

                                                    if (displayOrders.length === 0) {
                                                        return (
                                                            <p className="text-xs italic text-slate-400 p-4 text-center">
                                                                No {historySubTab !== "all" ? historySubTab : ""} purchase order transactions found.
                                                            </p>
                                                        );
                                                    }

                                                    return displayOrders.map((po) => {
                                                        let poItems: any[] = [];
                                                        if (Array.isArray(po.items)) poItems = po.items;
                                                        else if (typeof po.items === "string") {
                                                            try {
                                                                const parsed = JSON.parse(po.items);
                                                                if (Array.isArray(parsed)) poItems = parsed;
                                                            } catch {}
                                                        }

                                                        const isReorder = (po.notes || "").toLowerCase().includes("reorder");

                                                        return (
                                                            <div
                                                                key={po.id}
                                                                className="p-3 rounded-2xl bg-[#e8ecf4] dark:bg-[#10121b] border border-slate-300/80 dark:border-white/10 space-y-2 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35)]"
                                                            >
                                                                <div className="flex items-center justify-between gap-3 flex-wrap">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="font-mono text-xs font-black text-slate-900 dark:text-white">
                                                                            {po.po_number}
                                                                        </span>
                                                                        <span className="text-[10px] text-slate-400">
                                                                            • {new Date(po.created_at).toLocaleDateString()}
                                                                        </span>
                                                                        {isReorder && (
                                                                            <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-blue-500/15 text-blue-600 border border-blue-500/30">
                                                                                Deficit Reorder
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    <div className="flex items-center gap-2.5">
                                                                        <span className="text-xs font-black text-slate-900 dark:text-slate-100 font-mono">
                                                                            ₱{Number(po.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                        </span>
                                                                        <div>{getStatusBadge(po.status)}</div>
                                                                        <div>{getPaidBadge(po.paid || false)}</div>
                                                                    </div>
                                                                </div>

                                                                {/* Ordered Items List */}
                                                                {poItems.length > 0 && (
                                                                    <div className="pt-1.5 border-t border-slate-300/60 dark:border-white/10 flex items-center gap-2 flex-wrap">
                                                                        <span className="text-[10px] text-slate-400 font-bold">Items:</span>
                                                                        {poItems.map((it: any, iIdx: number) => (
                                                                            <span
                                                                                key={iIdx}
                                                                                className="text-[10px] px-2 py-0.5 rounded-md bg-white/70 dark:bg-black/40 text-slate-700 dark:text-slate-300 font-semibold border border-slate-300/50 dark:border-white/5"
                                                                            >
                                                                                {Number(it.quantity || it.quantity_ordered || 1)}x {it.name || it.item_name || "Item"}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    });
                                                })()}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}
                    </div>

                    {/* Footer Actions */}
                    <div className="px-4 sm:px-6 py-3 sm:py-4 border-t border-slate-300/80 dark:border-white/10 bg-[#ebf0f7] dark:bg-[#131522] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between shrink-0 gap-2.5">
                        {allowEditDelete ? (
                            <AppButton
                                type="button"
                                variant="danger"
                                size="sm"
                                className="w-full sm:w-auto justify-center"
                                onClick={() => onDelete(supplier.id, supplier.name)}
                            >
                                Delete Supplier
                            </AppButton>
                        ) : (
                            <div />
                        )}

                        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end">
                            {onScheduleMeeting && (
                                <button
                                    type="button"
                                    onClick={() => onScheduleMeeting(supplier)}
                                    className="flex-1 sm:flex-initial justify-center px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all shadow-none flex items-center gap-1.5 cursor-pointer"
                                >
                                    <Video className="w-3.5 h-3.5" />
                                    <span>Schedule Meeting</span>
                                </button>
                            )}
                            <AppButton type="button" variant="neutral" size="sm" className="flex-1 sm:flex-initial justify-center" onClick={onClose}>
                                Close
                            </AppButton>
                            {allowEditDelete && (
                                <AppButton
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    className="flex-1 sm:flex-initial justify-center"
                                    onClick={() => {
                                        onEdit(supplier);
                                        onClose();
                                    }}
                                >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>Edit Supplier</span>
                                </AppButton>
                            )}
                        </div>
                    </div>
                </div>

                {/* In-Modal Document Preview Modal (Shadow-Free Neumorphism) */}
                {previewDoc && (
                    <div
                        className="fixed inset-0 bg-black/85 backdrop-blur-md z-[160] flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150"
                        onClick={() => setPreviewDoc(null)}
                    >
                        <div
                            className={`relative w-full max-w-4xl ${NEU_SURFACE_FLAT} rounded-3xl overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]`}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="p-4 sm:px-6 border-b border-slate-300/80 dark:border-white/10 flex items-center justify-between flex-wrap gap-3 bg-[#e4eaf4] dark:bg-[#11131e] shrink-0">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className={`w-10 h-10 rounded-2xl ${NEU_WELL_FLAT} text-pink-600 flex items-center justify-center font-bold text-xs shrink-0`}>
                                        <FileText className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                            {previewDoc.name}
                                        </h4>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            {previewDoc.type}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    {previewDoc.url && (
                                        <a
                                            href={previewDoc.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            download={previewDoc.name}
                                            className={`px-3.5 py-2 rounded-xl ${NEU_BTN_FLAT} text-slate-700 dark:text-slate-200 hover:text-pink-600 text-xs font-bold flex items-center gap-1.5`}
                                            title="Download File"
                                        >
                                            <Download className="w-3.5 h-3.5" />
                                            <span>Download</span>
                                        </a>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setPreviewDoc(null)}
                                        className={`p-2 rounded-xl ${NEU_BTN_FLAT} text-slate-500 hover:text-rose-600`}
                                        title="Close Preview"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-[#e1e7f2] dark:bg-[#10121c] flex items-center justify-center min-h-[380px]">
                                {previewDoc.url && previewDoc.name.toLowerCase().match(/\.(jpg|jpeg|png|webp|gif|svg)$/) ? (
                                    <img
                                        src={previewDoc.url}
                                        alt={previewDoc.name}
                                        className="max-h-[68vh] max-w-full object-contain rounded-2xl border border-slate-300/70 dark:border-white/10 shadow-none"
                                    />
                                ) : previewDoc.url && (previewDoc.name.toLowerCase().endsWith(".pdf") || previewDoc.url.toLowerCase().includes(".pdf")) ? (
                                    <iframe
                                        src={previewDoc.url}
                                        title={previewDoc.name}
                                        className="w-full h-[68vh] border border-slate-300/70 dark:border-white/10 rounded-2xl bg-white shadow-none"
                                    />
                                ) : previewDoc.extractedData || previewDoc.summary ? (
                                    <div className={`w-full max-w-2xl p-6 rounded-3xl ${NEU_SURFACE_FLAT} space-y-4`}>
                                        <div className="flex items-center gap-2 text-xs font-black text-pink-600 dark:text-pink-400">
                                            <Sparkles className="w-4 h-4" />
                                            <span>Document Metadata &amp; Summary Preview</span>
                                        </div>
                                        {previewDoc.summary && (
                                            <p className={`p-3.5 rounded-2xl ${NEU_WELL_FLAT} text-xs text-slate-700 dark:text-slate-200 leading-relaxed`}>
                                                {previewDoc.summary}
                                            </p>
                                        )}
                                        {previewDoc.extractedData?.terms_and_conditions && (
                                            <div className={`p-3.5 rounded-2xl ${NEU_WELL_FLAT} font-mono text-[11px] text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed`}>
                                                {previewDoc.extractedData.terms_and_conditions}
                                            </div>
                                        )}
                                        {previewDoc.url && (
                                            <div className="pt-2 flex justify-end">
                                                <a
                                                    href={previewDoc.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs shadow-none"
                                                >
                                                    <ExternalLink className="w-4 h-4" />
                                                    <span>Open Original File</span>
                                                </a>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="text-center p-8 space-y-4 max-w-md mx-auto">
                                        <div className={`w-16 h-16 rounded-2xl ${NEU_SURFACE_FLAT} text-pink-600 mx-auto flex items-center justify-center`}>
                                            <FileText className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <p className="font-bold text-slate-800 dark:text-slate-200 text-sm">{previewDoc.name}</p>
                                            <p className="text-xs text-slate-500 mt-1">
                                                {previewDoc.url
                                                    ? "Direct in-browser preview is available for images and PDF documents."
                                                    : "No direct file URL is attached to this document entry."}
                                            </p>
                                        </div>
                                        {previewDoc.url && (
                                            <a
                                                href={previewDoc.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs shadow-none transition-colors"
                                            >
                                                <ExternalLink className="w-4 h-4" />
                                                <span>Open File in Browser</span>
                                            </a>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </Portal>
    );
}
