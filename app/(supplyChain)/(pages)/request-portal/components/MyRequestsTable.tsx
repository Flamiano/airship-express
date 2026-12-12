'use client';

import React, { memo } from 'react';
import {
    Search,
    RefreshCw,
    Building2,
    Clock,
    CheckCircle2,
    AlertTriangle,
    Eye,
    X,
    MapPin,
} from 'lucide-react';
import { Pagination } from '../../../components/global/pagination';
import { SkeletonBlock } from '../../../components/ui/SkeletonLoader';
import { NEU_CARD, NEU_INSET, NEU_BTN, getRequestStatusBucket } from '../types';

interface MyRequestsTableProps {
    departmentLabel: string;
    isDataLoading: boolean;
    isRealtimeLive?: boolean;
    searchQuery: string;
    onSearchChange: (val: string) => void;
    statusFilter: 'all' | 'pending' | 'po_created' | 'rejected' | 'completed';
    onStatusFilterChange: (val: 'all' | 'pending' | 'po_created' | 'rejected' | 'completed') => void;
    filteredRequests: any[];
    paginatedRequests: any[];
    currentPage: number;
    totalPages: number;
    pageSize: number;
    onPageChange: (page: number) => void;
    onRefresh: () => void;
    onViewRequest: (req: any) => void;
}

