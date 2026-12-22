import { NextResponse } from "next/server";
import { validateDepartmentPassword } from "../../../lib/departmentAccounts";
import {
  PORTAL_ACCESS_COOKIE,
  PORTAL_REFRESH_COOKIE,
  authenticateDepartmentPortalRequest,
} from "../../../lib/server/ftmDepartmentPortalAuth";
import {
  resolvePortalLoginUrl,
  sendDepartmentPasswordChangedEmail,
  writeDepartmentAccountAudit,
} from "../../../lib/server/ftmDepartmentAccounts";
import { createFtmAuthClient } from "../../../lib/server/ftmSupabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request, {
    allowPasswordChangeRequired: true,
  });
  if (!("context" in auth)) return auth.response;
  const { serviceClient, user } = auth.context;

  let body: { current_password?: unknown; new_password?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const currentPassword = typeof body.current_password === "string" ? body.current_password : "";
  const newPassword = typeof body.new_password === "string" ? body.new_password : "";

  if (!currentPassword) {
    return NextResponse.json({ error: "Current or temporary password is required." }, { status: 400 });
  }
  const strength = validateDepartmentPassword(newPassword);
  if (!strength.valid) {
    return NextResponse.json(
      { error: strength.errors[0] || "Choose a stronger password.", errors: strength.errors },
      { status: 400 }
    );
  }
  if (currentPassword === newPassword) {
    return NextResponse.json(
      { error: "New password must be different from your current/temporary password." },
      { status: 400 }
    );
  }

  // Verify the caller knows their current/temporary password
  const authClient = createFtmAuthClient();
  const verifyRes = await authClient.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });
  if (verifyRes.error || !verifyRes.data.user) {
    return NextResponse.json(
      { error: "Current or temporary password is incorrect." },
      { status: 401 }
    );
  }

  const { data: existingAuth, error: lookupError } = await serviceClient.auth.admin.getUserById(user.id);
  if (lookupError || !existingAuth?.user) {
    return NextResponse.json({ error: "Unable to load account security record." }, { status: 500 });
  }
  const existingAppMeta = (existingAuth.user.app_metadata || {}) as Record<string, unknown>;
  const nowIso = new Date().toISOString();

  const { error: updateError } = await serviceClient.auth.admin.updateUserById(user.id, {
    password: newPassword,
    app_metadata: {
      ...existingAppMeta,
      must_change_password: false,
      password_changed_at: nowIso,
      portal_reset_hash: null,
      portal_reset_expires_at: null,
      portal_reset_attempts: 0,
    },
  });
  if (updateError) {
    return NextResponse.json(
      { error: updateError.message || "Unable to update password." },
      { status: 500 }
    );
  }

  // Issue fresh session cookies reflecting the updated app_metadata
  const refreshClient = createFtmAuthClient();
  const freshSignIn = await refreshClient.auth.signInWithPassword({
    email: user.email,
    password: newPassword,
  });

  const portalLoginUrl = resolvePortalLoginUrl(request);
  await sendDepartmentPasswordChangedEmail({
    to: user.email,
    fullName: user.full_name,
    departmentName: user.department_name,
    portalLoginUrl,
  }).catch((err) => {
    console.warn("[change-password] Non-blocking email notification error:", err instanceof Error ? err.message : String(err));
  });

  await writeDepartmentAccountAudit(serviceClient, {
    action: "department_password_changed",
    actorId: user.id,
    targetUserId: user.id,
    email: user.email,
    departmentId: user.department_id,
    departmentName: user.department_name,
    details: { first_login_change: Boolean(user.must_change_password) },
  });

  const response = NextResponse.json({
    success: true,
    must_change_password: false,
    message: "Your password has been updated. You can now access the Delivery Request Portal.",
  });

  if (freshSignIn.data?.session) {
    const secure = process.env.NODE_ENV === "production";
    response.cookies.set(PORTAL_ACCESS_COOKIE, freshSignIn.data.session.access_token, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: freshSignIn.data.session.expires_in || 3600,
    });
    response.cookies.set(PORTAL_REFRESH_COOKIE, freshSignIn.data.session.refresh_token, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
  }

  return response;
}
