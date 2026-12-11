// app/(supplyChain)/(pages)/procurement/components/SetSupplierMeetingModal.tsx
"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { 
    Calendar, 
    Clock, 
    Video, 
    MapPin, 
    Phone, 
    Mail, 
    User, 
    Building2, 
    FileText, 
    Send, 
    X, 
    CheckCircle2, 
    RefreshCw, 
    AlertCircle, 
    Link2, 
    Copy, 
    Check, 
    Layers,
    ExternalLink,
    Clipboard,
    Trash2,
    Search,
    ChevronDown
} from "lucide-react";
import { toast } from "sonner";
import Portal from "../../../components/client/Portal";
import { useConfirm } from "../../../components/ui/ConfirmModal";
import { user } from "../../../lib/services/Class/user";
import { supabase } from "../../../lib/services/client/supabase";
import { scheduleSupplierMeetingAction, removeSupplierMeetingAction } from "../server/meeting-actions";

export interface SetSupplierMeetingModalProps {
    isOpen: boolean;
    onClose: () => void;
    meeting?: any | null; // Existing meeting to update/remove
    supplier?: {
        id?: number | string;
        dbSupplierId?: number;
        name: string;
        email?: string;
        phone?: string;
        contact_person?: string;
    } | null;
    group?: {
        requestId?: string;
        requestNumber?: string;
        itemName?: string;
        department?: string;
        category?: string;
    } | null;
    initialQuote?: {
        id?: number;
        total_amount?: number;
        lead_time_days?: string;
    } | null;
    onMeetingScheduled?: (result: any) => void;
    onMeetingRemoved?: (meetingId: string) => void;
    allowSupplierSelection?: boolean;
}

