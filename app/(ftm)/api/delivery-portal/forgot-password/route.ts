import { NextResponse } from "next/server";
import {
  hasValidPortalOrigin,
  resolveDepartmentPortalUser,
} from "../../../lib/server/ftmDepartmentPortalAuth";
import {
  resolvePortalLoginUrl,
  sendDepartmentPasswordResetEmail,
  writeDepartmentAccountAudit,
} from "../../../lib/server/ftmDepartmentAccounts";
import { generateOtpCode, hashOtpCode } from "../../../lib/server/ftmOtp";
import { createFtmServiceClient } from "../../../lib/server/ftmSupabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESET_EXPIRES_MINUTES = 15;
const RESEND_COOLDOWN_MS = 60_000;
const SAFE_SUCCESS_MESSAGE =
  "If an active department account matches that email, a 6-digit password reset code has been sent via Gmail.";

export async function POST(request: Request) {
  if (!hasValidPortalOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  let body: { email?: unknown };
  try {
    body = (await request.json()) as { email?: unknown };
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid department email address." }, { status: 400 });
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "FTM Supabase service role is not configured." }, { status: 503 });
  }

  try {
    const { data: listed, error: listErr } = await serviceClient.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (listErr) {
      return NextResponse.json({ error: "Unable to process password reset request." }, { status: 500 });
    }
    const targetAuthUser = (listed.users || []).find(
      (u) => (u.email || "").trim().toLowerCase() === email
    );
    if (!targetAuthUser) {
      return NextResponse.json({ success: true, message: SAFE_SUCCESS_MESSAGE });
    }

    const resolved = await resolveDepartmentPortalUser(serviceClient, targetAuthUser);
    if (!resolved.ok) {
      return NextResponse.json({ success: true, message: SAFE_SUCCESS_MESSAGE });
    }

    const appMeta = (targetAuthUser.app_metadata || {}) as Record<string, unknown>;
    const lastSentAt = appMeta.portal_reset_sent_at ? Date.parse(String(appMeta.portal_reset_sent_at)) : 0;
    if (lastSentAt && Date.now() - lastSentAt < RESEND_COOLDOWN_MS) {
      return NextResponse.json(
        {
          error: `Please wait ${Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - lastSentAt)) / 1000)} seconds before requesting another reset code.`,
        },
        { status: 429 }
      );
    }

    const code = generateOtpCode();
    const hash = hashOtpCode(email, code);
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + RESET_EXPIRES_MINUTES * 60_000).toISOString();

    const { error: updateError } = await serviceClient.auth.admin.updateUserById(targetAuthUser.id, {
      app_metadata: {
        ...appMeta,
        portal_reset_hash: hash,
        portal_reset_expires_at: expiresIso,
        portal_reset_sent_at: nowIso,
        portal_reset_attempts: 0,
      },
    });
    if (updateError) {
      return NextResponse.json({ error: "Unable to save password reset request." }, { status: 500 });
    }

    const loginBase = resolvePortalLoginUrl(request);
    const resetUrl = `${loginBase}?mode=reset-password&email=${encodeURIComponent(email)}`;
    await sendDepartmentPasswordResetEmail({
      to: email,
      fullName: resolved.user.full_name,
      departmentName: resolved.user.department_name,
      code,
      resetUrl,
      expiresMinutes: RESET_EXPIRES_MINUTES,
    });

    await writeDepartmentAccountAudit(serviceClient, {
      action: "department_password_reset_requested",
      actorId: targetAuthUser.id,
      targetUserId: targetAuthUser.id,
      email,
      departmentId: resolved.user.department_id,
      departmentName: resolved.user.department_name,
    });

    return NextResponse.json({ success: true, message: SAFE_SUCCESS_MESSAGE });
  } catch (err) {
    console.error("[forgot-password] Error:", err);
    return NextResponse.json(
      {
        error: "Unable to send the password reset email right now. Check FTM Gmail SMTP configuration.",
        details: err instanceof Error ? err.message : String(err),
      },
      { status: 502 }
    );
  }
}
