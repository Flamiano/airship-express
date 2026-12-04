import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../../lib/server/ftmRequestAuth";
import { sendFtmEmail } from "../../../../../lib/server/ftmOtp";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "A user ID is required." }, { status: 400 });
  const service = auth.context.serviceClient;
  const { data: authResult, error: userError } = await service.auth.admin.getUserById(id);
  const email = authResult.user?.email;
  if (userError || !email) return NextResponse.json({ error: "Unable to find an email address for this user." }, { status: 404 });

  const configuredBaseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL;
  const requestOrigin = request.headers.get("origin") || new URL(request.url).origin;
  let redirectTo: string;
  try {
    const base = new URL(configuredBaseUrl || requestOrigin);
    if (base.protocol !== "https:" && base.hostname !== "localhost" && base.hostname !== "127.0.0.1") {
      return NextResponse.json({ error: "The configured account site URL must use HTTPS." }, { status: 503 });
    }
    redirectTo = new URL("/account/profile", base).toString();
  } catch {
    return NextResponse.json({ error: "Configure a valid FTM site URL before sending password reset emails." }, { status: 503 });
  }

  const { data: recovery, error: linkError } = await service.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo },
  });
  const actionLink = recovery?.properties?.action_link;
  if (linkError || !actionLink) {
    return NextResponse.json({ error: "Unable to create a secure password reset link.", details: linkError?.message || "Supabase Auth did not return a recovery link." }, { status: 502 });
  }

  const subject = "Reset your Airship Express password";
  const text = `A password reset was requested for your Airship Express account. Open this secure link to continue: ${actionLink}\n\nIf you did not request this, you can ignore this email.`;
  const escapedLink = actionLink.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<div style="font-family:Arial,sans-serif;color:#172033;max-width:560px;margin:0 auto;padding:28px"><p style="margin:0 0 8px;color:#c00052;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase">Airship Express</p><h1 style="font-size:22px;margin:0 0 14px">Reset your password</h1><p style="font-size:14px;line-height:1.6">A password reset was requested for your account. Use the button below to choose a new password.</p><p style="margin:24px 0"><a href="${escapedLink}" style="display:inline-block;background:#c00052;color:#fff;text-decoration:none;border-radius:8px;padding:12px 20px;font-weight:700">Reset password</a></p><p style="font-size:12px;line-height:1.6;color:#667085">If you did not request this, you can ignore this email.</p></div>`;
  try {
    await sendFtmEmail(email, subject, text, html);
  } catch (deliveryError) {
    const details = deliveryError instanceof Error ? deliveryError.message : "The configured FTM mail service rejected the message.";
    return NextResponse.json({ error: "The secure reset link was created, but the FTM email service could not deliver it.", details }, { status: 502 });
  }

  const audit = await service.from("ftm_system_settings_audit").insert({
    category: "accounts",
    action: "password_reset_email_sent",
    new_config: { user_id: id, email },
    actor_id: auth.context.user.id,
  });
  if (audit.error) return NextResponse.json({ error: "The reset email was sent, but its audit record could not be saved.", details: audit.error.message }, { status: 500 });

  return NextResponse.json({ message: `Password reset email sent to ${email}.` });
}
