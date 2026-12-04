import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateFtmRequest } from "../../../../../lib/server/ftmRequestAuth";
import { createPasskeyInviteToken, FTM_PASSKEY_INVITE_TTL_HOURS, hashPasskeyInviteToken, sendPasskeyEnrollmentInvitation } from "../../../../../lib/server/ftmPasskeyInvites";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

function apiError(message: string, status = 400, details?: string) {
  return NextResponse.json({ error: message, ...(details ? { details } : {}) }, { status });
}

async function writeAudit(service: SupabaseClient, actorId: string, targetId: string, action: string, details: Record<string, unknown> = {}) {
  return service.from("ftm_system_settings_audit").insert({
    category: "security",
    action,
    new_config: { user_id: targetId, ...details },
    actor_id: actorId,
  });
}

export async function GET(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return apiError("Administrator access is required.", 403);
  const { id } = await params;
  const service = auth.context.serviceClient;

  try {
    const [{ data: target, error: targetError }, { data: statusRow, error: statusError }, { data: credentials, error: credentialError }] = await Promise.all([
      service.auth.admin.getUserById(id),
      service.from("ftm_passkey_enrollment_status").select("*").eq("user_id", id).maybeSingle(),
      service.auth.admin.passkey.listPasskeys({ userId: id }),
    ]);
    if (targetError || !target?.user) return apiError("The selected Auth user was not found.", 404, targetError?.message);
    if (statusError || credentialError) return apiError("Unable to load passkey enrollment status.", 503, statusError?.message || credentialError?.message);

    let enrollment = statusRow;
    const credentialList = Array.isArray(credentials) ? credentials : [];
    if (credentialList.length > 0 && enrollment?.status !== "Registered") {
      const registeredAt = credentialList.reduce<string | null>((latest, item) => {
        const createdAt = typeof item.created_at === "string" ? item.created_at : null;
        return createdAt && (!latest || createdAt > latest) ? createdAt : latest;
      }, null);
      const saved = await service.from("ftm_passkey_enrollment_status").upsert({
        user_id: id,
        status: "Registered",
        // Credential discovery must never authorize future enrollments as a side effect.
        enrollment_enabled: Boolean(enrollment?.enrollment_enabled),
        registered_at: registeredAt,
        authenticator_info: credentialList.map((item) => ({ id: item.id, friendly_name: item.friendly_name || null, created_at: item.created_at || null, last_used_at: item.last_used_at || null })),
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" }).select("*").single();
      if (saved.error) return apiError("Passkeys were found, but enrollment status could not be synchronized.", 503, saved.error.message);
      enrollment = saved.data;
    } else if (credentialList.length === 0 && enrollment?.status === "Registered") {
      const saved = await service.from("ftm_passkey_enrollment_status")
        .update({ status: "Revoked", registered_at: null, registered_by: null, authenticator_info: null, updated_at: new Date().toISOString() })
        .eq("user_id", id).select("*").single();
      if (saved.error) return apiError("No passkey credentials remain, but the enrollment status could not be synchronized.", 503, saved.error.message);
      enrollment = saved.data;
    }

    if (enrollment?.current_invite_id && ["Invitation Sent", "Pending Registration"].includes(enrollment.status)) {
      const { data: invite } = await service.from("ftm_passkey_enrollment_invites")
        .select("id,status,sent_at,expires_at,used_at,revoked_at")
        .eq("id", enrollment.current_invite_id).maybeSingle();
      if (invite && new Date(invite.expires_at).getTime() <= Date.now() && ["sent", "pending_registration"].includes(invite.status)) {
        const now = new Date().toISOString();
        await service.from("ftm_passkey_enrollment_invites").update({ status: "expired", updated_at: now }).eq("id", invite.id);
        const saved = await service.from("ftm_passkey_enrollment_status").update({ status: "Expired", updated_at: now }).eq("user_id", id).select("*").single();
        if (!saved.error) enrollment = saved.data;
      }
    }

    const inviteResult = enrollment?.current_invite_id
      ? await service.from("ftm_passkey_enrollment_invites").select("id,status,sent_at,expires_at,used_at,revoked_at").eq("id", enrollment.current_invite_id).maybeSingle()
      : { data: null };
    const storedAuthenticators = Array.isArray(enrollment?.authenticator_info)
      ? enrollment.authenticator_info as { id?: string; authenticator_attachment?: string | null }[]
      : [];
    const attachmentById = new Map(storedAuthenticators.filter((item) => item.id).map((item) => [item.id as string, item.authenticator_attachment || null]));
    const derivedStatus = credentialList.length ? "Registered" : enrollment?.status || "Not Enabled";
    return NextResponse.json({
      userId: id,
      email: target.user.email,
      emailVerified: Boolean(target.user.email_confirmed_at),
      enabled: Boolean(enrollment?.enrollment_enabled),
      status: derivedStatus,
      registeredAt: enrollment?.registered_at || credentialList[0]?.created_at || null,
      authenticatorInfo: credentialList.map((item) => ({ id: item.id, friendlyName: item.friendly_name || "Passkey", authenticatorAttachment: attachmentById.get(item.id) || null, createdAt: item.created_at || null, lastUsedAt: item.last_used_at || null })),
      invite: inviteResult.data ? { id: inviteResult.data.id, status: inviteResult.data.status, sentAt: inviteResult.data.sent_at, expiresAt: inviteResult.data.expires_at, usedAt: inviteResult.data.used_at, revokedAt: inviteResult.data.revoked_at } : null,
    });
  } catch (error) {
    return apiError("Unable to read passkey enrollment status.", 500, error instanceof Error ? error.message : "Unknown error");
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return apiError("Administrator access is required.", 403);
  const { id } = await params;
  const body = await request.json().catch(() => null) as { action?: unknown } | null;
  const action = body?.action;
  if (!["enable", "send", "resend"].includes(String(action))) return apiError("Choose enable, send, or resend.");

  const service = auth.context.serviceClient;
  const { data: targetResult, error: targetError } = await service.auth.admin.getUserById(id);
  const target = targetResult?.user;
  if (targetError || !target?.email) return apiError("The selected Auth user was not found or has no email.", 404, targetError?.message);
  const { data: previous, error: previousError } = await service.from("ftm_passkey_enrollment_status").select("current_invite_id,enrollment_enabled,status,registered_at,registered_by").eq("user_id", id).maybeSingle();
  if (previousError) return apiError("Passkey status storage is unavailable. Apply the passkey enrollment migration.", 503, previousError.message);

  if (!target.email_confirmed_at) return apiError("Verify the user's email address before sending a passkey invitation.", 409);

  let enrollmentEnabled = Boolean(previous?.enrollment_enabled);
  if (action === "enable") {
    const { error } = await service.from("ftm_passkey_enrollment_status").upsert({
      user_id: id, enrollment_enabled: true, status: previous?.status || "Not Enabled",
      registered_at: previous?.registered_at || null, registered_by: previous?.registered_by || null,
      current_invite_id: previous?.current_invite_id || null, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) return apiError("Unable to authorize passkey enrollment.", 500, error.message);
    enrollmentEnabled = true;
  }

  if (!enrollmentEnabled) return apiError("Enable passkey enrollment before sending an invitation.", 409);

  const { data: credentials, error: credentialError } = await service.auth.admin.passkey.listPasskeys({ userId: id });
  if (credentialError) return apiError("Unable to verify the user's current passkey status.", 503, credentialError.message);
  if (Array.isArray(credentials) && credentials.length > 0) {
    const registeredAt = credentials.reduce<string | null>((latest, item) => item.created_at && (!latest || item.created_at > latest) ? item.created_at : latest, null);
    const { error } = await service.from("ftm_passkey_enrollment_status").upsert({
      user_id: id, status: "Registered", enrollment_enabled: true, registered_at: registeredAt,
      authenticator_info: credentials.map((item) => ({ id: item.id, friendly_name: item.friendly_name || null, created_at: item.created_at || null, last_used_at: item.last_used_at || null })), updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) return apiError("Passkey exists, but status could not be synchronized.", 503, error.message);
    const audit = action === "enable"
      ? await writeAudit(service, auth.context.user.id, id, "passkey_enrollment_enabled_existing_credential", { credential_count: credentials.length })
      : null;
    return NextResponse.json({ status: "Registered", enabled: true, message: "This user already has a registered passkey.", auditWarning: audit?.error ? "Passkey status was updated, but its audit record could not be saved." : undefined });
  }

  if (action === "send" && previous?.current_invite_id) {
    const { data: currentInvite } = await service.from("ftm_passkey_enrollment_invites").select("status,expires_at").eq("id", previous.current_invite_id).maybeSingle();
    if (currentInvite && ["sent", "pending_registration"].includes(currentInvite.status) && new Date(currentInvite.expires_at).getTime() > Date.now()) {
      return apiError("An active passkey invitation already exists. Use Resend Invitation to replace it.", 409);
    }
  }
  const now = new Date();
  const sentAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + FTM_PASSKEY_INVITE_TTL_HOURS * 60 * 60 * 1000).toISOString();
  const token = createPasskeyInviteToken();
  const tokenHash = hashPasskeyInviteToken(token);
  if (previous?.current_invite_id) {
    await service.from("ftm_passkey_enrollment_invites").update({ status: "revoked", revoked_at: sentAt, updated_at: sentAt }).eq("id", previous.current_invite_id).in("status", ["sent", "pending_registration"]);
  }
  const { data: invite, error: inviteError } = await service.from("ftm_passkey_enrollment_invites").insert({
    user_id: id, token_hash: tokenHash, status: "sent", created_by: auth.context.user.id, sent_at: sentAt, expires_at: expiresAt,
  }).select("id").single();
  if (inviteError || !invite) return apiError("Unable to create a secure enrollment invitation. Apply the passkey enrollment migration and retry.", 503, inviteError?.message);

  const enabled = enrollmentEnabled;
  try {
    const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL;
    const requestOrigin = request.headers.get("origin") || new URL(request.url).origin;
    const originUrl = new URL(configuredOrigin || requestOrigin);
    if (originUrl.protocol !== "https:" && !["localhost", "127.0.0.1", "::1"].includes(originUrl.hostname)) {
      throw new Error("Passkey enrollment invitations require the secure FTM application origin.");
    }
    const origin = originUrl.origin;
    const metadata = target.user_metadata || {};
    const name = String(metadata.full_name || [metadata.first_name, metadata.last_name].filter(Boolean).join(" ") || target.email);
    await sendPasskeyEnrollmentInvitation({ email: target.email, name, token, origin, expiresAt });
  } catch (error) {
    await service.from("ftm_passkey_enrollment_invites").update({ status: "revoked", revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", invite.id);
    await service.from("ftm_passkey_enrollment_status").upsert({ user_id: id, status: "Revoked", enrollment_enabled: enabled, current_invite_id: invite.id, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    return apiError("Invitation email could not be delivered. Check the FTM email provider configuration and retry.", 502, error instanceof Error ? error.message : "Email delivery failed.");
  }

  const status = await service.from("ftm_passkey_enrollment_status").upsert({
    user_id: id, status: "Invitation Sent", enrollment_enabled: enabled, current_invite_id: invite.id,
    registered_at: null, registered_by: null, authenticator_info: null, updated_at: sentAt,
  }, { onConflict: "user_id" });
  if (status.error) return apiError("Invitation email was sent, but its status could not be stored.", 500, status.error.message);
  const audit = await writeAudit(service, auth.context.user.id, id, action === "resend" ? "passkey_invitation_resent" : action === "enable" ? "passkey_enrollment_enabled_and_invited" : "passkey_invitation_sent", { invite_id: invite.id, expires_at: expiresAt });
  return NextResponse.json({ status: "Invitation Sent", enabled, sentAt, expiresAt, auditWarning: audit.error ? "Invitation sent, but the audit record could not be saved." : undefined });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return apiError("Administrator access is required.", 403);
  const { id } = await params;
  const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
  if (body?.enabled !== false) return apiError("Only disabling enrollment is supported here.");
  const service = auth.context.serviceClient;
  const now = new Date().toISOString();
  const [{ data: current }, { data: credentials, error: credentialError }] = await Promise.all([
    service.from("ftm_passkey_enrollment_status").select("current_invite_id").eq("user_id", id).maybeSingle(),
    service.auth.admin.passkey.listPasskeys({ userId: id }),
  ]);
  if (credentialError) return apiError("Unable to confirm whether registered passkeys exist.", 503, credentialError.message);
  const { data: currentInvite } = current?.current_invite_id
    ? await service.from("ftm_passkey_enrollment_invites").select("status").eq("id", current.current_invite_id).maybeSingle()
    : { data: null };
  const isOpenInvite = Boolean(currentInvite && ["sent", "pending_registration"].includes(currentInvite.status));
  if (isOpenInvite && current?.current_invite_id) await service.from("ftm_passkey_enrollment_invites").update({ status: "revoked", revoked_at: now, updated_at: now }).eq("id", current.current_invite_id).in("status", ["sent", "pending_registration"]);
  const hasCredentials = Boolean(credentials?.length);
  const finalStatus = hasCredentials ? "Registered" : isOpenInvite ? "Revoked" : currentInvite?.status === "expired" ? "Expired" : currentInvite?.status === "revoked" ? "Revoked" : "Not Enabled";
  const { error } = await service.from("ftm_passkey_enrollment_status").upsert({
    user_id: id, enrollment_enabled: false, status: finalStatus,
    current_invite_id: current?.current_invite_id || null, registered_at: hasCredentials ? credentials?.[0]?.created_at || now : null,
    authenticator_info: hasCredentials ? credentials?.map((item) => ({ id: item.id, friendly_name: item.friendly_name || null, created_at: item.created_at || null, last_used_at: item.last_used_at || null })) : null,
    updated_at: now,
  }, { onConflict: "user_id" });
  if (error) return apiError("Unable to disable passkey enrollment.", 500, error.message);
  const audit = await writeAudit(service, auth.context.user.id, id, "passkey_enrollment_disabled", { existing_credentials_preserved: hasCredentials });
  return NextResponse.json({ enabled: false, status: finalStatus, credentialsPreserved: hasCredentials, auditWarning: audit.error ? "Enrollment was disabled, but the audit record could not be saved." : undefined });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return apiError("Administrator access is required.", 403);
  const { id } = await params;
  const service = auth.context.serviceClient;
  const { data: current } = await service.from("ftm_passkey_enrollment_status").select("current_invite_id,enrollment_enabled").eq("user_id", id).maybeSingle();
  if (!current?.current_invite_id) return apiError("There is no enrollment invitation to revoke.", 404);
  const now = new Date().toISOString();
  const { error: inviteError } = await service.from("ftm_passkey_enrollment_invites").update({ status: "revoked", revoked_at: now, updated_at: now }).eq("id", current.current_invite_id).in("status", ["sent", "pending_registration"]);
  if (inviteError) return apiError("Unable to revoke the invitation.", 500, inviteError.message);
  const { data: credentials } = await service.auth.admin.passkey.listPasskeys({ userId: id });
  const status = credentials?.length ? "Registered" : "Revoked";
  const { error } = await service.from("ftm_passkey_enrollment_status").update({ status, updated_at: now }).eq("user_id", id);
  if (error) return apiError("Invitation was revoked, but its status could not be saved.", 500, error.message);
  const audit = await writeAudit(service, auth.context.user.id, id, "passkey_invitation_revoked", { invite_id: current.current_invite_id });
  return NextResponse.json({ status, auditWarning: audit.error ? "Invitation was revoked, but the audit record could not be saved." : undefined });
}
