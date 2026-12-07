'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
    Landmark,
    KeyRound,
    RefreshCw,
    CheckCircle2,
    XCircle,
    Eye,
    EyeOff,
    Package,
    Building2,
    Calendar,
    Terminal,
} from 'lucide-react';
import { toast } from 'sonner';

const SESSION_API_KEY_STORAGE = 'sc_finance_test_api_key';

interface PendingPO {
    id: string;
    po_number: string;
    supplier_name: string;
    category?: string;
    items?: any[];
    subtotal?: number;
    discount?: number;
    shipping_fee?: number;
    tax_rate?: number;
    tax_amount?: number;
    total_amount: number;
    payment_terms?: string;
    payment_method?: string | null;
    payment_method_source?: 'contract' | 'quotation' | 'supplier' | null;
    contract_number?: string | null;
    quotation_bid_id?: number | null;
    delivery_date?: string;
    notes?: string;
    status?: string;
    financial_approval?: string;
    admin_approval?: string;
    created_by?: string;
    created_at?: string;
}

export default function FinanceTestPage() {
    const [apiKey, setApiKey] = useState('');
    const [showApiKey, setShowApiKey] = useState(false);
    const [approvedBy, setApprovedBy] = useState('Finance Officer');
    const [orders, setOrders] = useState<PendingPO[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [submittingId, setSubmittingId] = useState<string | null>(null);
    const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
    const [lastResponse, setLastResponse] = useState<{ endpoint: string; status: number; body: any } | null>(null);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const saved = sessionStorage.getItem(SESSION_API_KEY_STORAGE);
            if (saved) setApiKey(saved);
        }
    }, []);

    const handleApiKeyChange = (val: string) => {
        setApiKey(val);
        if (typeof window !== 'undefined') {
            sessionStorage.setItem(SESSION_API_KEY_STORAGE, val);
        }
    };

    const fetchPendingOrders = useCallback(async () => {
        if (!apiKey.trim()) {
            toast.error('Please enter SUPPLYCHAIN_FINANCE_API_KEY first.');
            return;
        }
        setIsLoading(true);
        try {
            const res = await fetch('/api/purchase-orders/pending-financial', {
                method: 'GET',
                headers: {
                    'x-api-key': apiKey.trim(),
                },
            });
            const data = await res.json();
            setLastResponse({
                endpoint: 'GET /api/purchase-orders/pending-financial',
                status: res.status,
                body: data,
            });

            if (!res.ok || !data.success) {
                toast.error(data.error || `Failed (${res.status})`);
                setOrders([]);
                return;
            }

            setOrders(data.purchase_orders || []);
            toast.success(`Loaded ${(data.purchase_orders || []).length} pending PO(s).`);
        } catch (err: any) {
            toast.error(err?.message || 'Network error fetching pending POs.');
        } finally {
            setIsLoading(false);
        }
    }, [apiKey]);

    const handleDecision = async (po: PendingPO, decision: 'Approved' | 'Rejected') => {
        if (!apiKey.trim()) {
            toast.error('Please enter SUPPLYCHAIN_FINANCE_API_KEY first.');
            return;
        }

        const reason = (rejectReasons[po.id] || '').trim();
        if (decision === 'Rejected' && !reason) {
            toast.warning('Please enter a rejection reason.');
            return;
        }

        setSubmittingId(po.id);
        try {
            const payload: Record<string, any> = {
                po_id: po.id,
                po_number: po.po_number,
                financial_approval: decision,
                approved_by: approvedBy.trim() || 'Financial System',
            };
            if (decision === 'Rejected') {
                payload.reason = reason;
            }

            const res = await fetch('/api/purchase-orders/approve-financial', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey.trim(),
                },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            setLastResponse({
                endpoint: 'POST /api/purchase-orders/approve-financial',
                status: res.status,
                body: data,
            });

            if (!res.ok || !data.success) {
                toast.error(data.error || `Request failed (${res.status})`);
                return;
            }

            toast.success(
                decision === 'Approved'
                    ? `PO #${po.po_number} financially approved! Admin has been notified.`
                    : `PO #${po.po_number} rejected and Supply Chain notified.`
            );
            setOrders((prev) => prev.filter((item) => item.id !== po.id));
        } catch (err: any) {
            toast.error(err?.message || 'Failed to submit decision.');
        } finally {
            setSubmittingId(null);
        }
    };

    return (
        <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] text-slate-800 dark:text-slate-100 p-4 sm:p-6 lg:p-8">
            <div className="max-w-5xl mx-auto space-y-6">
                {/* Header */}
                <div className="bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 shadow-[-6px_-6px_16px_rgba(255,255,255,0.85),_6px_6px_16px_rgba(163,177,198,0.4)] dark:shadow-[-3px_-3px_10px_rgba(255,255,255,0.03),_6px_6px_18px_rgba(0,0,0,0.6)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(79,70,229,0.4)] shrink-0">
                            <Landmark className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                                External Financial System — Test Simulator
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Simulates the Finance app calling Supply Chain&apos;s <code className="font-mono text-indigo-600 dark:text-indigo-400">/pending-financial</code> &amp; <code className="font-mono text-indigo-600 dark:text-indigo-400">/approve-financial</code> APIs.
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={fetchPendingOrders}
                        disabled={isLoading}
                        className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-[0_3px_10px_rgba(79,70,229,0.35)] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 active:scale-95 transition-all shrink-0"
                    >
                        <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>{isLoading ? 'Loading...' : 'Load Pending POs'}</span>
                    </button>
                </div>

                {/* API Key & Reviewer Config */}
                <div className="bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 shadow-[-6px_-6px_16px_rgba(255,255,255,0.85),_6px_6px_16px_rgba(163,177,198,0.4)] dark:shadow-[-3px_-3px_10px_rgba(255,255,255,0.03),_6px_6px_18px_rgba(0,0,0,0.6)] p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                            <span>x-api-key (SUPPLYCHAIN_FINANCE_API_KEY)</span>
                        </label>
                        <div className="relative">
                            <input
                                type={showApiKey ? 'text' : 'password'}
                                value={apiKey}
                                onChange={(e) => handleApiKeyChange(e.target.value)}
                                placeholder="Paste SUPPLYCHAIN_FINANCE_API_KEY from .env"
                                className="w-full pr-10 pl-3.5 py-2.5 rounded-2xl text-xs font-mono bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-200/60 dark:border-white/10 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                            />
                            <button
                                type="button"
                                onClick={() => setShowApiKey((v) => !v)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                            >
                                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Finance Approver Name (approved_by)
                        </label>
                        <input
                            type="text"
                            value={approvedBy}
                            onChange={(e) => setApprovedBy(e.target.value)}
                            placeholder="Finance Officer"
                            className="w-full px-3.5 py-2.5 rounded-2xl text-xs font-semibold bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-200/60 dark:border-white/10 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                        />
                    </div>
                </div>

                {/* Pending POs List */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between px-1">
                        <h2 className="text-sm font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                            Pending Financial Approval ({orders.length})
                        </h2>
                    </div>

                    {orders.length === 0 ? (
                        <div className="bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                            Enter your <code className="font-mono font-bold">SUPPLYCHAIN_FINANCE_API_KEY</code> above and click <strong>Load Pending POs</strong> to inspect Purchase Orders waiting for financial approval.
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-4">
                            {orders.map((po) => {
                                const itemsList = Array.isArray(po.items) ? po.items : [];
                                const isBusy = submittingId === po.id;
                                return (
                                    <div
                                        key={po.id}
                                        className="bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 shadow-[-6px_-6px_16px_rgba(255,255,255,0.85),_6px_6px_16px_rgba(163,177,198,0.35)] dark:shadow-[-3px_-3px_10px_rgba(255,255,255,0.03),_6px_6px_18px_rgba(0,0,0,0.6)] p-5 space-y-4"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 dark:border-white/10 pb-3.5">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-mono text-xs font-black px-2.5 py-1 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/40">
                                                        {po.po_number}
                                                    </span>
                                                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                                                        Finance: {po.financial_approval || 'Pending'}
                                                    </span>
                                                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                        Admin: {po.admin_approval || 'Pending'}
                                                    </span>
                                                    {po.contract_number ? (
                                                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                                            Contract: {po.contract_number}
                                                        </span>
                                                    ) : po.quotation_bid_id ? (
                                                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                                                            Bid #{po.quotation_bid_id}
                                                        </span>
                                                    ) : null}
                                                    {po.payment_method && (
                                                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-pink-100 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300">
                                                            {po.payment_method}{po.payment_method_source ? ` (${po.payment_method_source})` : ''}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 flex-wrap pt-1">
                                                    <span className="inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-200">
                                                        <Building2 className="w-3.5 h-3.5 text-pink-500" />
                                                        {po.supplier_name}
                                                    </span>
                                                    {po.payment_terms && <span>• {po.payment_terms}</span>}
                                                    {po.delivery_date && (
                                                        <span className="inline-flex items-center gap-1">
                                                            <Calendar className="w-3 h-3" />
                                                            {new Date(po.delivery_date).toLocaleDateString()}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="text-right">
                                                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                                                    Total Amount
                                                </span>
                                                <span className="text-lg font-black text-pink-600 dark:text-pink-400 font-mono">
                                                    ₱{Number(po.total_amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                        </div>

                                        {itemsList.length > 0 && (
                                            <div className="rounded-2xl bg-[#e4eaf3]/70 dark:bg-[#10121c] border border-slate-200/60 dark:border-white/5 p-3 space-y-1.5">
                                                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-1">
                                                    <Package className="w-3.5 h-3.5 text-indigo-500" />
                                                    <span>Line Items ({itemsList.length})</span>
                                                </div>
                                                {itemsList.map((it: any, idx: number) => (
                                                    <div key={idx} className="flex items-center justify-between text-xs gap-2">
                                                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                                            {it.item_name || it.name || 'Item'} × {it.quantity_ordered ?? it.quantity ?? 1}
                                                        </span>
                                                        <span className="font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                                            ₱{Number(it.total ?? ((it.unit_price || 0) * (it.quantity || 1))).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                                            <input
                                                type="text"
                                                value={rejectReasons[po.id] || ''}
                                                onChange={(e) => setRejectReasons((prev) => ({ ...prev, [po.id]: e.target.value }))}
                                                placeholder="Optional reason (required only if rejecting)..."
                                                className="flex-1 px-3.5 py-2 rounded-xl text-xs bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-200/60 dark:border-white/10 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/30"
                                            />
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleDecision(po, 'Rejected')}
                                                    className="px-4 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 border border-rose-300 dark:border-rose-800/60 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                                >
                                                    <XCircle className="w-3.5 h-3.5" />
                                                    <span>Reject</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleDecision(po, 'Approved')}
                                                    className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 shadow-[0_2px_8px_rgba(16,185,129,0.35)] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 transition-all"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    <span>{isBusy ? 'Sending...' : 'Approve & Notify Admin'}</span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* API Response Inspector */}
                {lastResponse && (
                    <div className="bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 p-5 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold">
                            <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                                <Terminal className="w-4 h-4 text-indigo-500" />
                                <span>Last API Response: <code className="font-mono">{lastResponse.endpoint}</code></span>
                            </span>
                            <span className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                                lastResponse.status >= 200 && lastResponse.status < 300
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}>
                                HTTP {lastResponse.status}
                            </span>
                        </div>
                        <pre className="p-3.5 rounded-2xl bg-[#e4eaf3] dark:bg-[#10121c] text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto max-h-64">
                            {JSON.stringify(lastResponse.body, null, 2)}
                        </pre>
                    </div>
                )}
            </div>
        </div>
    );
}
