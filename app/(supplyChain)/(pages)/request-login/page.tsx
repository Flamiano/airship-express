'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
    ShoppingCart,
    Mail,
    Lock,
    Eye,
    EyeOff,
    LogIn,
    AlertCircle,
    ShieldCheck,
    RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';

const TOKEN_KEY = 'sc_request_portal_token';

const NEU_CARD =
    'bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 shadow-[-6px_-6px_16px_rgba(255,255,255,0.85),_6px_6px_16px_rgba(163,177,198,0.4)] dark:shadow-[-3px_-3px_10px_rgba(255,255,255,0.03),_6px_6px_18px_rgba(0,0,0,0.6)]';
const NEU_INSET =
    'bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-200/60 dark:border-white/5 shadow-[inset_2px_2px_5px_rgba(163,177,198,0.45),_inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65),_inset_-1px_-1px_3px_rgba(255,255,255,0.04)]';

export default function RequestLoginPage() {
    const router = useRouter();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [isCheckingSession, setIsCheckingSession] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
        const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
        if (!token) {
            setIsCheckingSession(false);
            return;
        }
        fetch('/api/request-portal/auth', {
            headers: { Authorization: `Bearer ${token}` },
        })
            .then(res => res.json())
            .then(data => {
                if (data.authenticated) {
                    router.replace('/request-portal');
                } else {
                    localStorage.removeItem(TOKEN_KEY);
                    setIsCheckingSession(false);
                }
            })
            .catch(() => setIsCheckingSession(false));
    }, [router]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);

        if (!email.trim() || !password) {
            setErrorMsg('Please enter your email and password.');
            return;
        }

        setIsLoading(true);
        try {
            const res = await fetch('/api/request-portal/auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: email.trim(), password }),
            });
            const data = await res.json();

            if (!res.ok) {
                setErrorMsg(data.message || 'Sign in failed.');
                return;
            }

            localStorage.setItem(TOKEN_KEY, data.access_token);
            toast.success(`Welcome, ${data.user?.display_name || data.user?.email}!`);
            router.push('/request-portal');
        } catch (err: any) {
            setErrorMsg(err?.message || 'Unable to sign in right now.');
        } finally {
            setIsLoading(false);
        }
    };

    if (isCheckingSession) {
        return (
            <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] flex items-center justify-center p-4">
                <div className="flex items-center gap-2.5 text-sm font-bold text-slate-600 dark:text-slate-300">
                    <RefreshCw className="w-5 h-5 animate-spin text-pink-600" />
                    <span>Checking session...</span>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#0f111a] flex items-center justify-center p-4">
            <div className={`${NEU_CARD} w-full max-w-md p-7 sm:p-8 space-y-6`}>
                {/* Brand Header */}
                <div className="text-center space-y-2">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-pink-600 text-white flex items-center justify-center shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_4px_4px_10px_rgba(219,39,119,0.4)]">
                        <ShoppingCart className="w-7 h-7" />
                    </div>
                    <h1 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
                        Department Item Request Portal
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        Sign in with your authorized employee account to browse inventory and request items.
                    </p>
                </div>

                {errorMsg && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            Company Email
                        </label>
                        <div className="relative">
                            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="name@airshipexpress.ph"
                                required
                                className={`${NEU_INSET} w-full pl-10 pr-4 py-3 rounded-2xl text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40`}
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            Password
                        </label>
                        <div className="relative">
                            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Enter your password"
                                required
                                className={`${NEU_INSET} w-full pl-10 pr-11 py-3 rounded-2xl text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500/40`}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                            >
                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full py-3 rounded-2xl bg-pink-600 hover:bg-pink-700 text-white text-sm font-bold shadow-[-2px_-2px_6px_rgba(255,255,255,0.6),_3px_3px_10px_rgba(219,39,119,0.4)] flex items-center justify-center gap-2 transition-all active:scale-98 cursor-pointer disabled:opacity-60"
                    >
                        {isLoading ? (
                            <>
                                <RefreshCw className="w-4 h-4 animate-spin" />
                                <span>Signing in...</span>
                            </>
                        ) : (
                            <>
                                <LogIn className="w-4 h-4" />
                                <span>Sign In to Request Portal</span>
                            </>
                        )}
                    </button>
                </form>

                <div className={`${NEU_INSET} p-3.5 rounded-2xl flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400`}>
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                        Access is restricted to employees with <strong>Request Login</strong> enabled by an Administrator.
                    </span>
                </div>
            </div>
        </div>
    );
}
