// metric overview cards for total files, photos, documents, and archived items
'use client';

import React from 'react';
import Link from 'next/link';
import { Files, Image as ImageIcon, FileText, Archive, ArrowUpRight } from 'lucide-react';

interface DocumentsStatsCardsProps {
    loading: boolean;
    totalFiles: number;
    totalPhotos: number;
    archiveCount: number;
}

export function DocumentsStatsCards({
    loading,
    totalFiles,
    totalPhotos,
    archiveCount
}: DocumentsStatsCardsProps) {
    if (loading) {
        return (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4" aria-label="Loading document statistics">
                {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                        key={idx}
                        className="rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 animate-pulse"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <div className="h-3 w-20 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                            <div className="w-8 h-8 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b]" />
                        </div>
                        <div className="h-7 w-16 rounded-lg bg-slate-200/90 dark:bg-slate-800/90" />
                        <div className="h-3 w-28 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                    </div>
                ))}
            </div>
        );
    }

    const totalDocsCount = Math.max(0, totalFiles - totalPhotos);

    const cards = [
        {
            label: 'Total Files',
            value: totalFiles.toLocaleString(),
            sub: `${totalFiles} uploaded assets`,
            icon: Files,
            iconColor: 'text-pink-500',
            href: null,
        },
        {
            label: 'Photos',
            value: totalPhotos.toLocaleString(),
            sub: 'Media & evidence photos',
            icon: ImageIcon,
            iconColor: 'text-purple-500',
            href: null,
        },
        {
            label: 'Documents',
            value: totalDocsCount.toLocaleString(),
            sub: 'PDF, Word & Excel records',
            icon: FileText,
            iconColor: 'text-blue-500',
            href: null,
        },
        {
            label: 'Archived',
            value: archiveCount.toLocaleString(),
            sub: 'Deleted archive history',
            icon: Archive,
            iconColor: 'text-amber-500',
            href: '/archive?tab=documents',
        },
    ];

    return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {cards.map((card) => {
                const Icon = card.icon;
                const inner = (
                    <div className="rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] p-4 sm:p-5 flex flex-col justify-between gap-2.5 h-full transition-transform hover:-translate-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {card.label}
                            </span>
                            <div className={`w-8 h-8 rounded-xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/70 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.35),inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)] flex items-center justify-center shrink-0 ${card.iconColor}`}>
                                <Icon className="w-4 h-4" />
                            </div>
                        </div>
                        <div className="text-2xl font-black tracking-tight text-slate-900 dark:text-white font-mono">
                            {card.value}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="truncate">{card.sub}</span>
                            {card.href && (
                                <ArrowUpRight className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                        </div>
                    </div>
                );

                return card.href ? (
                    <Link key={card.label} href={card.href} className="block group">
                        {inner}
                    </Link>
                ) : (
                    <div key={card.label}>{inner}</div>
                );
            })}
        </div>
    );
}