export const MyRequestsTable = memo(function MyRequestsTable({
    departmentLabel,
    isDataLoading,
    isRealtimeLive = false,
    searchQuery,
    onSearchChange,
    statusFilter,
    onStatusFilterChange,
    filteredRequests,
    paginatedRequests,
    currentPage,
    totalPages,
    pageSize,
    onPageChange,
    onRefresh,
    onViewRequest,
}: MyRequestsTableProps) {
    return (
        <div className={`${NEU_CARD} p-5 sm:p-6 space-y-5`}>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                        My Department Requests
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        Track who requested items, department, and live fulfillment status ({departmentLabel})
                    </p>
                </div>
                <div className="flex items-center gap-2 self-start md:self-auto">
                    {isRealtimeLive && (
                        <span
                            className={`${NEU_INSET} inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl text-[11px] font-bold text-emerald-600 dark:text-emerald-400`}
                            title="Realtime updates active"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span>Live</span>
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={onRefresh}
                        className={`${NEU_BTN} px-3.5 py-2 rounded-2xl text-xs font-bold flex items-center gap-1.5 cursor-pointer`}
                    >
                        <RefreshCw className={`w-3.5 h-3.5 text-pink-600 ${isDataLoading ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            {/* Search Bar & Status Filter Pills */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search PR #, requester, department, item, status..."
                        className={`${NEU_INSET} w-full pl-10 pr-9 py-2.5 rounded-2xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/40`}
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => onSearchChange('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>

                <div className={`${NEU_INSET} p-1.5 rounded-2xl flex items-center gap-1 overflow-x-auto`}>
                    {([
                        { key: 'all', label: 'All' },
                        { key: 'pending', label: 'Pending' },
                        { key: 'po_created', label: 'PO Created' },
                        { key: 'completed', label: 'Completed / Issued' },
                        { key: 'rejected', label: 'Rejected' },
                    ] as const).map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => onStatusFilterChange(tab.key)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                                statusFilter === tab.key
                                    ? 'bg-pink-600 text-white shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </div>

            {isDataLoading ? (
                <div className="space-y-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className={`${NEU_INSET} p-4 rounded-2xl space-y-3`}>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <SkeletonBlock variant="text" width={100} height={14} />
                                    <SkeletonBlock variant="badge" width={76} />
                                </div>
                                <SkeletonBlock variant="text" width={120} height={12} />
                            </div>
                            <div className="flex gap-2">
                                <SkeletonBlock variant="rounded" width={130} height={26} className="rounded-xl" />
                                <SkeletonBlock variant="rounded" width={110} height={26} className="rounded-xl" />
                            </div>
                        </div>
                    ))}
                </div>
            ) : filteredRequests.length === 0 ? (
                <div className={`${NEU_INSET} p-10 rounded-2xl text-center text-xs text-slate-500`}>
                    No department requests found matching your search or status filter.
                </div>
            ) : (
                <>
                    <div className={`${NEU_INSET} rounded-2xl overflow-hidden`}>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                                <thead className="bg-[#dce3ee]/80 dark:bg-[#121422] border-b border-slate-300/70 dark:border-white/10 text-slate-600 dark:text-slate-400 uppercase text-[10px] font-extrabold tracking-wider">
                                    <tr>
                                        <th className="px-4 py-3.5">Request #</th>
                                        <th className="px-4 py-3.5">Requested By</th>
                                        <th className="px-4 py-3.5">Department</th>
                                        <th className="px-4 py-3.5">Requested Items</th>
                                        <th className="px-4 py-3.5">Status</th>
                                        <th className="px-4 py-3.5">Date &amp; Purpose</th>
                                        <th className="px-4 py-3.5 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                                    {paginatedRequests.map((req) => {
                                        const reqItems = Array.isArray(req.items) ? req.items : [];
                                        const bucket = getRequestStatusBucket(req.status);
                                        return (
                                            <tr
                                                key={req.id}
                                                onClick={() => onViewRequest(req)}
                                                className="hover:bg-white/40 dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                                            >
                                                <td className="px-4 py-3.5 align-top whitespace-nowrap">
                                                    <div className="font-mono font-black text-pink-600 dark:text-pink-400">
                                                        {req.request_number || `REQ-${String(req.id).slice(0, 8)}`}
                                                    </div>
                                                    <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                        (req.priority || 'Normal') === 'Critical'
                                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                            : (req.priority || 'Normal') === 'Urgent'
                                                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                                            : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                                    }`}>
                                                        {req.priority || 'Normal'}
                                                    </span>
                                                </td>

                                                <td className="px-4 py-3.5 align-top max-w-[140px] sm:max-w-[180px]">
                                                    <div
                                                        title={req.requested_by || 'Unknown'}
                                                        className="font-bold text-slate-900 dark:text-white truncate"
                                                    >
                                                        {req.requested_by || 'Unknown'}
                                                    </div>
                                                    {req.requester_position && (
                                                        <div
                                                            title={req.requester_position}
                                                            className="text-[10px] text-slate-500 truncate"
                                                        >
                                                            {req.requester_position}
                                                        </div>
                                                    )}
                                                </td>

                                                <td className="px-4 py-3.5 align-top max-w-[180px]">
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-pink-100/80 text-pink-700 dark:bg-pink-950/50 dark:text-pink-300">
                                                        <Building2 className="w-3 h-3 shrink-0" />
                                                        {req.requested_for || req.department || 'General'}
                                                    </span>
                                                    {(req.branch || req.delivery_location) && (
                                                        <div
                                                            title={[req.branch, req.delivery_location].filter(Boolean).join(' • ')}
                                                            className="mt-1 text-[10px] text-slate-600 dark:text-slate-300 flex items-center gap-1 truncate"
                                                        >
                                                            <MapPin className="w-3 h-3 text-pink-500 shrink-0" />
                                                            <span className="truncate">
                                                                {[req.branch, req.delivery_location].filter(Boolean).join(' • ')}
                                                            </span>
                                                        </div>
                                                    )}
                                                </td>

                                                <td className="px-4 py-3.5 align-top max-w-[170px] sm:max-w-[240px]">
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {reqItems.slice(0, 2).map((itm: any, idx: number) => (
                                                            <span
                                                                key={idx}
                                                                title={`${itm.name} — ${itm.quantity} ${itm.unit || 'pcs'}`}
                                                                className="px-2 py-0.5 rounded-lg bg-white/80 dark:bg-white/5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-white/10 max-w-[155px] sm:max-w-[220px] truncate inline-block"
                                                            >
                                                                {itm.name} — <strong>{itm.quantity} {itm.unit || 'pcs'}</strong>
                                                            </span>
                                                        ))}
                                                        {reqItems.length > 2 && (
                                                            <span className="px-2 py-0.5 rounded-lg bg-pink-100/80 dark:bg-pink-950/50 text-[10px] font-bold text-pink-700 dark:text-pink-300">
                                                                +{reqItems.length - 2} more
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                <td className="px-4 py-3.5 align-top whitespace-nowrap">
                                                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                                        bucket === 'completed'
                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                            : bucket === 'po_created'
                                                            ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                                            : bucket === 'rejected'
                                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                                    }`}>
                                                        {bucket === 'completed' ? (
                                                            <CheckCircle2 className="w-3 h-3" />
                                                        ) : bucket === 'rejected' ? (
                                                            <AlertTriangle className="w-3 h-3" />
                                                        ) : (
                                                            <Clock className="w-3 h-3" />
                                                        )}
                                                        {req.status || 'Pending'}
                                                    </span>
                                                </td>

                                                <td className="px-4 py-3.5 align-top max-w-[140px] sm:max-w-[200px]">
                                                    <div
                                                        title={req.created_at ? new Date(req.created_at).toLocaleString() : ''}
                                                        className="text-[11px] text-slate-500 truncate"
                                                    >
                                                        {req.created_at ? new Date(req.created_at).toLocaleString() : ''}
                                                    </div>
                                                    {req.purpose && (
                                                        <p
                                                            title={req.purpose}
                                                            className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5 truncate"
                                                        >
                                                            {req.purpose}
                                                        </p>
                                                    )}
                                                </td>

                                                <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onViewRequest(req);
                                                        }}
                                                        className={`${NEU_BTN} px-3 py-1.5 rounded-xl text-[11px] font-bold text-pink-600 dark:text-pink-400 inline-flex items-center gap-1.5 cursor-pointer`}
                                                    >
                                                        <Eye className="w-3.5 h-3.5" />
                                                        <span>View</span>
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="pt-3 border-t border-slate-300/60 dark:border-white/10 flex items-center justify-between flex-wrap gap-3">
                        <span className="text-xs font-semibold text-slate-500">
                            Showing{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                                {filteredRequests.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}
                            </strong>
                            –
                            <strong className="text-slate-800 dark:text-slate-200">
                                {Math.min(currentPage * pageSize, filteredRequests.length)}
                            </strong>{' '}
                            of <strong className="text-slate-800 dark:text-slate-200">{filteredRequests.length}</strong> requests
                        </span>
                        <Pagination
                            currentPage={currentPage}
                            totalPages={totalPages}
                            onPageChange={onPageChange}
                        />
                    </div>
                </>
            )}
        </div>
    );
});
