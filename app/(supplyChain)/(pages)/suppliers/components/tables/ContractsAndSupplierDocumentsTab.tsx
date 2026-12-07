"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import { 
    FileText, 
    Search, 
    Filter, 
    PlusCircle, 
    RefreshCw, 
    Building2, 
    Download, 
    Eye, 
    Trash2, 
    Calendar, 
    Tag, 
    CheckCircle2, 
    ShieldCheck, 
    FileSignature, 
    Layers, 
    ChevronDown, 
    ChevronUp,
    X,
    ExternalLink,
    Paperclip,
    Sparkles,
    FolderKanban,
    Scale,
    FileSpreadsheet,
    LayoutGrid,
    Table2,
    Clock,
    HardDrive
} from "lucide-react";
import Cards from "../../../../components/global/Cards";
import { Pagination } from "../../../../components/global/pagination";
import { useConfirm } from "../../../../components/ui/ConfirmModal";
import { Supplier } from "../../types";
import { supabase } from "../../../../lib/services/client/supabase";
import { SupplierDocumentPreviewModal } from "../modals/SupplierDocumentPreviewModal";
import { UploadSupplierDocumentModal } from "../modals/UploadSupplierDocumentModal";
import { 
    exportContractPdf, 
    exportContractWord 
} from "../../utils/contractExport";

export interface SupplierDocumentItem {
    id: string;
    supplierId: number;
    supplierName: string;
    supplierCategory?: string;
    supplierContact?: string;
    supplierEmail?: string;
    supplierPhone?: string;
    fileName: string;
    fileType?: string;
    fileSize?: number;
    documentType: string;
    storagePath?: string;
    fileUrl?: string;
    publicUrl?: string;
    extractedText?: string | null;
    extractedData?: any;
    summary?: string;
    createdAt?: string;
    uploadedBy?: string | null;
    isContract?: boolean;
    contractNumber?: string;
    contractTitle?: string;
    contractTerms?: any;
    signatories?: any;
    effectiveDate?: string;
    expirationDate?: string;
    status?: string;
}

const NEU_SURFACE =
    "bg-[#edf1f8] dark:bg-[#171926] border border-white/75 dark:border-white/[0.05] shadow-[8px_8px_18px_rgba(163,177,198,0.42),-8px_-8px_18px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_16px_rgba(0,0,0,0.62),-4px_-4px_12px_rgba(255,255,255,0.03)]";

const NEU_CARD =
    "bg-[#edf1f8] dark:bg-[#1a1d2d] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(163,177,198,0.44),-6px_-6px_14px_rgba(255,255,255,0.95)] dark:shadow-[5px_5px_14px_rgba(0,0,0,0.62),-4px_-4px_10px_rgba(255,255,255,0.035)] hover:shadow-[8px_8px_18px_rgba(163,177,198,0.5),-8px_-8px_18px_rgba(255,255,255,0.98)] dark:hover:shadow-[7px_7px_18px_rgba(0,0,0,0.72),-5px_-5px_12px_rgba(255,255,255,0.045)] transition-all duration-200";

const NEU_INSET =
    "bg-[#e6ecf5] dark:bg-[#121420] border border-white/55 dark:border-white/[0.04] shadow-[inset_3px_3px_7px_rgba(163,177,198,0.45),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[inset_3px_3px_8px_rgba(0,0,0,0.7),inset_-2px_-2px_6px_rgba(255,255,255,0.025)]";

const NEU_BTN =
    "bg-[#edf1f8] dark:bg-[#1c1f30] border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_8px_rgba(163,177,198,0.42),-4px_-4px_8px_rgba(255,255,255,0.92)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.6),-2px_-2px_6px_rgba(255,255,255,0.035)] hover:shadow-[2px_2px_5px_rgba(163,177,198,0.4),-2px_-2px_5px_rgba(255,255,255,0.9)] active:shadow-[inset_3px_3px_6px_rgba(163,177,198,0.48),inset_-3px_-3px_6px_rgba(255,255,255,0.9)] dark:active:shadow-[inset_3px_3px_6px_rgba(0,0,0,0.72)] transition-all cursor-pointer";

const NEU_PRIMARY_BTN =
    "bg-gradient-to-br from-pink-500 to-pink-600 hover:from-pink-500 hover:to-pink-500 text-white border border-pink-400/50 shadow-[4px_4px_10px_rgba(219,39,119,0.38),-3px_-3px_8px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.65),-2px_-2px_6px_rgba(244,114,182,0.18)] active:scale-[0.98] transition-all cursor-pointer";

const QUICK_TYPE_CHIPS: Array<{ value: string; label: string }> = [
    { value: "all", label: "All Types" },
    { value: "Master Procurement Agreement", label: "Master SOW" },
    { value: "contract", label: "Contracts & SLAs" },
    { value: "quotation", label: "Quotations" },
    { value: "permit", label: "Permits" },
    { value: "2303", label: "BIR 2303 / Tax" },
    { value: "nda", label: "NDAs" },
];

