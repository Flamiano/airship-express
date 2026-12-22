import { NextResponse } from "next/server";
import {
  DEPARTMENT_ACCOUNT_AUDIT_CATEGORY,
  isValidGmailAddress,
} from "../../../lib/departmentAccounts";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import {
  generateSecureTemporaryPassword,
  isFtmEmailConfigured,
  resolvePortalLoginUrl,
  sendDepartmentWelcomeEmail,
  writeDepartmentAccountAudit,
} from "../../../lib/server/ftmDepartmentAccounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  }

  const supabase = auth.context.serviceClient;
  const [deptsRes, authRes, profilesRes, auditRes] = await Promise.all([
    supabase
      .from("ftm_departments")
      .select("id, code, name, contact_email, contact_phone, is_active, created_at, updated_at")
      .order("name"),
    supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    supabase.from("users").select("*"),
    supabase
      .from("ftm_system_settings_audit")
      .select("id, category, action, new_config, actor_id, created_at")
      .eq("category", DEPARTMENT_ACCOUNT_AUDIT_CATEGORY)
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  if (deptsRes.error) {
    return NextResponse.json(
      { error: "Unable to load departments.", details: deptsRes.error.message },
      { status: 500 }
    );
  }
  if (authRes.error) {
    return NextResponse.json(
      { error: "Unable to load department authentication accounts.", details: authRes.error.message },
      { status: 500 }
    );
  }

  const departments = (deptsRes.data || []) as Array<Record<string, unknown>>;
  const deptNameById = new Map(departments.map((d) => [String(d.id), String(d.name || "")]));
  const profileById = new Map(
    ((profilesRes.data || []) as Array<Record<string, unknown>>).map((p) => [String(p.id), p])
  );
  const actorEmailById = new Map<string, string>();
  for (const u of authRes.data.users || []) {
    if (u.id && u.email) actorEmailById.set(u.id, u.email);
  }

  const accounts = (authRes.data.users || [])
    .filter((u) => {
      const profile = profileById.get(u.id);
      const role = String(profile?.role || u.app_metadata?.role || "").toLowerCase();
      return role === "department_requester" || u.app_metadata?.portal_access_enabled !== undefined;
    })
    .map((u) => {
      const profile = profileById.get(u.id);
      const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
      const userMeta = (u.user_metadata || {}) as Record<string, unknown>;
      const deptId = String(profile?.department_id || appMeta.department_id || "").trim() || null;
      const bannedUntil = (u as { banned_until?: string | null }).banned_until || null;
      const isBanned = Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now());
      const profileActive = profile?.is_active !== false && String(profile?.employment_status || "").toLowerCase() !== "inactive";
      const portalAccessEnabled = appMeta.portal_access_enabled !== false;

      return {
        id: u.id,
        email: u.email || "",
        full_name: String(profile?.full_name || userMeta.full_name || u.email?.split("@")[0] || "Department User"),
        phone: profile?.phone ? String(profile.phone) : userMeta.phone ? String(userMeta.phone) : null,
        job_position: profile?.job_position ? String(profile.job_position) : userMeta.job_position ? String(userMeta.job_position) : null,
        role: String(profile?.role || appMeta.role || "department_requester"),
        department_id: deptId,
        department_name: deptId ? deptNameById.get(deptId) || "Unassigned" : "Unassigned",
        is_active: !isBanned && profileActive,
        portal_access_enabled: portalAccessEnabled,
        must_change_password: appMeta.must_change_password === true,
        password_changed_at: appMeta.password_changed_at ? String(appMeta.password_changed_at) : null,
        last_sign_in_at: u.last_sign_in_at || null,
        created_at: u.created_at || null,
        account_status: isBanned || !profileActive ? "Deactivated" : !portalAccessEnabled ? "Access Disabled" : appMeta.must_change_password === true ? "Pending Password Change" : "Active",
      };
    })
    .sort((a, b) => a.department_name.localeCompare(b.department_name) || a.email.localeCompare(b.email));

  const auditLogs = ((auditRes.data || []) as Array<Record<string, unknown>>).map((row) => {
    const cfg = (row.new_config && typeof row.new_config === "object" ? row.new_config : {}) as Record<string, unknown>;
    return {
      id: String(row.id || ""),
      action: String(row.action || ""),
      email: cfg.email ? String(cfg.email) : null,
      department_name: cfg.department_name ? String(cfg.department_name) : null,
      actor_email: row.actor_id ? actorEmailById.get(String(row.actor_id)) || String(row.actor_id) : "System",
      created_at: String(row.created_at || ""),
    };
  });

  return NextResponse.json({
    departments,
    accounts,
    auditLogs,
    emailConfigured: isFtmEmailConfigured(),
  });
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const jobPosition = typeof body.job_position === "string" ? body.job_position.trim() : "";
  const createNewDepartment = body.create_new_department === true;

  if (!isValidGmailAddress(email)) {
    return NextResponse.json(
      { error: "Enter a valid official Gmail address (must end in @gmail.com)." },
      { status: 400 }
    );
  }
  if (!fullName || fullName.length > 160) {
    return NextResponse.json(
      { error: "Contact person / account display name is required (max 160 characters)." },
      { status: 400 }
    );
  }
  if (!isFtmEmailConfigured()) {
    return NextResponse.json(
      { error: "FTM Gmail SMTP is not configured. Configure FTM_SMTP_HOST, FTM_SMTP_USER, and FTM_SMTP_PASS before registering departments." },
      { status: 503 }
    );
  }

  const service = auth.context.serviceClient;
  let departmentId = typeof body.department_id === "string" ? body.department_id.trim() : "";
  let departmentName = "";
  let createdDepartment: Record<string, unknown> | null = null;

  if (createNewDepartment) {
    const deptCode = typeof body.department_code === "string" ? body.department_code.trim().toUpperCase() : "";
    const deptName = typeof body.department_name === "string" ? body.department_name.trim() : "";
    const deptPhone = typeof body.department_contact_phone === "string" ? body.department_contact_phone.trim() : phone;
    if (!/^[A-Z0-9_-]{2,24}$/.test(deptCode)) {
      return NextResponse.json(
        { error: "Department code must be 2–24 letters, numbers, underscores, or hyphens." },
        { status: 400 }
      );
    }
    if (!deptName || deptName.length > 120) {
      return NextResponse.json(
        { error: "Department name is required (max 120 characters)." },
        { status: 400 }
      );
    }
    const { data: savedDept, error: deptSaveErr } = await service.rpc("ftm_save_department", {
      p_id: null,
      p_code: deptCode,
      p_name: deptName,
      p_head_user_id: null,
      p_contact_email: email,
      p_contact_phone: deptPhone,
      p_parent_department_id: null,
      p_is_active: true,
      p_actor_id: auth.context.user.id,
    });
    if (deptSaveErr || !savedDept) {
      const dup = /duplicate key|already exists/i.test(String(deptSaveErr?.message || ""));
      return NextResponse.json(
        {
          error: dup ? "A department already uses this code." : "Unable to register department.",
          details: deptSaveErr?.message,
        },
        { status: dup ? 409 : 500 }
      );
    }
    createdDepartment = savedDept as Record<string, unknown>;
    departmentId = String(createdDepartment.id);
    departmentName = String(createdDepartment.name || deptName);
  } else {
    if (!UUID_PATTERN.test(departmentId)) {
      return NextResponse.json({ error: "Select a valid active department." }, { status: 400 });
    }
    const { data: deptRow, error: deptErr } = await service
      .from("ftm_departments")
      .select("id, name, is_active")
      .eq("id", departmentId)
      .maybeSingle();
    if (deptErr || !deptRow) {
      return NextResponse.json({ error: "Selected department was not found." }, { status: 404 });
    }
    if (deptRow.is_active === false) {
      return NextResponse.json({ error: "Selected department is inactive. Activate it first." }, { status: 400 });
    }
    departmentName = String(deptRow.name);
  }

  // Generate a strong CSPRNG temporary password (never persisted in plaintext or returned in JSON)
  const temporaryPassword = generateSecureTemporaryPassword(14);
  const nowIso = new Date().toISOString();

  const { data: createdAuth, error: createAuthErr } = await service.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
    app_metadata: {
      role: "department_requester",
      department_id: departmentId,
      must_change_password: true,
      portal_access_enabled: true,
      temp_password_issued_at: nowIso,
    },
    user_metadata: {
      full_name: fullName,
      phone: phone || null,
      job_position: jobPosition || null,
      role: "department_requester",
      department_id: departmentId,
    },
  });

  if (createAuthErr || !createdAuth?.user?.id) {
    const exists = /already registered|already exists|duplicate/i.test(String(createAuthErr?.message || ""));
    return NextResponse.json(
      {
        error: exists
          ? "An account with this Gmail address is already registered."
          : createAuthErr?.message || "Unable to create department account.",
      },
      { status: exists ? 409 : 400 }
    );
  }

  const userId = createdAuth.user.id;
  const fullProfilePayload: Record<string, unknown> = {
    id: userId,
    email,
    full_name: fullName,
    role: "department_requester",
    department_id: departmentId,
    phone: phone || null,
    job_position: jobPosition || null,
    employment_status: "active",
    is_active: true,
  };

  let { error: profileErr } = await service.from("users").upsert(fullProfilePayload, { onConflict: "id" });
  if (profileErr && /job_position|employment_status|is_active/i.test(profileErr.message)) {
    ({ error: profileErr } = await service.from("users").upsert(
      { id: userId, email, full_name: fullName, role: "department_requester", department_id: departmentId, phone: phone || null },
      { onConflict: "id" }
    ));
  }
  if (profileErr) {
    await service.auth.admin.deleteUser(userId).catch(() => null);
    return NextResponse.json(
      { error: "Unable to save department profile. Account creation was rolled back.", details: profileErr.message },
      { status: 500 }
    );
  }

  const portalLoginUrl = resolvePortalLoginUrl(request);
  try {
    await sendDepartmentWelcomeEmail({
      to: email,
      fullName,
      departmentName,
      portalLoginUrl,
      temporaryPassword,
    });
  } catch (mailErr) {
    // Roll back so no unreachable orphan account exists without emailed credentials
    await service.from("users").delete().eq("id", userId).catch(() => null);
    await service.auth.admin.deleteUser(userId).catch(() => null);
    return NextResponse.json(
      {
        error: "Unable to send the welcome email via Gmail. Account creation was rolled back.",
        details: mailErr instanceof Error ? mailErr.message : String(mailErr),
      },
      { status: 502 }
    );
  }

  await writeDepartmentAccountAudit(service, {
    action: "department_account_registered",
    actorId: auth.context.user.id,
    targetUserId: userId,
    email,
    departmentId,
    departmentName,
    details: { created_new_department: createNewDepartment, portal_login_url: portalLoginUrl },
  });

  return NextResponse.json(
    {
      account: {
        id: userId,
        email,
        full_name: fullName,
        phone: phone || null,
        job_position: jobPosition || null,
        role: "department_requester",
        department_id: departmentId,
        department_name: departmentName,
        is_active: true,
        portal_access_enabled: true,
        must_change_password: true,
        account_status: "Pending Password Change",
      },
      department: createdDepartment,
      emailSent: true,
      message: `Department account registered for ${departmentName}. Login credentials and portal link were sent to ${email}.`,
    },
    { status: 201 }
  );
}
