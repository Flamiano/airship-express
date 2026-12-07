"use client";

import React, { useState, useEffect } from "react";
import Portal from "../../../../components/client/Portal";
import { 
    X, 
    Download, 
    FileText, 
    Building2, 
    Calendar, 
    ExternalLink, 
    Maximize2, 
    Minimize2,
    Tag,
    Sparkles,
    CheckCircle2,
    Scale,
    FileSpreadsheet,
    FileCheck2,
    ShieldCheck,
    UserCheck,
    Lock,
    Unlock,
    Eye,
    EyeOff,
    ShieldAlert,
    Loader2,
    ZoomIn,
    ZoomOut
} from "lucide-react";
import { toast } from "sonner";
import { user } from "../../../../lib/services/Class/user";
import { 
    CONTRACT_ELEMENTS, 
    CONTRACT_CATEGORIES,
    ContractCategory 
} from "../../utils/contractElements";
import { 
    exportContractPdf, 
    exportContractWord 
} from "../../utils/contractExport";

interface SupplierDocumentPreviewModalProps {
    isOpen: boolean;
    onClose: () => void;
    document: {
        id: string;
        fileName: string;
        fileUrl?: string;
        publicUrl?: string;
        documentType?: string;
        supplierName?: string;
        supplierCategory?: string;
        supplierContact?: string;
        supplierPhone?: string;
        supplierEmail?: string;
        fileType?: string;
        createdAt?: string;
        summary?: string;
        extractedData?: any;
        isContract?: boolean;
        contractNumber?: string;
        contractTitle?: string;
        contractTerms?: any;
        signatories?: any;
        effectiveDate?: string;
        expirationDate?: string;
        status?: string;
    } | null;
}

