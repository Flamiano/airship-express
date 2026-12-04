"use client";

import { useEffect, useState } from "react";
import { canRegisterPasskeyForDevice, getPasskeyDeviceLimitMessage, recordPasskeyUserOnDevice, signOut } from "../../../(ftm)/lib/auth";
import { ArrowRight, Check, Fingerprint, ShieldCheck } from "lucide-react";
import { supabase } from "../../../(ftm)/lib/supabase/supabaseClient";
import { getFtmApiAccessToken } from "../../../(ftm)/lib/api";
import { createWebAuthnRegistrationCredential } from "../../../(ftm)/lib/passkeyWebAuthn";

type InvitationDetails = { invitationStatus: string; invitationExpiresAt: string; invitationSentAt?: string | null; invitationRevokedAt?: string | null; serverNow: string };
function formatInvitationTime(value: string) {
  return new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "medium" }).format(new Date(value));
}

export default function PasskeyEnrollPage() {
  const [email, setEmail] = useState("");
  const [checking, setChecking] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [registeredOnAccount, setRegisteredOnAccount] = useState(false);
  const [pendingCredential, setPendingCredential] = useState<{ challengeId: string; credential: Record<string, unknown> } | null>(null);
  const [token, setToken] = useState("");
  const [signInUrl, setSignInUrl] = useState("/ftmAuth");
  const [validInvitationLink, setValidInvitationLink] = useState(false);
  const [error, setError] = useState("");
  const [deviceLimit, setDeviceLimit] = useState<number | null>(null);
  const [invitation, setInvitation] = useState<InvitationDetails | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [now, setNow] = useState(0);

  const updateInvitation = (result: Partial<InvitationDetails>) => {
    if (!result.invitationExpiresAt || !result.serverNow || !result.invitationStatus) return;
    setInvitation(result as InvitationDetails);
    setClockOffset(new Date(result.serverNow).getTime() - Date.now());
    setNow(Date.now());
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remainingSeconds = invitation ? Math.max(0, Math.ceil((new Date(invitation.invitationExpiresAt).getTime() - now - clockOffset) / 1000)) : 0;
  const terminalStatus = invitation && ["revoked", "registered", "expired"].includes(invitation.invitationStatus);
  const invitationExpired = Boolean(invitation && !terminalStatus && remainingSeconds === 0);

  useEffect(() => {
    const establishSession = async () => {
      const inviteToken = new URLSearchParams(window.location.search).get("token") || "";
      setToken(inviteToken);
      if (!/^[A-Za-z0-9_-]{40,100}$/.test(inviteToken)) {
        setError("This passkey invitation link is invalid. Ask your administrator to send a new invitation.");
        setChecking(false);
        return;
      }
      setValidInvitationLink(true);
      const destination = `/ftmAuth/passkey-enroll?token=${encodeURIComponent(inviteToken)}`;
      setSignInUrl(`/ftmAuth?next=${encodeURIComponent(destination)}`);
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session?.user) {
        setChecking(false);
        return;
      }

      const accessToken = await getFtmApiAccessToken();
      if (!accessToken) {
        setChecking(false);
        return;
      }
      const headers = new Headers({ "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` });
      const validationResponse = await fetch("/api/auth/passkey-enrollment/validate", { method: "POST", headers, body: JSON.stringify({ token: inviteToken }), credentials: "omit" });
      const validation = await validationResponse.json().catch(() => ({}));
      updateInvitation(validation);
      if (!validationResponse.ok) setError(validation.error || "Unable to verify this passkey invitation.");
      else {
        setDeviceLimit(validation.maxUsersPerDevice);
        setEmail(validation.email || data.session.user.email || "your account");
        const { data: existing } = await supabase.auth.passkey.list();
        setRegisteredOnAccount(Boolean(existing?.length));
      }
      setChecking(false);
    };
    void establishSession().catch(() => {
      setError("Unable to verify this invitation right now. Refresh the page and try again.");
      setChecking(false);
    });
  }, []);

  const completeEnrollment = async (challengeId: string, credential: Record<string, unknown>) => {
    const accessToken = await getFtmApiAccessToken();
    if (!accessToken) throw new Error("Sign in with the invited account again to finish enrollment.");
    const response = await fetch("/api/auth/passkey-enrollment/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ token, challengeId, credential }),
      credentials: "omit",
    });
    const result = await response.json().catch(() => ({}));
    updateInvitation(result);
    if (!response.ok) throw new Error(result.error || "Unable to confirm passkey enrollment.");
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      recordPasskeyUserOnDevice(data.user.id);
    }
    const { error: signOutError } = await signOut();
    setRegistered(true);
    setPendingCredential(null);
    setError(signOutError ? "Your passkey is saved. Select Sign in again to finish closing your enrollment session." : "");
  };

  const returnToSignIn = async () => {
    setRegistering(true);
    try {
      const { error: signOutError } = await signOut();
      if (signOutError) throw signOutError;
      window.location.replace("/ftmAuth");
    } catch {
      setError("Your passkey is saved, but we could not close this session. Please try again.");
      setRegistering(false);
    }
  };

  const registerPasskey = async () => {
    if (invitationExpired || terminalStatus) {
      setError("This invitation is no longer active. Check its status below and ask your administrator for a new invitation.");
      return;
    }
    setError("");
    setRegistering(true);
    const { data: currentUser } = await supabase.auth.getUser();
    if (!currentUser.user?.id || deviceLimit === null || !canRegisterPasskeyForDevice(currentUser.user.id, deviceLimit)) {
      setRegistering(false);
      setError(deviceLimit === null ? "Unable to load the saved device policy. Refresh and try again." : getPasskeyDeviceLimitMessage(deviceLimit));
      return;
    }
    if (pendingCredential) {
      try { await completeEnrollment(pendingCredential.challengeId, pendingCredential.credential); }
      catch (completionError) { setError(completionError instanceof Error ? completionError.message : "Unable to confirm passkey enrollment."); }
      finally { setRegistering(false); }
      return;
    }
    if (registeredOnAccount) {
      setRegistering(false);
      setError("This account already has a registered passkey. Contact your administrator to review its enrollment status.");
      return;
    }
    const accessToken = await getFtmApiAccessToken();
    if (!accessToken) {
      setRegistering(false);
      setError("Sign in with the invited account again to continue.");
      return;
    }
    try {
      const startResponse = await fetch("/api/auth/passkey-enrollment/start", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ token }),
        credentials: "omit",
      });
      const startResult = await startResponse.json().catch(() => ({}));
      updateInvitation(startResult);
      if (!startResponse.ok) throw new Error(startResult.error || "Unable to start passkey registration.");
      const credential = await createWebAuthnRegistrationCredential(startResult.options) as Record<string, unknown>;
      const pending = { challengeId: String(startResult.challengeId), credential };
      setPendingCredential(pending);
      setRegisteredOnAccount(true);
      await completeEnrollment(pending.challengeId, pending.credential);
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : "Passkey registration was not completed.");
    } finally {
      setRegistering(false);
    }
  };

  if (registered) return (
    <main className="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-[#fff8fc] px-5 py-10 text-slate-900">
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-pink-200/40 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-rose-200/40 blur-3xl" />
      <section aria-labelledby="enrollment-success-title" className="relative w-full max-w-[460px] overflow-hidden rounded-[32px] border border-white bg-white/95 shadow-[0_24px_80px_-24px_rgba(157,23,77,0.25)]">
        <div className="h-1.5 bg-gradient-to-r from-pink-600 via-rose-400 to-pink-300" />
        <div className="px-6 py-9 text-center sm:px-10 sm:py-11">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.25em] text-pink-700">Airship Express · Secure access</p>
          <div className="relative mx-auto mb-7 mt-8 flex h-24 w-24 items-center justify-center rounded-[28px] border border-pink-100 bg-gradient-to-br from-pink-50 to-white shadow-[0_8px_24px_rgba(190,24,93,0.08)]">
            <Fingerprint aria-hidden="true" className="h-12 w-12 text-pink-600" strokeWidth={1.5} />
            <span className="absolute -bottom-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full border-4 border-white bg-emerald-500 text-white"><Check aria-hidden="true" className="h-4 w-4" strokeWidth={3} /></span>
          </div>
          <div role="status" aria-live="polite">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-emerald-700">Registration complete</p>
            <h1 id="enrollment-success-title" className="mt-3 text-3xl font-black tracking-tight">Your passkey is ready.</h1>
            <p className="mx-auto mt-4 max-w-xs text-sm leading-6 text-slate-600">You have successfully registered your passkey. Please sign in again to access your account.</p>
          </div>
          <div className="mt-6 flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-left">
            <ShieldCheck aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-600" />
            <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Passkey registered for</p><p className="mt-0.5 break-all text-sm font-semibold text-slate-800">{email}</p></div>
          </div>
          {error && <p role="alert" className="mt-4 text-xs leading-5 text-rose-700">{error}</p>}
          <button type="button" onClick={() => void returnToSignIn()} disabled={registering} className="mt-7 flex w-full items-center justify-center gap-2 rounded-2xl bg-pink-600 px-5 py-4 text-sm font-bold text-white shadow-[0_8px_20px_rgba(219,39,119,0.2)] transition hover:bg-pink-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-pink-200 disabled:cursor-wait disabled:opacity-60">{registering ? "Opening sign in…" : "Sign in again"}<ArrowRight aria-hidden="true" className="h-4 w-4" /></button>
          <p className="mt-4 text-xs leading-5 text-slate-500">Use your new passkey when prompted during sign-in.</p>
        </div>
      </section>
    </main>
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#fff7fb] px-5 py-10 text-slate-900">
      <section className="w-full max-w-md rounded-[28px] border border-pink-100 bg-white p-8 shadow-[0_20px_60px_rgba(190,24,93,0.14),inset_0_1px_0_white]">
        <p className="text-xs font-bold uppercase tracking-[0.25em] text-pink-700">Airship Express · Secure Access</p>
        <h1 className="mt-4 text-2xl font-black tracking-tight">Passkey enrollment</h1>
        {checking ? (
          <p className="mt-4 text-sm text-slate-500">Checking your invitation and account...</p>
        ) : !email && !error ? (
          <>
            <p className="mt-3 text-sm leading-6 text-slate-600">This secure invitation is tied to the verified email address it was sent to. Sign in with that account, then return here to register the passkey on your own device.</p>
            <a href={signInUrl} className="mt-6 block w-full rounded-2xl bg-[#c00050] px-5 py-3.5 text-center text-sm font-bold text-white shadow-[0_8px_18px_rgba(192,0,80,0.2)]">Sign in to continue</a>
          </>
        ) : !error ? (
          <>
            <p className="mt-3 text-sm leading-6 text-slate-600">Verified account: <strong className="text-slate-900">{email}</strong>. Register with your own device using its native fingerprint, Face ID, or device PIN prompt.</p>
            {!registeredOnAccount ? <button type="button" onClick={() => void registerPasskey()} disabled={registering || invitationExpired || Boolean(terminalStatus)} className="mt-6 w-full rounded-2xl bg-[#c00050] px-5 py-3.5 text-sm font-bold text-white shadow-[0_8px_18px_rgba(192,0,80,0.2)] disabled:cursor-not-allowed disabled:opacity-60">{registering ? "Waiting for your device..." : "Register passkey on this device"}</button> : <p className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">This account already has a registered passkey. Contact your administrator if its status needs to be reviewed.</p>}
            <p className="mt-3 text-[11px] leading-5 text-slate-500">The authenticator handles your private key and device PIN. Airship Express never sees or stores them.</p>
          </>
        ) : null}
        {invitation && !registered && <div className="mt-4 rounded-2xl border border-pink-100 bg-pink-50/50 px-4 py-3 text-xs text-slate-700">
          <p className="font-bold">Invitation: {invitationExpired ? "Expired" : invitation.invitationStatus.replaceAll("_", " ")}</p>
          {invitation.invitationSentAt && <p className="mt-2">Sent: {formatInvitationTime(invitation.invitationSentAt)} (Manila)</p>}
          <p className="mt-1">{invitationExpired || invitation.invitationStatus === "expired" ? "Expired" : "Expires"}: {formatInvitationTime(invitation.invitationExpiresAt)} (Manila)</p>
          {invitation.invitationRevokedAt && <p className="mt-1">Revoked: {formatInvitationTime(invitation.invitationRevokedAt)} (Manila)</p>}
          {!terminalStatus && !invitationExpired && <p className="mt-2 font-semibold" role="timer">Time remaining: {Math.floor(remainingSeconds / 3600)}h {Math.floor(remainingSeconds % 3600 / 60)}m {remainingSeconds % 60}s</p>}
          <button type="button" onClick={() => window.location.reload()} disabled={registering} className="mt-3 font-bold text-pink-700 underline disabled:opacity-50">Refresh invitation status</button>
        </div>}
        {error && <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"><p>{error}</p>{validInvitationLink && !email && <a href={signInUrl} className="mt-2 inline-block font-bold text-pink-700 underline">Sign in with the invited account</a>}{email && pendingCredential && <button type="button" onClick={() => void registerPasskey()} disabled={registering} className="mt-3 rounded-xl bg-pink-700 px-3 py-2 font-bold text-white disabled:opacity-50">{registering ? "Finishing..." : "Retry enrollment confirmation"}</button>}</div>}
      </section>
    </main>
  );
}