export function SetSupplierMeetingModal({
    isOpen,
    onClose,
    meeting,
    supplier,
    group,
    initialQuote,
    onMeetingScheduled,
    onMeetingRemoved,
    allowSupplierSelection,
}: SetSupplierMeetingModalProps) {
    const [supplierName, setSupplierName] = useState("");
    const [supplierEmail, setSupplierEmail] = useState("");
    const [contactPerson, setContactPerson] = useState("");
    const [contactPhone, setContactPhone] = useState("");
    const [title, setTitle] = useState("");
    const [meetingType, setMeetingType] = useState<"Video Conference" | "On-Site / In-Person" | "Phone Call">("Video Conference");
    const [meetingDate, setMeetingDate] = useState("");
    const [startTime, setStartTime] = useState("10:00");
    const [duration, setDuration] = useState("45 mins");
    const [meetingLink, setMeetingLink] = useState("");
    const [location, setLocation] = useState("");
    const [agenda, setAgenda] = useState("");
    const [internalNotes, setInternalNotes] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isRemoving, setIsRemoving] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);

    // Searchable supplier selector states (used in /suppliers?tab=meetings)
    const [availableSuppliers, setAvailableSuppliers] = useState<any[]>([]);
    const [isLoadingSuppliers, setIsLoadingSuppliers] = useState(false);
    const [supplierSearchQuery, setSupplierSearchQuery] = useState("");
    const [supplierStatusFilter, setSupplierStatusFilter] = useState<"all" | "active" | "inactive">("all");
    const [selectedSupplierFromList, setSelectedSupplierFromList] = useState<any | null>(null);
    const { confirm } = useConfirm();

    // Fetch suppliers directory when searchable selection is enabled
    useEffect(() => {
        if (isOpen && allowSupplierSelection && !meeting) {
            let isMounted = true;
            const fetchSuppliersList = async () => {
                setIsLoadingSuppliers(true);
                try {
                    const { data, error } = await supabase
                        .from("suppliers")
                        .select("id, name, email, phone, contact_person, category, location, is_active")
                        .order("name", { ascending: true });
                    if (error) throw error;
                    if (isMounted && data) {
                        setAvailableSuppliers(data);
                        if (supplier?.id || supplier?.name) {
                            const matched = data.find((s) => 
                                (supplier.id && (s.id === supplier.id || s.id === Number(supplier.id))) ||
                                (supplier.name && s.name.toLowerCase() === supplier.name.toLowerCase())
                            );
                            if (matched) {
                                setSelectedSupplierFromList(matched);
                            } else if (supplier.name) {
                                setSelectedSupplierFromList({ ...supplier });
                            }
                        }
                    }
                } catch (err) {
                    console.error("Error loading suppliers for meeting selector:", err);
                } finally {
                    if (isMounted) setIsLoadingSuppliers(false);
                }
            };
            fetchSuppliersList();
            return () => { isMounted = false; };
        } else if (!isOpen) {
            setSelectedSupplierFromList(null);
            setSupplierSearchQuery("");
        }
    }, [isOpen, allowSupplierSelection, meeting, supplier]);

    // Filter suppliers by query and status
    const filteredSuppliers = useMemo(() => {
        return availableSuppliers.filter((s) => {
            if (supplierStatusFilter === "active" && s.is_active === false) return false;
            if (supplierStatusFilter === "inactive" && s.is_active !== false) return false;

            if (!supplierSearchQuery.trim()) return true;
            const q = supplierSearchQuery.toLowerCase().trim();
            return (
                (s.name && s.name.toLowerCase().includes(q)) ||
                (s.category && s.category.toLowerCase().includes(q)) ||
                (s.contact_person && s.contact_person.toLowerCase().includes(q)) ||
                (s.email && s.email.toLowerCase().includes(q)) ||
                (s.phone && s.phone.toLowerCase().includes(q))
            );
        });
    }, [availableSuppliers, supplierSearchQuery, supplierStatusFilter]);

    const handleSelectSupplier = (s: any) => {
        setSelectedSupplierFromList(s);
        setSupplierName(s.name || "");
        setSupplierEmail(s.email || "");
        setContactPerson(s.contact_person || "");
        setContactPhone(s.phone || "");
        setSupplierSearchQuery("");

        setTitle((prev) => {
            if (!prev || prev.includes("Procurement Sourcing & Supply Discussion") || prev.includes("Quotation & Terms Clarification")) {
                return `Procurement Sourcing & Supply Discussion - ${s.name || "Vendor"}`;
            }
            return prev;
        });
    };

    const handleClearSelectedSupplier = () => {
        setSelectedSupplierFromList(null);
        setSupplierName("");
        setSupplierEmail("");
        setContactPerson("");
        setContactPhone("");
        setSupplierSearchQuery("");
    };

    // Initialize values when modal opens (prefill from existing meeting if editing)
    useEffect(() => {
        if (isOpen) {
            if (meeting) {
                // Editing an existing meeting
                setSupplierName(meeting.supplier_name || supplier?.name || "");
                setSupplierEmail(meeting.supplier_email || supplier?.email || "");
                setContactPerson(meeting.contact_person || supplier?.contact_person || "");
                setContactPhone(meeting.contact_phone || supplier?.phone || "");
                setTitle(meeting.title || "");
                setMeetingDate(meeting.meeting_date || "");
                setStartTime(meeting.start_time || "10:00");
                setDuration(meeting.duration || "45 mins");
                setMeetingType(meeting.meeting_type || "Video Conference");
                setMeetingLink(meeting.meeting_link || "");
                setLocation(meeting.location || "Airship Express Central Warehouse Logistics Hub - Conference Room 2");
                setAgenda(meeting.agenda || "");
                setInternalNotes(meeting.internal_notes || "");
            } else {
                // Setting a new meeting
                const sName = supplier?.name || "";
                const sEmail = supplier?.email || "";
                const sContact = supplier?.contact_person || "";
                const sPhone = supplier?.phone || "";
                const reqNum = group?.requestNumber || "";
                const iName = group?.itemName || "";

                setSupplierName(sName);
                setSupplierEmail(sEmail);
                setContactPerson(sContact);
                setContactPhone(sPhone);

                if (iName) {
                    setTitle(`Quotation & Terms Clarification for ${iName} - ${sName || "Supplier"}`);
                } else {
                    setTitle(`Procurement Sourcing & Supply Discussion - ${sName || "Vendor"}`);
                }

                const tomorrow = new Date();
                tomorrow.setDate(tomorrow.getDate() + 1);
                const yyyy = tomorrow.getFullYear();
                const mm = String(tomorrow.getMonth() + 1).padStart(2, "0");
                const dd = String(tomorrow.getDate()).padStart(2, "0");
                setMeetingDate(`${yyyy}-${mm}-${dd}`);

                setStartTime("10:00");
                setDuration("45 mins");
                setMeetingType("Video Conference");
                setMeetingLink("");
                setLocation("Airship Express Central Warehouse Logistics Hub - Conference Room 2");

                const defaultAgendaBullets = [
                    `1. Review submitted proposal and quotation specifications${reqNum ? ` for ${reqNum}` : ""}.`,
                    `2. Verify material compliance, warranty guarantees, and manufacturer certificates.`,
                    `3. Discuss expected production lead times, delivery milestones, and batch shipments.`,
                    `4. Finalize unit pricing, volume discounts, and payment terms (Net 30 / COD).`,
                    `5. Outline next steps for Purchase Order issuance or agreement signing.`
                ].join("\n");
                setAgenda(defaultAgendaBullets);

                setInternalNotes(`Scheduled from Procurement Stage 3 Quotation Evaluation.`);
            }
        }
    }, [isOpen, meeting, supplier, group, initialQuote]);

    // Lock background scroll & support Escape to close
    useEffect(() => {
        if (!isOpen) return;

        const prevBodyOverflow = document.body.style.overflow;
        const prevHtmlOverflow = document.documentElement.style.overflow;
        document.body.style.overflow = "hidden";
        document.documentElement.style.overflow = "hidden";
        const lenis = (window as unknown as { __lenis?: { stop?: () => void; start?: () => void } }).__lenis;
        lenis?.stop?.();

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !isSubmitting && !isRemoving) {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            document.body.style.overflow = prevBodyOverflow;
            document.documentElement.style.overflow = prevHtmlOverflow;
            lenis?.start?.();
        };
    }, [isOpen, isSubmitting, isRemoving, onClose]);

    if (!isOpen) return null;

    // Direct clipboard paste handler
    const handlePasteLink = async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text && text.trim()) {
                setMeetingLink(text.trim());
                toast.success("Meeting link pasted from clipboard!");
            } else {
                toast.error("Clipboard is empty.");
            }
        } catch {
            toast.info("Please paste the link directly into the input field (Ctrl+V).");
        }
    };

    const handleCopyLink = () => {
        if (!meetingLink) return;
        navigator.clipboard.writeText(meetingLink);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
        toast.success("Meeting link copied to clipboard!");
    };

    // Remove / Cancel meeting
    const handleRemoveMeeting = async () => {
        if (!meeting?.id) return;
        const confirmed = await confirm({
            title: "Cancel Scheduled Meeting",
            message: `Are you sure you want to cancel and remove this scheduled meeting with ${supplierName}?`,
            confirmText: "Remove Meeting",
            cancelText: "Keep Meeting",
            confirmVariant: "danger",
        });
        if (!confirmed) {
            return;
        }

        setIsRemoving(true);
        try {
            const res = await removeSupplierMeetingAction(meeting.id);
            if (res.success) {
                toast.success("Meeting has been removed.");
                onMeetingRemoved?.(meeting.id);
                onClose();
            } else {
                toast.error(res.error || "Failed to remove meeting.");
            }
        } catch (err: any) {
            toast.error(err.message || "Failed to remove meeting.");
        } finally {
            setIsRemoving(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (allowSupplierSelection && !meeting && !selectedSupplierFromList && !supplierName.trim()) {
            toast.error("Please search and select a supplier partner to schedule this meeting.");
            return;
        }

        if (!supplierEmail.trim()) {
            toast.error("Please provide the supplier's email address to send the invitation.");
            return;
        }
        if (!meetingDate || !startTime) {
            toast.error("Please specify the scheduled date and start time.");
            return;
        }
        if (!title.trim()) {
            toast.error("Please enter a meeting title.");
            return;
        }
        if (!agenda.trim()) {
            toast.error("Please outline the meeting agenda.");
            return;
        }
        if (meetingType === "Video Conference" && !meetingLink.trim()) {
            toast.error("Please paste your Google Meet, Zoom, or Teams video call link.");
            return;
        }

        setIsSubmitting(true);
        try {
            const organizerName = user.getName() || "Procurement Specialist";
            const organizerEmail = user.getEmail() || "procurement@airship-express.com";
            const resolvedSupplierId = selectedSupplierFromList?.id || supplier?.dbSupplierId || supplier?.id || meeting?.supplier_id || null;

            const result = await scheduleSupplierMeetingAction({
                meetingId: meeting?.id,
                supplierId: resolvedSupplierId,
                supplierName: supplierName.trim() || "Supplier Representative",
                supplierEmail: supplierEmail.trim(),
                contactPerson: contactPerson.trim() || undefined,
                contactPhone: contactPhone.trim() || undefined,
                title: title.trim(),
                meetingType,
                meetingDate,
                startTime,
                duration,
                timezone: "Asia/Manila (GMT+8)",
                meetingLink: meetingType === "Video Conference" ? meetingLink.trim() : undefined,
                location: meetingType === "On-Site / In-Person" ? location.trim() : undefined,
                agenda: agenda.trim(),
                internalNotes: internalNotes.trim() || undefined,
                requisitionId: group?.requestId || meeting?.requisition_id,
                requestNumber: group?.requestNumber || meeting?.request_number,
                itemName: group?.itemName || meeting?.item_name,
                quotationId: initialQuote?.id || meeting?.quotation_id || null,
                organizerId: user.getId() || null,
                organizerName,
                organizerEmail,
            });

            if (result.success) {
                toast.success(result.message || (meeting ? "Meeting updated successfully!" : "Meeting scheduled successfully!"));
                onMeetingScheduled?.(result);
                onClose();
            } else {
                toast.error(result.error || "Failed to save meeting.");
            }
        } catch (err: any) {
            console.error("Error submitting meeting:", err);
            toast.error(err.message || "An unexpected error occurred while scheduling the meeting.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const isBusy = isSubmitting || isRemoving;
    const isSaving = isSubmitting && !meeting;
    const isUpdating = isSubmitting && !!meeting;
    const isDeleting = isRemoving;

    return (
        <Portal>
            <div 
                className="fixed inset-0 bg-slate-950/65 dark:bg-black/80 backdrop-blur-md z-[120] flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200"
                onClick={!isBusy ? onClose : undefined}
            >
                <div 
                    className="relative w-full max-w-2xl bg-[#f0f3f8] dark:bg-[#161722] rounded-3xl border border-slate-200/80 dark:border-white/[0.08] shadow-none overflow-hidden my-auto flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Prominent Loading Overlay during Saving, Updating, or Deleting */}
                    {isBusy && (
                        <div className="absolute inset-0 z-50 bg-[#f0f3f8]/92 dark:bg-[#161722]/95 backdrop-blur-sm rounded-3xl flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-200 select-none">
                            <div className="relative mb-4">
                                <div className={`w-16 h-16 rounded-3xl flex items-center justify-center border ${
                                    isDeleting 
                                        ? "bg-rose-500/15 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/25" 
                                        : "bg-pink-500/15 dark:bg-pink-500/20 text-pink-600 dark:text-pink-400 border-pink-500/25"
                                }`}>
                                    <RefreshCw className={`w-8 h-8 animate-spin ${isDeleting ? "text-rose-600 dark:text-rose-400" : "text-pink-600 dark:text-pink-400"}`} />
                                </div>
                                {isDeleting ? (
                                    <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center">
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </div>
                                ) : (
                                    <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-pink-500 text-white flex items-center justify-center">
                                        <Calendar className="w-3.5 h-3.5" />
                                    </div>
                                )}
                            </div>

                            <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                <span>
                                    {isDeleting 
                                        ? "Deleting Meeting..." 
                                        : isUpdating 
                                        ? "Updating Meeting..." 
                                        : "Saving & Scheduling Meeting..."}
                                </span>
                            </h4>

                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-sm font-medium leading-relaxed">
                                {isDeleting 
                                    ? "Canceling scheduled session, clearing calendar sync, and updating supplier records..." 
                                    : isUpdating 
                                    ? "Saving modified schedule, updating video link, and notifying meeting participants..." 
                                    : "Registering meeting schedule, generating calendar invitation, and syncing with Supplier Portal..."}
                            </p>

                            <div className="mt-4 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#ebf0f7] dark:bg-[#12131b] border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-slate-200 text-xs font-bold">
                                <span className={`w-2 h-2 rounded-full animate-ping ${isDeleting ? "bg-rose-500" : "bg-pink-500"}`} />
                                <span className="text-[11px]">
                                    {isDeleting 
                                        ? "Removing meeting records..." 
                                        : isUpdating 
                                        ? "Applying updates..." 
                                        : "Sending notifications..."}
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Header */}
                    <div className="px-6 py-4 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0 bg-[#f0f3f8] dark:bg-[#161722]">
                        <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-11 h-11 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65)] text-pink-500 flex items-center justify-center shrink-0">
                                <Calendar className="w-5 h-5 stroke-[2.2]" />
                            </div>
                            <div className="min-w-0">
                                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap tracking-tight">
                                    <span>{meeting ? "Update Meeting with Supplier" : "Schedule Meeting with Supplier"}</span>
                                    {isDeleting ? (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40 flex items-center gap-1">
                                            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                            Deleting...
                                        </span>
                                    ) : isUpdating ? (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-100 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800/40 flex items-center gap-1">
                                            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                            Updating...
                                        </span>
                                    ) : isSaving ? (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-100 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800/40 flex items-center gap-1">
                                            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                            Saving...
                                        </span>
                                    ) : (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-500/10 text-pink-600 dark:text-pink-400 border border-pink-500/20">
                                            Stage 3 Negotiation
                                        </span>
                                    )}
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {meeting 
                                        ? "Update date, time, video link or cancel this scheduled meeting" 
                                        : "Send calendar invitation to vendor email & post notice in Supplier Portal"}
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isBusy}
                            aria-label="Close modal"
                            className="w-8 h-8 rounded-full bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 shrink-0"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Form Wrapper with Scrollable Body & Pinned Footer */}
                    <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
                        <div data-lenis-prevent className="p-5 sm:p-6 overflow-y-auto overscroll-contain flex-1 space-y-4 text-xs custom-scrollbar">
                            <fieldset disabled={isBusy} className="space-y-4 contents">
                                {/* 1. Supplier Partner & Contact Section */}
                                <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] space-y-3.5">
                                    {allowSupplierSelection && !meeting ? (
                                        <div className="space-y-2.5">
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                                    <Building2 className="w-3.5 h-3.5 text-pink-500" />
                                                    <span>Supplier Partner <span className="text-pink-600">*</span></span>
                                                </label>
                                                {!selectedSupplierFromList && (
                                                    <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                                                        Showing {filteredSuppliers.length} of {availableSuppliers.length} vendors
                                                    </span>
                                                )}
                                            </div>

                                            {selectedSupplierFromList || supplierName ? (
                                                <div className="p-3 rounded-xl bg-[#f0f3f8] dark:bg-[#161722] border border-pink-500/25 flex items-center justify-between gap-3 flex-wrap">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <div className="w-9 h-9 rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400 border border-pink-500/20 flex items-center justify-center shrink-0">
                                                            <Building2 className="w-4 h-4" />
                                                        </div>
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                                                    {selectedSupplierFromList?.name || supplierName}
                                                                </span>
                                                                {selectedSupplierFromList?.category && (
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-500/10 text-pink-600 dark:text-pink-400 border border-pink-500/20">
                                                                        {selectedSupplierFromList.category}
                                                                    </span>
                                                                )}
                                                                {selectedSupplierFromList?.is_active !== undefined && (
                                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                                        selectedSupplierFromList.is_active
                                                                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                                                                            : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20"
                                                                    }`}>
                                                                        {selectedSupplierFromList.is_active ? "Registered" : "Potential / Inactive"}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-3 mt-0.5 flex-wrap">
                                                                {contactPerson && <span>Contact: <strong>{contactPerson}</strong></span>}
                                                                {supplierEmail && <span>Email: <strong>{supplierEmail}</strong></span>}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={handleClearSelectedSupplier}
                                                        className="px-3 py-1.5 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] hover:text-pink-600 dark:hover:text-pink-400 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer ml-auto"
                                                    >
                                                        <RefreshCw className="w-3 h-3 text-pink-500" />
                                                        <span>Change</span>
                                                    </button>
                                                </div>
                                            ) : (
                                                <div className="space-y-2.5">
                                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                                        <div className="relative flex-1">
                                                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                                                            <input
                                                                type="text"
                                                                value={supplierSearchQuery}
                                                                onChange={(e) => setSupplierSearchQuery(e.target.value)}
                                                                placeholder="Search supplier by name, category, contact, email..."
                                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/70 dark:border-white/[0.07] rounded-xl pl-8.5 pr-8 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500"
                                                            />
                                                            {supplierSearchQuery && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setSupplierSearchQuery("")}
                                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                                                >
                                                                    <X className="w-3.5 h-3.5" />
                                                                </button>
                                                            )}
                                                        </div>

                                                        <div className="flex items-center gap-1 bg-[#e3e9f2] dark:bg-[#0d0e14] p-1 rounded-xl shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => setSupplierStatusFilter("all")}
                                                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                                                    supplierStatusFilter === "all"
                                                                        ? "bg-pink-500 text-white"
                                                                        : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                                                }`}
                                                            >
                                                                All ({availableSuppliers.length})
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setSupplierStatusFilter("active")}
                                                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                                                    supplierStatusFilter === "active"
                                                                        ? "bg-emerald-600 text-white"
                                                                        : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                                                }`}
                                                            >
                                                                Active ({availableSuppliers.filter(s => s.is_active).length})
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setSupplierStatusFilter("inactive")}
                                                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                                                    supplierStatusFilter === "inactive"
                                                                        ? "bg-amber-600 text-white"
                                                                        : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                                                }`}
                                                            >
                                                                Inactive ({availableSuppliers.filter(s => !s.is_active).length})
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                                                        {isLoadingSuppliers ? (
                                                            <div className="p-5 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                                                                <RefreshCw className="w-4 h-4 animate-spin text-pink-500" />
                                                                <span>Loading suppliers...</span>
                                                            </div>
                                                        ) : filteredSuppliers.length === 0 ? (
                                                            <div className="p-5 text-center text-xs text-slate-500 rounded-xl bg-[#f0f3f8] dark:bg-[#161722]">
                                                                No suppliers found matching &quot;{supplierSearchQuery}&quot;
                                                            </div>
                                                        ) : (
                                                            filteredSuppliers.map((s) => (
                                                                <div
                                                                    key={s.id}
                                                                    className="p-2.5 rounded-xl bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-3 transition-colors hover:border-pink-400/50"
                                                                >
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="flex items-center gap-2 flex-wrap">
                                                                            <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                                                                {s.name}
                                                                            </span>
                                                                            {s.category && (
                                                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-pink-500/10 text-pink-600 dark:text-pink-400">
                                                                                    {s.category}
                                                                                </span>
                                                                            )}
                                                                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                                                                s.is_active
                                                                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                                    : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                                                            }`}>
                                                                                {s.is_active ? "Registered" : "Inactive"}
                                                                            </span>
                                                                        </div>
                                                                        <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2.5 mt-0.5 truncate">
                                                                            {s.contact_person && <span>{s.contact_person}</span>}
                                                                            {s.email && <span className="font-mono">{s.email}</span>}
                                                                        </div>
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSelectSupplier(s)}
                                                                        className="px-3 py-1.5 rounded-xl bg-pink-500 hover:bg-pink-600 text-white font-bold text-xs transition-all cursor-pointer shrink-0 active:scale-95"
                                                                    >
                                                                        Select
                                                                    </button>
                                                                </div>
                                                            ))
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="flex items-center justify-between gap-3 flex-wrap">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-9 h-9 rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400 border border-pink-500/20 flex items-center justify-center shrink-0">
                                                    <Building2 className="w-4 h-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                                        {supplierName || "Selected Vendor"}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                        {contactPerson ? `Contact: ${contactPerson}` : "Procurement Vendor Partner"}
                                                    </div>
                                                </div>
                                            </div>

                                            {(group?.requestNumber || meeting?.request_number) && (
                                                <div className="px-2.5 py-1 rounded-xl bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.06] font-mono text-[10px] text-slate-700 dark:text-slate-300">
                                                    Ref: <span className="font-bold text-pink-600 dark:text-pink-400">{group?.requestNumber || meeting?.request_number}</span>
                                                    {(group?.itemName || meeting?.item_name) && ` (${group?.itemName || meeting?.item_name})`}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Contact Email & Phone Row */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-200/70 dark:border-white/[0.06]">
                                        <div>
                                            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                                                <Mail className="w-3 h-3 text-pink-500" />
                                                <span>Supplier Email <span className="text-pink-600">*</span></span>
                                            </label>
                                            <input
                                                type="email"
                                                value={supplierEmail}
                                                onChange={(e) => setSupplierEmail(e.target.value)}
                                                placeholder="sales@supplier.com"
                                                required
                                                disabled={isBusy}
                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                            />
                                        </div>

                                        <div>
                                            <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                                                <Phone className="w-3 h-3 text-pink-500" />
                                                <span>Contact Phone</span>
                                            </label>
                                            <input
                                                type="text"
                                                value={contactPhone}
                                                onChange={(e) => setContactPhone(e.target.value)}
                                                placeholder={contactPerson ? `${contactPerson} • +63 917...` : "e.g. +63 917 123 4567"}
                                                disabled={isBusy}
                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* 2. Schedule & Format Section */}
                                <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] space-y-3.5">
                                    <div>
                                        <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                            Meeting Subject / Title <span className="text-pink-600">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            value={title}
                                            onChange={(e) => setTitle(e.target.value)}
                                            placeholder="e.g. Quotation Review & Price Negotiation Session"
                                            required
                                            disabled={isBusy}
                                            className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                        />
                                    </div>

                                    {/* Meeting Format Segmented Control */}
                                    <div>
                                        <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                            Meeting Format <span className="text-pink-600">*</span>
                                        </label>
                                        <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-[#e3e9f2] dark:bg-[#0d0e14] border border-slate-200/60 dark:border-white/[0.05]">
                                            {(["Video Conference", "On-Site / In-Person", "Phone Call"] as const).map((type) => {
                                                const isSelected = meetingType === type;
                                                return (
                                                    <button
                                                        key={type}
                                                        type="button"
                                                        onClick={() => setMeetingType(type)}
                                                        disabled={isBusy}
                                                        className={`py-2 px-2.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
                                                            isSelected
                                                                ? "bg-pink-500 text-white"
                                                                : "text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400"
                                                        }`}
                                                    >
                                                        {type === "Video Conference" && <Video className="w-3.5 h-3.5 shrink-0" />}
                                                        {type === "On-Site / In-Person" && <MapPin className="w-3.5 h-3.5 shrink-0" />}
                                                        {type === "Phone Call" && <Phone className="w-3.5 h-3.5 shrink-0" />}
                                                        <span className="truncate">{type}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {/* Date, Time & Duration */}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div>
                                            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                                Date <span className="text-pink-600">*</span>
                                            </label>
                                            <input
                                                type="date"
                                                value={meetingDate}
                                                onChange={(e) => setMeetingDate(e.target.value)}
                                                required
                                                disabled={isBusy}
                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                                Start Time (GMT+8) <span className="text-pink-600">*</span>
                                            </label>
                                            <input
                                                type="time"
                                                value={startTime}
                                                onChange={(e) => setStartTime(e.target.value)}
                                                required
                                                disabled={isBusy}
                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                                Duration
                                            </label>
                                            <select
                                                value={duration}
                                                onChange={(e) => setDuration(e.target.value)}
                                                disabled={isBusy}
                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 cursor-pointer disabled:opacity-60"
                                            >
                                                <option value="15 mins">15 minutes</option>
                                                <option value="30 mins">30 minutes</option>
                                                <option value="45 mins">45 minutes</option>
                                                <option value="1 hour">1 hour</option>
                                                <option value="1.5 hours">1.5 hours</option>
                                                <option value="2 hours">2 hours</option>
                                            </select>
                                        </div>
                                    </div>

                                    {/* Video Link or Physical Location */}
                                    {meetingType === "Video Conference" ? (
                                        <div>
                                            <div className="flex items-center justify-between mb-1.5">
                                                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                    Video Call Link (Google Meet / Zoom / Teams) <span className="text-pink-600">*</span>
                                                </label>
                                                <button
                                                    type="button"
                                                    onClick={handlePasteLink}
                                                    disabled={isBusy}
                                                    className="text-[10px] text-pink-600 dark:text-pink-400 font-bold hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                                    title="Paste link from clipboard"
                                                >
                                                    <Clipboard className="w-3 h-3" />
                                                    <span>Paste Link</span>
                                                </button>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="url"
                                                    value={meetingLink}
                                                    onChange={(e) => setMeetingLink(e.target.value)}
                                                    placeholder="https://meet.google.com/xyz-abcd-efg or https://zoom.us/j/..."
                                                    required
                                                    disabled={isBusy}
                                                    className="flex-1 bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                                />
                                                {meetingLink && (
                                                    <button
                                                        type="button"
                                                        onClick={handleCopyLink}
                                                        disabled={isBusy}
                                                        className="p-2 rounded-xl bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 transition-colors cursor-pointer disabled:opacity-50"
                                                        title="Copy link"
                                                    >
                                                        {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ) : meetingType === "On-Site / In-Person" ? (
                                        <div>
                                            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                                Physical Office / Warehouse Location
                                            </label>
                                            <input
                                                type="text"
                                                value={location}
                                                onChange={(e) => setLocation(e.target.value)}
                                                placeholder="e.g. Airship Express Central Logistics Hub, Conference Room 2"
                                                disabled={isBusy}
                                                className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                            />
                                        </div>
                                    ) : null}
                                </div>

                                {/* 3. Agenda & Automated Delivery Notice */}
                                <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] space-y-3">
                                    <div>
                                        <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                            Discussion Agenda &amp; Objectives <span className="text-pink-600">*</span>
                                        </label>
                                        <textarea
                                            value={agenda}
                                            onChange={(e) => setAgenda(e.target.value)}
                                            rows={4}
                                            required
                                            disabled={isBusy}
                                            placeholder="List agenda items, quotation discussion points, delivery commitments..."
                                            className="w-full bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/80 dark:border-white/[0.08] rounded-xl p-3 text-xs font-medium text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:border-pink-500 disabled:opacity-60"
                                        />
                                    </div>

                                    <div className="p-3 rounded-xl bg-pink-500/8 dark:bg-pink-950/25 border border-pink-500/20 text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-2.5">
                                        <Send className="w-3.5 h-3.5 text-pink-500 shrink-0 mt-0.5" />
                                        <div className="space-y-0.5 leading-relaxed">
                                            <span className="font-bold text-pink-600 dark:text-pink-400">Automated Delivery:</span>{" "}
                                            Invitation email sent to <strong>{supplierEmail || "supplier"}</strong> &amp; posted to the Supplier Portal.
                                        </div>
                                    </div>
                                </div>
                            </fieldset>
                        </div>

                        {/* Pinned Footer */}
                        <div className="px-6 py-4 border-t border-slate-200/70 dark:border-white/[0.06] bg-[#f0f3f8] dark:bg-[#161722] flex items-center justify-end gap-3 flex-wrap shrink-0">
                            {meeting && (
                                <button
                                    type="button"
                                    onClick={handleRemoveMeeting}
                                    disabled={isBusy}
                                    className="mr-auto px-4 py-2 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
                                    title="Cancel and remove this scheduled meeting"
                                >
                                    {isDeleting ? (
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                    <span>{isDeleting ? "Deleting..." : "Remove Meeting"}</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={onClose}
                                disabled={isBusy}
                                className="px-4 py-2 rounded-2xl bg-[#ebf0f7] dark:bg-[#191a24] text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200/80 dark:border-white/[0.08] hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-95"
                            >
                                Cancel
                            </button>

                            <button
                                type="submit"
                                disabled={isBusy || !supplierEmail.trim()}
                                className="px-5 py-2 rounded-2xl bg-pink-500 hover:bg-pink-600 text-white text-xs font-bold border border-pink-400/70 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
                            >
                                {isSubmitting ? (
                                    <RefreshCw className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Send className="w-3.5 h-3.5" />
                                )}
                                <span>
                                    {isSubmitting 
                                        ? (meeting ? "Updating..." : "Saving...") 
                                        : (meeting ? "Update Meeting" : "Schedule & Send Meeting")}
                                </span>
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </Portal>
    );
}