export function SupplierDocumentPreviewModal({
    isOpen,
    onClose,
    document: doc,
}: SupplierDocumentPreviewModalProps) {
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [selectedCategory, setSelectedCategory] = useState<ContractCategory | "all">("all");
    const [isUnlocked, setIsUnlocked] = useState(false);
    const [verifiedBy, setVerifiedBy] = useState<{ displayName: string; role: string } | null>(null);
    const [adminPassword, setAdminPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [isVerifying, setIsVerifying] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);
    const [isLockedOut, setIsLockedOut] = useState(false);
    const [remainingSeconds, setRemainingSeconds] = useState(0);
    const [pdfZoom, setPdfZoom] = useState(100);

    // Reset SOW lock state whenever modal opens or switches document
    useEffect(() => {
        if (isOpen) {
            setIsUnlocked(false);
            setVerifiedBy(null);
            setAdminPassword("");
            setShowPassword(false);
            setAuthError(null);
            setIsLockedOut(false);
            setRemainingSeconds(0);
            setPdfZoom(100);
            setSelectedCategory("all");
        }
    }, [isOpen, doc?.id]);

    // Lockout countdown timer
    useEffect(() => {
        if (remainingSeconds <= 0) return;
        const timer = setInterval(() => {
            setRemainingSeconds((prev) => {
                if (prev <= 1) {
                    setIsLockedOut(false);
                    setAuthError(null);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [remainingSeconds]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isFullscreen) {
                setIsFullscreen(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isFullscreen]);

    if (!isOpen || !doc) return null;

    const handleVerifyAdminPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isLockedOut || isVerifying) return;

        const trimmed = adminPassword.trim();
        if (!trimmed) {
            setAuthError("Please enter an Admin password to unlock the clear PDF preview.");
            return;
        }

        setIsVerifying(true);
        setAuthError(null);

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
                    contractId: doc.id,
                }),
            });

            const data = await res.json().catch(() => ({}));

            if (!res.ok || !data.success) {
                if (res.status === 429 || data.locked) {
                    setIsLockedOut(true);
                    setRemainingSeconds(data.retryAfter || 60);
                    setAuthError(
                        data.error || "Too many failed attempts. Please wait before trying again."
                    );
                } else {
                    setAuthError(
                        data.error || "Incorrect Admin password. Please verify your credentials."
                    );
                }
                return;
            }

            setIsUnlocked(true);
            setVerifiedBy(data.verifiedBy || { displayName: "Admin", role: "Admin" });
            setAdminPassword("");
            setAuthError(null);
            toast.success("Admin verified. Clear SOW PDF unlocked.");
        } catch {
            setAuthError("Network error while verifying Admin credentials.");
        } finally {
            setIsVerifying(false);
        }
    };

    const fileUrl = doc.fileUrl || doc.publicUrl || "";
    const isPdf = (doc.fileName || "").toLowerCase().endsWith(".pdf") || doc.fileType === "application/pdf";
    const isImage = /\.(png|jpe?g|webp|gif|svg)$/i.test(doc.fileName || "") || (doc.fileType || "").startsWith("image/");
    const isContract = Boolean(doc.isContract || doc.contractTerms);

    const handleDownloadPdf = async () => {
        if (!doc.contractTerms) {
            toast.error("Contract terms are not loaded.");
            return;
        }
        await exportContractPdf({
            contractNumber: doc.contractNumber || "AGR-2026-0001",
            supplierName: doc.supplierName || "Supplier",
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

    const handleDownloadWord = async () => {
        if (!doc.contractTerms) {
            toast.error("Contract terms are not loaded.");
            return;
        }
        await exportContractWord({
            contractNumber: doc.contractNumber || "AGR-2026-0001",
            supplierName: doc.supplierName || "Supplier",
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

    return (
        <Portal>
            <div
                className="fixed inset-0 z-[150] bg-slate-950/80 dark:bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-in fade-in duration-200"
                onClick={onClose}
            >
                <div
                    className={`relative w-full ${
                        isFullscreen ? "max-w-[98vw] h-[95vh]" : "max-w-4xl max-h-[90vh]"
                    } bg-[#f0f4fa] dark:bg-[#151724] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-none overflow-hidden my-auto flex flex-col transition-all duration-200 animate-in zoom-in-95`}
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="p-4 sm:px-6 sm:py-4.5 border-b border-slate-300/80 dark:border-white/10 flex items-center justify-between bg-[#ebf0f7] dark:bg-[#131522] shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center shrink-0 shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.45)]">
                                {isContract ? <Scale className="w-5 h-5 drop-shadow" /> : <FileText className="w-5 h-5 drop-shadow" />}
                            </div>
                            <div className="min-w-0">
                                <h3 className="font-black text-base text-slate-900 dark:text-white truncate">
                                    {doc.fileName}
                                </h3>
                                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                                    <span className="font-bold text-pink-600 dark:text-pink-400">
                                        {doc.supplierName}
                                    </span>
                                    <span>•</span>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-pink-50 dark:bg-pink-950/40 text-pink-600 dark:text-pink-400 border border-pink-200 dark:border-pink-800/40">
                                        {isContract ? "Master Procurement Agreement & SOW" : (doc.documentType || "Contract Document")}
                                    </span>
                                    {isContract && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                            20 PMBOK Elements
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-2 shrink-0">
                            {isContract && (
                                <>
                                    {isUnlocked ? (
                                        <>
                                            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300/70 dark:border-emerald-800/50">
                                                <ShieldCheck className="w-3.5 h-3.5" />
                                                <span>Unlocked · {verifiedBy?.displayName || "Admin"}</span>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsUnlocked(false);
                                                    setVerifiedBy(null);
                                                }}
                                                className="p-2 rounded-2xl bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-pink-600 border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer transition-all"
                                                title="Lock SOW Preview"
                                            >
                                                <Lock className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleDownloadPdf}
                                                className="px-3 py-2 rounded-2xl bg-white dark:bg-slate-800 text-pink-600 dark:text-pink-400 hover:bg-pink-50 dark:hover:bg-pink-950/40 border border-pink-200 dark:border-pink-800/50 shadow-xs cursor-pointer transition-all flex items-center gap-1.5 text-xs font-bold"
                                                title="Download Contract PDF"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                                <span className="hidden sm:inline">Export PDF</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleDownloadWord}
                                                className="px-3 py-2 rounded-2xl bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/50 shadow-xs cursor-pointer transition-all flex items-center gap-1.5 text-xs font-bold"
                                                title="Download Word Document"
                                            >
                                                <FileSpreadsheet className="w-3.5 h-3.5" />
                                                <span className="hidden sm:inline">Export Word</span>
                                            </button>
                                        </>
                                    ) : (
                                        <>
                                            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800/50">
                                                <Lock className="w-3 h-3" />
                                                <span>Admin Locked</span>
                                            </span>
                                            <button
                                                type="button"
                                                disabled
                                                className="px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800/60 text-slate-400 border border-slate-200 dark:border-slate-700/60 cursor-not-allowed opacity-60 flex items-center gap-1.5 text-xs font-bold"
                                                title="Unlock with Admin password to export"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                                <span className="hidden sm:inline">Export PDF</span>
                                            </button>
                                            <button
                                                type="button"
                                                disabled
                                                className="px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800/60 text-slate-400 border border-slate-200 dark:border-slate-700/60 cursor-not-allowed opacity-60 flex items-center gap-1.5 text-xs font-bold"
                                                title="Unlock with Admin password to export"
                                            >
                                                <FileSpreadsheet className="w-3.5 h-3.5" />
                                                <span className="hidden sm:inline">Export Word</span>
                                            </button>
                                        </>
                                    )}
                                </>
                            )}

                            {!isContract && fileUrl && (
                                <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={doc.fileName}
                                    className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-pink-600 border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer transition-all flex items-center gap-1.5 text-xs font-bold"
                                    title="Download Document"
                                >
                                    <Download className="w-4 h-4" />
                                    <span className="hidden sm:inline">Download</span>
                                </a>
                            )}

                            <button
                                type="button"
                                onClick={() => setIsFullscreen(!isFullscreen)}
                                className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-pink-600 border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer transition-all hidden md:flex items-center"
                                title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                            >
                                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                            </button>

                            <button
                                type="button"
                                onClick={onClose}
                                className="p-2.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#1d1f2e] text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-white/80 dark:border-white/5 cursor-pointer transition-all"
                                title="Close"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Body */}
                    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
                        {isContract ? (
                            /* Contract & SOW PDF-Style View (Blurred + Admin Password Gate -> Clear PDF Sheet) */
                            <div className="space-y-4 animate-in fade-in duration-200">
                                {/* Top PDF Toolbar */}
                                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-2 rounded-2xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35)]">
                                    {isUnlocked ? (
                                        <>
                                            <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 lg:pb-0">
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedCategory("all")}
                                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                                                        selectedCategory === "all"
                                                            ? "bg-pink-600 text-white shadow-xs"
                                                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                                                    }`}
                                                >
                                                    All Elements (20)
                                                </button>
                                                {CONTRACT_CATEGORIES.map((cat) => (
                                                    <button
                                                        key={cat}
                                                        type="button"
                                                        onClick={() => setSelectedCategory(cat)}
                                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                                                            selectedCategory === cat
                                                                ? "bg-pink-600 text-white shadow-xs"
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
                                                    onClick={() => setPdfZoom((z) => Math.max(80, z - 10))}
                                                    className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-pink-600 border border-slate-200/80 dark:border-slate-700 cursor-pointer"
                                                    title="Zoom Out PDF"
                                                >
                                                    <ZoomOut className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPdfZoom(100)}
                                                    className="px-2 py-1 rounded-xl bg-white dark:bg-slate-800 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 cursor-pointer min-w-[46px]"
                                                    title="Reset PDF Zoom"
                                                >
                                                    {pdfZoom}%
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPdfZoom((z) => Math.min(120, z + 10))}
                                                    className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-pink-600 border border-slate-200/80 dark:border-slate-700 cursor-pointer"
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
                                                <span>Protected PDF Preview • Locked</span>
                                            </span>
                                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                                {doc.contractNumber || "AGR-2026-0001"} • 20 PMBOK Clauses
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* PDF Paper Desk + Blurred Gate */}
                                <div
                                    className={`relative rounded-2xl bg-[#dfe6f0] dark:bg-[#0d0f18] border border-slate-300/70 dark:border-white/10 p-4 sm:p-6 ${
                                        !isUnlocked ? "max-h-[560px] overflow-hidden" : "overflow-x-auto"
                                    }`}
                                >
                                    {/* A4 Paper PDF-Style Sheet */}
                                    <div
                                        aria-hidden={!isUnlocked}
                                        style={{ maxWidth: `${Math.round(794 * (pdfZoom / 100))}px` }}
                                        className={`w-full bg-white text-slate-900 mx-auto rounded-sm shadow-xl border border-slate-300/90 p-6 sm:p-10 space-y-5 transition-all duration-300 ${
                                            !isUnlocked ? "blur-[7px] select-none pointer-events-none opacity-90" : ""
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
                                                    {doc.contractNumber || "AGR-2026-0001"}
                                                </div>
                                                <div className="text-[10px] text-slate-500 mt-0.5">
                                                    Effective: {doc.effectiveDate || (doc.createdAt ? new Date(doc.createdAt).toLocaleDateString() : "Immediate")} · Valid Until: {doc.expirationDate || "Open / 1-Year Standard"}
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
                                                    {doc.status || "Active Agreement"}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-600 leading-relaxed">
                                                This Master Procurement Agreement &amp; Statement of Work ({doc.contractTitle || "Standard Supply Agreement"}) is executed between <strong>Airship Express Logistics Corp.</strong> (&quot;Buyer&quot;) and <strong>{doc.supplierName || "Supplier"}</strong> (&quot;Seller&quot;). Both parties agree to the 20 statutory procurement specifications, operational baselines, commercial terms, and governance standards set forth below pursuant to PMBOK and ISO 10845 procurement guidelines.
                                            </p>
                                        </div>

                                        {/* 3. Buyer & Seller Cards */}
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
                                                    Authorized Officer: {doc.signatories?.buyer?.name || "Procurement Division"}
                                                </div>
                                            </div>

                                            <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
                                                <div className="text-[9px] font-black uppercase tracking-wider text-pink-600">
                                                    SELLER (ACCREDITED SUPPLIER)
                                                </div>
                                                <div className="text-xs font-extrabold text-slate-900 truncate">
                                                    {doc.supplierName || "Accredited Vendor"}
                                                </div>
                                                <div className="text-[10px] text-slate-600 truncate">
                                                    Rep: {doc.supplierContact || doc.signatories?.seller?.name || "Authorized Representative"} · {doc.supplierPhone || doc.supplierEmail || "Contact on File"}
                                                </div>
                                                <div className="text-[10px] text-slate-600 truncate">
                                                    Category: {doc.supplierCategory || "Registered Commercial Supplier"}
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
                                                        (elem) => !isUnlocked || selectedCategory === "all" || elem.category === selectedCategory
                                                    ).map((elem, idx) => {
                                                        const clauseText = doc.contractTerms?.[elem.key] || "";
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
                                                            {doc.signatories?.buyer?.name || "Airship Express Procurement Officer"}
                                                        </div>
                                                        <div className="text-[10px] text-slate-500">
                                                            {doc.signatories?.buyer?.title || "Head of Procurement & Supply Chain"}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="p-3.5 rounded-sm border border-slate-300 bg-white space-y-6">
                                                    <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 truncate">
                                                        FOR SELLER: {(doc.supplierName || "SUPPLIER").toUpperCase()}
                                                    </div>
                                                    <div>
                                                        <div className="border-b border-slate-400 w-4/5 mb-1.5" />
                                                        <div className="text-xs font-bold text-slate-900">
                                                            {doc.signatories?.seller?.name || doc.supplierContact || doc.supplierName || "Authorized Representative"}
                                                        </div>
                                                        <div className="text-[10px] text-slate-500">
                                                            {doc.signatories?.seller?.title || "Authorized Representative"}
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

                                    {/* Floating Admin Password Gate Overlay */}
                                    {!isUnlocked && (
                                        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/20 dark:bg-black/40 backdrop-blur-[2px]">
                                            <div className="max-w-md w-full rounded-3xl p-6 bg-[#edf1f8] dark:bg-[#171926] border border-white/80 dark:border-white/10 shadow-[10px_10px_24px_rgba(15,23,42,0.22),-6px_-6px_18px_rgba(255,255,255,0.65)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.75)] space-y-4">
                                                {/* Header */}
                                                <div className="flex items-center gap-3.5">
                                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center shrink-0 shadow-[4px_4px_10px_rgba(219,39,119,0.38),-3px_-3px_8px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.65)]">
                                                        <Lock className="w-5 h-5" />
                                                    </div>
                                                    <div>
                                                        <h4 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                                                            Admin Verification Required
                                                        </h4>
                                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                                            Enter an Admin password to unblur and view the clear SOW PDF.
                                                        </p>
                                                    </div>
                                                </div>

                                                {/* Contract Summary Pill */}
                                                <div className="px-3.5 py-2.5 rounded-2xl bg-[#e6ecf5] dark:bg-[#121420] border border-white/60 dark:border-white/[0.04] shadow-[inset_2.5px_2.5px_6px_rgba(163,177,198,0.42),inset_-2.5px_-2.5px_6px_rgba(255,255,255,0.9)] dark:shadow-[inset_2.5px_2.5px_6px_rgba(0,0,0,0.7)] flex items-center justify-between gap-2 text-xs">
                                                    <span className="font-mono font-extrabold text-pink-600 dark:text-pink-400 truncate">
                                                        {doc.contractNumber || "AGR-2026-0001"}
                                                    </span>
                                                    <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                                        {doc.supplierName}
                                                    </span>
                                                </div>

                                                {/* Error / Lockout Alert */}
                                                {authError && (
                                                    <div
                                                        className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/50 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300"
                                                        role="alert"
                                                    >
                                                        <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                                                        <div className="flex-1">
                                                            <p className="font-semibold">{authError}</p>
                                                            {isLockedOut && remainingSeconds > 0 && (
                                                                <p className="mt-1 font-mono text-[11px] text-rose-800 dark:text-rose-200">
                                                                    Retry available in {remainingSeconds}s
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Password Form */}
                                                <form onSubmit={handleVerifyAdminPassword} className="space-y-4">
                                                    <div>
                                                        <label
                                                            htmlFor="sow-admin-password"
                                                            className="block text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5"
                                                        >
                                                            Admin Password
                                                        </label>
                                                        <div className="relative">
                                                            <input
                                                                id="sow-admin-password"
                                                                type={showPassword ? "text" : "password"}
                                                                value={adminPassword}
                                                                onChange={(e) => setAdminPassword(e.target.value)}
                                                                placeholder="Enter Admin account password..."
                                                                disabled={isVerifying || isLockedOut}
                                                                autoFocus
                                                                autoComplete="current-password"
                                                                className="w-full px-4 py-2.5 pr-10 rounded-2xl bg-[#e6ecf5] dark:bg-[#121420] border border-white/60 dark:border-white/[0.04] shadow-[inset_3px_3px_7px_rgba(163,177,198,0.45),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[inset_3px_3px_8px_rgba(0,0,0,0.7)] text-sm font-semibold text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-500/40 disabled:opacity-50"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowPassword((prev) => !prev)}
                                                                disabled={isVerifying || isLockedOut}
                                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 cursor-pointer"
                                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                                            >
                                                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center justify-end gap-2.5 pt-1">
                                                        <button
                                                            type="button"
                                                            onClick={onClose}
                                                            disabled={isVerifying}
                                                            className="px-4 py-2 rounded-2xl bg-[#edf1f8] dark:bg-[#1c1f30] border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_8px_rgba(163,177,198,0.42),-4px_-4px_8px_rgba(255,255,255,0.92)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.6)] text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 cursor-pointer disabled:opacity-50"
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button
                                                            type="submit"
                                                            disabled={isVerifying || isLockedOut || !adminPassword.trim()}
                                                            className="px-5 py-2 rounded-2xl bg-gradient-to-br from-pink-500 to-pink-600 hover:from-pink-500 hover:to-pink-500 text-white border border-pink-400/50 shadow-[4px_4px_10px_rgba(219,39,119,0.38),-3px_-3px_8px_rgba(255,255,255,0.85)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.65)] text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] transition-all"
                                                        >
                                                            {isVerifying ? (
                                                                <>
                                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                                    <span>Verifying...</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Unlock className="w-3.5 h-3.5" />
                                                                    <span>Unlock Clear PDF</span>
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
                        ) : (
                            /* Standard Document Viewer Container */
                            <>
                                {(doc.summary || doc.extractedData) && (
                                    <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131d] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.25)] space-y-2">
                                        <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                                            <Sparkles className="w-4 h-4 text-pink-500" />
                                            <span>Document Intelligence &amp; Key Details</span>
                                        </div>
                                        {doc.summary && (
                                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                                {doc.summary}
                                            </p>
                                        )}
                                    </div>
                                )}

                                <div className="w-full min-h-[420px] rounded-2xl bg-[#e6ecf5] dark:bg-[#0f1017] border border-slate-300/60 dark:border-white/[0.06] shadow-[inset_2px_2px_6px_rgba(166,175,195,0.35)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.6)] overflow-hidden flex items-center justify-center relative">
                                    {fileUrl ? (
                                        isPdf ? (
                                            <iframe
                                                src={`${fileUrl}#toolbar=1`}
                                                className="w-full h-full min-h-[500px] border-none"
                                                title={doc.fileName}
                                            />
                                        ) : isImage ? (
                                            <div className="p-4 max-h-[600px] overflow-auto flex items-center justify-center">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={fileUrl}
                                                    alt={doc.fileName}
                                                    className="max-h-[550px] max-w-full object-contain rounded-xl shadow-md"
                                                />
                                            </div>
                                        ) : (
                                            <div className="p-8 text-center space-y-3">
                                                <div className="w-14 h-14 rounded-2xl bg-pink-500/10 text-pink-500 flex items-center justify-center mx-auto">
                                                    <FileText className="w-7 h-7" />
                                                </div>
                                                <div>
                                                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                                                        {doc.fileName}
                                                    </h4>
                                                    <p className="text-xs text-slate-500 mt-1">
                                                        This file format cannot be displayed directly in the browser preview.
                                                    </p>
                                                </div>
                                                <a
                                                    href={fileUrl}
                                                    download={doc.fileName}
                                                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-bold transition-all shadow-md shadow-pink-500/20"
                                                >
                                                    <Download className="w-4 h-4" />
                                                    <span>Download to View File</span>
                                                </a>
                                            </div>
                                        )
                                    ) : (
                                        <div className="p-8 text-center text-slate-400 text-xs">
                                            <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
                                            No document file URL available.
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="p-4 sm:px-6 border-t border-slate-300/80 dark:border-white/10 bg-[#ebf0f7] dark:bg-[#131522] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 shrink-0">
                        <div className="flex items-center gap-2">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>
                                Recorded on {doc.createdAt ? new Date(doc.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "N/A"}
                            </span>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="px-5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold transition-all cursor-pointer"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
