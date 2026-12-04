import { NextResponse } from "next/server";
import { createFtmAuthClient, createFtmServiceClient, getFtmAuthApiConfig } from "../../../../lib/server/ftmSupabase";
import { getVerifiedAuthUser, hashPasskeyInviteToken } from "../../../../lib/server/ftmPasskeyInvites";
import { invitationTiming, invitationUnavailable } from "../../../../lib/passkeyInvitationStatus";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const service = createFtmServiceClient();
    if (!service) return NextResponse.json({ error: "FTM authentication is unavailable." }, { status: 503 });
    const authorization = request.headers.get("authorization") || "";
    const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const body = await request.json().catch(() => null) as { token?: unknown; challengeId?: unknown; credential?: unknown } | null;
    const token = typeof body?.token === "string" ? body.token : "";
    const challengeId = typeof body?.challengeId === "string" ? body.challengeId : "";
    if (!accessToken) return NextResponse.json({ error: "Sign in again to finish passkey enrollment." }, { status: 401 });
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(token) || !challengeId || !body?.credential || typeof body.credential !== "object") {
      return NextResponse.json({ error: "The invitation or WebAuthn response is invalid." }, { status: 400 });
    }
    const { user, error: identityError } = await getVerifiedAuthUser(createFtmAuthClient(), accessToken);
    if (!user) return NextResponse.json({ error: identityError }, { status: 401 });
    const tokenHash = hashPasskeyInviteToken(token);
    const { data: invite, error: inviteError } = await service.from("ftm_passkey_enrollment_invites")
      .select("id,user_id,status,expires_at,sent_at,revoked_at,registration_challenge_id")
      .eq("token_hash", tokenHash).maybeSingle();
    if (inviteError) return NextResponse.json({ error: "Passkey invitation storage is unavailable." }, { status: 503 });
    if (!invite || invite.user_id !== user.id) return NextResponse.json({ error: "This invitation belongs to another account." }, { status: 403 });

    const { data: existingCredentials, error: listExistingError } = await service.auth.admin.passkey.listPasskeys({ userId: user.id });
    if (listExistingError) return NextResponse.json({ error: "Unable to verify registered credentials.", details: listExistingError.message }, { status: 502 });
    if (invite.status === "registered" && existingCredentials?.length) {
      return NextResponse.json({ ok: true, status: "Registered", registeredAt: existingCredentials[0].created_at });
    }

    const { data: enrollment, error: enrollmentError } = await service.from("ftm_passkey_enrollment_status")
      .select("current_invite_id,enrollment_enabled").eq("user_id", user.id).maybeSingle();
    if (enrollmentError) return NextResponse.json({ error: "Passkey enrollment status is unavailable." }, { status: 503 });
    const unavailable = invitationUnavailable(invite, Boolean(enrollment?.enrollment_enabled), enrollment?.current_invite_id === invite.id);
    if (unavailable) return NextResponse.json(unavailable, { status: 410 });
    if (invite.status !== "pending_registration" || invite.registration_challenge_id !== challengeId) return NextResponse.json({ ...invitationTiming(invite), code: "challenge_replaced", error: "This enrollment prompt was replaced or already used. Refresh the invitation to start a new prompt." }, { status: 409 });

    const { url, anonKey } = getFtmAuthApiConfig();
    const verifyResponse = await fetch(`${url.replace(/\/$/, "")}/auth/v1/passkeys/registration/verify`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ challenge_id: challengeId, credential: body.credential }),
      cache: "no-store",
    });
    const verification = await verifyResponse.json().catch(() => ({}));
    if (!verifyResponse.ok || !verification.id) {
      await service.from("ftm_passkey_enrollment_invites").update({ registration_challenge_id: null, updated_at: new Date().toISOString() }).eq("id", invite.id).eq("registration_challenge_id", challengeId);
      return NextResponse.json({ error: verification.msg || verification.message || "Supabase Auth did not verify the WebAuthn credential." }, { status: verifyResponse.status || 502 });
    }

    const now = new Date().toISOString();
    const { data: redeemed, error: redeemError } = await service.from("ftm_passkey_enrollment_invites")
      .update({ status: "registered", used_at: now, registration_challenge_id: null, updated_at: now })
      .eq("id", invite.id).eq("user_id", user.id).eq("status", "pending_registration").eq("registration_challenge_id", challengeId).gt("expires_at", now)
      .select("id").maybeSingle();
    if (redeemError || !redeemed) {
      await service.auth.admin.passkey.deletePasskey({ userId: user.id, passkeyId: verification.id });
      if (redeemError) return NextResponse.json({ ...invitationTiming(invite), code: "enrollment_storage_failed", error: "Unable to save enrollment confirmation. The new credential was removed. Refresh and try again." }, { status: 503 });
      const { data: latest, error: readError } = await service.from("ftm_passkey_enrollment_invites").select("status,expires_at,sent_at,revoked_at").eq("id", invite.id).maybeSingle();
      if (readError || !latest) return NextResponse.json({ error: "Unable to check the current invitation status. The new credential was removed. Refresh and try again." }, { status: 503 });
      return NextResponse.json(invitationUnavailable(latest, true, true) || { ...invitationTiming(latest), error: "The invitation changed during registration. The new credential was removed. Refresh and try again." }, { status: 410 });
    }

    const { data: credentials, error: credentialError } = await service.auth.admin.passkey.listPasskeys({ userId: user.id });
    if (credentialError || !credentials?.length) return NextResponse.json({ error: "The passkey was verified, but its authenticator details could not be loaded.", details: credentialError?.message }, { status: 502 });
    const attachment = typeof (body.credential as { authenticatorAttachment?: unknown }).authenticatorAttachment === "string"
      ? (body.credential as { authenticatorAttachment: string }).authenticatorAttachment
      : null;
    const info = credentials.map((credential) => ({
      id: credential.id,
      friendly_name: credential.friendly_name || null,
      created_at: credential.created_at || null,
      last_used_at: credential.last_used_at || null,
      authenticator_attachment: credential.id === verification.id ? attachment : null,
    }));
    const registeredAt = verification.created_at || now;
    // Update registration details without touching enrollment_enabled. An admin may
    // disable future enrollment while the already-authorized ceremony is completing.
    const { error: statusError } = await service.from("ftm_passkey_enrollment_status")
      .update({ status: "Registered", registered_at: registeredAt, registered_by: user.id, authenticator_info: info, updated_at: now })
      .eq("user_id", user.id).eq("current_invite_id", invite.id);
    if (statusError) return NextResponse.json({ error: "Passkey registered, but the User Management status could not be saved.", details: statusError.message }, { status: 500 });
    const { error: auditError } = await service.from("ftm_system_settings_audit").insert({ category: "security", action: "passkey_enrollment_registered", new_config: { user_id: user.id, invite_id: invite.id, authenticator_count: info.length }, actor_id: user.id });
    return NextResponse.json({ ok: true, status: "Registered", registeredAt, auditWarning: auditError ? "Passkey registered, but the audit record could not be saved." : undefined });
  } catch (error) {
    return NextResponse.json({ error: "Unable to finish passkey enrollment.", details: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
