'use client';

import React, { useEffect, useState } from 'react';
import {
    X,
    Compass,
    User,
    Clock,
    Globe,
    Monitor,
    Copy,
    Check,
    FileText,
    Terminal,
} from 'lucide-react';
import { toast } from 'sonner';
import Portal from '../../../../components/client/Portal';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { UserActivity } from '../../types';
import {
    extractInitialPage,
    formatDetailedDate,
    parseUserAgentSummary,
} from '../../utils/formatters';

interface ActivityDetailModalProps {
    isOpen: boolean;
    activity: UserActivity | null;
    onClose: () => void;
}

const getActionBadgeTone = (action: string) => {
    if (action?.includes('LOGIN') || action?.includes('VERIFIED') || action?.includes('SUCCESS')) return 'emerald';
    if (
        action?.includes('FAILED') ||
        action?.includes('ERROR') ||
        action?.includes('BLOCKED') ||
        action?.includes('TIMEOUT') ||
        action?.includes('INACTIVE') ||
        action?.includes('DECLINED')
    ) {
        return 'rose';
    }
    if (action?.includes('LOGOUT') || action?.includes('DEACTIVATED')) return 'amber';
    return 'pink';
};

export const ActivityDetailModal: React.FC<ActivityDetailModalProps> = ({
    isOpen,
    activity,
    onClose,
}) => {
    const [copiedIp, setCopiedIp] = useState(false);
    const [copiedJson, setCopiedJson] = useState(false);

    useEffect(() => {
        if (!isOpen) {
            setCopiedIp(false);
            setCopiedJson(false);
            return;
        }

        const prevBodyOverflow = document.body.style.overflow;
        const prevHtmlOverflow = document.documentElement.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        const lenis = (window as unknown as { __lenis?: { stop?: () => void; start?: () => void } }).__lenis;
        lenis?.stop?.();

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = prevBodyOverflow;
            document.documentElement.style.overflow = prevHtmlOverflow;
            lenis?.start?.();
        };
    }, [isOpen, onClose]);

    if (!isOpen || !activity) return null;

    const initialPage = extractInitialPage(activity);
    const actionTone = getActionBadgeTone(activity.action);
    const deviceSummary = parseUserAgentSummary(activity.user_agent);

    const handleCopyIp = async () => {
        if (!activity.ip_address) return;
        try {
            await navigator.clipboard.writeText(activity.ip_address);
            setCopiedIp(true);
            toast.success('IP address copied to clipboard');
            setTimeout(() => setCopiedIp(false), 1800);
        } catch {
            toast.error('Failed to copy IP address');
        }
    };

    const handleCopyJson = async () => {
        try {
            const payload = {
                id: activity.id,
                action: activity.action,
                module: activity.module,
                user: activity.users,
                initial_page: initialPage?.path || null,
                ip_address: activity.ip_address || null,
                user_agent: activity.user_agent || null,
                description: activity.description,
                created_at: activity.created_at,
            };
            await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
            setCopiedJson(true);
            toast.success('Activity log JSON copied');
            setTimeout(() => setCopiedJson(false), 1800);
        } catch {
            toast.error('Failed to copy activity JSON');
        }
    };

    return (
        <Portal>
            <div
                className="fixed inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md flex items-center justify-center z-[99999] p-3 sm:p-4 animate-in fade-in duration-200"
                onClick={onClose}
            >
                <div
                    className="bg-[#f0f3f8] dark:bg-[#161722] rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col border border-slate-200/80 dark:border-white/[0.08] shadow-none overflow-hidden animate-in zoom-in-95 duration-200"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="px-6 py-4 border-b border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-11 h-11 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_2px_2px_4px_rgba(166,175,195,0.35),inset_-2px_-2px_4px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65)] text-pink-500 flex items-center justify-center shrink-0">
                                <FileText className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                                        Activity Log Details
                                    </h2>
                                    <span className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400 bg-[#ebf0f7] dark:bg-[#12131b] px-2 py-0.5 rounded-full border border-white/80 dark:border-white/[0.06]">
                                        #{activity.id}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2 mt-1 flex-wrap">
                                    <StatusBadge tone={actionTone} size="xs">
                                        {activity.action}
                                    </StatusBadge>
                                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                        {activity.module || 'General'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-full bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[2px_2px_5px_rgba(166,175,195,0.35),-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[2px_2px_5px_rgba(0,0,0,0.5)] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center transition-all cursor-pointer active:scale-95 shrink-0"
                            aria-label="Close modal"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Body */}
                    <div data-lenis-prevent className="p-6 space-y-4 overflow-y-auto overscroll-contain flex-1 custom-scrollbar">
                        {/* Initial Page Accessed Callout (Login Success events) */}
                        {initialPage && (
                            <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-emerald-300/60 dark:border-emerald-800/40 shadow-[inset_2px_2px_5px_rgba(166,175,195,0.28),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65)] flex items-center justify-between gap-3 flex-wrap">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 flex items-center justify-center shrink-0">
                                        <Compass className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                                            Initial Page Accessed After Login
                                        </span>
                                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                                                {initialPage.label}
                                            </span>
                                            <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-lg bg-[#f0f3f8] dark:bg-[#191a24] text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-900/40">
                                                {initialPage.path}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#f0f3f8] dark:bg-[#191a24] text-slate-500 dark:text-slate-400 border border-white/80 dark:border-white/[0.06]">
                                    {initialPage.inferred ? 'Role default (legacy log)' : 'Captured at login'}
                                </span>
                            </div>
                        )}

                        {/* 2x2 Metadata Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* User */}
                            <div className="p-3.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)]">
                                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                                    <User className="w-3 h-3 text-pink-500" />
                                    <span>User</span>
                                </div>
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {activity.users?.display_name || 'Unknown'}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {activity.users?.email || 'No email'}
                                    {activity.users?.role ? ` • ${activity.users.role}` : ''}
                                </p>
                            </div>

                            {/* Timestamp */}
                            <div className="p-3.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)]">
                                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                                    <Clock className="w-3 h-3 text-pink-500" />
                                    <span>Timestamp</span>
                                </div>
                                <p className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                                    {formatDetailedDate(activity.created_at)}
                                </p>
                                <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                                    {activity.created_at}
                                </p>
                            </div>

                            {/* IP Address */}
                            <div className="p-3.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                                        <Globe className="w-3 h-3 text-pink-500" />
                                        <span>IP Address</span>
                                    </div>
                                    <p className="text-xs font-bold font-mono text-slate-900 dark:text-white truncate">
                                        {activity.ip_address || 'Unknown'}
                                    </p>
                                </div>
                                {activity.ip_address && (
                                    <button
                                        type="button"
                                        onClick={handleCopyIp}
                                        className="w-7 h-7 rounded-xl bg-[#f0f3f8] dark:bg-[#191a24] border border-white/80 dark:border-white/[0.06] shadow-[2px_2px_4px_rgba(166,175,195,0.3),-2px_-2px_4px_rgba(255,255,255,0.85)] text-slate-500 hover:text-pink-500 flex items-center justify-center transition-all cursor-pointer shrink-0"
                                        title="Copy IP address"
                                    >
                                        {copiedIp ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                    </button>
                                )}
                            </div>

                            {/* Device / Browser */}
                            <div className="p-3.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)]">
                                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                                    <Monitor className="w-3 h-3 text-pink-500" />
                                    <span>Device / Browser</span>
                                </div>
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {deviceSummary}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    User ID: <span className="font-mono">{activity.user_id}</span>
                                </p>
                            </div>
                        </div>

                        {/* Full Description */}
                        <div className="p-4 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] space-y-1.5">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                                Full Description
                            </span>
                            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                                {activity.description || 'No additional description recorded.'}
                            </p>
                        </div>

                        {/* Raw User Agent */}
                        {activity.user_agent && (
                            <div className="p-3.5 rounded-2xl bg-[#ebf0f7] dark:bg-[#12131b] border border-white/80 dark:border-white/[0.06] shadow-[inset_1.5px_1.5px_3px_rgba(166,175,195,0.28),inset_-1.5px_-1.5px_3px_rgba(255,255,255,0.85)] dark:shadow-[inset_1.5px_1.5px_4px_rgba(0,0,0,0.6)] space-y-1.5">
                                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                    <Terminal className="w-3 h-3 text-pink-500" />
                                    <span>User-Agent String</span>
                                </div>
                                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all leading-relaxed">
                                    {activity.user_agent}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-6 py-4 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
                        <button
                            type="button"
                            onClick={handleCopyJson}
                            className="px-3.5 py-2 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-[#ebf0f7] dark:bg-[#191a24] border border-white/80 dark:border-white/[0.08] shadow-[3px_3px_7px_rgba(166,175,195,0.35),-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55)] hover:text-pink-600 dark:hover:text-pink-400 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                        >
                            {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedJson ? 'Copied JSON' : 'Copy Log JSON'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="px-5 py-2 rounded-2xl text-xs font-bold text-white bg-pink-500 hover:bg-pink-600 border border-pink-400/70 shadow-[4px_4px_12px_rgba(236,72,153,0.35),inset_0_1px_1px_rgba(255,255,255,0.35)] transition-all cursor-pointer active:scale-95"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </Portal>
    );
};
