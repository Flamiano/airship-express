import { NextResponse } from "next/server";
import { createFtmAuthClient, createFtmServiceClient } from "../../../lib/server/ftmSupabase";
import { clearLoginFailures, getLoginLock, recordFailedLogin } from "../../../lib/server/ftmLoginProtection";
import {
  hasValidPortalOrigin,
  PORTAL_ACCESS_COOKIE,
  PORTAL_REFRESH_COOKIE,
  authenticateDepartmentPortalRequest,
  resolveDepartmentPortalUser,
} from "../../../lib/server/ftmDepartmentPortalAuth";
import { writeDepartmentAccountAudit } from "../../../lib/server/ftmDepartmentAccounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function setPortalCookies(
  response: NextResponse,
  session: { access_token: string; refresh_token: string; expires_in?: number }
) {
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(PORTAL_ACCESS_COOKIE, session.access_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: session.expires_in || 3600,
  });
  response.cookies.set(PORTAL_REFRESH_COOKIE, session.refresh_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return response;
}

export async function GET(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request, { allowPasswordChangeRequired: true });
  if (!("context" in auth)) return auth.response;
  return NextResponse.json({
    authenticated: true,
    must_change_password: Boolean(auth.context.user.must_change_password),
    user: auth.context.user,
  });
}

export async function POST(request: Request) {
  if (!hasValidPortalOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  let body: { email?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !password) {
    return NextResponse.json({ error: "Department email and password are required." }, { status: 400 });
  }

  try {
    const serviceClient = createFtmServiceClient();
    if (!serviceClient) {
      return NextResponse.json({ error: "FTM Supabase service role is not configured." }, { status: 503 });
    }

    const lock = await getLoginLock(serviceClient, email);
    if (lock) {
      return NextResponse.json(
        {
          error: "Account temporarily locked due to repeated failed sign-in attempts.",
          retryAfterSeconds: lock.retryAfterSeconds,
        },
        { status: 423 }
      );
    }

    const authClient = createFtmAuthClient();
    const { data, error } = await authClient.auth.signInWithPassword({ email, password });

    if (error || !data.user || !data.session) {
      const notConfirmed =
        error?.code === "email_not_confirmed" || /email not confirmed|confirm your email/i.test(error?.message || "");
      const failedLogin = notConfirmed ? null : await recordFailedLogin(serviceClient, email);
      if (failedLogin?.locked) {
        return NextResponse.json(
          {
            error: "Account temporarily locked due to repeated failed sign-in attempts.",
            retryAfterSeconds: failedLogin.retryAfterSeconds,
          },
          { status: 423 }
        );
      }
      return NextResponse.json(
        {
          error: notConfirmed ? "Please verify your email address before signing in." : "Invalid department email or password.",
          ...(failedLogin ? { attemptsRemaining: failedLogin.attemptsRemaining } : {}),
        },
        { status: notConfirmed ? 403 : 401 }
      );
    }

    if (!data.user.email_confirmed_at) {
      return NextResponse.json(
        { error: "Please verify your email address before signing in." },
        { status: 403 }
      );
    }

    await clearLoginFailures(serviceClient, email);

    const resolved = await resolveDepartmentPortalUser(serviceClient, data.user);
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: resolved.status });
    }

    const mustChangePassword = Boolean(resolved.user.must_change_password);
    await writeDepartmentAccountAudit(serviceClient, {
      action: "department_portal_login",
      actorId: resolved.user.id,
      targetUserId: resolved.user.id,
      email: resolved.user.email,
      departmentId: resolved.user.department_id,
      departmentName: resolved.user.department_name,
      details: { must_change_password: mustChangePassword },
    });

    const response = NextResponse.json({
      authenticated: true,
      must_change_password: mustChangePassword,
      user: resolved.user,
      message: mustChangePassword
        ? "Sign-in verified. Please change your temporary password to continue."
        : `Signed in to ${resolved.user.department_name} Delivery Portal.`,
    });
    return setPortalCookies(response, data.session);
  } catch (err) {
    console.error("Department portal login error:", err);
    return NextResponse.json({ error: "Unable to sign in right now." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  if (!hasValidPortalOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${PORTAL_REFRESH_COOKIE}=`));
  if (!cookie) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  try {
    const client = createFtmAuthClient();
    const { data, error } = await client.auth.refreshSession({ refresh_token: decodeURIComponent(cookie.slice(PORTAL_REFRESH_COOKIE.length + 1)) });
    const service = createFtmServiceClient();
    if (error || !data.user || !data.session || !service) return NextResponse.json({ error: "Session expired. Please sign in again." }, { status: 401 });
    const resolved = await resolveDepartmentPortalUser(service, data.user);
    if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });
    return setPortalCookies(
      NextResponse.json({
        authenticated: true,
        must_change_password: Boolean(resolved.user.must_change_password),
        user: resolved.user,
      }),
      data.session
    );
  } catch {
    return NextResponse.json({ error: "Unable to renew the portal session." }, { status: 401 });
  }
}

export async function DELETE(request: Request) {
  if (!hasValidPortalOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const response = NextResponse.json({ success: true });
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(PORTAL_ACCESS_COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
  response.cookies.set(PORTAL_REFRESH_COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
