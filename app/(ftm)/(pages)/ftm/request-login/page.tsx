"use client";

import { portalFetch as fetch } from "../../../lib/departmentPortalApi";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../request-portal/portal.module.css";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  CircleAlert,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";

const AUTHORIZED_DEPARTMENTS = [
  "Human Resource Management System (HRMS / HCM)",
  "Financial Management System (Transaction Core)",
  "Supply Chain & Inventory Management",
  "Fleet & Transportation Management",
  "Freight Operations & Shipment Execution",
  "Service Provider & Network Control",
  "Customer Relationship & Business Control",
];

export default function FtmRequestLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/delivery-portal/auth", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.authenticated) {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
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
      router.push("/ftm/request-portal");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to connect to the delivery portal.");
    } finally {
      setSubmitting(false);
    }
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
            {AUTHORIZED_DEPARTMENTS.map((department) => <span key={department} className={styles.loginTag}>{department}</span>)}
          </div>
        </div>
        <footer className={styles.loginFooter}>Airship Express &middot; Fleet &amp; Transportation Management</footer>
      </section>
      <section className={styles.loginPanel}>
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ftm/airship-logo.png" alt="Airship Express" className={styles.loginMobileBrand} />
          <div className={styles.eyebrow}>Department sign in</div>
          <h2>Welcome back</h2>
          <p className="mt-2">Sign in with your department account to request a delivery or check its progress.</p>
          <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
            <div>
              <label
                htmlFor="ftm-portal-email"
                className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500"
              >
                Department Email
              </label>
              <input
                id="ftm-portal-email"
                type="email"
                autoComplete="email"
                disabled={submitting}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="department.user@airship-express.com"
                required
                className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#b80049] focus:ring-2 focus:ring-rose-100 disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="ftm-portal-password"
                className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500"
              >
                Password
              </label>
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

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#b80049] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#9b003c] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  <span>Sign in to Portal</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
          <div className="mt-7 flex items-start gap-2.5 border-t border-slate-300/40 pt-5">
            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-pink-500" />
            <p>Use your authorized department account. Your department&apos;s requests stay in its own workspace.</p>
          </div>
          <a href="/ftmAuth" className="mt-6 inline-flex items-center gap-2 text-xs font-semibold text-pink-600">FTM Staff Login <ArrowRight className="h-3.5 w-3.5" /></a>
        </div>
      </section>
    </div>
  );
}
