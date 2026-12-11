'use client';

import React, { memo } from 'react';
import { FileText, X, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { NEU_INSET, NEU_BTN, getRequestStatusBucket } from '../types';

interface RequestDetailModalProps {
    request: any | null;
    onClose: () => void;
}

function getItemStatusMeta(itemStatus?: string, parentStatus?: string) {
    const raw = (itemStatus || parentStatus || 'Pending').trim();
    const low = raw.toLowerCase();
    if (low === 'delivery requested') {
        return {
            label: 'Delivery Requested',
            cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
            icon: 'pending' as const,
        };
    }
    if (low === 'on the way' || low === 'picked up') {
        return {
            label: low === 'picked up' ? 'Picked Up' : 'On the Way',
            cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
            icon: 'pending' as const,
        };
    }
    if (low.includes('reject') || low.includes('declin') || low.includes('cancel')) {
        return {
            label: raw,
            cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
            icon: 'rejected' as const,
        };
    }
    if (low.includes('approv') || low.includes('complet') || low.includes('issu') || low.includes('releas') || low.includes('deliver')) {
        return {
            label: raw,
            cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
            icon: 'approved' as const,
        };
    }
    if (low.includes('po') || low.includes('procure') || low.includes('order')) {
        return {
            label: raw,
            cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
            icon: 'pending' as const,
        };
    }
    return {
        label: raw || 'Pending',
        cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
        icon: 'pending' as const,
    };
}

export const RequestDetailModal = memo(function RequestDetailModal({
    request,
    onClose,
}: RequestDetailModalProps) {
    if (!request) return null;

    const bucket = getRequestStatusBucket(request.status);
    const items = Array.isArray(request.items) ? request.items : [];

    return (
        <div
            onClick={onClose}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-none max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
            >
                <div className="p-5 border-b border-slate-300/60 dark:border-white/10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-pink-600 text-white flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-black text-base text-slate-900 dark:text-white font-mono">
                                    {request.request_number || `REQ-${String(request.id).slice(0, 8)}`}
                                </h3>
                                <span
                                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                        bucket === 'completed'
                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                            : bucket === 'po_created'
                                            ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                            : bucket === 'rejected'
                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    }`}
                                >
                                    {request.status || 'Pending'}
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-500">
                                Submitted {request.created_at ? new Date(request.created_at).toLocaleString() : ''}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className={`${NEU_BTN} p-2 rounded-xl text-slate-500 hover:text-pink-600 cursor-pointer`}
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-4 text-xs">
                    <div className={`${NEU_INSET} p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-2 gap-3`}>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Requested By</span>
                            <span className="font-bold text-slate-900 dark:text-white">{request.requested_by || 'Unknown'}</span>
                            {request.requester_position && (
                                <span className="text-[11px] text-slate-500 block">{request.requester_position}</span>
                            )}
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Department</span>
                            <span className="font-bold text-pink-600 dark:text-pink-400">
                                {request.requested_for || request.department || 'General'}
                            </span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Priority</span>
                            <span className="font-bold text-slate-800 dark:text-slate-200">{request.priority || 'Normal'}</span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Needed By</span>
                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                {request.needed_by_date ? new Date(request.needed_by_date).toLocaleDateString() : 'Flexible / Not specified'}
                            </span>
                        </div>
                        {(request.branch || request.delivery_location) && (
                            <>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Branch</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                        {request.branch || '—'}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Location</span>
                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                        {request.delivery_location || '—'}
                                    </span>
                                </div>
                            </>
                        )}
                    </div>

                    {request.purpose && (
                        <div className={`${NEU_INSET} p-3.5 rounded-2xl space-y-1`}>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Purpose / Description</span>
                            <p className="text-slate-700 dark:text-slate-200">{request.purpose}</p>
                        </div>
                    )}

                    {request.urgency_reason && (
                        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 space-y-1">
                            <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400 block">Urgency Reason</span>
                            <p className="text-amber-900 dark:text-amber-200">{request.urgency_reason}</p>
                        </div>
                    )}

                    {request.rejection_reason && (
                        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 space-y-1">
                            <span className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400 block">Rejection Reason</span>
                            <p className="text-rose-900 dark:text-rose-200">{request.rejection_reason}</p>
                        </div>
                    )}

                    <div className="space-y-2">
                        <h4 className="text-[11px] font-black uppercase text-slate-600 dark:text-slate-300">
                            Requested Items ({items.length})
                        </h4>
                        <div className={`${NEU_INSET} rounded-2xl overflow-hidden`}>
                            <table className="w-full text-left text-xs border-collapse">
                                <thead className="bg-[#dce3ee]/80 dark:bg-[#121422] text-[10px] font-extrabold uppercase text-slate-500">
                                    <tr>
                                        <th className="px-3.5 py-2.5">Item</th>
                                        <th className="px-3.5 py-2.5">Category</th>
                                        <th className="px-3.5 py-2.5 text-right">Qty</th>
                                        <th className="px-3.5 py-2.5">Item Status</th>
                                        <th className="px-3.5 py-2.5">Specs / Notes</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/60 dark:divide-white/5">
                                    {items.map((itm: any, idx: number) => {
                                        const stMeta = getItemStatusMeta(itm.status, request.status);
                                        return (
                                            <tr key={idx}>
                                                <td className="px-3.5 py-2.5 font-bold text-slate-900 dark:text-white">{itm.name}</td>
                                                <td className="px-3.5 py-2.5 text-slate-500">{itm.category || 'General'}</td>
                                                <td className="px-3.5 py-2.5 text-right font-mono font-bold text-pink-600 dark:text-pink-400">
                                                    {itm.quantity} {itm.unit || 'pcs'}
                                                </td>
                                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${stMeta.cls}`}>
                                                        {stMeta.icon === 'approved' ? (
                                                            <CheckCircle2 className="w-3 h-3" />
                                                        ) : stMeta.icon === 'rejected' ? (
                                                            <AlertTriangle className="w-3 h-3" />
                                                        ) : (
                                                            <Clock className="w-3 h-3" />
                                                        )}
                                                        {stMeta.label}
                                                    </span>
                                                </td>
                                                <td className="px-3.5 py-2.5 text-slate-500">{itm.specs || '—'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <div className="p-4 border-t border-slate-300/60 dark:border-white/10 flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-bold cursor-pointer"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
});
