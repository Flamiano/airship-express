import { NextResponse } from "next/server";
import { createFtmAuthClient, createFtmServiceClient } from "../../../../lib/server/ftmSupabase";
import { getVerifiedAuthUser, hashPasskeyInviteToken } from "../../../../lib/server/ftmPasskeyInvites";
import { parseSecurityPolicy } from "../../../../lib/securityPolicy";
import { invitationTiming, invitationUnavailable } from "../../../../lib/passkeyInvitationStatus";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const service = createFtmServiceClient();
  if (!service) return NextResponse.json({ error: "FTM authentication is unavailable." }, { status: 503 });
  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!accessToken) return NextResponse.json({ error: "Sign in with the invited account to continue." }, { status: 401 });
  const body = await request.json().catch(() => null) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) return NextResponse.json({ error: "This passkey invitation link is invalid or expired." }, { status: 400 });

  const authClient = createFtmAuthClient();
  const { user, error: identityError } = await getVerifiedAuthUser(authClient, accessToken);
  if (!user) return NextResponse.json({ error: identityError }, { status: 401 });
  const [{ data: invite, error: inviteError }, { data: enrollment, error: enrollmentError }] = await Promise.all([
    service.from("ftm_passkey_enrollment_invites").select("id,user_id,status,expires_at,sent_at,revoked_at").eq("token_hash", hashPasskeyInviteToken(token)).maybeSingle(),
    service.from("ftm_passkey_enrollment_status").select("current_invite_id,enrollment_enabled").eq("user_id", user.id).maybeSingle(),
  ]);
  if (inviteError || enrollmentError) return NextResponse.json({ error: "Passkey invitation storage is unavailable. Apply the passkey enrollment migration." }, { status: 503 });
  if (!invite || invite.user_id !== user.id) return NextResponse.json({ error: "This invitation belongs to another account. Sign in with the verified email that received it." }, { status: 403 });
  const unavailable = invitationUnavailable(invite, Boolean(enrollment?.enrollment_enabled), enrollment?.current_invite_id === invite.id);
  if (unavailable) return NextResponse.json(unavailable, { status: 410 });
  const now = new Date().toISOString();
  if (invite.status === "sent") {
    const [{ error: inviteUpdateError }, { error: statusUpdateError }] = await Promise.all([
      service.from("ftm_passkey_enrollment_invites").update({ status: "pending_registration", updated_at: now }).eq("id", invite.id),
      service.from("ftm_passkey_enrollment_status").update({ status: "Pending Registration", updated_at: now }).eq("user_id", user.id).eq("current_invite_id", invite.id),
    ]);
    if (inviteUpdateError || statusUpdateError) return NextResponse.json({ error: "Unable to prepare the invitation for enrollment." }, { status: 500 });
  }
  const { data: policy, error: policyError } = await service.from("ftm_system_settings").select("config").eq("category", "security").maybeSingle();
  if (policyError) return NextResponse.json({ error: "Unable to load the device enrollment policy. Please try again." }, { status: 503 });
  const maxUsersPerDevice = parseSecurityPolicy(policy?.config || {}).maxUsersPerDevice ?? 1;
  return NextResponse.json({ ...invitationTiming({ ...invite, status: "pending_registration" }), ok: true, email: user.email, status: "Pending Registration", maxUsersPerDevice }, { headers: { "Cache-Control": "no-store" } });
}
