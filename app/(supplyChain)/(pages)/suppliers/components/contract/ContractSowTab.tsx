// app/(supplyChain)/(pages)/suppliers/components/contract/ContractSowTab.tsx
"use client";

import React, { useState, useMemo } from "react";
import {
    FileText,
    Download,
    RefreshCw,
    Sparkles,
    CheckCircle2,
    Calendar,
    Building2,
    ShieldCheck,
    ChevronDown,
    ChevronRight,
    Edit3,
    FileCheck2,
    RotateCcw,
    Scale,
    FileSpreadsheet,
    HelpCircle,
    UserCheck,
    Maximize2,
    X,
} from "lucide-react";
import { toast } from "sonner";
import Portal from "../../../../components/client/Portal";
import {
    ContractTerms,
    ContractSignatories,
    CONTRACT_ELEMENTS,
    CONTRACT_CATEGORIES,
    ContractCategory,
    buildContractFromQuotation,
    getDefaultContractTerms,
} from "../../utils/contractElements";
import {
    exportContractPdf,
    exportContractWord,
} from "../../utils/contractExport";

interface ContractSowTabProps {
    supplier: any;
    quote: any;
    formData: any;
    otherProducts: any[];
    contractTerms: ContractTerms;
    setContractTerms: React.Dispatch<React.SetStateAction<ContractTerms>>;
    contractNumber: string;
    setContractNumber: (num: string) => void;
    effectiveDate: string;
    setEffectiveDate: (date: string) => void;
    expirationDate: string;
    setExpirationDate: (date: string) => void;
    signatories: ContractSignatories;
    setSignatories: React.Dispatch<React.SetStateAction<ContractSignatories>>;
}

