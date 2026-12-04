import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendFtmEmail } from "./ftmOtp";

export const FTM_PASSKEY_INVITE_TTL_HOURS = 24;

export function hashPasskeyInviteToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createPasskeyInviteToken() {
  return randomBytes(32).toString("base64url");
}

export async function sendPasskeyEnrollmentInvitation(input: {
  email: string;
  name: string;
  token: string;
  origin: string;
  expiresAt: string;
}) {
  const inviteUrl = new URL("/ftmAuth/passkey-enroll", input.origin);
  inviteUrl.searchParams.set("token", input.token);
  const expiry = new Date(input.expiresAt).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
  const subject = "Airship Express passkey enrollment invitation";
  const text = `Hello ${input.name || "there"},\n\nAn Airship Express administrator authorized passkey enrollment for your account. Open this secure link, sign in to your own account, and register a passkey on your device: ${inviteUrl.toString()}\n\nThe invitation expires ${expiry} (Philippine time) and can only be used by the verified email account it was sent to. If you did not expect this, contact your administrator.`;
  const html = `<div style="font-family:Arial,sans-serif;background:#fff7fb;color:#172033;padding:28px;border-radius:16px"><p style="margin:0 0 10px;color:#c00050;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Airship Express · Secure Access</p><h1 style="font-size:22px;margin:0 0 12px">Passkey enrollment</h1><p>Hello ${escapeHtml(input.name || "there")},</p><p>An administrator authorized passkey enrollment for your account. Use your own device to verify your account and complete the native WebAuthn prompt.</p><p><a href="${escapeHtml(inviteUrl.toString())}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#c00050;color:#fff;text-decoration:none;font-weight:700">Review invitation</a></p><p style="font-size:13px;color:#58667e">This single-use invitation expires ${escapeHtml(expiry)} Philippine time. It only works for the verified email address it was sent to.</p><p style="font-size:12px;color:#77839a">If you did not expect this, contact your administrator. Airship Express never receives your passkey’s private key or device PIN.</p></div>`;
  await sendFtmEmail(input.email, subject, text, html);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] || character);
}

export async function getVerifiedAuthUser(service: SupabaseClient, accessToken: string) {
  const { data, error } = await service.auth.getUser(accessToken);
  if (error || !data.user) return { user: null, error: "Sign in with the invited account to continue." };
  if (!data.user.email || !data.user.email_confirmed_at) return { user: null, error: "Verify the invited email address before enrolling a passkey." };
  return { user: data.user, error: null };
}
