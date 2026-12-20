"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { supabase } from "../../lib/supabase/supabaseClient";
import { hasPasskeyVerified, signOut } from "../../lib/auth";
import { getCurrentRole, hasPathAccess, normalizeRole } from "../../lib/roleAccess";

const INACTIVITY_WARNING_MS = 30 * 1000;
const SECURITY_SETTINGS_STORAGE_KEY = "ftm-security-settings";
const DEFAULT_SESSION_TIMEOUT_MINUTES = 5;
const PUBLIC_PATHS = new Set([
  "/",
  "/ftmAuth",
  "/ftmAuth/passkey-enroll",
  "/passkey-enroll",
  "/ftm/request-login",
  "/ftm/request-portal",
]);

function isPortalOrPublicPath(pathname: string): boolean {
  const clean = pathname.split("?")[0];
  return (
    PUBLIC_PATHS.has(clean) ||
    clean.startsWith("/ftm/request-login/") ||
    clean.startsWith("/ftm/request-portal/")
  );
}

function getSessionTimeoutMs() {
  if (typeof window === "undefined") return DEFAULT_SESSION_TIMEOUT_MINUTES * 60 * 1000;
  try {
    const settings = JSON.parse(window.localStorage.getItem(SECURITY_SETTINGS_STORAGE_KEY) || "{}");
    const minutes = Number(settings.sessionTimeoutMinutes);
    return (Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_SESSION_TIMEOUT_MINUTES) * 60 * 1000;
  } catch {
    return DEFAULT_SESSION_TIMEOUT_MINUTES * 60 * 1000;
  }
}
export default function FtmSecurityProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const lastActivity = useRef(0);
  const signingOut = useRef(false);
  const verifiedUserId = useRef<string | null>(null);
  const [warningOpen, setWarningOpen] = useState(false);
  const [countdown, setCountdown] = useState(Math.ceil(INACTIVITY_WARNING_MS / 1000));

  const handleSessionExpired = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    setWarningOpen(false);
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    // Another tab may have switched accounts while this tab was idle.
    // Only end the session that this tab actually verified.
    if (userId && userId === verifiedUserId.current && hasPasskeyVerified(userId)) await signOut();
    router.replace("/ftmAuth?reason=timeout");
  };

  const handleContinueSession = () => {
    lastActivity.current = Date.now();
    setWarningOpen(false);
    setCountdown(Math.ceil(INACTIVITY_WARNING_MS / 1000));
  };

  useEffect(() => {
    signingOut.current = false;
    lastActivity.current = Date.now();
    startTransition(() => {
      setWarningOpen(false);
      setCountdown(Math.ceil(INACTIVITY_WARNING_MS / 1000));
    });
  }, [pathname]);

  useEffect(() => {
    if (isPortalOrPublicPath(pathname)) return;

    let active = true;
    const enforceSession = async () => {
      const { data, error } = await supabase.auth.getSession();
      if (!active || signingOut.current) return;

      if (error) {
        verifiedUserId.current = null;
        router.replace(`/ftmAuth?next=${encodeURIComponent(pathname)}`);
        return;
      }

      const user = data.session?.user;
      if (!user) {
        verifiedUserId.current = null;
        router.replace(`/ftmAuth?next=${encodeURIComponent(pathname)}`);
        return;
      }

      if (!hasPasskeyVerified(user.id)) {
        // Supabase storage is shared between tabs; verification is per tab.
        // Redirect this tab without revoking another tab's login in progress.
        verifiedUserId.current = null;
        router.replace(`/ftmAuth?next=${encodeURIComponent(pathname)}`);
        return;
      }

      verifiedUserId.current = user.id;

      const role = getCurrentRole() ?? normalizeRole(user.app_metadata?.role ?? user.user_metadata?.role ?? user.role);
      if (!role || !hasPathAccess(role, pathname)) {
        router.replace(`/unauthorized?from=${encodeURIComponent(pathname)}`);
      }
    };

    void enforceSession();
    let authTimer: ReturnType<typeof setTimeout> | undefined;
    const onAuthStateChange = () => {
      clearTimeout(authTimer);
      authTimer = setTimeout(() => { void enforceSession(); }, 0);
    };
    const { data: authSubscription } = supabase.auth.onAuthStateChange(onAuthStateChange);
    return () => {
      active = false;
      clearTimeout(authTimer);
      authSubscription.subscription.unsubscribe();
    };
  }, [pathname, router]);

  useEffect(() => {
    if (isPortalOrPublicPath(pathname)) return;

    const handleOfflineLogout = () => {
      if (signingOut.current) return;
      void handleSessionExpired();
    };

    const handleOnline = () => {
      if (warningOpen) setWarningOpen(false);
      lastActivity.current = Date.now();
    };

    window.addEventListener("offline", handleOfflineLogout);
    window.addEventListener("online", handleOnline);

    if (!navigator.onLine) {
      void handleSessionExpired();
    }

    return () => {
      window.removeEventListener("offline", handleOfflineLogout);
      window.removeEventListener("online", handleOnline);
    };
  }, [pathname, warningOpen, router]);

  useEffect(() => {
    if (isPortalOrPublicPath(pathname)) return;

    const markActivity = () => {
      if (!warningOpen) lastActivity.current = Date.now();
    };
    const activityEvents = ["pointerdown", "keydown", "mousemove", "scroll", "touchstart"];
    activityEvents.forEach((eventName) => window.addEventListener(eventName, markActivity, { passive: true }));

    const timer = window.setInterval(() => {
      if (signingOut.current) return;

      const inactiveMs = Date.now() - lastActivity.current;

      const inactivityTimeoutMs = getSessionTimeoutMs();
      if (inactiveMs >= inactivityTimeoutMs) {
        void handleSessionExpired();
        return;
      }

      const shouldWarn = inactiveMs >= inactivityTimeoutMs - INACTIVITY_WARNING_MS;
      if (shouldWarn) {
        setWarningOpen(true);
        const remainingSeconds = Math.max(0, Math.ceil((inactivityTimeoutMs - inactiveMs) / 1000));
        setCountdown(remainingSeconds);
      }
    }, 1000);

    return () => {
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, markActivity));
      window.clearInterval(timer);
    };
  }, [pathname, router, warningOpen]);

  useEffect(() => {
    if (!warningOpen) return;

    const interval = window.setInterval(() => {
      const inactiveMs = Date.now() - lastActivity.current;
      if (inactiveMs >= getSessionTimeoutMs()) {
        window.clearInterval(interval);
        void handleSessionExpired();
        return;
      }

      setCountdown(Math.max(0, Math.ceil((getSessionTimeoutMs() - inactiveMs) / 1000)));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [warningOpen]);

  return (
    <>
      {children}

      <AnimatePresence>
        {warningOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/55 px-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.96, y: 18 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 18 }}
              className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-2xl"
            >
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 9v3" />
                  <path d="M12 17h.01" />
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
                </svg>
              </div>

              <h3 className="text-xl font-bold text-slate-900">Session Expiring</h3>
              <p className="mt-2 text-sm text-slate-600">
                Your session will end soon because of inactivity.
              </p>
              <p className="mt-4 text-base font-semibold text-amber-600">
                Auto logout in {countdown}s
              </p>

              <button
                type="button"
                onClick={handleContinueSession}
                className="mt-6 w-full rounded-xl bg-[#b80049] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#9b003c]"
              >
                OK
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
