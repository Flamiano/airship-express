import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { validateDepartmentPassword } from "../../../lib/departmentAccounts";
import {
  hasValidPortalOrigin,
  resolveDepartmentPortalUser,
} from "../../../lib/server/ftmDepartmentPortalAuth";
import {
  resolvePortalLoginUrl,
  sendDepartmentPasswordChangedEmail,
  writeDepartmentAccountAudit,
} from "../../../lib/server/ftmDepartmentAccounts";
import { clearLoginFailures } from "../../../lib/server/ftmLoginProtection";
import { hashOtpCode } from "../../../lib/server/ftmOtp";
import { createFtmServiceClient } from "../../../lib/server/ftmSupabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RESET_ATTEMPTS = 5;

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!hasValidPortalOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  let body: { email?: unknown; code?: unknown; new_password?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const newPassword = typeof body.new_password === "string" ? body.new_password : "";

  if (!email || !/^\d{6}$/.test(code)) {
    return NextResponse.json(
      { error: "Enter your department email and the 6-digit verification code from Gmail." },
      { status: 400 }
    );
  }
  const strength = validateDepartmentPassword(newPassword);
  if (!strength.valid) {
    return NextResponse.json(
      { error: strength.errors[0] || "Choose a stronger password.", errors: strength.errors },
      { status: 400 }
    );
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "FTM Supabase service role is not configured." }, { status: 503 });
  }

  const { data: listed, error: listErr } = await serviceClient.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) {
    return NextResponse.json({ error: "Unable to verify reset code right now." }, { status: 500 });
  }

  const targetAuthUser = (listed.users || []).find(
    (u) => (u.email || "").trim().toLowerCase() === email
  );
  if (!targetAuthUser) {
    return NextResponse.json({ error: "Invalid or expired reset code." }, { status: 400 });
  }

  const appMeta = (targetAuthUser.app_metadata || {}) as Record<string, unknown>;
  const storedHash = typeof appMeta.portal_reset_hash === "string" ? appMeta.portal_reset_hash : "";
  const expiresAt = typeof appMeta.portal_reset_expires_at === "string" ? Date.parse(appMeta.portal_reset_expires_at) : 0;
  const attempts = Number(appMeta.portal_reset_attempts || 0);

  if (!storedHash || !expiresAt || Date.now() > expiresAt) {
    return NextResponse.json(
      { error: "Your reset code has expired. Please request a new code." },
      { status: 400 }
    );
  }
  if (attempts >= MAX_RESET_ATTEMPTS) {
    return NextResponse.json(
      { error: "Too many invalid attempts. Please request a new reset code." },
      { status: 429 }
    );
  }

  const expectedHash = hashOtpCode(email, code);
  if (!safeEqualHex(storedHash, expectedHash)) {
    await serviceClient.auth.admin.updateUserById(targetAuthUser.id, {
      app_metadata: {
        ...appMeta,
        portal_reset_attempts: attempts + 1,
      },
    });
    const remaining = Math.max(0, MAX_RESET_ATTEMPTS - (attempts + 1));
    return NextResponse.json(
      { error: `Invalid verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.` },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const { error: updateError } = await serviceClient.auth.admin.updateUserById(targetAuthUser.id, {
    password: newPassword,
    app_metadata: {
      ...appMeta,
      must_change_password: false,
      password_changed_at: nowIso,
      portal_reset_hash: null,
      portal_reset_expires_at: null,
      portal_reset_attempts: 0,
    },
  });
  if (updateError) {
    return NextResponse.json({ error: updateError.message || "Unable to reset password." }, { status: 500 });
  }

  await clearLoginFailures(serviceClient, email).catch(() => null);
  const resolved = await resolveDepartmentPortalUser(serviceClient, targetAuthUser);
  const portalLoginUrl = resolvePortalLoginUrl(request);

  await sendDepartmentPasswordChangedEmail({
    to: email,
    fullName: resolved.ok ? resolved.user.full_name : email.split("@")[0] || "Department User",
    departmentName: resolved.ok ? resolved.user.department_name : "Airship Express Department",
    portalLoginUrl,
  }).catch((err) => {
    console.warn("[reset-password] Non-blocking email error:", err instanceof Error ? err.message : String(err));
  });

  await writeDepartmentAccountAudit(serviceClient, {
    action: "department_password_reset_completed",
    actorId: targetAuthUser.id,
    targetUserId: targetAuthUser.id,
    email,
    departmentId: resolved.ok ? resolved.user.department_id : null,
    departmentName: resolved.ok ? resolved.user.department_name : null,
  });

  return NextResponse.json({
    success: true,
    message: "Your password has been reset. You can now sign in with your new password.",
  });
}
