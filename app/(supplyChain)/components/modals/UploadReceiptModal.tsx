// app/(supplyChain)/components/modals/UploadReceiptModal.tsx

'use client';

import { useState, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import { user } from '../../lib/services/Class/user';
import Portal from '../client/Portal';
import {
    uploadReceiptDirectAction,
    ComparedFields,
    ExtractedReceiptJSON,
} from '../../(pages)/purchase-orders/server/actions/ocr-verify';

export interface VerificationJob {
    verificationId: string;
    poId: string;
    poNumber: string;
    status: 'processing' | 'matched' | 'mismatched' | 'forced';
    comparedFields?: ComparedFields | null;
    extractedJson?: ExtractedReceiptJSON | null;
    timestamp: number;
}

export interface ReceiptQueueItem {
    id: string;
    poId: string;
    poNumber: string;
    supplierName: string;
    totalAmount: number;
    file: File;
    fileName: string;
    fileBase64: string;
    fileType: string;
    fileSize: number;
    status: 'queued' | 'processing' | 'matched' | 'mismatched' | 'error';
    error?: string;
    verificationId?: string;
    comparedFields?: ComparedFields | null;
    extractedJson?: ExtractedReceiptJSON | null;
    addedAt: number;
}

export async function prepareFileForUpload(file: File): Promise<{ base64Data: string; size: number }> {
    if (file.type.startsWith('image/')) {
        return new Promise((resolve) => {
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                URL.revokeObjectURL(url);
                const maxDim = 1800;
                let { width, height } = img;
                if (width > maxDim || height > maxDim) {
                    if (width > height) {
                        height = Math.round((height * maxDim) / width);
                        width = maxDim;
                    } else {
                        width = Math.round((width * maxDim) / height);
                        height = maxDim;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(img, 0, 0, width, height);
                    const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
                    const compressedBase64 = canvas.toDataURL(mime, 0.85);
                    const estimatedSize = Math.round((compressedBase64.length * 3) / 4);
                    resolve({
                        base64Data: compressedBase64,
                        size: estimatedSize,
                    });
                    return;
                }
                const reader = new FileReader();
                reader.onload = () => resolve({ base64Data: reader.result as string, size: file.size });
                reader.readAsDataURL(file);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                const reader = new FileReader();
                reader.onload = () => resolve({ base64Data: reader.result as string, size: file.size });
                reader.readAsDataURL(file);
            };
            img.src = url;
        });
    }

    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ base64Data: reader.result as string, size: file.size });
        reader.readAsDataURL(file);
    });
}

export interface UploadReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    po: {
        id: string;
        po_number: string;
        supplier_name: string;
        total_amount: number;
        status?: string;
        paid?: boolean;
    } | null;
    onSuccess?: (result?: {
        paid?: boolean;
        fileUrl?: string;
        storagePath?: string;
        documentId?: string | null;
    }) => void;
}

const ACCEPTED_MIME_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'application/pdf',
]);

