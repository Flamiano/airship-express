// app/(supplyChain)/(pages)/suppliers/components/modals/VendorQuotationViewModal.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
    Tag,
    FileText,
    Clock,
    Truck,
    CreditCard,
    Check,
    Award,
    Download,
    Eye,
    X,
    Building2,
    MapPin,
    Phone,
    Mail,
    FileCheck2,
    Scale,
    UserCheck,
    Loader2,
    File,
    Sparkles,
    CheckCircle2,
    Package,
} from "lucide-react";
import Portal from "../../../../components/client/Portal";
import { supabase } from "../../../../lib/services/client/supabase";
import type { PotentialSupplierItem, SupplierQuotationItem } from "../tables/PotentialSuppliersTab";
import { parseQuotationNotes } from "../../utils/termsParser";

interface VendorQuotationViewModalProps {
    supplier: PotentialSupplierItem | null;
    initialQuote?: SupplierQuotationItem | null;
    onClose: () => void;
    onProceedToActivate?: (supplier: PotentialSupplierItem) => void;
    onAwardBid?: (supplier: PotentialSupplierItem, quote: any) => void;
}

interface QuotationDocument {
    id: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    documentType: string;
    storagePath?: string;
    publicUrl: string;
    extractedText?: string | null;
    extractedData?: any | null;
    summary?: string;
}

const NEU_SHELL =
    "bg-[#ebf0f7] dark:bg-[#141624] border border-white/90 dark:border-white/[0.08] shadow-[-10px_-10px_24px_rgba(255,255,255,0.9),_10px_10px_28px_rgba(15,23,42,0.28)] dark:shadow-[-6px_-6px_18px_rgba(255,255,255,0.03),_12px_12px_32px_rgba(0,0,0,0.8)]";
const NEU_CARD =
    "bg-[#ebf0f7] dark:bg-[#161826] border border-white/85 dark:border-white/[0.06] shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_4px_10px_rgba(163,177,198,0.38)] dark:shadow-[-3px_-3px_8px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.6)]";
const NEU_INSET =
    "bg-[#e4eaf4] dark:bg-[#111320] border border-white/60 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(163,177,198,0.42),_inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.03)]";
const NEU_BTN =
    "bg-[#ebf0f7] dark:bg-[#181b2b] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 border border-white/85 dark:border-white/[0.07] shadow-[-3px_-3px_7px_rgba(255,255,255,0.85),_3px_3px_7px_rgba(163,177,198,0.38)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_3px_3px_8px_rgba(0,0,0,0.6)] active:shadow-[inset_2px_2px_4px_rgba(163,177,198,0.45),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:active:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.65)] transition-all cursor-pointer";
const NEU_BTN_PINK =
    "bg-pink-600 hover:bg-pink-500 text-white border border-pink-400/40 shadow-[-3px_-3px_8px_rgba(255,255,255,0.75),_3px_3px_10px_rgba(219,39,119,0.4)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.04),_3px_3px_12px_rgba(219,39,119,0.45)] active:scale-[0.98] transition-all cursor-pointer";

