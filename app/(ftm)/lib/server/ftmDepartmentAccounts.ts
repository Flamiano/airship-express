import "server-only";
import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEPARTMENT_ACCOUNT_AUDIT_CATEGORY } from "../departmentAccounts";
import { sendFtmEmail } from "./ftmOtp";

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%&*?-_";
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

export function generateSecureTemporaryPassword(length = 14): string {
  const safeLen = Math.max(12, Math.min(32, Math.floor(length)));
  const chars: string[] = [
    UPPER[randomInt(0, UPPER.length)]!,
    LOWER[randomInt(0, LOWER.length)]!,
    DIGITS[randomInt(0, DIGITS.length)]!,
    SYMBOLS[randomInt(0, SYMBOLS.length)]!,
  ];
  while (chars.length < safeLen) {
    chars.push(ALL_CHARS[randomInt(0, ALL_CHARS.length)]!);
  }
  // Fisher-Yates shuffle using CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

export function isFtmEmailConfigured(): boolean {
  if (process.env.FTM_RESEND_API_KEY && process.env.FTM_RESEND_FROM) return true;
  return Boolean(process.env.FTM_SMTP_HOST && process.env.FTM_SMTP_USER && process.env.FTM_SMTP_PASS);
}

export function resolvePortalLoginUrl(request: Request): string {
  const configured =
    process.env.NEXT_PUBLIC_FTM_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL;
  const fallbackOrigin = request.headers.get("origin") || new URL(request.url).origin;
  const baseStr = (configured || fallbackOrigin || "https://ftm.localhost:3000").trim();
  try {
    return new URL("/ftm/request-login", baseStr).toString();
  } catch {
    return "https://ftm.localhost:3000/ftm/request-login";
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapBrandedEmail(heading: string, preheader: string, bodyHtml: string): string {
  return `
  <div style="background:#fff7fb;padding:28px 16px;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #fce7f3;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.06)">
      <div style="background:linear-gradient(135deg,#b80049 0%,#db2777 100%);padding:20px 24px;color:#ffffff">
        <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;opacity:0.9">Airship Express &middot; FTM Delivery Request Portal</p>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:800">${escapeHtml(heading)}</h1>
      </div>
      <div style="padding:24px;font-size:14px;line-height:1.6;color:#334155">
        <p style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</p>
        ${bodyHtml}
      </div>
      <div style="border-top:1px solid #fce7f3;background:#fffafd;padding:14px 24px;font-size:11px;color:#64748b">
        This is an automated security notification from Airship Express Fleet &amp; Transportation Management. Never share your password or verification codes.
      </div>
    </div>
  </div>`;
}

export async function sendDepartmentWelcomeEmail(params: {
  to: string;
  fullName: string;
  departmentName: string;
  portalLoginUrl: string;
  temporaryPassword: string;
}) {
  const subject = `Your Airship Express Delivery Portal Account — ${params.departmentName}`;
  const text = [
    `Hello ${params.fullName},`,
    "",
    `Your department account for ${params.departmentName} has been registered on the Airship Express FTM Delivery Request Portal.`,
    "",
    `Portal Link: ${params.portalLoginUrl}`,
    `Email: ${params.to}`,
    `Temporary Password: ${params.temporaryPassword}`,
    "",
    "Security notice: You will be required to change this temporary password upon your first sign-in before accessing the portal.",
    "",
    "Airship Express FTM Administration",
  ].join("\n");

  const html = wrapBrandedEmail(
    "Welcome to the Delivery Request Portal",
    `Credentials for ${params.departmentName}`,
    `
      <p style="margin:0 0 14px">Hello <strong>${escapeHtml(params.fullName)}</strong>,</p>
      <p style="margin:0 0 16px">Your account for <strong>${escapeHtml(params.departmentName)}</strong> has been created on the Airship Express FTM Delivery Request Portal.</p>
      <div style="background:#fff7fb;border:1px solid #fbcfe8;border-radius:12px;padding:14px 16px;margin:0 0 18px">
        <p style="margin:0 0 6px;font-size:12px;color:#64748b">Department Email</p>
        <p style="margin:0 0 12px;font-weight:700;color:#0f172a">${escapeHtml(params.to)}</p>
        <p style="margin:0 0 6px;font-size:12px;color:#64748b">Temporary Password (change required on first login)</p>
        <p style="margin:0;font-family:Consolas,monospace;font-size:16px;font-weight:700;letter-spacing:1px;color:#b80049">${escapeHtml(params.temporaryPassword)}</p>
      </div>
      <p style="margin:0 0 18px">
        <a href="${escapeHtml(params.portalLoginUrl)}" style="display:inline-block;background:#b80049;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Open Delivery Request Portal</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b">For your security, you will be prompted to replace this temporary password immediately after signing in. Do not forward this email.</p>
    `
  );

  await sendFtmEmail(params.to, subject, text, html);
}

export async function sendDepartmentTempPasswordEmail(params: {
  to: string;
  fullName: string;
  departmentName: string;
  portalLoginUrl: string;
  temporaryPassword: string;
}) {
  const subject = `New Temporary Password — ${params.departmentName} Delivery Portal`;
  const text = [
    `Hello ${params.fullName},`,
    "",
    `An FTM Administrator has issued a new temporary password for your ${params.departmentName} Delivery Request Portal account.`,
    "",
    `Portal Link: ${params.portalLoginUrl}`,
    `Email: ${params.to}`,
    `Temporary Password: ${params.temporaryPassword}`,
    "",
    "You will be required to change this temporary password immediately on your next sign-in.",
  ].join("\n");

  const html = wrapBrandedEmail(
    "Temporary Password Issued",
    `New temporary password for ${params.departmentName}`,
    `
      <p style="margin:0 0 14px">Hello <strong>${escapeHtml(params.fullName)}</strong>,</p>
      <p style="margin:0 0 16px">An FTM Administrator reset your password for <strong>${escapeHtml(params.departmentName)}</strong> and issued a new temporary password.</p>
      <div style="background:#fff7fb;border:1px solid #fbcfe8;border-radius:12px;padding:14px 16px;margin:0 0 18px">
        <p style="margin:0 0 6px;font-size:12px;color:#64748b">Temporary Password (change required on sign-in)</p>
        <p style="margin:0;font-family:Consolas,monospace;font-size:16px;font-weight:700;letter-spacing:1px;color:#b80049">${escapeHtml(params.temporaryPassword)}</p>
      </div>
      <p style="margin:0 0 16px">
        <a href="${escapeHtml(params.portalLoginUrl)}" style="display:inline-block;background:#b80049;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Sign In &amp; Change Password</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b">If you did not expect this reset, contact your FTM Administrator right away.</p>
    `
  );

  await sendFtmEmail(params.to, subject, text, html);
}

export async function sendDepartmentPasswordResetEmail(params: {
  to: string;
  fullName: string;
  departmentName: string;
  code: string;
  resetUrl: string;
  expiresMinutes: number;
}) {
  const subject = "Airship Express Delivery Portal — Password Reset Code";
  const text = [
    `Hello ${params.fullName},`,
    "",
    `A password reset was requested for your ${params.departmentName} Delivery Request Portal account.`,
    "",
    `Verification Code: ${params.code}`,
    `Expires in: ${params.expiresMinutes} minutes`,
    `Reset Page: ${params.resetUrl}`,
    "",
    "If you did not request a password reset, you can safely ignore this email.",
  ].join("\n");

  const html = wrapBrandedEmail(
    "Password Reset Verification Code",
    `Your reset code expires in ${params.expiresMinutes} minutes`,
    `
      <p style="margin:0 0 14px">Hello <strong>${escapeHtml(params.fullName)}</strong>,</p>
      <p style="margin:0 0 16px">Use the 6-digit verification code below to reset the password for your <strong>${escapeHtml(params.departmentName)}</strong> portal account.</p>
      <div style="text-align:center;background:#fff7fb;border:1px solid #fbcfe8;border-radius:12px;padding:18px;margin:0 0 18px">
        <span style="font-family:Consolas,monospace;font-size:30px;font-weight:800;letter-spacing:8px;color:#b80049">${escapeHtml(params.code)}</span>
        <p style="margin:8px 0 0;font-size:12px;color:#64748b">Expires in ${params.expiresMinutes} minutes</p>
      </div>
      <p style="margin:0 0 16px">
        <a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;background:#b80049;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Enter Code &amp; Reset Password</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b">If you did not request this reset, ignore this email and your current password will stay active.</p>
    `
  );

  await sendFtmEmail(params.to, subject, text, html);
}

export async function sendDepartmentPasswordChangedEmail(params: {
  to: string;
  fullName: string;
  departmentName: string;
  portalLoginUrl: string;
}) {
  const subject = `Password Updated — ${params.departmentName} Delivery Portal`;
  const text = [
    `Hello ${params.fullName},`,
    "",
    `The password for your ${params.departmentName} Airship Express Delivery Request Portal account was just changed.`,
    "",
    `Portal Link: ${params.portalLoginUrl}`,
    "",
    "If you did not make this change, notify an FTM Administrator immediately.",
  ].join("\n");

  const html = wrapBrandedEmail(
    "Your Password Has Been Changed",
    `Security confirmation for ${params.departmentName}`,
    `
      <p style="margin:0 0 14px">Hello <strong>${escapeHtml(params.fullName)}</strong>,</p>
      <p style="margin:0 0 16px">This confirms that the password for your <strong>${escapeHtml(params.departmentName)}</strong> Delivery Request Portal account was successfully updated.</p>
      <p style="margin:0 0 16px">
        <a href="${escapeHtml(params.portalLoginUrl)}" style="display:inline-block;background:#b80049;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Go to Delivery Request Portal</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b">If you did not perform this change, contact an FTM Administrator immediately to lock your account.</p>
    `
  );

  await sendFtmEmail(params.to, subject, text, html);
}

export async function sendDepartmentAccountStatusEmail(params: {
  to: string;
  fullName: string;
  departmentName: string;
  active: boolean;
  portalLoginUrl: string;
}) {
  const statusWord = params.active ? "Activated" : "Deactivated";
  const subject = `Delivery Portal Account ${statusWord} — ${params.departmentName}`;
  const text = params.active
    ? `Hello ${params.fullName},\n\nYour ${params.departmentName} Delivery Request Portal account has been activated. You can sign in at: ${params.portalLoginUrl}`
    : `Hello ${params.fullName},\n\nYour ${params.departmentName} Delivery Request Portal account has been deactivated by an FTM Administrator. Please contact FTM if you need access restored.`;

  const html = wrapBrandedEmail(
    `Account ${statusWord}`,
    `${params.departmentName} portal access update`,
    params.active
      ? `
        <p style="margin:0 0 14px">Hello <strong>${escapeHtml(params.fullName)}</strong>,</p>
        <p style="margin:0 0 16px">Your <strong>${escapeHtml(params.departmentName)}</strong> Delivery Request Portal account has been <strong>activated</strong> and is ready to use.</p>
        <p style="margin:0"><a href="${escapeHtml(params.portalLoginUrl)}" style="display:inline-block;background:#b80049;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Sign In to Portal</a></p>
      `
      : `
        <p style="margin:0 0 14px">Hello <strong>${escapeHtml(params.fullName)}</strong>,</p>
        <p style="margin:0 0 16px">Your <strong>${escapeHtml(params.departmentName)}</strong> Delivery Request Portal account has been <strong>deactivated</strong> by an FTM Administrator.</p>
        <p style="margin:0;font-size:12px;color:#64748b">Contact FTM Administration if you believe this was done in error or need access restored.</p>
      `
  );

  await sendFtmEmail(params.to, subject, text, html);
}

export async function writeDepartmentAccountAudit(
  serviceClient: SupabaseClient,
  entry: {
    action: string;
    actorId: string | null;
    targetUserId?: string | null;
    email?: string | null;
    departmentId?: string | null;
    departmentName?: string | null;
    details?: Record<string, unknown>;
  }
) {
  try {
    // Strip any accidental secret fields before persisting
    const safeDetails: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(entry.details || {})) {
      if (/password|secret|token|hash|code/i.test(k)) continue;
      safeDetails[k] = v;
    }
    await serviceClient.from("ftm_system_settings_audit").insert({
      category: DEPARTMENT_ACCOUNT_AUDIT_CATEGORY,
      action: entry.action,
      new_config: {
        ...(entry.targetUserId ? { user_id: entry.targetUserId } : {}),
        ...(entry.email ? { email: entry.email } : {}),
        ...(entry.departmentId ? { department_id: entry.departmentId } : {}),
        ...(entry.departmentName ? { department_name: entry.departmentName } : {}),
        ...safeDetails,
      },
      actor_id: entry.actorId,
    });
  } catch (err) {
    console.warn("[department-accounts] Non-blocking audit insert failed:", err instanceof Error ? err.message : String(err));
  }
}
