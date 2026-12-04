import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../../lib/server/ftmRequestAuth";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "You do not have permission to perform this action." }, { status: 403 });
  if (id === auth.context.user.id) return NextResponse.json({ error: "You cannot lock your own account." }, { status: 400 });
  const service = auth.context.serviceClient;
  const { data, error } = await service.auth.admin.updateUserById(id, { ban_duration: "876000h" });
  if (error) return NextResponse.json({ error: error.message || "Failed to lock account" }, { status: 500 });
  const audit = await service.from("ftm_system_settings_audit").insert({ category: "accounts", action: "account_locked", new_config: { user_id: id, locked_until: data.user?.banned_until || null }, actor_id: auth.context.user.id });
  if (audit.error) {
    await service.auth.admin.updateUserById(id, { ban_duration: "none" });
    return NextResponse.json({ error: "Account lock was rolled back because the audit record could not be saved.", details: audit.error.message }, { status: 500 });
  }
  return NextResponse.json({ id, locked: true, locked_until: data.user?.banned_until || null });
}