export function VendorQuotationViewModal({
    supplier,
    initialQuote,
    onClose,
    onProceedToActivate,
    onAwardBid,
}: VendorQuotationViewModalProps) {
    const [quote, setQuote] = useState<any>(initialQuote || supplier?.submittedQuote || null);
    const [documents, setDocuments] = useState<QuotationDocument[]>([]);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [previewDoc, setPreviewDoc] = useState<QuotationDocument | null>(null);
    const [activeSection, setActiveSection] = useState<"overview" | "clauses" | "documents">("overview");

    useEffect(() => {
        if (!supplier) return;

        let isCancelled = false;

        async function fetchQuotationAndFiles() {
            if (!supplier) return;
            setIsLoading(true);

            try {
                // 1. Resolve real supplier ID from multiple candidate properties
                let resolvedSupplierId: number | null = null;
                if (supplier.dbSupplierId && !isNaN(Number(supplier.dbSupplierId))) {
                    resolvedSupplierId = Number(supplier.dbSupplierId);
                } else if (!isNaN(Number(supplier.id)) && Number(supplier.id) > 0) {
                    resolvedSupplierId = Number(supplier.id);
                } else if (supplier.submittedQuote?.supplier_id && !isNaN(Number(supplier.submittedQuote.supplier_id))) {
                    resolvedSupplierId = Number(supplier.submittedQuote.supplier_id);
                } else if (initialQuote?.supplier_id && !isNaN(Number(initialQuote.supplier_id))) {
                    resolvedSupplierId = Number(initialQuote.supplier_id);
                }

                // If no numeric ID yet, lookup by name in suppliers table (supporting fuzzy name match)
                if (!resolvedSupplierId && supplier.name) {
                    const rawName = supplier.name.trim();
                    const cleanName = rawName.split(" - ")[0].split(" (")[0].trim();
                    const firstWord = cleanName.split(" ")[0].trim();

                    try {
                        const { data: matchedSuppliers } = await supabase
                            .from("suppliers")
                            .select("id, name")
                            .or(`name.ilike.%${cleanName}%,name.ilike.%${firstWord}%,name.ilike.%${rawName}%`)
                            .limit(5);

                        if (matchedSuppliers && matchedSuppliers.length > 0) {
                            resolvedSupplierId = matchedSuppliers[0].id;
                        }
                    } catch (sErr) {
                        console.warn("Error matching supplier by name:", sErr);
                    }
                }

                // 2. Fetch quotation if not already provided or if needing refresh
                let quotationData = initialQuote || supplier.submittedQuote || null;
                if (!quotationData && (resolvedSupplierId || supplier.name)) {
                    try {
                        let quoteQuery = supabase.from("supplier_quotations").select("*");
                        const rawName = supplier.name?.trim() || "";
                        const cleanName = rawName.split(" - ")[0].split(" (")[0].trim();

                        if (resolvedSupplierId) {
                            quoteQuery = quoteQuery.or(`supplier_id.eq.${resolvedSupplierId},supplier_name.ilike.%${cleanName}%`);
                        } else if (cleanName) {
                            quoteQuery = quoteQuery.ilike("supplier_name", `%${cleanName}%`);
                        }

                        const { data: quoteRows } = await quoteQuery
                            .order("created_at", { ascending: false })
                            .limit(1);

                        if (quoteRows && quoteRows.length > 0) {
                            const foundQuote = quoteRows[0];
                            quotationData = foundQuote;
                            if (!resolvedSupplierId && foundQuote?.supplier_id) {
                                resolvedSupplierId = Number(foundQuote.supplier_id);
                            }
                        }
                    } catch (qErr) {
                        console.warn("Error fetching supplier quotation:", qErr);
                    }
                }

                if (isCancelled) return;
                setQuote(quotationData);

                // 3. Fetch documents from supplier_documents via API (bypasses RLS)
                let docsList: QuotationDocument[] = [];
                const targetSupId = resolvedSupplierId || quotationData?.supplier_id;

                try {
                    const params = new URLSearchParams();
                    if (targetSupId) params.append("supplier_id", String(targetSupId));
                    if (supplier.name) params.append("supplier_name", supplier.name);
                    if (quotationData?.id) params.append("quotation_id", String(quotationData.id));

                    const res = await fetch(`/api/suppliers/documents?${params.toString()}`);
                    const json = await res.json();

                    if (json.success && Array.isArray(json.documents)) {
                        docsList = json.documents;
                    }
                } catch (apiErr) {
                    console.error("API error fetching supplier documents:", apiErr);
                }

                // Fallback: If API returned empty, attempt direct client query
                if (docsList.length === 0 && targetSupId) {
                    try {
                        const { data: dbDocs } = await supabase
                            .from("supplier_documents")
                            .select("*")
                            .eq("supplier_id", Number(targetSupId))
                            .order("created_at", { ascending: false });

                        if (dbDocs && dbDocs.length > 0) {
                            for (const dbDoc of dbDocs) {
                                let publicUrl = dbDoc.file_url || "";
                                if (!publicUrl && dbDoc.storage_path) {
                                    const { data: urlData } = supabase.storage
                                        .from("supplier_documents")
                                        .getPublicUrl(dbDoc.storage_path);
                                    publicUrl = urlData?.publicUrl || "";
                                }

                                const fileName = dbDoc.file_name || "Quotation Attachment";
                                const isPdf = fileName.toLowerCase().endsWith(".pdf");
                                const isImg = /\.(png|jpe?g|webp|gif|svg)$/i.test(fileName);

                                docsList.push({
                                    id: String(dbDoc.id || `doc_${Math.random()}`),
                                    fileName,
                                    fileType: isPdf ? "application/pdf" : isImg ? "image/png" : "application/octet-stream",
                                    fileSize: 102400,
                                    documentType: dbDoc.document_type || "Vendor Quotation Evidence",
                                    storagePath: dbDoc.storage_path,
                                    publicUrl,
                                    extractedText: dbDoc.extracted_text || null,
                                    extractedData: dbDoc.extracted_data || null,
                                    summary: dbDoc.extracted_data?.document_summary || undefined,
                                });
                            }
                        }
                    } catch (docErr) {
                        console.error("Fallback error fetching supplier documents:", docErr);
                    }
                }

                if (isCancelled) return;
                setDocuments(docsList);
            } catch (err) {
                console.error("Error loading quotation and files:", err);
            } finally {
                if (!isCancelled) setIsLoading(false);
            }
        }

        fetchQuotationAndFiles();

        return () => {
            isCancelled = true;
        };
    }, [supplier, initialQuote]);

    const handleClose = useCallback(() => {
        setActiveSection("overview");
        setPreviewDoc(null);
        onClose();
    }, [onClose]);

    useEffect(() => {
        if (!supplier) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                if (previewDoc) {
                    setPreviewDoc(null);
                } else {
                    handleClose();
                }
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [supplier, previewDoc, handleClose]);

    if (!supplier) return null;

    const servicesList: string[] = Array.isArray(quote?.services_offered)
        ? quote.services_offered
        : typeof quote?.services_offered === "string" && quote.services_offered
        ? quote.services_offered.split(",").map((s: string) => s.trim())
        : supplier.services_offered || [];

    const parsedTerms = parseQuotationNotes(quote?.notes, quote);
    const rawClauses = parsedTerms.clauses || quote?.supplier_terms || "";
    const hasClauses = Boolean(rawClauses || parsedTerms.cleanNotes);

    const isQuoteAwarded = quote?.status === "accepted" || supplier?.submittedQuote?.status === "accepted";

    const subtotalValue = Number(
        quote?.subtotal || (quote?.unit_price && quote?.quantity ? Number(quote.unit_price) * Number(quote.quantity) : 0)
    );
    const totalValue = Number(quote?.total_amount || subtotalValue);
    const extraOffers = Array.isArray(quote?.other_products_offer) ? quote.other_products_offer : [];

    return (
        <Portal>
            <div
                className="fixed inset-0 bg-slate-950/80 dark:bg-black/90 backdrop-blur-md z-[140] flex items-center justify-center p-3 sm:p-5 overflow-hidden animate-in fade-in duration-200"
                onClick={handleClose}
                data-lenis-prevent
            >
                <div
                    className={`relative w-full max-w-5xl ${NEU_SHELL} rounded-3xl overflow-hidden my-auto flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200`}
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="px-5 py-4 sm:px-6 border-b border-slate-300/70 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-pink-600 text-white flex items-center justify-center shrink-0 shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.45)]">
                                <FileText className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-white tracking-tight">
                                        Vendor Quotation &amp; Proposal Details
                                    </h3>
                                    {quote?.request_number && (
                                        <span
                                            className={`${NEU_INSET} px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold text-pink-600 dark:text-pink-400`}
                                        >
                                            {quote.request_number}
                                        </span>
                                    )}
                                    <span
                                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1 ${
                                            isQuoteAwarded
                                                ? "bg-pink-600 text-white"
                                                : `${NEU_INSET} text-slate-600 dark:text-slate-300`
                                        }`}
                                    >
                                        {isQuoteAwarded && <CheckCircle2 className="w-3 h-3" />}
                                        <span>{isQuoteAwarded ? "Bid Awarded" : quote?.status || "Quotation Submitted"}</span>
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                    Submitted pricing, commercial commitments, clauses, and supporting evidence.
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleClose}
                            className={`${NEU_BTN} w-9 h-9 rounded-full flex items-center justify-center shrink-0`}
                            aria-label="Close modal"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Scrollable Content */}
                    <div
                        className="p-5 sm:p-6 overflow-y-auto overscroll-contain space-y-5 flex-1 text-xs"
                        data-lenis-prevent
                    >
                        {isLoading ? (
                            <div className="py-16 text-center space-y-3">
                                <Loader2 className="w-8 h-8 text-pink-600 animate-spin mx-auto" />
                                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                    Loading vendor quotation proposal &amp; files...
                                </p>
                            </div>
                        ) : (
                            <>
                                {/* 1. Vendor & Total Value Hero Bento */}
                                <div className={`${NEU_CARD} p-4 sm:p-5 rounded-2xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center`}>
                                    <div className="lg:col-span-8 space-y-2.5 min-w-0">
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <Building2 className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0" />
                                            <h4 className="font-black text-base text-slate-900 dark:text-white tracking-tight">
                                                {quote?.supplier_name || supplier.name}
                                            </h4>
                                            <span
                                                className={`${NEU_INSET} px-2.5 py-0.5 rounded-full text-[10px] font-bold text-pink-600 dark:text-pink-400`}
                                            >
                                                {quote?.category || supplier.category || "General Supplies"}
                                            </span>
                                        </div>

                                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                            <span className="truncate">{quote?.location || supplier.location || "Metro Manila, Philippines"}</span>
                                        </p>

                                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                                            <span
                                                className={`${NEU_INSET} px-2.5 py-1 rounded-xl text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5`}
                                            >
                                                <span className="text-slate-400 font-normal">Contact:</span>
                                                <span>{quote?.contact_person || supplier.contact_person || "Store Representative"}</span>
                                            </span>
                                            {(quote?.contact_phone || supplier.phone) && (
                                                <span
                                                    className={`${NEU_INSET} px-2.5 py-1 rounded-xl text-[11px] font-mono text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5`}
                                                >
                                                    <Phone className="w-3 h-3 text-pink-600 dark:text-pink-400 shrink-0" />
                                                    <span>{quote?.contact_phone || supplier.phone}</span>
                                                </span>
                                            )}
                                            {(quote?.contact_email || supplier.email) && (
                                                <span
                                                    className={`${NEU_INSET} px-2.5 py-1 rounded-xl text-[11px] text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5`}
                                                >
                                                    <Mail className="w-3 h-3 text-pink-600 dark:text-pink-400 shrink-0" />
                                                    <span>{quote?.contact_email || supplier.email}</span>
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="lg:col-span-4">
                                        <div className={`${NEU_INSET} p-4 rounded-2xl text-left lg:text-right space-y-1`}>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                                Total Quoted Value
                                            </span>
                                            <p className="font-mono font-black text-xl sm:text-2xl text-pink-600 dark:text-pink-400 tabular-nums">
                                                ₱{totalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                            </p>
                                            <div className="flex items-center lg:justify-end gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                                                <span className="inline-flex items-center gap-1">
                                                    <Clock className="w-3 h-3 text-pink-600 dark:text-pink-400" />
                                                    {quote?.lead_time_days ? `${quote.lead_time_days}d lead` : "2-3d lead"}
                                                </span>
                                                <span>•</span>
                                                <span className="inline-flex items-center gap-1">
                                                    <Package className="w-3 h-3 text-pink-600 dark:text-pink-400" />
                                                    {quote?.availability || "In Stock"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* 2. Neumorphic Section Switcher */}
                                <div className="flex items-center justify-between gap-3 flex-wrap">
                                    <div className={`${NEU_INSET} p-1 rounded-2xl inline-flex flex-wrap items-center gap-1`}>
                                        <button
                                            type="button"
                                            onClick={() => setActiveSection("overview")}
                                            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                                                activeSection === "overview"
                                                    ? "bg-pink-600 text-white shadow-[2px_2px_6px_rgba(219,39,119,0.35)]"
                                                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                            }`}
                                        >
                                            <Tag className="w-3.5 h-3.5" />
                                            <span>Pricing &amp; Terms</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setActiveSection("clauses")}
                                            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                                                activeSection === "clauses"
                                                    ? "bg-pink-600 text-white shadow-[2px_2px_6px_rgba(219,39,119,0.35)]"
                                                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                            }`}
                                        >
                                            <Scale className="w-3.5 h-3.5" />
                                            <span>Terms &amp; Clauses</span>
                                            {hasClauses && (
                                                <span
                                                    className={`w-1.5 h-1.5 rounded-full ${
                                                        activeSection === "clauses" ? "bg-white" : "bg-pink-500"
                                                    }`}
                                                />
                                            )}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setActiveSection("documents")}
                                            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                                                activeSection === "documents"
                                                    ? "bg-pink-600 text-white shadow-[2px_2px_6px_rgba(219,39,119,0.35)]"
                                                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                            }`}
                                        >
                                            <FileCheck2 className="w-3.5 h-3.5" />
                                            <span>Documents ({documents.length})</span>
                                        </button>
                                    </div>

                                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                        {1 + extraOffers.length} Line Item{extraOffers.length > 0 ? "s" : ""} • {servicesList.length} Service Inclusion{servicesList.length === 1 ? "" : "s"}
                                    </span>
                                </div>

                                {/* Tab 1: Pricing & Commercial Commitments */}
                                {activeSection === "overview" && (
                                    <div className="space-y-5">
                                        {/* Itemized Pricing Table */}
                                        <div className={`${NEU_INSET} rounded-2xl overflow-hidden`}>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-left text-xs border-collapse">
                                                    <thead className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-black tracking-wider border-b border-slate-300/70 dark:border-white/[0.08]">
                                                        <tr>
                                                            <th className="py-3 px-4 min-w-[200px]">Item &amp; Description</th>
                                                            <th className="py-3 px-4 text-center min-w-[110px]">Quantity</th>
                                                            <th className="py-3 px-4 text-right min-w-[120px]">Unit Price</th>
                                                            <th className="py-3 px-4 text-right min-w-[100px]">Discount</th>
                                                            <th className="py-3 px-4 text-right min-w-[100px]">Tax</th>
                                                            <th className="py-3 px-4 text-right min-w-[130px]">Line Total</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-300/50 dark:divide-white/[0.05]">
                                                        <tr className="hover:bg-white/40 dark:hover:bg-white/[0.02] transition-colors">
                                                            <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white">
                                                                <div>{quote?.item_name || quote?.products || supplier.products || "Requested Items"}</div>
                                                                {quote?.products && quote?.products !== quote?.item_name && (
                                                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal mt-0.5">
                                                                        {quote.products}
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="py-3.5 px-4 text-center font-semibold text-slate-800 dark:text-slate-200">
                                                                {quote?.quantity ? `${quote.quantity.toLocaleString()} ${quote.unit || "units"}` : "Standard"}
                                                                <span className="block text-[10px] text-pink-600 dark:text-pink-400 font-bold capitalize">
                                                                    {quote?.availability || "In Stock"}
                                                                </span>
                                                            </td>
                                                            <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                                                {quote?.unit_price
                                                                    ? `₱${Number(quote.unit_price).toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                                                                    : "—"}
                                                            </td>
                                                            <td className="py-3.5 px-4 text-right font-mono text-pink-600 dark:text-pink-400 tabular-nums">
                                                                {Number(quote?.discount || 0) > 0
                                                                    ? `-₱${Number(quote.discount).toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                                                                    : "—"}
                                                            </td>
                                                            <td className="py-3.5 px-4 text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                                                                {Number(quote?.tax_amount || 0) > 0
                                                                    ? `₱${Number(quote.tax_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                                                                    : quote?.tax_type || "Exempt"}
                                                            </td>
                                                            <td className="py-3.5 px-4 text-right font-mono font-black text-pink-600 dark:text-pink-400 tabular-nums">
                                                                ₱{subtotalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                            </td>
                                                        </tr>

                                                        {extraOffers.map((item: any, iIdx: number) => {
                                                            const price = Number(item.unit_price || 0);
                                                            const disc = Number(item.discount || 0);
                                                            const ship = Number(item.shipping_fee || 0);
                                                            const taxRate =
                                                                item.tax_rate != null
                                                                    ? Number(item.tax_rate)
                                                                    : item.tax_classification === "vatable" || item.tax_classification === "VAT (12%)"
                                                                    ? 12
                                                                    : 0;
                                                            const tax =
                                                                item.tax_amount != null
                                                                    ? Number(item.tax_amount)
                                                                    : Math.max(0, price - disc) * (taxRate / 100);
                                                            const tot = Number(
                                                                item.total_amount != null
                                                                    ? item.total_amount
                                                                    : Math.max(0, price - disc) + ship + tax
                                                            );

                                                            return (
                                                                <tr
                                                                    key={item.id || iIdx}
                                                                    className="hover:bg-white/40 dark:hover:bg-white/[0.02] transition-colors"
                                                                >
                                                                    <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-white">
                                                                        <div>{item.item_name || `Additional Item #${iIdx + 1}`}</div>
                                                                        {item.notes && (
                                                                            <div className="text-[10px] text-slate-400 font-normal italic">
                                                                                {item.notes}
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td className="py-3.5 px-4 text-center font-medium text-slate-800 dark:text-slate-200 capitalize">
                                                                        {item.unit || "unit"}
                                                                    </td>
                                                                    <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                                                        ₱{price.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                                                                    </td>
                                                                    <td className="py-3.5 px-4 text-right font-mono text-pink-600 dark:text-pink-400 tabular-nums">
                                                                        {disc > 0
                                                                            ? `-₱${disc.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
                                                                            : "—"}
                                                                    </td>
                                                                    <td className="py-3.5 px-4 text-right font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                                                                        {tax > 0
                                                                            ? `₱${tax.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
                                                                            : "Exempt"}
                                                                    </td>
                                                                    <td className="py-3.5 px-4 text-right font-mono font-black text-pink-600 dark:text-pink-400 tabular-nums">
                                                                        ₱{tot.toLocaleString("en-PH", { minimumFractionDigits: 2 })}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>

                                        {/* Balanced 2-Column Split: Commercial Commitments & Financial Ledger */}
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                                            {/* Left: Commercial & Fulfillment Commitments */}
                                            <div className={`${NEU_CARD} lg:col-span-7 p-4 sm:p-5 rounded-2xl space-y-4 flex flex-col justify-between`}>
                                                <div className="space-y-3.5">
                                                    <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                                        <CreditCard className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                                        <span>Commercial &amp; Fulfillment Commitments</span>
                                                    </h4>

                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                        <div className={`${NEU_INSET} p-3 rounded-xl space-y-1`}>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                                Payment Terms
                                                            </span>
                                                            <p className="font-semibold text-slate-900 dark:text-white text-xs">
                                                                {parsedTerms.paymentTerms || quote?.payment_terms || "Standard terms"}
                                                            </p>
                                                        </div>

                                                        <div className={`${NEU_INSET} p-3 rounded-xl space-y-1`}>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                                Delivery Terms
                                                            </span>
                                                            <p className="font-semibold text-slate-900 dark:text-white text-xs">
                                                                {parsedTerms.deliveryTerms || quote?.delivery_terms || "FOB Destination"}
                                                            </p>
                                                        </div>

                                                        <div className={`${NEU_INSET} p-3 rounded-xl space-y-1`}>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                                Warranty / Guarantee
                                                            </span>
                                                            <p className="font-semibold text-slate-900 dark:text-white text-xs">
                                                                {parsedTerms.warrantyTerms || quote?.warranty_terms || "Standard replacement"}
                                                            </p>
                                                        </div>

                                                        <div className={`${NEU_INSET} p-3 rounded-xl space-y-1`}>
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                                Lead Time &amp; Validity
                                                            </span>
                                                            <p className="font-semibold text-slate-900 dark:text-white text-xs">
                                                                {quote?.lead_time_days ? `${quote.lead_time_days} days` : "2-3 days"} •{" "}
                                                                {parsedTerms.priceValidity || quote?.price_validity || "30 days"}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className={`${NEU_INSET} p-3 rounded-xl flex items-start gap-2 text-xs`}>
                                                        <Truck className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400 shrink-0 mt-0.5" />
                                                        <div className="min-w-0">
                                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                                Buyer Delivery Destination
                                                            </span>
                                                            <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                                                                {quote?.delivery_location ||
                                                                    "352 Escolta St, Binondo, Manila, 1006 Metro Manila (Airship Express)"}
                                                            </p>
                                                        </div>
                                                    </div>
                                                </div>

                                                {servicesList.length > 0 && (
                                                    <div className="pt-3 border-t border-slate-300/60 dark:border-white/[0.08] space-y-2">
                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                            <Award className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                            Value-Add Inclusions
                                                        </span>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {servicesList.map((svc, idx) => (
                                                                <span
                                                                    key={`view-svc-${idx}`}
                                                                    className={`${NEU_INSET} px-2.5 py-1 rounded-full text-[11px] font-semibold text-pink-600 dark:text-pink-400 inline-flex items-center gap-1.5`}
                                                                >
                                                                    <Check className="w-3 h-3" />
                                                                    <span>{svc}</span>
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Right: Financial Summary Ledger */}
                                            <div className={`${NEU_CARD} lg:col-span-5 p-4 sm:p-5 rounded-2xl flex flex-col justify-between gap-4`}>
                                                <div className="space-y-3">
                                                    <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                                        <Tag className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                                        <span>Financial Summary</span>
                                                    </h4>

                                                    <div className="space-y-2.5 text-xs">
                                                        <div className="flex justify-between text-slate-600 dark:text-slate-400">
                                                            <span>Subtotal Base Cost</span>
                                                            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                                                ₱{subtotalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                            </span>
                                                        </div>

                                                        {Number(quote?.discount || 0) > 0 && (
                                                            <div className="flex justify-between text-pink-600 dark:text-pink-400">
                                                                <span>Trade Discount</span>
                                                                <span className="font-mono font-bold tabular-nums">
                                                                    -₱{Number(quote.discount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                </span>
                                                            </div>
                                                        )}

                                                        <div className="flex justify-between text-slate-600 dark:text-slate-400">
                                                            <span>Shipping / Freight</span>
                                                            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                                                {Number(quote?.shipping_fee || 0) > 0
                                                                    ? `₱${Number(quote.shipping_fee).toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                                                                    : "Included"}
                                                            </span>
                                                        </div>

                                                        <div className="flex justify-between text-slate-600 dark:text-slate-400">
                                                            <span>Estimated Tax ({quote?.tax_type || `${quote?.tax_rate || 0}%`})</span>
                                                            <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                                                                ₱{Number(quote?.tax_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className={`${NEU_INSET} p-3.5 rounded-xl flex justify-between items-baseline`}>
                                                    <span className="uppercase text-[10px] font-black tracking-wider text-slate-600 dark:text-slate-300">
                                                        Total Quoted Value
                                                    </span>
                                                    <span className="text-base sm:text-lg text-pink-600 dark:text-pink-400 font-mono font-black tabular-nums">
                                                        ₱{totalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Tab 2: Governing Terms & Special Clauses */}
                                {activeSection === "clauses" && (
                                    <div className={`${NEU_CARD} p-4 sm:p-5 rounded-2xl space-y-4`}>
                                        <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                            <Scale className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                            <span>Governing Terms &amp; Special Clauses</span>
                                        </h4>

                                        {!hasClauses ? (
                                            <div className={`${NEU_INSET} p-8 rounded-2xl text-center text-slate-400 space-y-1.5`}>
                                                <Scale className="w-6 h-6 mx-auto opacity-50" />
                                                <p className="text-xs font-medium">
                                                    No custom clauses or additional remarks were submitted with this proposal.
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="space-y-4">
                                                {rawClauses && (
                                                    <div className="space-y-1.5">
                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                            Vendor Submitted Articles &amp; Clauses
                                                        </span>
                                                        <div className={`${NEU_INSET} p-4 rounded-xl max-h-[42vh] overflow-y-auto`}>
                                                            <p className="text-xs text-slate-800 dark:text-slate-200 font-mono whitespace-pre-line leading-relaxed">
                                                                {rawClauses}
                                                            </p>
                                                        </div>
                                                    </div>
                                                )}

                                                {parsedTerms.cleanNotes && (
                                                    <div className="space-y-1.5">
                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                                            Additional Vendor Remarks
                                                        </span>
                                                        <div className={`${NEU_INSET} p-4 rounded-xl`}>
                                                            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium leading-relaxed">
                                                                {parsedTerms.cleanNotes}
                                                            </p>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Tab 3: Attached Documents & Evidence */}
                                {activeSection === "documents" && (
                                    <div className={`${NEU_CARD} p-4 sm:p-5 rounded-2xl space-y-4`}>
                                        <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                            <FileCheck2 className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                            <span>Attached Documents &amp; Evidence ({documents.length})</span>
                                        </h4>

                                        {documents.length === 0 ? (
                                            <div className={`${NEU_INSET} p-8 rounded-2xl text-center text-slate-400 space-y-1.5`}>
                                                <File className="w-6 h-6 mx-auto opacity-50" />
                                                <p className="text-xs font-medium">No supporting files attached with this quotation.</p>
                                            </div>
                                        ) : (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {documents.map((doc) => (
                                                    <div
                                                        key={doc.id}
                                                        className={`${NEU_CARD} p-3.5 rounded-2xl flex items-center justify-between gap-3 hover:border-pink-400/50 transition-colors`}
                                                    >
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <div
                                                                className={`${NEU_INSET} w-9 h-9 rounded-xl text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0`}
                                                            >
                                                                <FileText className="w-4 h-4" />
                                                            </div>
                                                            <div className="min-w-0">
                                                                <p
                                                                    className="font-semibold text-xs text-slate-900 dark:text-white truncate"
                                                                    title={doc.fileName}
                                                                >
                                                                    {doc.fileName}
                                                                </p>
                                                                <p className="text-[10px] text-slate-400 truncate">
                                                                    {doc.documentType}
                                                                </p>
                                                            </div>
                                                        </div>

                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => setPreviewDoc(doc)}
                                                                className={`${NEU_BTN} px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5`}
                                                                title="Preview File"
                                                            >
                                                                <Eye className="w-3.5 h-3.5" />
                                                                <span>Preview</span>
                                                            </button>

                                                            {doc.publicUrl && (
                                                                <a
                                                                    href={doc.publicUrl}
                                                                    download={doc.fileName}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className={`${NEU_BTN} p-1.5 rounded-xl text-xs flex items-center justify-center`}
                                                                    title="Download File"
                                                                >
                                                                    <Download className="w-3.5 h-3.5" />
                                                                </a>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {/* Footer Actions */}
                    <div className="px-5 py-4 sm:px-6 border-t border-slate-300/70 dark:border-white/[0.08] flex items-center justify-between flex-wrap gap-3 shrink-0">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                            {documents.length} file{documents.length === 1 ? "" : "s"} attached • View Only
                        </span>

                        <div className="flex items-center gap-2.5">
                            <button
                                type="button"
                                onClick={handleClose}
                                className={`${NEU_BTN} px-4 py-2 rounded-xl text-xs font-bold`}
                            >
                                Close
                            </button>

                            {!isQuoteAwarded && onAwardBid && quote ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onAwardBid(supplier, quote);
                                        handleClose();
                                    }}
                                    className={`${NEU_BTN_PINK} px-5 py-2 rounded-xl font-black text-xs flex items-center gap-2`}
                                >
                                    <Sparkles className="w-4 h-4" />
                                    <span>Award Bid to this Supplier</span>
                                </button>
                            ) : onProceedToActivate ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onProceedToActivate(supplier);
                                        handleClose();
                                    }}
                                    className={`${NEU_BTN_PINK} px-5 py-2 rounded-xl font-black text-xs flex items-center gap-2`}
                                >
                                    <UserCheck className="w-4 h-4" />
                                    <span>Register &amp; Activate Supplier &rarr;</span>
                                </button>
                            ) : null}
                        </div>
                    </div>
                </div>

                {/* Document Preview / Lightbox Modal */}
                {previewDoc && (
                    <div
                        className="fixed inset-0 bg-black/85 backdrop-blur-md z-[160] flex items-center justify-center p-3 sm:p-6 overflow-hidden animate-in fade-in duration-150"
                        onClick={() => setPreviewDoc(null)}
                        data-lenis-prevent
                    >
                        <div
                            className={`relative w-full max-w-4xl ${NEU_SHELL} rounded-2xl overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]`}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="p-4 sm:px-6 border-b border-slate-300/70 dark:border-white/[0.08] flex items-center justify-between flex-wrap gap-3 shrink-0">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div
                                        className={`${NEU_INSET} w-10 h-10 rounded-xl text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0`}
                                    >
                                        <FileText className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                            {previewDoc.fileName}
                                        </h4>
                                        <span className="text-[11px] font-semibold text-pink-600 dark:text-pink-400">
                                            {previewDoc.documentType}
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2">
                                    {previewDoc.publicUrl && (
                                        <a
                                            href={previewDoc.publicUrl}
                                            download={previewDoc.fileName}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={`${NEU_BTN} px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5`}
                                            title="Download File"
                                        >
                                            <Download className="w-3.5 h-3.5" />
                                            <span className="hidden sm:inline">Download</span>
                                        </a>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setPreviewDoc(null)}
                                        className={`${NEU_BTN} p-1.5 rounded-xl`}
                                        title="Close Preview"
                                    >
                                        <X className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>

                            <div className="p-4 sm:p-6 overflow-y-auto flex-1 flex items-center justify-center min-h-[350px]">
                                {previewDoc.fileType.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/i.test(previewDoc.fileName) ? (
                                    <div className="flex flex-col items-center justify-center w-full">
                                        <img
                                            src={previewDoc.publicUrl}
                                            alt={previewDoc.fileName}
                                            className="max-h-[68vh] max-w-full object-contain rounded-xl border border-slate-300/70 dark:border-white/10"
                                        />
                                    </div>
                                ) : previewDoc.fileType === "application/pdf" || previewDoc.fileName.toLowerCase().endsWith(".pdf") ? (
                                    <iframe
                                        src={previewDoc.publicUrl}
                                        title={previewDoc.fileName}
                                        className="w-full h-[68vh] border border-slate-300/70 dark:border-white/10 rounded-xl bg-white"
                                    />
                                ) : (
                                    <div className="text-center p-8 space-y-4 max-w-md mx-auto">
                                        <FileText className="w-12 h-12 text-pink-600 mx-auto" />
                                        <div>
                                            <p className="font-bold text-slate-800 dark:text-slate-200 text-sm">{previewDoc.fileName}</p>
                                            <p className="text-xs text-slate-400 mt-1">
                                                Direct in-browser preview is available for images and PDF documents.
                                            </p>
                                        </div>
                                        {previewDoc.publicUrl && (
                                            <a
                                                href={previewDoc.publicUrl}
                                                download={previewDoc.fileName}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={`${NEU_BTN_PINK} inline-flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs`}
                                            >
                                                <Download className="w-4 h-4" />
                                                <span>Download &amp; Open Locally</span>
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
