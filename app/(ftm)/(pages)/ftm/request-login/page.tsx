"use client";

import { portalFetch as fetch } from "../../../lib/departmentPortalApi";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../request-portal/portal.module.css";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  CircleAlert,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { evaluatePasswordStrength } from "../../../lib/departmentAccounts";

const AUTHORIZED_DEPARTMENTS = [
  "Human Resource Management System (HRMS / HCM)",
  "Financial Management System (Transaction Core)",
  "Supply Chain & Inventory Management",
  "Fleet & Transportation Management",
  "Freight Operations & Shipment Execution",
  "Service Provider & Network Control",
  "Customer Relationship & Business Control",
];

type AuthView = "login" | "change_password" | "forgot" | "reset";

function PasswordStrengthChecklist({ password }: { password: string }) {
  const s = evaluatePasswordStrength(password);
  const rules = [
    ["10+ characters", s.minLength],
    ["Uppercase (A–Z)", s.hasUpper],
    ["Lowercase (a–z)", s.hasLower],
    ["Number (0–9)", s.hasNumber],
    ["Symbol (!@#$…)", s.hasSymbol],
  ] as const;

  return (
    <ul className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
      {rules.map(([label, ok]) => (
        <li
          key={label}
          className={`flex items-center gap-1.5 font-medium ${ok ? "text-emerald-700" : "text-slate-400"}`}
        >
          <Check className={`h-3 w-3 ${ok ? "text-emerald-600" : "text-slate-300"}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}

export default function FtmRequestLoginPage() {
  const router = useRouter();
  const [view, setView] = useState<AuthView>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Change / Reset password fields
  const [currentPassword, setCurrentPassword] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    const emailParam = params.get("email");
    if (emailParam) setEmail(emailParam);

    if (mode === "reset-password") {
      setView("reset");
      setCheckingSession(false);
      return;
    }

    fetch("/api/delivery-portal/auth", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.authenticated) {
          if (data.must_change_password || mode === "change-password") {
            if (data.user?.email) setEmail(String(data.user.email));
            setView("change_password");
            setCheckingSession(false);
            return;
          }
          router.replace("/ftm/request-portal");
          return;
        }
        setCheckingSession(false);
      })
      .catch(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg("Enter your authorized department email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/delivery-portal/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        must_change_password?: boolean;
        error?: string;
        retryAfterSeconds?: number;
      };
      if (!res.ok || !data.authenticated) {
        const extra =
          data.retryAfterSeconds && data.retryAfterSeconds > 0
            ? ` Try again in ${Math.ceil(data.retryAfterSeconds)}s.`
            : "";
        setErrorMsg((data.error || "Sign in failed.") + extra);
        return;
      }
      if (data.must_change_password) {
        setCurrentPassword(password);
        setPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setNoticeMsg("For security, you must replace your temporary password before accessing the portal.");
        setView("change_password");
        return;
      }
      router.push("/ftm/request-portal");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to connect to the delivery portal.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleFirstLoginPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    const strength = evaluatePasswordStrength(newPassword);
    if (!currentPassword) {
      setErrorMsg("Enter your current temporary password.");
      return;
    }
    if (!strength.valid) {
      setErrorMsg("Choose a stronger password meeting all security requirements below.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("New password and confirmation do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/delivery-portal/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || "Unable to update password.");
        return;
      }
      router.push("/ftm/request-portal");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error while changing password.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg("Enter your registered department Gmail address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/delivery-portal/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || "Unable to send reset code.");
        return;
      }
      setNoticeMsg(
        data.message || "If an active department account matches that email, a 6-digit code was sent via Gmail."
      );
      setView("reset");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to request password reset.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!/^\d{6}$/.test(resetCode.trim())) {
      setErrorMsg("Enter the 6-digit verification code sent to your Gmail.");
      return;
    }
    if (!evaluatePasswordStrength(newPassword).valid) {
      setErrorMsg("Choose a stronger password meeting all security requirements below.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("New password and confirmation do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/delivery-portal/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          code: resetCode.trim(),
          new_password: newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; message?: string; error?: string };
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || "Unable to reset password.");
        return;
      }
      setPassword("");
      setResetCode("");
      setNewPassword("");
      setConfirmPassword("");
      setNoticeMsg(data.message || "Password reset complete. Sign in with your new password.");
      setView("login");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to reset password.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOutToLogin = async () => {
    await fetch("/api/delivery-portal/auth", { method: "DELETE" }).catch(() => null);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setErrorMsg(null);
    setNoticeMsg(null);
    setView("login");
  };

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6 text-slate-700">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <RefreshCw className="h-4 w-4 animate-spin text-[#b80049]" />
          <span>Checking department portal session…</span>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.login}>
      <section className={styles.loginHero}>
        <div className={styles.loginBrand}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ftm/airship-logo.png" alt="Airship Express" />
          <span className={styles.loginTag}>FTM Request Portal</span>
        </div>
        <div>
          <div className={styles.eyebrow}>Fleet &amp; Transportation Management</div>
          <h1>Your deliveries.<br /><span>One place to request.</span></h1>
          <p>Request transportation for your department and stay connected to every delivery. From pickup details to arrival updates, your fleet team is one request away.</p>
          <div className={styles.loginHighlights}>
            <span><Building2 />Department requests</span>
            <span><Truck />Delivery tracking</span>
            <span><ShieldCheck />Secure access</span>
          </div>
          <div className="mt-8 flex max-w-xl flex-wrap gap-2" aria-label="Supported departments">
            {AUTHORIZED_DEPARTMENTS.map((department) => (
              <span key={department} className={styles.loginTag}>{department}</span>
            ))}
          </div>
        </div>
        <footer className={styles.loginFooter}>Airship Express &middot; Fleet &amp; Transportation Management</footer>
      </section>

      <section className={styles.loginPanel}>
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ftm/airship-logo.png" alt="Airship Express" className={styles.loginMobileBrand} />

          {view === "login" && (
            <>
              <div className={styles.eyebrow}>Department sign in</div>
              <h2>Welcome back</h2>
              <p className="mt-2">Sign in with your authorized department Gmail account to request a delivery or track its progress.</p>

              <form onSubmit={handleLogin} className="mt-7 space-y-5" noValidate>
                <div>
                  <label htmlFor="ftm-portal-email" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Department Gmail
                  </label>
                  <input
                    id="ftm-portal-email"
                    type="email"
                    autoComplete="email"
                    disabled={submitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="department@gmail.com"
                    required
                    className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#b80049] focus:ring-2 focus:ring-rose-100 disabled:opacity-60"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="ftm-portal-password" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setNoticeMsg(null);
                        setView("forgot");
                      }}
                      className="text-xs font-semibold text-[#b80049] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-2">
                    <input
                      id="ftm-portal-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      disabled={submitting}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#b80049] focus:ring-2 focus:ring-rose-100 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {noticeMsg && (
                  <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{noticeMsg}</span>
                  </div>
                )}
                {errorMsg && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b80049] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#9b003c] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? <><Loader2 className="h-4 w-4 animate-spin" />Signing in…</> : <><span>Sign in to Portal</span><ArrowRight className="h-4 w-4" /></>}
                </button>
              </form>
            </>
          )}

          {view === "change_password" && (
            <>
              <div className={styles.eyebrow}>First-login security</div>
              <h2>Change temporary password</h2>
              <p className="mt-2">Set a strong permanent password for <strong>{email || "your account"}</strong> before entering the Delivery Request Portal.</p>

              <form onSubmit={handleFirstLoginPasswordChange} className="mt-6 space-y-4" noValidate>
                <div>
                  <label htmlFor="ftm-current-pw" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Current / Temporary Password
                  </label>
                  <input
                    id="ftm-current-pw"
                    type="password"
                    autoComplete="current-password"
                    disabled={submitting}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#b80049] focus:ring-2 focus:ring-rose-100"
                  />
                </div>

                <div>
                  <label htmlFor="ftm-new-pw" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    New Permanent Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="ftm-new-pw"
                      type={showNewPassword ? "text" : "password"}
                      autoComplete="new-password"
                      disabled={submitting}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      className="block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-11 text-sm text-slate-900 outline-none focus:border-[#b80049] focus:ring-2 focus:ring-rose-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                    >
                      {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <PasswordStrengthChecklist password={newPassword} />
                </div>

                <div>
                  <label htmlFor="ftm-confirm-pw" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Confirm New Password
                  </label>
                  <input
                    id="ftm-confirm-pw"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    disabled={submitting}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#b80049] focus:ring-2 focus:ring-rose-100"
                  />
                </div>

                {noticeMsg && (
                  <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                    <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{noticeMsg}</span>
                  </div>
                )}
                {errorMsg && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b80049] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#9b003c] disabled:opacity-60"
                >
                  {submitting ? <><Loader2 className="h-4 w-4 animate-spin" />Updating password…</> : <><span>Update Password &amp; Enter Portal</span><ArrowRight className="h-4 w-4" /></>}
                </button>
                <button type="button" onClick={() => void handleSignOutToLogin()} className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-800">
                  Sign out and return to login
                </button>
              </form>
            </>
          )}

          {view === "forgot" && (
            <>
              <div className={styles.eyebrow}>Account recovery</div>
              <h2>Forgot password</h2>
              <p className="mt-2">Enter your registered department Gmail address. We will send a 6-digit verification code to reset your password.</p>

              <form onSubmit={handleForgotPassword} className="mt-7 space-y-5" noValidate>
                <div>
                  <label htmlFor="ftm-forgot-email" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Department Gmail
                  </label>
                  <input
                    id="ftm-forgot-email"
                    type="email"
                    autoComplete="email"
                    disabled={submitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="department@gmail.com"
                    required
                    className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#b80049] focus:ring-2 focus:ring-rose-100"
                  />
                </div>

                {errorMsg && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b80049] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#9b003c] disabled:opacity-60"
                >
                  {submitting ? <><Loader2 className="h-4 w-4 animate-spin" />Sending code…</> : <><Mail className="h-4 w-4" /><span>Send Reset Code via Gmail</span></>}
                </button>
                <button
                  type="button"
                  onClick={() => { setErrorMsg(null); setNoticeMsg(null); setView("login"); }}
                  className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#b80049]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                </button>
              </form>
            </>
          )}

          {view === "reset" && (
            <>
              <div className={styles.eyebrow}>Verify &amp; reset</div>
              <h2>Reset your password</h2>
              <p className="mt-2">Enter the 6-digit code sent to your Gmail and choose a new password.</p>

              <form onSubmit={handleResetPassword} className="mt-6 space-y-4" noValidate>
                <div>
                  <label htmlFor="ftm-reset-email" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Department Gmail
                  </label>
                  <input
                    id="ftm-reset-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#b80049]"
                  />
                </div>
                <div>
                  <label htmlFor="ftm-reset-code" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    6-Digit Verification Code
                  </label>
                  <input
                    id="ftm-reset-code"
                    inputMode="numeric"
                    maxLength={6}
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    required
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-center font-mono text-lg font-bold tracking-[0.4em] text-slate-900 outline-none focus:border-[#b80049]"
                  />
                </div>
                <div>
                  <label htmlFor="ftm-reset-new-pw" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    New Password
                  </label>
                  <input
                    id="ftm-reset-new-pw"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#b80049]"
                  />
                  <PasswordStrengthChecklist password={newPassword} />
                </div>
                <div>
                  <label htmlFor="ftm-reset-confirm-pw" className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Confirm Password
                  </label>
                  <input
                    id="ftm-reset-confirm-pw"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#b80049]"
                  />
                </div>

                {noticeMsg && (
                  <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{noticeMsg}</span>
                  </div>
                )}
                {errorMsg && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b80049] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#9b003c] disabled:opacity-60"
                >
                  {submitting ? <><Loader2 className="h-4 w-4 animate-spin" />Resetting password…</> : <span>Reset Password</span>}
                </button>
                <div className="flex items-center justify-between text-xs font-semibold">
                  <button type="button" onClick={() => { setErrorMsg(null); setView("forgot"); }} className="text-[#b80049] hover:underline">
                    Resend code
                  </button>
                  <button type="button" onClick={() => { setErrorMsg(null); setView("login"); }} className="text-slate-600 hover:text-slate-900">
                    Back to Sign In
                  </button>
                </div>
              </form>
            </>
          )}

          <div className="mt-7 flex items-start gap-2.5 border-t border-slate-300/40 pt-5">
            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-pink-500" />
            <p>Each department can only view and track its own requests. FTM Administrators manage all departments under Admin Settings.</p>
          </div>
          <a href="/ftmAuth" className="mt-5 inline-flex items-center gap-2 text-xs font-semibold text-pink-600">
            FTM Staff Login <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </section>
    </div>
  );
}
