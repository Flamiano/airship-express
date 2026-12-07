'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
    Eye,
    EyeOff,
    Loader2,
    RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import OtpVerificationModal from '../../../(auth)/scAuth/modals/OtpVerificationModal';

const TOKEN_KEY = 'sc_request_portal_token';

export default function RequestLoginPage() {
    const router = useRouter();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [isCheckingSession, setIsCheckingSession] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // OTP verification modal state
    const [showOtpModal, setShowOtpModal] = useState(false);
    const [otpTargetEmail, setOtpTargetEmail] = useState('');
    const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
    const [otpTargetUserId, setOtpTargetUserId] = useState('');
    const [otpTargetRole, setOtpTargetRole] = useState('Employee');
    const [otpTargetDisplayName, setOtpTargetDisplayName] = useState('');
    const [otpCode, setOtpCode] = useState(['', '', '', '', '', '']);
    const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
    const [isResendingOtp, setIsResendingOtp] = useState(false);
    const [countdown, setCountdown] = useState(0);
    const [otpExpiresIn, setOtpExpiresIn] = useState(0);
    const [otpError, setOtpError] = useState<string | null>(null);
    const [otpSuccess, setOtpSuccess] = useState<string | null>(null);

    useEffect(() => {
        if (countdown > 0) {
            const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
            return () => clearTimeout(timer);
        }
    }, [countdown]);

    useEffect(() => {
        if (otpExpiresIn > 0) {
            const timer = setTimeout(() => setOtpExpiresIn((t) => t - 1), 1000);
            return () => clearTimeout(timer);
        }
    }, [otpExpiresIn]);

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

            if (data.requireOtp) {
                setOtpTargetEmail(data.email || email.trim().toLowerCase());
                setOtpMaskedEmail(data.maskedEmail || email.trim());
                setOtpTargetUserId(data.userId || '');
                setOtpTargetRole(data.role || 'Employee');
                setOtpTargetDisplayName(data.displayName || data.email || 'Employee');
                setOtpCode(['', '', '', '', '', '']);
                setOtpError(null);
                setOtpSuccess(null);
                setCountdown(120);
                setOtpExpiresIn(300);
                setShowOtpModal(true);
                toast.success(`Security code sent to ${data.maskedEmail || data.email}`);
                setTimeout(() => document.getElementById('otp-0')?.focus(), 150);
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

    const handleOtpChange = (index: number, value: string) => {
        if (!/^\d*$/.test(value)) return;
        const next = [...otpCode];
        next[index] = value.slice(-1);
        setOtpCode(next);
        setOtpError(null);
        if (value && index < 5) {
            document.getElementById(`otp-${index + 1}`)?.focus();
        }
    };

    const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Backspace' && !otpCode[index] && index > 0) {
            document.getElementById(`otp-${index - 1}`)?.focus();
        }
    };

    const handleOtpPaste = (e: React.ClipboardEvent) => {
        e.preventDefault();
        const pasted = e.clipboardData.getData('text').trim();
        if (!/^\d{6}$/.test(pasted)) return;
        setOtpCode(pasted.split(''));
        setOtpError(null);
        document.getElementById('otp-5')?.focus();
    };

    const handleVerifyOtp = async () => {
        const code = otpCode.join('');
        if (code.length !== 6) {
            setOtpError('Please enter all 6 digits of your security code.');
            return;
        }
        if (otpExpiresIn === 0) {
            setOtpError('Your security code has expired. Please click Resend Code.');
            return;
        }

        setIsVerifyingOtp(true);
        setOtpError(null);
        setOtpSuccess(null);

        try {
            const res = await fetch('/api/request-portal/auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'verify-otp',
                    email: otpTargetEmail,
                    userId: otpTargetUserId,
                    otp: code,
                }),
            });
            const data = await res.json();

            if (!res.ok) {
                setOtpError(data.message || 'Invalid security code.');
                setOtpCode(['', '', '', '', '', '']);
                setTimeout(() => document.getElementById('otp-0')?.focus(), 100);
                return;
            }

            setOtpSuccess('Security code verified!');
            localStorage.setItem(TOKEN_KEY, data.access_token);
            toast.success(`Welcome, ${data.user?.display_name || data.user?.email}!`);
            setShowOtpModal(false);
            router.push('/request-portal');
        } catch (err: any) {
            setOtpError(err?.message || 'Failed to verify security code.');
        } finally {
            setIsVerifyingOtp(false);
        }
    };

    const handleResendOtp = async () => {
        if (isResendingOtp || countdown > 0) return;

        setIsResendingOtp(true);
        setOtpError(null);
        setOtpSuccess(null);

        try {
            const res = await fetch('/api/request-portal/auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'resend-otp',
                    email: otpTargetEmail,
                    userId: otpTargetUserId,
                }),
            });
            const data = await res.json();

            if (!res.ok) {
                setOtpError(data.message || 'Failed to resend security code.');
                toast.error(data.message || 'Failed to resend security code.');
                return;
            }

            setOtpSuccess('A new 6-digit security code has been sent to your email.');
            toast.success(`New security code sent to ${data.maskedEmail || otpMaskedEmail}`);
            setCountdown(120);
            setOtpExpiresIn(300);
            setOtpCode(['', '', '', '', '', '']);
            setTimeout(() => document.getElementById('otp-0')?.focus(), 100);
        } catch (err: any) {
            setOtpError(err?.message || 'Failed to resend security code.');
        } finally {
            setIsResendingOtp(false);
        }
    };

    if (isCheckingSession) {
        return (
            <div className="min-h-screen bg-paper dark:bg-ink flex items-center justify-center p-4">
                <div className="flex items-center gap-2.5 text-sm font-medium text-muted dark:text-paper/70">
                    <RefreshCw className="w-5 h-5 animate-spin text-accent" />
                    <span>Checking session...</span>
                </div>
            </div>
        );
    }

    return (
        <div className="supplychain-container h-dvh w-full bg-paper dark:bg-ink text-ink dark:text-paper font-rethink grid grid-cols-1 lg:grid-cols-[1fr_460px] transition-colors duration-300">
            {/* Left side - Branding Hero */}
            <div className="relative hidden lg:flex flex-col justify-between border-r border-line dark:border-paper/10 px-16 py-14 overflow-hidden">
                <div className="absolute bottom-14 right-14 rotate-[-6deg] select-none">
                    <div className="flex items-center gap-2 rounded-full border border-line dark:border-paper/15 px-4 py-2">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                        <span className="font-rethink text-[10px] font-medium uppercase tracking-[0.16em] text-muted dark:text-paper/70">
                            Request Portal
                        </span>
                    </div>
                </div>

                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, ease: 'easeOut' }}
                >
                    <Image
                        src="/images/logo-remove-bg.png"
                        alt="Airship Express"
                        width={168}
                        height={48}
                        className="h-10 w-auto dark:brightness-0 dark:invert transition-all"
                        priority
                    />
                </motion.div>

                <motion.div
                    className="max-w-lg"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55, ease: 'easeOut', delay: 0.1 }}
                >
                    <p className="font-rethink text-[13px] font-medium uppercase tracking-[0.2em] text-accent">
                        Department Requisition
                    </p>
                    <h1 className="mt-5 font-bricolage text-[44px] font-medium leading-[1.05] tracking-tight text-ink dark:text-paper">
                        Department
                        <br />
                        Item Request
                        <br />
                        Portal
                    </h1>
                    <p className="mt-5 text-[15px] leading-relaxed text-muted dark:text-paper/70">
                        Browse authorized inventory items, submit department requisitions, and track fulfillment status in real time.
                    </p>
                </motion.div>

                <div className="flex items-center gap-2 text-[12px] text-muted dark:text-paper/60">
                    <span className="h-1 w-1 rounded-full bg-accent" />
                    Internal use only &middot; Airship Express Supply Chain
                </div>
            </div>

            {/* Right side - Login Form */}
            <div className="h-dvh overflow-y-auto flex items-center justify-center px-5 py-8 sm:px-12 sm:py-16 bg-paper dark:bg-ink">
                <motion.div
                    className="w-full max-w-sm"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, ease: 'easeOut', delay: 0.15 }}
                >
                    <div className="mb-6 sm:mb-10 lg:hidden">
                        <Image
                            src="/images/logo-remove-bg.png"
                            alt="Airship Express"
                            width={144}
                            height={40}
                            className="h-8 w-auto sm:h-9 dark:brightness-0 dark:invert transition-all"
                            priority
                        />
                    </div>

                    <p className="font-rethink text-[12px] sm:text-[13px] font-medium uppercase tracking-[0.2em] text-accent">
                        Welcome back
                    </p>
                    <h2 className="mt-2 sm:mt-3 font-bricolage text-[24px] sm:text-[28px] lg:text-[30px] font-medium tracking-tight text-ink dark:text-paper">
                        Sign in to Request Portal
                    </h2>
                    <p className="mt-2 sm:mt-2.5 text-[13.5px] sm:text-[14.5px] leading-relaxed text-muted dark:text-paper/70">
                        Use your authorized employee email and password.
                    </p>

                    <form
                        onSubmit={handleSubmit}
                        className="mt-6 sm:mt-9 lg:mt-11 space-y-5 sm:space-y-6"
                        noValidate
                    >
                        <div>
                            <label
                                htmlFor="request-email"
                                className="block text-[11.5px] sm:text-[12.5px] font-medium uppercase tracking-[0.1em] text-muted dark:text-paper/70"
                            >
                                Company Email
                            </label>
                            <input
                                id="request-email"
                                type="email"
                                autoComplete="email"
                                value={email}
                                disabled={isLoading}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="name@airshipexpress.ph"
                                required
                                className="mt-2 block w-full border-0 border-b border-line dark:border-paper/20 bg-transparent px-0 py-2 text-[14px] sm:text-[15px] text-ink dark:text-paper placeholder:text-muted/40 dark:placeholder:text-paper/40 outline-none transition focus:border-accent dark:focus:border-accent disabled:opacity-50 disabled:cursor-not-allowed"
                            />
                        </div>

                        <div>
                            <label
                                htmlFor="request-password"
                                className="block text-[11.5px] sm:text-[12.5px] font-medium uppercase tracking-[0.1em] text-muted dark:text-paper/70"
                            >
                                Password
                            </label>
                            <div className="relative">
                                <input
                                    id="request-password"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="current-password"
                                    value={password}
                                    disabled={isLoading}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    className="mt-2 block w-full border-0 border-b border-line dark:border-paper/20 bg-transparent px-0 py-2 pr-12 text-[14px] sm:text-[15px] text-ink dark:text-paper placeholder:text-muted/40 dark:placeholder:text-paper/40 outline-none transition focus:border-accent dark:focus:border-accent disabled:opacity-50 disabled:cursor-not-allowed"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    className="absolute bottom-2 right-0 p-1.5 text-muted hover:text-ink dark:text-paper/80 dark:hover:text-paper transition-colors cursor-pointer"
                                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                                >
                                    {showPassword ? (
                                        <EyeOff size={20} strokeWidth={2} />
                                    ) : (
                                        <Eye size={20} strokeWidth={2} />
                                    )}
                                </button>
                            </div>
                        </div>

                        {errorMsg && (
                            <div role="alert" className="border-l-2 border-accent pl-3 text-[13px] text-accent">
                                {errorMsg}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full px-4 py-3.5 text-[14px] font-medium tracking-wide transition-colors duration-200 flex items-center justify-center gap-2 cursor-pointer rounded-xl bg-ink dark:bg-paper text-paper dark:text-ink hover:bg-accent dark:hover:bg-accent dark:hover:text-paper disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isLoading ? (
                                <>
                                    <Loader2 className="animate-spin" size={18} />
                                    Signing in…
                                </>
                            ) : (
                                'Sign in'
                            )}
                        </button>
                    </form>

                    <div className="mt-6 p-4 rounded-2xl bg-[#EAF0F6] dark:bg-[#13161F] border border-white/60 dark:border-white/[0.06] shadow-[inset_2px_2px_5px_#cbd6e4,inset_-2px_-2px_5px_#ffffff] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.6),inset_-1px_-1px_4px_rgba(255,255,255,0.02)] transition-all">
                        <p className="text-center text-xs sm:text-[12.5px] text-slate-600 dark:text-slate-300 font-medium">
                            Access is restricted to employees with <strong>Request Login</strong> enabled by an Administrator.
                        </p>
                    </div>
                </motion.div>
            </div>

            <OtpVerificationModal
                isOpen={showOtpModal}
                onClose={() => {
                    setShowOtpModal(false);
                    setOtpCode(['', '', '', '', '', '']);
                    setOtpError(null);
                    setOtpSuccess(null);
                }}
                email={otpTargetEmail}
                maskedEmail={otpMaskedEmail}
                role={otpTargetRole}
                displayName={otpTargetDisplayName}
                otpCode={otpCode}
                handleOtpChange={handleOtpChange}
                handleOtpKeyDown={handleOtpKeyDown}
                handleOtpPaste={handleOtpPaste}
                onVerify={handleVerifyOtp}
                onResend={handleResendOtp}
                isVerifying={isVerifyingOtp}
                isResending={isResendingOtp}
                countdown={countdown}
                otpExpiresIn={otpExpiresIn}
                otpError={otpError}
                otpSuccess={otpSuccess}
            />
        </div>
    );
}
