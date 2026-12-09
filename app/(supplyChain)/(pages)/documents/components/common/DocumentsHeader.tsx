'use client';

import React from 'react';
import { Camera, CloudUpload, FolderTree } from 'lucide-react';

interface DocumentsHeaderProps {
    userName: string;
    userEmail: string;
    onOpenUpload: () => void;
    onOpenPhotoSearch?: () => void;
}

export function DocumentsHeader({
    onOpenUpload,
    onOpenPhotoSearch,
}: DocumentsHeaderProps) {
    return (
        <div className="rounded-3xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[8px_8px_18px_rgba(166,175,195,0.34),-8px_-8px_18px_rgba(255,255,255,0.92)] dark:shadow-[8px_8px_18px_rgba(0,0,0,0.55),-5px_-5px_14px_rgba(255,255,255,0.03)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] flex items-center justify-center text-pink-500 shrink-0">
                    <FolderTree className="w-5 h-5" />
                </div>

                <div className="min-w-0">
                    <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight leading-snug">
                        Document Tracking &amp; Logistics Records
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        Centralized evidence repository for supplier receipts, photos, and audit trails.
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0">
                {onOpenPhotoSearch && (
                    <button
                        type="button"
                        onClick={onOpenPhotoSearch}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#f0f3f8] dark:bg-[#1b1c28] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 border border-white/80 dark:border-white/[0.06] shadow-[4px_4px_9px_rgba(166,175,195,0.34),-4px_-4px_9px_rgba(255,255,255,0.92)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.5),-3px_-3px_8px_rgba(255,255,255,0.03)] active:scale-[0.98] transition-all px-3.5 py-2 text-xs font-bold cursor-pointer"
                    >
                        <Camera className="w-3.5 h-3.5 text-pink-500" />
                        <span>Photo Search</span>
                    </button>
                )}

                <button
                    type="button"
                    onClick={onOpenUpload}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-pink-500 hover:bg-pink-600 text-white border border-pink-400/50 dark:border-pink-400/30 shadow-[4px_4px_10px_rgba(236,72,153,0.28),-2px_-2px_6px_rgba(255,255,255,0.7)] dark:shadow-[4px_4px_12px_rgba(0,0,0,0.55)] active:scale-[0.98] transition-all px-4 py-2 text-xs font-bold cursor-pointer"
                >
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>Upload Files</span>
                </button>
            </div>
        </div>
    );
}
