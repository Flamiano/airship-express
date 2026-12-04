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
    const body = await request.json().catch(() => null) as { token?: unknown } | null;
    const token = typeof body?.token === "string" ? body.token : "";
    if (!accessToken) return NextResponse.json({ error: "Sign in with the invited account to continue." }, { status: 401 });
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return NextResponse.json({ error: "This passkey invitation link is invalid or expired." }, { status: 400 });

    const { user, error: identityError } = await getVerifiedAuthUser(createFtmAuthClient(), accessToken);
    if (!user) return NextResponse.json({ error: identityError }, { status: 401 });
    const tokenHash = hashPasskeyInviteToken(token);
    const [{ data: invite, error: inviteError }, { data: enrollment, error: enrollmentError }] = await Promise.all([
      service.from("ftm_passkey_enrollment_invites").select("id,user_id,status,expires_at,sent_at,revoked_at").eq("token_hash", tokenHash).maybeSingle(),
      service.from("ftm_passkey_enrollment_status").select("current_invite_id,enrollment_enabled").eq("user_id", user.id).maybeSingle(),
    ]);
    if (inviteError || enrollmentError) return NextResponse.json({ error: "Passkey invitation storage is unavailable." }, { status: 503 });
    if (!invite || invite.user_id !== user.id) return NextResponse.json({ error: "This invitation is invalid for the signed-in account." }, { status: 403 });
    const unavailable = invitationUnavailable(invite, Boolean(enrollment?.enrollment_enabled), enrollment?.current_invite_id === invite.id);
    if (unavailable) return NextResponse.json(unavailable, { status: 410 });
    if (invite.status !== "pending_registration") return NextResponse.json({ ...invitationTiming(invite), error: "Refresh the invitation page before starting registration." }, { status: 409 });

    const { url, anonKey } = getFtmAuthApiConfig();
    const optionsResponse = await fetch(`${url.replace(/\/$/, "")}/auth/v1/passkeys/registration/options`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    });
    const options = await optionsResponse.json().catch(() => ({}));
    if (!optionsResponse.ok || !options.challenge_id || !options.options) {
      return NextResponse.json({ error: options.msg || options.message || "Supabase Auth could not start passkey registration." }, { status: optionsResponse.status || 502 });
    }

    const now = new Date().toISOString();
    const { data: savedInvite, error: saveError } = await service.from("ftm_passkey_enrollment_invites")
      .update({ registration_challenge_id: options.challenge_id, updated_at: now })
      .eq("id", invite.id).eq("status", "pending_registration").gt("expires_at", now)
      .select("id").maybeSingle();
    if (saveError) {
      console.error("FTM passkey challenge storage failed:", saveError.message);
      if (/registration_challenge_id/i.test(saveError.message) && /schema cache|column|does not exist/i.test(saveError.message)) {
        return NextResponse.json({ ...invitationTiming(invite), code: "enrollment_migration_required", error: "The database is missing the passkey registration challenge column. Ask your administrator to apply migration 20261209_ftm_passkey_registration_challenge.sql, then refresh this invitation." }, { status: 503 });
      }
      return NextResponse.json({ ...invitationTiming(invite), code: "challenge_storage_failed", error: "Unable to save the enrollment prompt. This does not mean the invitation expired or was revoked. Please try again or contact your administrator." }, { status: 503 });
    }
    if (!savedInvite) {
      const { data: latest, error: readError } = await service.from("ftm_passkey_enrollment_invites").select("status,expires_at,sent_at,revoked_at").eq("id", invite.id).maybeSingle();
      if (readError || !latest) return NextResponse.json({ error: "Unable to check the current invitation status. Refresh and try again." }, { status: 503 });
      return NextResponse.json(invitationUnavailable(latest, true, true) || { ...invitationTiming(latest), error: "The invitation changed while preparing the prompt. Refresh and try again." }, { status: 410 });
    }
    return NextResponse.json({ ...invitationTiming(invite), challengeId: options.challenge_id, options: options.options, expiresAt: options.expires_at }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: "Unable to start passkey registration.", details: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
