import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; passkeyId: string }> }) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  const { id, passkeyId } = await params;
  const service = auth.context.serviceClient;
  const { data: credentials, error: listError } = await service.auth.admin.passkey.listPasskeys({ userId: id });
  if (listError) return NextResponse.json({ error: "Unable to verify the passkey credential.", details: listError.message }, { status: 503 });
  if (!credentials?.some((credential) => credential.id === passkeyId)) return NextResponse.json({ error: "This passkey credential was not found for the selected user." }, { status: 404 });
  const { error: deleteError } = await service.auth.admin.passkey.deletePasskey({ userId: id, passkeyId });
  if (deleteError) return NextResponse.json({ error: "Unable to revoke the passkey credential.", details: deleteError.message }, { status: 502 });
  const { data: remaining, error: remainingError } = await service.auth.admin.passkey.listPasskeys({ userId: id });
  if (remainingError) return NextResponse.json({ error: "Credential revoked, but the remaining credential list could not be loaded.", details: remainingError.message }, { status: 502 });
  const status = remaining?.length ? "Registered" : "Revoked";
  const now = new Date().toISOString();
  const { error: statusError } = await service.from("ftm_passkey_enrollment_status").upsert({
    user_id: id, status, registered_at: remaining?.[0]?.created_at || null,
    authenticator_info: remaining?.map((item) => ({ id: item.id, friendly_name: item.friendly_name || null, created_at: item.created_at || null, last_used_at: item.last_used_at || null })) || null,
    updated_at: now,
  }, { onConflict: "user_id" });
  if (statusError) return NextResponse.json({ error: "Credential revoked, but its status could not be stored.", details: statusError.message }, { status: 500 });
  const audit = await service.from("ftm_system_settings_audit").insert({ category: "security", action: "passkey_credential_revoked", new_config: { user_id: id, passkey_id: passkeyId, remaining_credentials: remaining?.length || 0 }, actor_id: auth.context.user.id });
  return NextResponse.json({ status, remainingCount: remaining?.length || 0, auditWarning: audit.error ? "Credential revoked, but the audit record could not be saved." : undefined });
}