function formatFileSize(bytes?: number): string | null {
    if (!bytes || bytes <= 0) return null;
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileBadgeMeta(doc: SupplierDocumentItem): {
    extLabel: string;
    accentText: string;
    pillBg: string;
    iconClass: string;
} {
    const docType = (doc.documentType || "").toLowerCase();
    const fileName = (doc.fileName || "").toLowerCase();
    const mime = (doc.fileType || "").toLowerCase();

    let rawExt = "FILE";
    if (fileName.includes(".")) {
        const parsed = fileName.split(".").pop()?.toUpperCase() || "";
        if (parsed.length > 0 && parsed.length <= 5) rawExt = parsed;
    } else if (mime.includes("pdf")) {
        rawExt = "PDF";
    } else if (mime.includes("image") || mime.includes("png") || mime.includes("jpeg")) {
        rawExt = "IMG";
    } else if (mime.includes("sheet") || mime.includes("excel") || mime.includes("csv")) {
        rawExt = "XLS";
    } else if (mime.includes("word") || mime.includes("document")) {
        rawExt = "DOC";
    }

    if (doc.isContract || docType.includes("master procurement agreement") || docType.includes("contract") || docType.includes("agreement") || docType.includes("sla")) {
        return {
            extLabel: doc.isContract ? "SOW" : rawExt,
            accentText: "text-pink-600 dark:text-pink-400",
            pillBg: "bg-pink-500/10 text-pink-700 dark:text-pink-300 border border-pink-400/30",
            iconClass: "fa-solid fa-file-contract text-pink-600 dark:text-pink-400",
        };
    }
    if (docType.includes("permit") || docType.includes("2303") || docType.includes("bir") || docType.includes("tax") || docType.includes("accreditation") || docType.includes("dti") || docType.includes("sec")) {
        return {
            extLabel: rawExt === "FILE" ? "COMP" : rawExt,
            accentText: "text-emerald-600 dark:text-emerald-400",
            pillBg: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30",
            iconClass: "fa-solid fa-shield-check text-emerald-600 dark:text-emerald-400",
        };
    }
    if (docType.includes("quotation") || docType.includes("proposal")) {
        return {
            extLabel: rawExt === "FILE" ? "QUOTE" : rawExt,
            accentText: "text-indigo-600 dark:text-indigo-400",
            pillBg: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-400/30",
            iconClass: "fa-solid fa-file-invoice-dollar text-indigo-600 dark:text-indigo-400",
        };
    }
    if (docType.includes("nda")) {
        return {
            extLabel: rawExt === "FILE" ? "NDA" : rawExt,
            accentText: "text-amber-600 dark:text-amber-400",
            pillBg: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-400/30",
            iconClass: "fa-solid fa-shield-halved text-amber-600 dark:text-amber-400",
        };
    }

    return {
        extLabel: rawExt,
        accentText: "text-slate-600 dark:text-slate-300",
        pillBg: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-400/25",
        iconClass: "fa-solid fa-file-lines text-slate-600 dark:text-slate-300",
    };
}

interface ContractsAndSupplierDocumentsTabProps {
    registeredSuppliers: Supplier[];
    onRefresh?: () => void;
}

export function ContractsAndSupplierDocumentsTab({
    registeredSuppliers,
    onRefresh,
}: ContractsAndSupplierDocumentsTabProps) {
    const { confirm } = useConfirm();

    // Data states
    const [documents, setDocuments] = useState<SupplierDocumentItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);

    // Filter states
    const [searchTerm, setSearchTerm] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>("all");
    const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>("all");
    const [viewMode, setViewMode] = useState<"grouped" | "flat">("grouped");
    const [fileLayout, setFileLayout] = useState<"grid" | "table">("grid");
    const [expandedSupplierIds, setExpandedSupplierIds] = useState<Set<number>>(new Set());

    // Pagination states
    const GROUPS_PER_PAGE = 5;
    const DOCS_PER_PAGE = 9;
    const [groupPage, setGroupPage] = useState(1);
    const [flatPage, setFlatPage] = useState(1);

    // Modals
    const [previewDoc, setPreviewDoc] = useState<SupplierDocumentItem | null>(null);
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [uploadInitialSupplierId, setUploadInitialSupplierId] = useState<number | undefined>(undefined);

    // Reset pagination on filter or view mode changes
    useEffect(() => {
        setGroupPage(1);
        setFlatPage(1);
    }, [debouncedSearch, selectedSupplierFilter, selectedTypeFilter, viewMode]);

    // Debounce search
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm);
        }, 250);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // Fetch documents
    const loadDocuments = useCallback(async (isSilent = false) => {
        try {
            if (!isSilent) setIsLoading(true);
            else setIsRefreshing(true);

            const res = await fetch("/api/suppliers/documents");
            const data = await res.json();

            if (res.ok && data.success && Array.isArray(data.documents)) {
                setDocuments(data.documents);
                // Expand all suppliers that have documents by default
                const supIdsWithDocs = new Set<number>(
                    data.documents.map((d: SupplierDocumentItem) => Number(d.supplierId)).filter(Boolean)
                );
                setExpandedSupplierIds(supIdsWithDocs);
            } else {
                setDocuments([]);
            }
        } catch (err) {
            console.error("Error loading supplier documents:", err);
            toast.error("Failed to load supplier documents.");
            setDocuments([]);
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadDocuments();

        const channelId = `contracts_and_documents_realtime_${Date.now()}`;
        const channel = supabase
            .channel(channelId)
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "supplier_documents" },
                () => {
                    loadDocuments(true);
                }
            )
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "supplier_contracts" },
                () => {
                    loadDocuments(true);
                }
            )
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "suppliers" },
                () => {
                    loadDocuments(true);
                    onRefresh?.();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [loadDocuments, onRefresh]);

    // Direct export handlers for contracts
    const handleDirectPdf = (doc: SupplierDocumentItem) => {
        if (!doc.contractTerms) {
            toast.error("Contract terms are not loaded.");
            return;
        }
        exportContractPdf({
            contractNumber: doc.contractNumber || "AGR-2026-0001",
            supplierName: doc.supplierName,
            supplierContact: doc.supplierContact,
            supplierPhone: doc.supplierPhone,
            supplierEmail: doc.supplierEmail,
            effectiveDate: doc.effectiveDate,
            expirationDate: doc.expirationDate,
            terms: doc.contractTerms,
            signatories: doc.signatories ? {
                buyer: {
                    name: doc.signatories.buyer?.name || "Airship Express Procurement Officer",
                    title: doc.signatories.buyer?.title || "Head of Procurement",
                    signed_at: doc.signatories.buyer?.signed_at || null,
                },
                seller: {
                    name: doc.signatories.seller?.name || doc.supplierContact || doc.supplierName || "",
                    title: doc.signatories.seller?.title || "Authorized Representative",
                    signed_at: doc.signatories.seller?.signed_at || null,
                },
            } : undefined,
        });
    };

    const handleDirectWord = (doc: SupplierDocumentItem) => {
        if (!doc.contractTerms) {
            toast.error("Contract terms are not loaded.");
            return;
        }
        exportContractWord({
            contractNumber: doc.contractNumber || "AGR-2026-0001",
            supplierName: doc.supplierName,
            supplierContact: doc.supplierContact,
            supplierPhone: doc.supplierPhone,
            supplierEmail: doc.supplierEmail,
            effectiveDate: doc.effectiveDate,
            expirationDate: doc.expirationDate,
            terms: doc.contractTerms,
            signatories: doc.signatories ? {
                buyer: {
                    name: doc.signatories.buyer?.name || "Airship Express Procurement Officer",
                    title: doc.signatories.buyer?.title || "Head of Procurement",
                    signed_at: doc.signatories.buyer?.signed_at || null,
                },
                seller: {
                    name: doc.signatories.seller?.name || doc.supplierContact || doc.supplierName || "",
                    title: doc.signatories.seller?.title || "Authorized Representative",
                    signed_at: doc.signatories.seller?.signed_at || null,
                },
            } : undefined,
        });
    };

    // Delete document handler
    const handleDeleteDocument = async (doc: SupplierDocumentItem) => {
        const itemType = doc.isContract ? "Contract Agreement" : "Document";
        const confirmed = await confirm({
            title: `Delete Supplier ${itemType}?`,
            message: `Are you sure you want to permanently delete "${doc.fileName}" for supplier "${doc.supplierName}"? This action cannot be undone.`,
            confirmText: `Delete ${itemType}`,
            cancelText: "Cancel",
            confirmVariant: "danger",
        });

        if (!confirmed) return;

        try {
            const isContractParam = doc.isContract ? "&is_contract=true" : "";
            const res = await fetch(`/api/suppliers/documents?id=${doc.id}${isContractParam}`, {
                method: "DELETE",
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || "Failed to delete document.");
            }

            toast.success(`${itemType} "${doc.fileName}" deleted.`);
            setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
        } catch (err: any) {
            console.error("Error deleting document:", err);
            toast.error(err.message || "Failed to delete document.");
        }
    };

    // Filtered documents
    const filteredDocuments = useMemo(() => {
        return documents.filter((doc) => {
            // Search term match
            const term = debouncedSearch.toLowerCase().trim();
            const matchesSearch =
                !term ||
                (doc.fileName || "").toLowerCase().includes(term) ||
                (doc.supplierName || "").toLowerCase().includes(term) ||
                (doc.documentType || "").toLowerCase().includes(term) ||
                (doc.supplierCategory || "").toLowerCase().includes(term);

            // Supplier filter match
            const matchesSupplier =
                selectedSupplierFilter === "all" ||
                String(doc.supplierId) === selectedSupplierFilter;

            // Type filter match
            const matchesType =
                selectedTypeFilter === "all" ||
                (doc.documentType || "").toLowerCase().includes(selectedTypeFilter.toLowerCase());

            return matchesSearch && matchesSupplier && matchesType;
        });
    }, [documents, debouncedSearch, selectedSupplierFilter, selectedTypeFilter]);

    // KPI Metrics calculation
    const metrics = useMemo(() => {
        const totalDocs = documents.length;
        const contractsCount = documents.filter((d) => {
            const t = (d.documentType || "").toLowerCase();
            return t.includes("contract") || t.includes("agreement") || t.includes("sla");
        }).length;

        const complianceCount = documents.filter((d) => {
            const t = (d.documentType || "").toLowerCase();
            return t.includes("permit") || t.includes("2303") || t.includes("bir") || t.includes("dti") || t.includes("sec") || t.includes("accreditation");
        }).length;

        const distinctSuppliersWithDocs = new Set(documents.map((d) => d.supplierId)).size;

        return {
            totalDocs,
            contractsCount,
            complianceCount,
            distinctSuppliersWithDocs,
        };
    }, [documents]);

    // Group documents by supplier
    const groupedBySupplier = useMemo(() => {
        const map = new Map<number, { supplier: Supplier | null; supplierName: string; docs: SupplierDocumentItem[] }>();

        // 1. Initialize for all registered suppliers that match the filter
        registeredSuppliers.forEach((s) => {
            if (selectedSupplierFilter === "all" || String(s.id) === selectedSupplierFilter) {
                map.set(s.id, {
                    supplier: s,
                    supplierName: s.name,
                    docs: [],
                });
            }
        });

        // 2. Distribute filtered documents
        filteredDocuments.forEach((doc) => {
            const sId = Number(doc.supplierId);
            if (!map.has(sId)) {
                map.set(sId, {
                    supplier: null,
                    supplierName: doc.supplierName,
                    docs: [doc],
                });
            } else {
                map.get(sId)!.docs.push(doc);
            }
        });

        // Convert to array and filter out empty groups if a search term is present
        const result = Array.from(map.entries()).map(([supplierId, group]) => ({
            supplierId,
            ...group,
        }));

        if (debouncedSearch || selectedTypeFilter !== "all") {
            return result.filter((g) => g.docs.length > 0);
        }

        return result;
    }, [registeredSuppliers, filteredDocuments, selectedSupplierFilter, debouncedSearch, selectedTypeFilter]);

    // Pagination calculations
    const totalGroupPages = Math.max(1, Math.ceil(groupedBySupplier.length / GROUPS_PER_PAGE));
    const totalFlatPages = Math.max(1, Math.ceil(filteredDocuments.length / DOCS_PER_PAGE));

    const paginatedGrouped = useMemo(() => {
        const start = (groupPage - 1) * GROUPS_PER_PAGE;
        return groupedBySupplier.slice(start, start + GROUPS_PER_PAGE);
    }, [groupedBySupplier, groupPage]);

    const paginatedFlat = useMemo(() => {
        const start = (flatPage - 1) * DOCS_PER_PAGE;
        return filteredDocuments.slice(start, start + DOCS_PER_PAGE);
    }, [filteredDocuments, flatPage]);

    const toggleSupplierExpand = (id: number) => {
        setExpandedSupplierIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const expandAll = () => {
        setExpandedSupplierIds(new Set(groupedBySupplier.map((g) => g.supplierId)));
    };

    const collapseAll = () => {
        setExpandedSupplierIds(new Set());
    };

    // Helper icon getter
    const getDocTypeIcon = (type: string) => {
        const t = (type || "").toLowerCase();
        if (t.includes("contract") || t.includes("agreement") || t.includes("sla")) return "fa-solid fa-file-contract text-pink-500";
        if (t.includes("quotation") || t.includes("proposal")) return "fa-solid fa-file-invoice-dollar text-pink-500";
        if (t.includes("permit") || t.includes("license")) return "fa-solid fa-certificate text-pink-500";
        if (t.includes("2303") || t.includes("bir") || t.includes("tax")) return "fa-solid fa-landmark text-pink-500";
        if (t.includes("nda")) return "fa-solid fa-shield-halved text-pink-500";
        return "fa-solid fa-file-lines text-slate-500";
    };

    const renderNeumorphicFileCard = (doc: SupplierDocumentItem, showSupplier: boolean) => {
        const badgeMeta = getFileBadgeMeta(doc);
        const formattedSize = formatFileSize(doc.fileSize);
        const isAiIndexed = Boolean(doc.extractedText || doc.extractedData);
        const formattedDate = doc.createdAt
            ? new Date(doc.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
              })
            : "";

        return (
            <div
                key={doc.id}
                className={`${NEU_CARD} rounded-[24px] p-4 sm:p-5 flex flex-col justify-between gap-3.5 group`}
            >
                <div className="space-y-3">
                    {/* Top File Emblem + Category & Date Row */}
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className={`relative w-12 h-12 rounded-2xl ${NEU_INSET} flex items-center justify-center shrink-0`}>
                                {doc.isContract ? (
                                    <Scale className="w-5 h-5 text-pink-600 dark:text-pink-400" />
                                ) : (
                                    <i className={`${badgeMeta.iconClass || getDocTypeIcon(doc.documentType)} text-base`} />
                                )}
                                <span
                                    className={`absolute -bottom-1.5 px-1.5 py-[1px] rounded-md text-[8px] font-black tracking-wider uppercase ${NEU_BTN} ${badgeMeta.accentText}`}
                                >
                                    {badgeMeta.extLabel}
                                </span>
                            </div>

                            <div className="min-w-0 space-y-1">
                                <span
                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black max-w-full truncate ${badgeMeta.pillBg}`}
                                >
                                    {doc.isContract && <Scale className="w-3 h-3 shrink-0" />}
                                    <span className="truncate">
                                        {doc.isContract ? "Master SOW Contract" : doc.documentType || "Document"}
                                    </span>
                                </span>
                                {formattedDate && (
                                    <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                                        <Calendar className="w-3 h-3 shrink-0" />
                                        <span className="font-mono">{formattedDate}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Clickable Title */}
                    <h4
                        onClick={() => setPreviewDoc(doc)}
                        className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white line-clamp-2 leading-snug group-hover:text-pink-600 dark:group-hover:text-pink-400 transition-colors cursor-pointer"
                        title={doc.fileName}
                    >
                        {doc.fileName}
                    </h4>

                    {/* Optional Supplier Chip in Flat View */}
                    {showSupplier && (
                        <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl ${NEU_INSET} max-w-full`}>
                            <Building2 className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                                {doc.supplierName}
                            </span>
                        </div>
                    )}

                    {/* Recessed Metadata Strip */}
                    <div className={`${NEU_INSET} rounded-xl px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300`}>
                        {doc.isContract ? (
                            <>
                                <span className="font-mono font-bold text-pink-600 dark:text-pink-400">
                                    {doc.contractNumber || "20-Element SOW"}
                                </span>
                                {doc.status && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-white/60 dark:bg-white/[0.06] text-[10px] font-bold uppercase tracking-wide">
                                        {doc.status}
                                    </span>
                                )}
                                {(doc.effectiveDate || doc.expirationDate) && (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span className="font-mono">
                                            {doc.effectiveDate || "—"} → {doc.expirationDate || "Open"}
                                        </span>
                                    </span>
                                )}
                            </>
                        ) : (
                            <>
                                <span className="font-mono font-bold uppercase text-slate-700 dark:text-slate-200">
                                    {badgeMeta.extLabel}
                                </span>
                                {formattedSize && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                        <HardDrive className="w-3 h-3 shrink-0" />
                                        <span className="font-mono">{formattedSize}</span>
                                    </span>
                                )}
                                {isAiIndexed && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-pink-600 dark:text-pink-400">
                                        <Sparkles className="w-3 h-3 shrink-0" />
                                        <span>AI Indexed</span>
                                    </span>
                                )}
                            </>
                        )}
                    </div>

                    {doc.summary && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                            {doc.summary}
                        </p>
                    )}
                </div>

                {/* Action Footer */}
                <div className="pt-2.5 border-t border-white/70 dark:border-white/[0.05] flex items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => setPreviewDoc(doc)}
                        className={`px-3.5 py-2 rounded-xl ${NEU_BTN} text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 text-[11px] font-black flex items-center gap-1.5`}
                    >
                        <Eye className="w-3.5 h-3.5 text-pink-500" />
                        <span>{doc.isContract ? "View SOW" : "Preview"}</span>
                    </button>

                    <div className="flex items-center gap-2">
                        {doc.isContract ? (
                            <>
                                <button
                                    type="button"
                                    onClick={() => handleDirectPdf(doc)}
                                    className={`w-8 h-8 rounded-xl ${NEU_BTN} text-pink-600 dark:text-pink-400 flex items-center justify-center`}
                                    title="Download Contract PDF (20 Elements)"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDirectWord(doc)}
                                    className={`w-8 h-8 rounded-xl ${NEU_BTN} text-indigo-600 dark:text-indigo-400 flex items-center justify-center`}
                                    title="Download Contract Word (.doc)"
                                >
                                    <FileSpreadsheet className="w-3.5 h-3.5" />
                                </button>
                            </>
                        ) : (
                            (doc.fileUrl || doc.publicUrl) && (
                                <a
                                    href={doc.fileUrl || doc.publicUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={doc.fileName}
                                    className={`w-8 h-8 rounded-xl ${NEU_BTN} text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 flex items-center justify-center`}
                                    title="Download File"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                </a>
                            )
                        )}

                        <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc)}
                            className={`w-8 h-8 rounded-xl ${NEU_BTN} text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center`}
                            title={doc.isContract ? "Delete Contract" : "Delete Document"}
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    const renderNeumorphicFileTable = (docs: SupplierDocumentItem[], showSupplier: boolean) => {
        return (
            <div className={`${NEU_INSET} rounded-2xl overflow-hidden`}>
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[760px]">
                        <thead>
                            <tr className="border-b border-white/70 dark:border-white/[0.06] bg-[#e2e8f3]/80 dark:bg-[#10121d]/80 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <th className="py-3 px-4">Document</th>
                                <th className="py-3 px-3">Type</th>
                                {showSupplier && <th className="py-3 px-3">Supplier</th>}
                                <th className="py-3 px-3">Details</th>
                                <th className="py-3 px-3 whitespace-nowrap">Uploaded</th>
                                <th className="py-3 px-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/60 dark:divide-white/[0.04]">
                            {docs.map((doc) => {
                                const badgeMeta = getFileBadgeMeta(doc);
                                const formattedSize = formatFileSize(doc.fileSize);
                                const isAiIndexed = Boolean(doc.extractedText || doc.extractedData);
                                const formattedDate = doc.createdAt
                                    ? new Date(doc.createdAt).toLocaleDateString("en-US", {
                                          month: "short",
                                          day: "numeric",
                                          year: "numeric",
                                      })
                                    : "—";

                                return (
                                    <tr
                                        key={doc.id}
                                        className="hover:bg-white/45 dark:hover:bg-white/[0.03] transition-colors group"
                                    >
                                        {/* Document */}
                                        <td className="py-3 px-4 max-w-[280px]">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className={`w-9 h-9 rounded-xl ${NEU_BTN} flex items-center justify-center shrink-0`}>
                                                    {doc.isContract ? (
                                                        <Scale className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                                                    ) : (
                                                        <i className={`${badgeMeta.iconClass || getDocTypeIcon(doc.documentType)} text-sm`} />
                                                    )}
                                                </div>
                                                <div className="min-w-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => setPreviewDoc(doc)}
                                                        className="text-left text-xs font-extrabold text-slate-800 dark:text-white truncate block max-w-[220px] group-hover:text-pink-600 dark:group-hover:text-pink-400 transition-colors cursor-pointer"
                                                        title={doc.fileName}
                                                    >
                                                        {doc.fileName}
                                                    </button>
                                                    {doc.summary && (
                                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                                                            {doc.summary}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        </td>

                                        {/* Type */}
                                        <td className="py-3 px-3 whitespace-nowrap">
                                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black ${badgeMeta.pillBg}`}>
                                                {doc.isContract && <Scale className="w-3 h-3 shrink-0" />}
                                                <span>{doc.isContract ? "Master SOW" : doc.documentType || "Document"}</span>
                                            </span>
                                        </td>

                                        {/* Supplier */}
                                        {showSupplier && (
                                            <td className="py-3 px-3">
                                                <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl ${NEU_BTN} max-w-[180px]`}>
                                                    <Building2 className="w-3 h-3 text-pink-500 shrink-0" />
                                                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                                                        {doc.supplierName}
                                                    </span>
                                                </div>
                                            </td>
                                        )}

                                        {/* Details */}
                                        <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                                            <div className="flex flex-wrap items-center gap-2">
                                                {doc.isContract ? (
                                                    <>
                                                        <span className="font-mono font-bold text-pink-600 dark:text-pink-400">
                                                            {doc.contractNumber || "20-Element SOW"}
                                                        </span>
                                                        {doc.status && (
                                                            <span className="px-1.5 py-0.5 rounded-md bg-white/60 dark:bg-white/[0.06] text-[10px] font-bold uppercase">
                                                                {doc.status}
                                                            </span>
                                                        )}
                                                    </>
                                                ) : (
                                                    <>
                                                        <span className="font-mono font-bold uppercase text-slate-700 dark:text-slate-200">
                                                            {badgeMeta.extLabel}
                                                        </span>
                                                        {formattedSize && (
                                                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                                                <HardDrive className="w-3 h-3" />
                                                                {formattedSize}
                                                            </span>
                                                        )}
                                                        {isAiIndexed && (
                                                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-pink-600 dark:text-pink-400">
                                                                <Sparkles className="w-3 h-3" />
                                                                AI Indexed
                                                            </span>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </td>

                                        {/* Uploaded */}
                                        <td className="py-3 px-3 whitespace-nowrap text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                            {formattedDate}
                                        </td>

                                        {/* Actions */}
                                        <td className="py-3 px-4 whitespace-nowrap text-right">
                                            <div className="inline-flex items-center justify-end gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewDoc(doc)}
                                                    className={`px-2.5 py-1.5 rounded-xl ${NEU_BTN} text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 text-[11px] font-black inline-flex items-center gap-1`}
                                                >
                                                    <Eye className="w-3.5 h-3.5 text-pink-500" />
                                                    <span>{doc.isContract ? "View SOW" : "Preview"}</span>
                                                </button>

                                                {doc.isContract ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDirectPdf(doc)}
                                                            className={`w-8 h-8 rounded-xl ${NEU_BTN} text-pink-600 dark:text-pink-400 inline-flex items-center justify-center`}
                                                            title="Download Contract PDF (20 Elements)"
                                                        >
                                                            <Download className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDirectWord(doc)}
                                                            className={`w-8 h-8 rounded-xl ${NEU_BTN} text-indigo-600 dark:text-indigo-400 inline-flex items-center justify-center`}
                                                            title="Download Contract Word (.doc)"
                                                        >
                                                            <FileSpreadsheet className="w-3.5 h-3.5" />
                                                        </button>
                                                    </>
                                                ) : (
                                                    (doc.fileUrl || doc.publicUrl) && (
                                                        <a
                                                            href={doc.fileUrl || doc.publicUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            download={doc.fileName}
                                                            className={`w-8 h-8 rounded-xl ${NEU_BTN} text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 inline-flex items-center justify-center`}
                                                            title="Download File"
                                                        >
                                                            <Download className="w-3.5 h-3.5" />
                                                        </a>
                                                    )
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteDocument(doc)}
                                                    className={`w-8 h-8 rounded-xl ${NEU_BTN} text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center`}
                                                    title={doc.isContract ? "Delete Contract" : "Delete Document"}
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-200">
            {/* 1. Top KPI Summary Cards - Using 3D Flipping Cards Component */}
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Cards
                    frontIcon="fa-solid fa-file-lines mr-1"
                    header="Total Documents"
                    data={String(metrics.totalDocs)}
                    arrow="fa-solid fa-folder-open mr-1"
                    description="Files &amp; attachments"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Repository Overview"
                    backIcon="fa-solid fa-folder-open"
                    backDescription={`${metrics.totalDocs} total documents, contracts, permits, and price proposals archived across all commercial suppliers.`}
                    tooltip="Total archived supplier documentation"
                    badge={metrics.totalDocs > 0 ? "Active Archive" : "Empty"}
                    frontTextColor="text-slate-500 dark:text-slate-400"
                    descriptionTextColor="text-pink-600 dark:text-pink-400"
                />
                <Cards
                    frontIcon="fa-solid fa-file-contract mr-1"
                    header="Active Contracts"
                    data={String(metrics.contractsCount)}
                    arrow="fa-solid fa-file-signature mr-1"
                    description="Service agreements &amp; SLAs"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Contract Repository"
                    backIcon="fa-solid fa-file-contract"
                    backDescription={`${metrics.contractsCount} formal supply contracts, Master Service Agreements (MSAs), and signed SLAs on record.`}
                    tooltip="Signed supplier contracts on file"
                    badge="Agreements"
                    frontTextColor="text-slate-500 dark:text-slate-400"
                    descriptionTextColor="text-pink-600 dark:text-pink-400"
                />
                <Cards
                    frontIcon="fa-solid fa-shield-check mr-1"
                    header="Tax &amp; Compliance"
                    data={String(metrics.complianceCount)}
                    arrow="fa-solid fa-certificate mr-1"
                    description="BIR 2303, DTI, Permits"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Regulatory Files"
                    backIcon="fa-solid fa-shield-check"
                    backDescription={`${metrics.complianceCount} verified compliance files including Mayor's permits, BIR 2303 certificates, and SEC/DTI registrations.`}
                    tooltip="Tax & legal compliance records"
                    badge="Verified"
                    frontTextColor="text-slate-500 dark:text-slate-400"
                    descriptionTextColor="text-pink-600 dark:text-pink-400"
                />
                <Cards
                    frontIcon="fa-solid fa-building-circle-check mr-1"
                    header="Covered Suppliers"
                    data={`${metrics.distinctSuppliersWithDocs} / ${registeredSuppliers.length}`}
                    arrow="fa-solid fa-handshake mr-1"
                    description="Suppliers with docs"
                    backBg="bg-slate-900 dark:bg-slate-900"
                    backHeader="Coverage Proportion"
                    backIcon="fa-solid fa-building-circle-check"
                    backDescription={`${metrics.distinctSuppliersWithDocs} out of ${registeredSuppliers.length} registered suppliers currently have at least one document or contract archived.`}
                    tooltip="Proportion of suppliers with documentation"
                    badge="Coverage"
                    frontTextColor="text-slate-500 dark:text-slate-400"
                    descriptionTextColor="text-pink-600 dark:text-pink-400"
                />
            </div>

            {/* 2. Control Panel & Filters Dock (Neumorphic) */}
            <div className={`p-4 sm:p-5 rounded-3xl ${NEU_SURFACE} space-y-3.5`}>
                {/* Row 1: Search, Selectors, View Toggles & Primary Action */}
                <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
                    {/* Search Input */}
                    <div className="relative flex-1 min-w-[240px]">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by supplier name, document title, or category..."
                            className={`w-full ${NEU_INSET} rounded-2xl pl-10 pr-9 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/40 placeholder:text-slate-400 transition-all`}
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Filters & Actions */}
                    <div className="flex items-center gap-2 flex-wrap">
                        {/* Supplier Filter */}
                        <select
                            value={selectedSupplierFilter}
                            onChange={(e) => setSelectedSupplierFilter(e.target.value)}
                            className={`px-3 py-2 rounded-2xl ${NEU_INSET} text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-pink-500/40 cursor-pointer`}
                        >
                            <option value="all">All Suppliers ({registeredSuppliers.length})</option>
                            {registeredSuppliers.map((s) => (
                                <option key={s.id} value={String(s.id)}>
                                    {s.name}
                                </option>
                            ))}
                        </select>

                        {/* Document Type Filter */}
                        <select
                            value={selectedTypeFilter}
                            onChange={(e) => setSelectedTypeFilter(e.target.value)}
                            className={`px-3 py-2 rounded-2xl ${NEU_INSET} text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-pink-500/40 cursor-pointer`}
                        >
                            <option value="all">All Document Types</option>
                            <option value="Master Procurement Agreement">Master SOW Contracts (20 Elements)</option>
                            <option value="contract">Contracts &amp; SLAs</option>
                            <option value="quotation">Quotations &amp; Proposals</option>
                            <option value="permit">Business Permits</option>
                            <option value="2303">BIR 2303 / Tax</option>
                            <option value="nda">NDAs</option>
                            <option value="accreditation">Accreditations</option>
                        </select>

                        {/* Grouping Mode Toggle (By Supplier / All Files) */}
                        <div className={`flex items-center gap-1 ${NEU_INSET} p-1 rounded-2xl`}>
                            <button
                                type="button"
                                onClick={() => setViewMode("grouped")}
                                className={`px-3 py-1 text-[11px] font-black rounded-xl transition-all cursor-pointer ${
                                    viewMode === "grouped"
                                        ? "bg-pink-600 text-white shadow-xs"
                                        : "text-slate-600 dark:text-slate-400 hover:text-pink-600"
                                }`}
                                title="Group by Supplier"
                            >
                                By Supplier
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode("flat")}
                                className={`px-3 py-1 text-[11px] font-black rounded-xl transition-all cursor-pointer ${
                                    viewMode === "flat"
                                        ? "bg-pink-600 text-white shadow-xs"
                                        : "text-slate-600 dark:text-slate-400 hover:text-pink-600"
                                }`}
                                title="All Documents List"
                            >
                                All Files
                            </button>
                        </div>

                        {/* File Card Layout Toggle (Grid / Table) */}
                        <div className={`flex items-center gap-1 ${NEU_INSET} p-1 rounded-2xl`}>
                            <button
                                type="button"
                                onClick={() => setFileLayout("grid")}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer ${
                                    fileLayout === "grid"
                                        ? "bg-pink-600 text-white shadow-xs"
                                        : "text-slate-500 dark:text-slate-400 hover:text-pink-600"
                                }`}
                                title="Grid Card Layout"
                            >
                                <LayoutGrid className="w-3.5 h-3.5" />
                                <span>Grid</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setFileLayout("table")}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1 transition-all cursor-pointer ${
                                    fileLayout === "table"
                                        ? "bg-pink-600 text-white shadow-xs"
                                        : "text-slate-500 dark:text-slate-400 hover:text-pink-600"
                                }`}
                                title="Table Layout"
                            >
                                <Table2 className="w-3.5 h-3.5" />
                                <span>Table</span>
                            </button>
                        </div>

                        {/* Expand/Collapse (Only in grouped view) */}
                        {viewMode === "grouped" && (
                            <div className={`flex items-center gap-1 ${NEU_INSET} p-1 rounded-2xl`}>
                                <button
                                    type="button"
                                    onClick={expandAll}
                                    className="px-2.5 py-1 text-[11px] font-black text-slate-600 dark:text-slate-300 hover:text-pink-600 rounded-xl transition-colors cursor-pointer"
                                >
                                    Expand
                                </button>
                                <button
                                    type="button"
                                    onClick={collapseAll}
                                    className="px-2.5 py-1 text-[11px] font-black text-slate-600 dark:text-slate-300 hover:text-pink-600 rounded-xl transition-colors cursor-pointer"
                                >
                                    Collapse
                                </button>
                            </div>
                        )}

                        {/* Refresh Action */}
                        <button
                            type="button"
                            onClick={() => loadDocuments(true)}
                            className={`p-2 rounded-2xl ${NEU_BTN} text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 flex items-center justify-center`}
                            title="Refresh documents"
                        >
                            <RefreshCw className={`w-4 h-4 ${isRefreshing ? "animate-spin text-pink-600" : ""}`} />
                        </button>

                        {/* Upload Document Action */}
                        <button
                            type="button"
                            onClick={() => {
                                setUploadInitialSupplierId(undefined);
                                setIsUploadModalOpen(true);
                            }}
                            className={`px-4 py-2 rounded-2xl ${NEU_PRIMARY_BTN} flex items-center gap-1.5 text-xs font-black shrink-0`}
                        >
                            <PlusCircle className="w-4 h-4" />
                            <span>Upload Document</span>
                        </button>
                    </div>
                </div>

                {/* Row 2: Quick Category Filter Pills */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1 pb-0.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1 shrink-0 mr-1">
                        <Filter className="w-3 h-3" />
                        Quick Filter
                    </span>
                    {QUICK_TYPE_CHIPS.map((chip) => {
                        const isSelected = selectedTypeFilter === chip.value;
                        return (
                            <button
                                key={chip.value}
                                type="button"
                                onClick={() => setSelectedTypeFilter(chip.value)}
                                className={`px-3 py-1 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                                    isSelected
                                        ? `${NEU_INSET} text-pink-600 dark:text-pink-400 ring-1 ring-pink-400/40`
                                        : `${NEU_BTN} text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400`
                                }`}
                            >
                                {chip.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* 3. Main Documents View */}
            {isLoading ? (
                <div className={`p-12 sm:p-16 rounded-3xl ${NEU_SURFACE} flex flex-col items-center justify-center text-center space-y-3`}>
                    <div className={`w-14 h-14 rounded-2xl ${NEU_INSET} text-pink-600 flex items-center justify-center animate-spin`}>
                        <FileText className="w-6 h-6" />
                    </div>
                    <p className="font-bold text-sm text-slate-700 dark:text-slate-200">
                        Loading contracts &amp; supplier documents...
                    </p>
                    <p className="text-xs text-slate-400">
                        Querying supplier document records and storage buckets
                    </p>
                </div>
            ) : documents.length === 0 ? (
                /* Primary Empty State - Zero documents recorded */
                <div className={`p-10 sm:p-16 rounded-3xl ${NEU_SURFACE} text-center flex flex-col items-center justify-center space-y-4`}>
                    <div className={`w-20 h-20 rounded-3xl ${NEU_INSET} flex items-center justify-center text-pink-500 mb-1 transition-transform duration-300 hover:scale-105`}>
                        <FolderKanban className="w-10 h-10" />
                    </div>
                    <div className="max-w-md space-y-1.5">
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                            No Supplier Documents or Contracts Yet
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            No supplier contracts, quotation proposals, or compliance certificates have been recorded yet. Upload files for your suppliers to centralize all vendor records.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            setUploadInitialSupplierId(undefined);
                            setIsUploadModalOpen(true);
                        }}
                        className={`mt-2 px-5 py-2.5 rounded-2xl ${NEU_PRIMARY_BTN} font-black text-xs flex items-center gap-2`}
                    >
                        <PlusCircle className="w-4 h-4" />
                        <span>Upload First Supplier Document</span>
                    </button>

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-[11px] text-slate-400 dark:text-slate-500">
                        <span className="flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-pink-500" />
                            Contracts &amp; SLAs
                        </span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-pink-500" />
                            Quotations &amp; Proposals
                        </span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-pink-500" />
                            BIR 2303 &amp; Business Permits
                        </span>
                    </div>
                </div>
            ) : (viewMode === "grouped" && groupedBySupplier.length === 0) || (viewMode === "flat" && filteredDocuments.length === 0) ? (
                /* Filter & Search Empty State */
                <div className={`p-10 sm:p-14 rounded-3xl ${NEU_SURFACE} text-center flex flex-col items-center justify-center space-y-3`}>
                    <div className={`w-16 h-16 rounded-3xl ${NEU_INSET} flex items-center justify-center text-pink-500 mb-1`}>
                        <Search className="w-7 h-7" />
                    </div>
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        No Matching Supplier Documents Found
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                        No files matched your active query {debouncedSearch ? `"${debouncedSearch}"` : ""} or selected filters. Try clearing your search keywords or switching filter criteria.
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            setSearchTerm("");
                            setSelectedSupplierFilter("all");
                            setSelectedTypeFilter("all");
                        }}
                        className={`mt-1 px-4 py-2 rounded-2xl ${NEU_PRIMARY_BTN} text-xs font-bold`}
                    >
                        Reset All Filters
                    </button>
                </div>
            ) : viewMode === "grouped" ? (
                /* Grouped by Supplier Accordion Layout */
                <div className="space-y-5">
                    <div className="space-y-5">
                        {paginatedGrouped.map((group) => {
                            const isExpanded = expandedSupplierIds.has(group.supplierId);
                            const hasDocs = group.docs.length > 0;
                            const groupContractsCount = group.docs.filter((d) => d.isContract).length;

                            return (
                                <div
                                    key={group.supplierId}
                                    className={`rounded-[28px] ${NEU_SURFACE} overflow-hidden transition-all`}
                                >
                                    {/* Accordion Header */}
                                    <div
                                        onClick={() => toggleSupplierExpand(group.supplierId)}
                                        className="p-4 sm:p-5 flex items-center justify-between gap-4 cursor-pointer hover:bg-white/30 dark:hover:bg-white/[0.02] transition-colors select-none"
                                    >
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className={`w-11 h-11 rounded-2xl ${NEU_PRIMARY_BTN} flex items-center justify-center shrink-0`}>
                                                <Building2 className="w-5 h-5" />
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                                                        {group.supplierName}
                                                    </h3>
                                                    {group.supplier?.category && (
                                                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${NEU_INSET} text-slate-600 dark:text-slate-300`}>
                                                            {group.supplier.category}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                                    {group.supplier?.location || "Metro Manila"} • {group.supplier?.contact_person || "Contact on file"}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2.5 shrink-0">
                                            {/* Recessed Document Count Pill */}
                                            <span
                                                className={`px-3 py-1.5 rounded-full text-xs font-black flex items-center gap-1.5 ${NEU_INSET} ${
                                                    hasDocs
                                                        ? "text-pink-600 dark:text-pink-400"
                                                        : "text-slate-400 dark:text-slate-500"
                                                }`}
                                            >
                                                <Paperclip className="w-3.5 h-3.5" />
                                                <span>
                                                    {group.docs.length} File{group.docs.length !== 1 ? "s" : ""}
                                                    {groupContractsCount > 0 ? ` • ${groupContractsCount} SOW` : ""}
                                                </span>
                                            </span>

                                            {/* Quick Upload Shortcut for this supplier */}
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setUploadInitialSupplierId(group.supplierId);
                                                    setIsUploadModalOpen(true);
                                                }}
                                                className={`p-2 rounded-xl ${NEU_BTN} text-pink-600 dark:text-pink-400`}
                                                title={`Upload document for ${group.supplierName}`}
                                            >
                                                <PlusCircle className="w-4 h-4" />
                                            </button>

                                            {/* Expand Chevron */}
                                            <div className={`p-2 rounded-xl ${NEU_BTN} text-slate-500 dark:text-slate-300`}>
                                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Accordion Body: Recessed Neumorphic Vault Tray */}
                                    {isExpanded && (
                                        <div className="p-4 sm:p-5 bg-[#e4eaf4]/75 dark:bg-[#11131e]/75 shadow-[inset_0_4px_10px_rgba(163,177,198,0.34)] dark:shadow-[inset_0_4px_12px_rgba(0,0,0,0.5)] border-t border-white/60 dark:border-white/[0.05]">
                                            {!hasDocs ? (
                                                <div className={`p-6 rounded-2xl ${NEU_INSET} text-center space-y-2.5`}>
                                                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                                        No documents uploaded for this supplier yet.
                                                    </p>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setUploadInitialSupplierId(group.supplierId);
                                                            setIsUploadModalOpen(true);
                                                        }}
                                                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl ${NEU_BTN} text-pink-600 dark:text-pink-400 text-xs font-extrabold`}
                                                    >
                                                        <PlusCircle className="w-3.5 h-3.5" />
                                                        <span>Upload First Document</span>
                                                    </button>
                                                </div>
                                            ) : fileLayout === "grid" ? (
                                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                                    {group.docs.map((doc) => renderNeumorphicFileCard(doc, false))}
                                                </div>
                                            ) : (
                                                renderNeumorphicFileTable(group.docs, false)
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {/* Pagination for Grouped View */}
                    {groupedBySupplier.length > 0 && (
                        <div className={`flex-shrink-0 pagination-container-class flex flex-col sm:flex-row items-center justify-between gap-4 py-3 px-4 rounded-2xl ${NEU_SURFACE}`}>
                            <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-500 dark:text-slate-400 font-medium">
                                    Showing{" "}
                                    <span className="font-bold text-slate-800 dark:text-white">
                                        {(groupPage - 1) * GROUPS_PER_PAGE + 1}
                                    </span>{" "}
                                    to{" "}
                                    <span className="font-bold text-slate-800 dark:text-white">
                                        {Math.min(groupPage * GROUPS_PER_PAGE, groupedBySupplier.length)}
                                    </span>{" "}
                                    of{" "}
                                    <span className="font-bold text-slate-800 dark:text-white">
                                        {groupedBySupplier.length}
                                    </span>{" "}
                                    suppliers
                                </span>
                            </div>

                            <Pagination
                                currentPage={groupPage}
                                totalPages={totalGroupPages}
                                onPageChange={setGroupPage}
                            />
                        </div>
                    )}
                </div>
            ) : (
                /* Flat All-Files View with Grid/Table Toggle & Pagination */
                <div className="space-y-5">
                    <div className={`p-4 sm:p-5 rounded-[28px] ${NEU_SURFACE}`}>
                        {fileLayout === "grid" ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                {paginatedFlat.map((doc) => renderNeumorphicFileCard(doc, true))}
                            </div>
                        ) : (
                            renderNeumorphicFileTable(paginatedFlat, true)
                        )}
                    </div>

                    {/* Pagination for Flat View */}
                    {filteredDocuments.length > 0 && (
                        <div className={`flex-shrink-0 pagination-container-class flex flex-col sm:flex-row items-center justify-between gap-4 py-3 px-4 rounded-2xl ${NEU_SURFACE}`}>
                            <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-500 dark:text-slate-400 font-medium">
                                    Showing{" "}
                                    <span className="font-bold text-slate-800 dark:text-white">
                                        {(flatPage - 1) * DOCS_PER_PAGE + 1}
                                    </span>{" "}
                                    to{" "}
                                    <span className="font-bold text-slate-800 dark:text-white">
                                        {Math.min(flatPage * DOCS_PER_PAGE, filteredDocuments.length)}
                                    </span>{" "}
                                    of{" "}
                                    <span className="font-bold text-slate-800 dark:text-white">
                                        {filteredDocuments.length}
                                    </span>{" "}
                                    documents
                                </span>
                            </div>

                            <Pagination
                                currentPage={flatPage}
                                totalPages={totalFlatPages}
                                onPageChange={setFlatPage}
                            />
                        </div>
                    )}
                </div>
            )}

            {/* 4. Modals */}
            {previewDoc && (
                <SupplierDocumentPreviewModal
                    isOpen={!!previewDoc}
                    onClose={() => setPreviewDoc(null)}
                    document={previewDoc}
                />
            )}

            {isUploadModalOpen && (
                <UploadSupplierDocumentModal
                    isOpen={isUploadModalOpen}
                    onClose={() => setIsUploadModalOpen(false)}
                    suppliers={registeredSuppliers}
                    initialSupplierId={uploadInitialSupplierId}
                    onDocumentUploaded={() => {
                        loadDocuments(true);
                        if (onRefresh) onRefresh();
                    }}
                />
            )}
        </div>
    );
}