export function UploadReceiptModal({ isOpen, onClose, po, onSuccess }: UploadReceiptModalProps) {
    const [file, setFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [markAsPaid, setMarkAsPaid] = useState(true);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isOpen && po) {
            setMarkAsPaid(!po.paid);
        }
        if (!isOpen) {
            setFile(null);
            setIsDragging(false);
            setIsUploading(false);
            setPreviewUrl(prev => {
                if (prev) URL.revokeObjectURL(prev);
                return null;
            });
        }
    }, [isOpen, po?.id, po?.paid]);

    useEffect(() => {
        return () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
        };
    }, [previewUrl]);

    if (!isOpen || !po) return null;

    const handleSelectedFile = (selected: File | null | undefined) => {
        if (!selected) return;

        const ext = selected.name.split('.').pop()?.toLowerCase() || '';
        const isAcceptedExt = ['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(ext);
        if (!ACCEPTED_MIME_TYPES.has(selected.type) && !isAcceptedExt) {
            toast.warning('Please upload a PNG, JPG, JPEG, WEBP image or PDF document.');
            return;
        }

        if (selected.size > 10 * 1024 * 1024) {
            toast.warning('File size exceeds the 10MB limit.');
            return;
        }

        if (previewUrl) URL.revokeObjectURL(previewUrl);

        setFile(selected);
        if (selected.type.startsWith('image/')) {
            setPreviewUrl(URL.createObjectURL(selected));
        } else {
            setPreviewUrl(null);
        }
    };

    const handleClearFile = () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
        setFile(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleUpload = async () => {
        if (!file) {
            toast.warning('Please select a receipt file to upload.');
            return;
        }

        setIsUploading(true);
        try {
            const { base64Data, size } = await prepareFileForUpload(file);
            const res = await uploadReceiptDirectAction({
                po_id: po.id,
                fileBase64: base64Data,
                fileName: file.name,
                fileType: file.type || 'application/octet-stream',
                fileSize: size || file.size,
                userId: user.getId() || undefined,
                userRole: user.getRole() || 'Purchase Officer',
                userName: user.getName() || 'Procurement Officer',
                userEmail: user.getEmail() || 'procurement@airshipexpress.com',
                markAsPaid: po.paid ? true : markAsPaid,
            });

            if (!res.success) {
                throw new Error(res.error || 'Failed to upload receipt');
            }

            toast.success(
                `Receipt uploaded for PO #${po.po_number}${res.paid && !po.paid ? ' and marked as Paid' : ''}.`
            );
            onSuccess?.({
                paid: res.paid,
                fileUrl: res.fileUrl,
                storagePath: res.storagePath,
                documentId: res.documentId,
            });
            handleClearFile();
            onClose();
        } catch (err: any) {
            console.error('Receipt upload error:', err);
            toast.error(err?.message || 'Failed to upload receipt');
        } finally {
            setIsUploading(false);
        }
    };

    const formatFileSize = (bytes: number) => {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    };

    return (
        <Portal>
            <div
                className="fixed inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md flex items-center justify-center z-[99999] p-4 animate-in fade-in duration-200"
                onClick={() => !isUploading && onClose()}
            >
                <div
                    className="bg-[#f0f3f8] dark:bg-[#161722] rounded-3xl max-w-lg w-full border border-white/80 dark:border-white/[0.08] shadow-[12px_12px_32px_rgba(166,175,195,0.45),-12px_-12px_32px_rgba(255,255,255,0.95)] dark:shadow-[14px_14px_38px_rgba(0,0,0,0.8),-4px_-4px_12px_rgba(255,255,255,0.03)] overflow-hidden animate-in zoom-in-95 duration-200"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="px-6 py-4 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-11 h-11 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.7)] text-pink-500 flex items-center justify-center shrink-0">
                                <i className="fas fa-receipt text-base" />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">
                                    Upload Payment Receipt
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    PO #{po.po_number} • {po.supplier_name}
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            disabled={isUploading}
                            onClick={onClose}
                            className="w-8 h-8 rounded-full bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_5px_rgba(0,0,0,0.5)] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 active:scale-95 shrink-0"
                            aria-label="Close modal"
                        >
                            <i className="fas fa-times text-xs" />
                        </button>
                    </div>

                    {/* Body */}
                    <div className="p-6 space-y-4">
                        {/* Order Summary Well */}
                        <div className="px-4 py-3 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.3),inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65)] flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                                    Supplier
                                </span>
                                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate block">
                                    {po.supplier_name}
                                </span>
                            </div>
                            <div className="text-right shrink-0">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                                    Order Total
                                </span>
                                <span className="text-sm font-black font-mono text-pink-600 dark:text-pink-400">
                                    ₱{Number(po.total_amount || 0).toLocaleString(undefined, {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                    })}
                                </span>
                            </div>
                        </div>

                        {/* Dropzone */}
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/jpg,image/webp,application/pdf"
                            onChange={(e) => handleSelectedFile(e.target.files?.[0])}
                            className="hidden"
                        />

                        {!file ? (
                            <div
                                role="button"
                                tabIndex={0}
                                onClick={() => !isUploading && fileInputRef.current?.click()}
                                onKeyDown={(e) => {
                                    if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                                        e.preventDefault();
                                        fileInputRef.current?.click();
                                    }
                                }}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setIsDragging(true);
                                }}
                                onDragLeave={() => setIsDragging(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setIsDragging(false);
                                    handleSelectedFile(e.dataTransfer.files?.[0]);
                                }}
                                className={`rounded-2xl p-7 text-center border-2 border-dashed transition-all cursor-pointer bg-[#ebf0f7] dark:bg-[#12131b] shadow-[inset_2px_2px_6px_rgba(166,175,195,0.35),inset_-2px_-2px_6px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.65)] ${
                                    isDragging
                                        ? 'border-pink-500 bg-pink-50/40 dark:bg-pink-950/20'
                                        : 'border-slate-300/80 dark:border-slate-700/80 hover:border-pink-400 dark:hover:border-pink-500/60'
                                }`}
                            >
                                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#f0f3f8] dark:bg-[#191a24] border border-white/80 dark:border-white/[0.06] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.6)] flex items-center justify-center text-pink-500 mb-3">
                                    <i className="fas fa-cloud-arrow-up text-lg" />
                                </div>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                    Click to select or drag & drop receipt file
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                    Supports PNG, JPG, JPEG, WEBP or PDF (max 10MB)
                                </p>
                            </div>
                        ) : (
                            <div className="rounded-2xl p-4 bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65)] space-y-3">
                                {previewUrl ? (
                                    <div className="rounded-xl overflow-hidden bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/70 dark:border-slate-800 max-h-56 flex items-center justify-center">
                                        <img
                                            src={previewUrl}
                                            alt="Selected receipt preview"
                                            className="max-h-56 w-auto object-contain"
                                        />
                                    </div>
                                ) : (
                                    <div className="py-5 px-4 rounded-xl bg-[#f0f3f8] dark:bg-[#161722] border border-slate-200/70 dark:border-slate-800 flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 border border-rose-500/20 flex items-center justify-center shrink-0">
                                            <i className="fas fa-file-pdf text-lg" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                                {file.name}
                                            </p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                PDF Document • {formatFileSize(file.size)}
                                            </p>
                                        </div>
                                    </div>
                                )}

                                <div className="flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                            {file.name}
                                        </p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            {formatFileSize(file.size)}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={isUploading}
                                        onClick={handleClearFile}
                                        className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-rose-600 dark:text-rose-400 bg-[#f0f3f8] dark:bg-[#191a24] border border-rose-200/70 dark:border-rose-900/40 shadow-[2px_2px_5px_rgba(166,175,195,0.3),-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[2px_2px_5px_rgba(0,0,0,0.5)] hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                                    >
                                        Remove
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Payment Status Toggle Pill */}
                        {po.paid ? (
                            <div className="px-4 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-2.5 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                                <i className="fas fa-check-circle text-emerald-500 shrink-0" />
                                <span>This purchase order is already marked as Paid.</span>
                            </div>
                        ) : (
                            <label className="px-4 py-3 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.3),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] flex items-center justify-between gap-3 cursor-pointer select-none">
                                <div className="flex items-center gap-2.5">
                                    <input
                                        type="checkbox"
                                        checked={markAsPaid}
                                        disabled={isUploading}
                                        onChange={(e) => setMarkAsPaid(e.target.checked)}
                                        className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-pink-500 focus:ring-pink-500/30 cursor-pointer accent-pink-500"
                                    />
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                        Mark Purchase Order as Paid upon upload
                                    </span>
                                </div>
                                <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                                    Optional
                                </span>
                            </label>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-6 py-4 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-end gap-3">
                        <button
                            type="button"
                            disabled={isUploading}
                            onClick={onClose}
                            className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-[#ebf0f7] dark:bg-[#191a24] border border-white/80 dark:border-white/[0.08] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55)] hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer disabled:opacity-50 active:scale-95"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={!file || isUploading}
                            onClick={handleUpload}
                            className="px-5 py-2 rounded-2xl text-xs font-bold text-white bg-pink-500 hover:bg-pink-600 border border-pink-400/70 shadow-[4px_4px_12px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.35)] transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
                        >
                            {isUploading ? (
                                <>
                                    <i className="fas fa-spinner fa-spin text-xs" />
                                    <span>Uploading...</span>
                                </>
                            ) : (
                                <>
                                    <i className="fas fa-upload text-xs" />
                                    <span>Upload Receipt</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </Portal>
    );
}
