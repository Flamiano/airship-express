import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";
import {
  generateSecureTemporaryPassword,
  isFtmEmailConfigured,
  resolvePortalLoginUrl,
  sendDepartmentAccountStatusEmail,
  sendDepartmentTempPasswordEmail,
  writeDepartmentAccountAudit,
} from "../../../../lib/server/ftmDepartmentAccounts";
import { clearLoginFailures } from "../../../../lib/server/ftmLoginProtection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  }

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "A valid account ID is required." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const action = String(body.action || "").trim();
  const service = auth.context.serviceClient;

  const { data: authLookup, error: authLookupErr } = await service.auth.admin.getUserById(id);
  if (authLookupErr || !authLookup?.user) {
    return NextResponse.json({ error: "Department account not found." }, { status: 404 });
  }
  const targetUser = authLookup.user;
  const email = (targetUser.email || "").trim().toLowerCase();
  const existingAppMeta = (targetUser.app_metadata || {}) as Record<string, unknown>;
  const existingUserMeta = (targetUser.user_metadata || {}) as Record<string, unknown>;

  const { data: existingProfile } = await service.from("users").select("*").eq("id", id).maybeSingle();
  const profileRow = (existingProfile || {}) as Record<string, unknown>;
  const fullName = String(profileRow.full_name || existingUserMeta.full_name || email.split("@")[0] || "Department User");

  const getDeptName = async (deptId: string | null) => {
    if (!deptId) return "Unassigned";
    const { data } = await service.from("ftm_departments").select("name").eq("id", deptId).maybeSingle();
    return data?.name ? String(data.name) : "Unassigned";
  };

  if (action === "set_status") {
    const active = Boolean(body.active);
    const { error: banErr } = await service.auth.admin.updateUserById(id, {
      ban_duration: active ? "none" : "876000h",
    });
    if (banErr) {
      return NextResponse.json({ error: banErr.message || "Unable to update account status." }, { status: 500 });
    }
    const { error: profErr } = await service
      .from("users")
      .update({ is_active: active, employment_status: active ? "active" : "inactive" })
      .eq("id", id);
    if (profErr && /is_active|employment_status/i.test(profErr.message)) {
      await service.from("users").update({ is_active: active }).eq("id", id).catch(() => null);
    }
    if (active) await clearLoginFailures(service, email).catch(() => null);

    const deptId = String(profileRow.department_id || existingAppMeta.department_id || "").trim() || null;
    const deptName = await getDeptName(deptId);
    const portalLoginUrl = resolvePortalLoginUrl(request);

    if (email && isFtmEmailConfigured()) {
      await sendDepartmentAccountStatusEmail({
        to: email,
        fullName,
        departmentName: deptName,
        active,
        portalLoginUrl,
      }).catch((err) => {
        console.warn("[department-accounts] Status email failed:", err instanceof Error ? err.message : String(err));
      });
    }

    await writeDepartmentAccountAudit(service, {
      action: active ? "department_account_activated" : "department_account_deactivated",
      actorId: auth.context.user.id,
      targetUserId: id,
      email,
      departmentId: deptId,
      departmentName: deptName,
    });

    return NextResponse.json({
      success: true,
      is_active: active,
      message: `Department account ${active ? "activated" : "deactivated"}.`,
    });
  }

  if (action === "update_access") {
    const nextDeptId =
      typeof body.department_id === "string" && UUID_PATTERN.test(body.department_id.trim())
        ? body.department_id.trim()
        : String(profileRow.department_id || existingAppMeta.department_id || "").trim() || null;
    if (!nextDeptId) {
      return NextResponse.json({ error: "Select a valid active department." }, { status: 400 });
    }
    const { data: deptRow } = await service
      .from("ftm_departments")
      .select("id, name, is_active")
      .eq("id", nextDeptId)
      .maybeSingle();
    if (!deptRow) {
      return NextResponse.json({ error: "Selected department was not found." }, { status: 404 });
    }

    const nextFullName = typeof body.full_name === "string" && body.full_name.trim() ? body.full_name.trim() : fullName;
    const nextPhone = typeof body.phone === "string" ? body.phone.trim() || null : (profileRow.phone as string | null) ?? null;
    const nextJob = typeof body.job_position === "string" ? body.job_position.trim() || null : (profileRow.job_position as string | null) ?? null;
    const portalAccessEnabled =
      body.portal_access_enabled !== undefined ? Boolean(body.portal_access_enabled) : existingAppMeta.portal_access_enabled !== false;

    const { error: authUpdErr } = await service.auth.admin.updateUserById(id, {
      app_metadata: {
        ...existingAppMeta,
        department_id: nextDeptId,
        portal_access_enabled: portalAccessEnabled,
      },
      user_metadata: {
        ...existingUserMeta,
        full_name: nextFullName,
        phone: nextPhone,
        job_position: nextJob,
        department_id: nextDeptId,
      },
    });
    if (authUpdErr) {
      return NextResponse.json({ error: authUpdErr.message || "Unable to update department access." }, { status: 500 });
    }

    await service
      .from("users")
      .update({
        full_name: nextFullName,
        phone: nextPhone,
        job_position: nextJob,
        department_id: nextDeptId,
      })
      .eq("id", id);

    await writeDepartmentAccountAudit(service, {
      action: "department_access_updated",
      actorId: auth.context.user.id,
      targetUserId: id,
      email,
      departmentId: nextDeptId,
      departmentName: String(deptRow.name),
      details: { portal_access_enabled: portalAccessEnabled },
    });

    return NextResponse.json({
      success: true,
      message: `Updated access for ${nextFullName} (${String(deptRow.name)}).`,
    });
  }

  if (action === "reset_temp_password") {
    if (!email) {
      return NextResponse.json({ error: "Account does not have an email address." }, { status: 400 });
    }
    if (!isFtmEmailConfigured()) {
      return NextResponse.json(
        { error: "FTM Gmail SMTP is not configured. Configure FTM_SMTP_* before issuing temporary passwords." },
        { status: 503 }
      );
    }

    const tempPassword = generateSecureTemporaryPassword(14);
    const nowIso = new Date().toISOString();
    const { error: pwErr } = await service.auth.admin.updateUserById(id, {
      password: tempPassword,
      app_metadata: {
        ...existingAppMeta,
        must_change_password: true,
        temp_password_issued_at: nowIso,
        portal_reset_hash: null,
        portal_reset_expires_at: null,
        portal_reset_attempts: 0,
      },
    });
    if (pwErr) {
      return NextResponse.json({ error: pwErr.message || "Unable to issue temporary password." }, { status: 500 });
    }

    await clearLoginFailures(service, email).catch(() => null);
    const deptId = String(profileRow.department_id || existingAppMeta.department_id || "").trim() || null;
    const deptName = await getDeptName(deptId);
    const portalLoginUrl = resolvePortalLoginUrl(request);

    try {
      await sendDepartmentTempPasswordEmail({
        to: email,
        fullName,
        departmentName: deptName,
        portalLoginUrl,
        temporaryPassword: tempPassword,
      });
    } catch (mailErr) {
      return NextResponse.json(
        {
          error: "Temporary password was updated, but Gmail delivery failed.",
          details: mailErr instanceof Error ? mailErr.message : String(mailErr),
        },
        { status: 502 }
      );
    }

    await writeDepartmentAccountAudit(service, {
      action: "department_temp_password_issued",
      actorId: auth.context.user.id,
      targetUserId: id,
      email,
      departmentId: deptId,
      departmentName: deptName,
    });

    return NextResponse.json({
      success: true,
      message: `A new temporary password was sent to ${email}. First-login change is required.`,
    });
  }

  return NextResponse.json(
    { error: "Unsupported action. Expected set_status, update_access, or reset_temp_password." },
    { status: 400 }
  );
}