export function ContractSowTab({
    supplier,
    quote,
    formData,
    otherProducts,
    contractTerms,
    setContractTerms,
    contractNumber,
    setContractNumber,
    effectiveDate,
    setEffectiveDate,
    expirationDate,
    setExpirationDate,
    signatories,
    setSignatories,
}: ContractSowTabProps) {
    // Collapsed state for categories
    const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
    const [activeFilterCategory, setActiveFilterCategory] = useState<string>("All");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Full-screen clause editor modal state
    const [fullEditClause, setFullEditClause] = useState<{
        key: keyof ContractTerms;
        number: number;
        label: string;
        description: string;
        category: string;
    } | null>(null);
    const [fullEditDraft, setFullEditDraft] = useState<string>("");

    const openFullEditor = (el: {
        key: keyof ContractTerms;
        number: number;
        label: string;
        description: string;
        category: string;
    }) => {
        setFullEditClause(el);
        setFullEditDraft(contractTerms[el.key] || "");
    };

    const saveFullEditor = () => {
        if (fullEditClause) {
            handleTermChange(fullEditClause.key, fullEditDraft);
            toast.success(`Updated Clause #${fullEditClause.number}: ${fullEditClause.label}`);
            setFullEditClause(null);
        }
    };

    // Toggle collapse
    const toggleCategory = (cat: string) => {
        setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
    };

    // Calculate completed count
    const completedCount = useMemo(() => {
        return CONTRACT_ELEMENTS.filter((el) => {
            const val = contractTerms[el.key];
            return typeof val === "string" && val.trim().length > 0;
        }).length;
    }, [contractTerms]);

    // Handle term change
    const handleTermChange = (key: keyof ContractTerms, value: string) => {
        setContractTerms((prev) => ({
            ...prev,
            [key]: value,
        }));
    };

    // Re-sync from Quotation
    const handleResyncFromQuote = () => {
        const freshTerms = buildContractFromQuotation(supplier, quote, formData, otherProducts);
        setContractTerms(freshTerms);
        toast.success("All 20 contract clauses re-synchronized from Quotation & Supplier profile!");
    };

    // Reset to Standard Procurement Defaults
    const handleResetDefaults = () => {
        const defaultTerms = getDefaultContractTerms();
        setContractTerms(defaultTerms);
        toast.info("Contract terms reset to ISO 10845 standard procurement baselines.");
    };

    // Download PDF handler
    const handleDownloadPdf = async () => {
        await exportContractPdf({
            contractNumber: contractNumber || "AGR-2026-0001",
            supplierName: formData.name || supplier?.name || "Supplier",
            supplierContact: formData.contact_person || supplier?.contact_person,
            supplierPhone: formData.phone || supplier?.phone,
            supplierEmail: formData.email || supplier?.email,
            supplierAddress: formData.location || supplier?.location,
            effectiveDate,
            expirationDate,
            terms: contractTerms,
            signatories,
        });
    };

    // Download Word handler
    const handleDownloadWord = async () => {
        await exportContractWord({
            contractNumber: contractNumber || "AGR-2026-0001",
            supplierName: formData.name || supplier?.name || "Supplier",
            supplierContact: formData.contact_person || supplier?.contact_person,
            supplierPhone: formData.phone || supplier?.phone,
            supplierEmail: formData.email || supplier?.email,
            supplierAddress: formData.location || supplier?.location,
            effectiveDate,
            expirationDate,
            terms: contractTerms,
            signatories,
        });
    };

    // Filter elements
    const filteredElements = useMemo(() => {
        return CONTRACT_ELEMENTS.filter((el) => {
            if (activeFilterCategory !== "All" && el.category !== activeFilterCategory) {
                return false;
            }
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase();
                const matchLabel = el.label.toLowerCase().includes(q);
                const matchDesc = el.description.toLowerCase().includes(q);
                const matchVal = (contractTerms[el.key] || "").toLowerCase().includes(q);
                return matchLabel || matchDesc || matchVal;
            }
            return true;
        });
    }, [activeFilterCategory, searchQuery, contractTerms]);

    // Group elements by category
    const groupedElements = useMemo(() => {
        const groups: Record<ContractCategory, typeof CONTRACT_ELEMENTS> = {
            "Scope & Schedule": [],
            "Commercial & Financial": [],
            "Quality & Risk Management": [],
            "Governance & Legal": [],
        };
        filteredElements.forEach((el) => {
            if (groups[el.category]) {
                groups[el.category].push(el);
            }
        });
        return groups;
    }, [filteredElements]);

    return (
        <div className="space-y-5 animate-in fade-in duration-200">
            {/* Header / Control Bar */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center shrink-0 shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.4)]">
                        <Scale className="w-6 h-6" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-black text-base text-slate-900 dark:text-white">
                                PMBOK &amp; ISO 10845 Contract &amp; SOW Table
                            </h4>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-[#e4eaf3] dark:bg-[#10121c] text-pink-600 dark:text-pink-400 border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35)]">
                                {completedCount}/20 Clauses Complete
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Auto-filled from quotation #{quote?.request_number || quote?.quotation_number || "REF"} and commercial parameters. Fully editable for formal activation.
                        </p>
                    </div>
                </div>

                {/* Export & Action Buttons */}
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={handleResyncFromQuote}
                        className="px-3 py-2 rounded-2xl bg-[#ebf0f7] dark:bg-[#1a1c2d] text-slate-700 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_5px_rgba(163,177,198,0.35)] dark:shadow-[-1px_-1px_3px_rgba(255,255,255,0.03),_2px_2px_5px_rgba(0,0,0,0.5)] font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                        title="Re-populate terms from quotation line items and commercial parameters"
                    >
                        <RefreshCw className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                        Re-sync Quote
                    </button>
                    <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="px-3 py-2 rounded-2xl bg-[#ebf0f7] dark:bg-[#1a1c2d] text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_5px_rgba(163,177,198,0.35)] dark:shadow-[-1px_-1px_3px_rgba(255,255,255,0.03),_2px_2px_5px_rgba(0,0,0,0.5)] font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                        title="Reset all clauses to standard procurement baseline"
                    >
                        <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                        Reset
                    </button>
                    <button
                        type="button"
                        onClick={handleDownloadPdf}
                        className="px-3.5 py-2 rounded-2xl bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-[0_3px_10px_rgba(236,72,153,0.35)] transition-all cursor-pointer active:scale-95"
                    >
                        <Download className="w-3.5 h-3.5" />
                        PDF Contract
                    </button>
                    <button
                        type="button"
                        onClick={handleDownloadWord}
                        className="px-3.5 py-2 rounded-2xl bg-gradient-to-r from-indigo-500 to-blue-600 hover:from-indigo-600 hover:to-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-[0_3px_10px_rgba(59,130,246,0.35)] transition-all cursor-pointer active:scale-95"
                    >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Word (.doc)
                    </button>
                </div>
            </div>

            {/* Contract Metadata & Signatories Quick Config Bar */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)] grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Contract Number
                    </label>
                    <input
                        type="text"
                        value={contractNumber}
                        onChange={(e) => setContractNumber(e.target.value)}
                        placeholder="AGR-2026-0001"
                        className="w-full px-3.5 py-2 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_2px_2px_4px_rgba(163,177,198,0.35),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40"
                    />
                </div>
                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Effective Date
                    </label>
                    <input
                        type="date"
                        value={effectiveDate}
                        onChange={(e) => setEffectiveDate(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_2px_2px_4px_rgba(163,177,198,0.35),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40"
                    />
                </div>
                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Expiration Date
                    </label>
                    <input
                        type="date"
                        value={expirationDate}
                        onChange={(e) => setExpirationDate(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_2px_2px_4px_rgba(163,177,198,0.35),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40"
                    />
                </div>
                <div>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Seller Signatory Name
                    </label>
                    <input
                        type="text"
                        value={signatories.seller.name}
                        onChange={(e) =>
                            setSignatories((prev) => ({
                                ...prev,
                                seller: { ...prev.seller, name: e.target.value },
                            }))
                        }
                        placeholder={formData.contact_person || "Authorized Representative"}
                        className="w-full px-3.5 py-2 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_2px_2px_4px_rgba(163,177,198,0.35),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40"
                    />
                </div>
            </div>

            {/* Filter Tabs & Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-white/70 dark:border-white/5 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] overflow-x-auto">
                    <button
                        type="button"
                        onClick={() => setActiveFilterCategory("All")}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                            activeFilterCategory === "All"
                                ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-xs"
                                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        }`}
                    >
                        All (20)
                    </button>
                    {CONTRACT_CATEGORIES.map((cat) => (
                        <button
                            key={cat}
                            type="button"
                            onClick={() => setActiveFilterCategory(cat)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeFilterCategory === cat
                                    ? "bg-gradient-to-r from-pink-500 to-rose-600 text-white shadow-xs"
                                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                            }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>

                <div className="w-full sm:w-64">
                    <input
                        type="text"
                        placeholder="Search clause keywords..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-2xl text-xs bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_2px_2px_4px_rgba(163,177,198,0.35),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40"
                    />
                </div>
            </div>

            {/* The 20 Elements Grouped Table */}
            <div className="space-y-4">
                {CONTRACT_CATEGORIES.map((category) => {
                    const elementsInCat = groupedElements[category];
                    if (!elementsInCat || elementsInCat.length === 0) return null;

                    const isCollapsed = !!collapsedCategories[category];

                    return (
                        <div
                            key={category}
                            className="rounded-3xl border border-white/80 dark:border-white/10 bg-[#ebf0f7] dark:bg-[#161826] overflow-hidden shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)]"
                        >
                            {/* Category Accordion Header */}
                            <button
                                type="button"
                                onClick={() => toggleCategory(category)}
                                className="w-full px-4 sm:px-5 py-3.5 bg-[#e4eaf3]/80 dark:bg-[#121420] border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between text-left hover:bg-[#dfe6f1] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                            >
                                <div className="flex items-center gap-2.5">
                                    <span className="w-6 h-6 rounded-xl bg-pink-600 text-white flex items-center justify-center text-xs font-black shadow-xs">
                                        {elementsInCat.length}
                                    </span>
                                    <h5 className="font-black text-sm text-slate-900 dark:text-white">
                                        {category}
                                    </h5>
                                </div>
                                <div className="flex items-center gap-2 text-slate-400">
                                    <span className="text-[11px] font-medium hidden sm:inline">
                                        {isCollapsed ? "Expand" : "Collapse"}
                                    </span>
                                    {isCollapsed ? (
                                        <ChevronRight className="w-4 h-4" />
                                    ) : (
                                        <ChevronDown className="w-4 h-4" />
                                    )}
                                </div>
                            </button>

                            {/* Category Elements Body */}
                            {!isCollapsed && (
                                <div className="divide-y divide-slate-200/70 dark:divide-white/5">
                                    {elementsInCat.map((el) => {
                                        const currentValue = contractTerms[el.key] || "";
                                        const isFilled = currentValue.trim().length > 0;

                                        return (
                                            <div
                                                key={el.key}
                                                className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-3.5 hover:bg-white/25 dark:hover:bg-white/[0.015] transition-colors"
                                            >
                                                {/* Left column: Number, Label, Guidelines */}
                                                <div className="lg:col-span-4 flex flex-col justify-start">
                                                    <div className="flex items-center gap-2">
                                                        <span className="w-6 h-6 rounded-xl bg-[#e4eaf3] dark:bg-[#10121c] text-slate-700 dark:text-slate-300 border border-white/70 dark:border-white/10 shadow-[inset_1px_1px_2px_rgba(163,177,198,0.35)] text-[11px] font-black flex items-center justify-center shrink-0">
                                                            {el.number}
                                                        </span>
                                                        <span className="font-bold text-xs text-slate-900 dark:text-white leading-snug">
                                                            {el.label}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed pl-8">
                                                        {el.description}
                                                    </p>
                                                    <div className="pl-8 mt-2 flex items-center gap-1.5">
                                                        {isFilled ? (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                                                <CheckCircle2 className="w-3 h-3" /> Configured
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                                                                Pending
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Right column: Editable Textarea + Edit in Full button */}
                                                <div className="lg:col-span-8 flex flex-col gap-1.5">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                            Clause Content
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => openFullEditor(el)}
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold text-pink-600 dark:text-pink-400 bg-[#ebf0f7] dark:bg-[#1a1c2d] border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_5px_rgba(163,177,198,0.35)] dark:shadow-[-1px_-1px_3px_rgba(255,255,255,0.03),_2px_2px_5px_rgba(0,0,0,0.5)] hover:text-pink-700 cursor-pointer active:scale-95 transition-all"
                                                            title={`Edit "${el.label}" in full view`}
                                                        >
                                                            <Maximize2 className="w-3 h-3" />
                                                            <span>Edit in Full</span>
                                                        </button>
                                                    </div>
                                                    <textarea
                                                        rows={Math.max(3, Math.min(8, currentValue.split("\n").length + 1))}
                                                        value={currentValue}
                                                        onChange={(e) => handleTermChange(el.key, e.target.value)}
                                                        placeholder={`Enter or customize ${el.label}...`}
                                                        className="w-full px-3.5 py-2.5 text-xs rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_2px_2px_5px_rgba(163,177,198,0.4),_inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65)] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-pink-500/40 transition-all resize-y leading-relaxed font-sans"
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Bottom Signatories Review Box */}
            <div className="p-4 sm:p-5 rounded-3xl bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_4px_10px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.5)]">
                <div className="flex items-center gap-2 mb-3">
                    <UserCheck className="w-4 h-4 text-pink-600" />
                    <h5 className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider">
                        Signatories &amp; Authorization
                    </h5>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-4 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] space-y-2">
                        <span className="text-[10px] font-black uppercase text-pink-600 dark:text-pink-400">
                            Buyer Authority
                        </span>
                        <div>
                            <span className="text-slate-500 block text-[10px]">Officer Name:</span>
                            <input
                                type="text"
                                value={signatories.buyer.name}
                                onChange={(e) =>
                                    setSignatories((prev) => ({
                                        ...prev,
                                        buyer: { ...prev.buyer, name: e.target.value },
                                    }))
                                }
                                className="w-full px-3 py-1.5 rounded-xl bg-[#ebf0f7] dark:bg-[#161826] border border-slate-300/70 dark:border-white/10 text-xs font-semibold text-slate-900 dark:text-white"
                            />
                        </div>
                        <div>
                            <span className="text-slate-500 block text-[10px]">Title:</span>
                            <input
                                type="text"
                                value={signatories.buyer.title}
                                onChange={(e) =>
                                    setSignatories((prev) => ({
                                        ...prev,
                                        buyer: { ...prev.buyer, title: e.target.value },
                                    }))
                                }
                                className="w-full px-3 py-1.5 rounded-xl bg-[#ebf0f7] dark:bg-[#161826] border border-slate-300/70 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-300"
                            />
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-white/70 dark:border-white/10 shadow-[inset_1.5px_1.5px_3px_rgba(163,177,198,0.35),_inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] space-y-2">
                        <span className="text-[10px] font-black uppercase text-pink-600 dark:text-pink-400">
                            Seller Authority
                        </span>
                        <div>
                            <span className="text-slate-500 block text-[10px]">Representative Name:</span>
                            <input
                                type="text"
                                value={signatories.seller.name}
                                onChange={(e) =>
                                    setSignatories((prev) => ({
                                        ...prev,
                                        seller: { ...prev.seller, name: e.target.value },
                                    }))
                                }
                                className="w-full px-3 py-1.5 rounded-xl bg-[#ebf0f7] dark:bg-[#161826] border border-slate-300/70 dark:border-white/10 text-xs font-semibold text-slate-900 dark:text-white"
                            />
                        </div>
                        <div>
                            <span className="text-slate-500 block text-[10px]">Title:</span>
                            <input
                                type="text"
                                value={signatories.seller.title}
                                onChange={(e) =>
                                    setSignatories((prev) => ({
                                        ...prev,
                                        seller: { ...prev.seller, title: e.target.value },
                                    }))
                                }
                                className="w-full px-3 py-1.5 rounded-xl bg-[#ebf0f7] dark:bg-[#161826] border border-slate-300/70 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-slate-300"
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Full-Size Clause Textarea Modal */}
            {fullEditClause && (
                <Portal>
                    <div
                        className="fixed inset-0 z-[10050] bg-slate-950/75 dark:bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150"
                        onClick={() => setFullEditClause(null)}
                    >
                        <div
                            className="w-full max-w-4xl h-[85vh] bg-[#ebf0f7] dark:bg-[#141624] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-none flex flex-col overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="p-4 sm:px-6 sm:py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-pink-500 to-rose-600 text-white text-xs font-black flex items-center justify-center shrink-0 shadow-sm">
                                        {fullEditClause.number}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h4 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                                                {fullEditClause.label}
                                            </h4>
                                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#e4eaf3] dark:bg-[#10121c] text-pink-600 dark:text-pink-400">
                                                {fullEditClause.category}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                            {fullEditClause.description}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setFullEditClause(null)}
                                    className="w-9 h-9 rounded-2xl bg-[#ebf0f7] dark:bg-[#161826] text-slate-500 hover:text-rose-600 flex items-center justify-center border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_5px_rgba(163,177,198,0.35)] cursor-pointer shrink-0"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="flex-1 p-4 sm:p-6 flex flex-col min-h-0">
                                <textarea
                                    autoFocus
                                    value={fullEditDraft}
                                    onChange={(e) => setFullEditDraft(e.target.value)}
                                    placeholder={`Write or customize ${fullEditClause.label}...`}
                                    className="w-full flex-1 p-4 sm:p-5 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-300/70 dark:border-white/10 shadow-[inset_3px_3px_7px_rgba(163,177,198,0.4),_inset_-3px_-3px_7px_rgba(255,255,255,0.85)] dark:shadow-[inset_3px_3px_8px_rgba(0,0,0,0.65)] text-xs sm:text-sm text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-pink-500/40 resize-none"
                                />
                            </div>

                            <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
                                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    {fullEditDraft.length} characters • {fullEditDraft.trim() ? fullEditDraft.trim().split(/\s+/).length : 0} words
                                </span>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setFullEditClause(null)}
                                        className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-[#ebf0f7] dark:bg-[#161826] border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_5px_rgba(163,177,198,0.35)] cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        onClick={saveFullEditor}
                                        className="px-5 py-2 rounded-2xl text-xs font-bold text-white bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 shadow-[0_3px_10px_rgba(236,72,153,0.35)] flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                                    >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>Apply Changes</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </Portal>
            )}
        </div>
    );
}

