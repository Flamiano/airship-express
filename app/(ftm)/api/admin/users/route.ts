import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") {
    return NextResponse.json({ error: "You do not have permission to perform this action." }, { status: 403 });
  }

  try {
    const supabase = auth.context.serviceClient;
    const { data: authData, error: authError } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (authError) return NextResponse.json({ error: authError.message || "Failed to fetch users" }, { status: 500 });
    let { data: profiles, error: profileError } = await supabase.from("users")
      .select("id, email, full_name, first_name, middle_name, last_name, suffix, employee_id_number, department_id, job_position, employment_status, avatar_url, role, phone, courier_id, created_at, updated_at");
    if (profileError && /first_name|middle_name|last_name|suffix|employee_id_number|department_id|job_position|employment_status|avatar_url.*does not exist|column.*(avatar_url|first_name|middle_name|last_name|suffix|employee_id_number|department_id|job_position|employment_status)/i.test(profileError.message)) {
      ({ data: profiles, error: profileError } = await supabase.from("users").select("id, email, full_name, avatar_url, role, phone, courier_id, created_at, updated_at"));
      if (profileError && /avatar_url.*does not exist|column.*avatar_url/i.test(profileError.message)) {
        ({ data: profiles, error: profileError } = await supabase.from("users").select("id, email, full_name, role, phone, courier_id, created_at, updated_at"));
      }
    }
    if (profileError) return NextResponse.json({ error: profileError.message || "Failed to fetch user profiles" }, { status: 500 });

    const profileById = new Map<string, {
      full_name: unknown;
      first_name: unknown;
      middle_name: unknown;
      last_name: unknown;
      suffix: unknown;
      employee_id_number: unknown;
      department_id: unknown;
      job_position: unknown;
      employment_status: unknown;
      avatar_url: unknown;
      role: unknown;
      phone: unknown;
      courier_id: unknown;
      created_at: unknown;
    }>((profiles || []).map((profile) => [profile.id, {
      full_name: profile.full_name,
      first_name: "first_name" in profile ? profile.first_name : null,
      middle_name: "middle_name" in profile ? profile.middle_name : null,
      last_name: "last_name" in profile ? profile.last_name : null,
      suffix: "suffix" in profile ? profile.suffix : null,
      employee_id_number: "employee_id_number" in profile ? profile.employee_id_number : null,
      department_id: "department_id" in profile ? profile.department_id : null,
      job_position: "job_position" in profile ? profile.job_position : null,
      employment_status: "employment_status" in profile ? profile.employment_status : null,
      avatar_url: "avatar_url" in profile ? profile.avatar_url : null,
      role: profile.role,
      phone: profile.phone,
      courier_id: profile.courier_id,
      created_at: profile.created_at,
    }]));
    const { data: departments } = await supabase.from("ftm_departments").select("id,name");
    const departmentNames = new Map((departments || []).map((department) => [department.id, department.name]));
    const { data: passkeyStatuses, error: passkeyStatusError } = await supabase
      .from("ftm_passkey_enrollment_status")
      .select("user_id, status, registered_at, enrollment_enabled");
    if (passkeyStatusError) return NextResponse.json({ error: passkeyStatusError.message || "Failed to fetch passkey statuses" }, { status: 500 });

    const statusByUserId = new Map((passkeyStatuses || []).map((record) => [record.user_id, record]));
    const passkeyCounts = new Map<string, number | null>();
    const mfaStatuses = new Map<string, string | null>();
    await Promise.all((authData.users || []).map(async (user) => {
      try {
        const { data, error } = await supabase.auth.admin.passkey.listPasskeys({ userId: user.id });
        passkeyCounts.set(user.id, error ? null : Array.isArray(data) ? data.length : 0);
      } catch {
        passkeyCounts.set(user.id, null);
      }
      try {
        const { data, error } = await supabase.auth.admin.mfa.listFactors({ userId: user.id });
        if (error) mfaStatuses.set(user.id, null);
        else {
          const factors = data?.factors || [];
          const verified = factors.filter((factor) => factor.status === "verified");
          mfaStatuses.set(user.id, verified.length ? `Enabled (${verified.map((factor) => factor.factor_type.toUpperCase()).join(", ")})` : factors.length ? "Setup pending" : "Not enrolled");
        }
      } catch {
        mfaStatuses.set(user.id, null);
      }
    }));

    return NextResponse.json((authData.users || []).map((user) => {
      const profile = profileById.get(user.id);
      const passkeyCount = passkeyCounts.get(user.id) ?? null;
      const storedPasskeyStatus = statusByUserId.get(user.id);
      return {
        id: user.id,
        email: user.email,
        full_name: profile?.full_name || user.user_metadata?.full_name || null,
        first_name: profile?.first_name || user.user_metadata?.first_name || null,
        middle_name: profile?.middle_name || user.user_metadata?.middle_name || null,
        last_name: profile?.last_name || user.user_metadata?.last_name || null,
        suffix: profile?.suffix || user.user_metadata?.suffix || null,
        employee_id_number: profile?.employee_id_number || user.user_metadata?.employee_id_number || null,
        department_id: profile?.department_id || user.user_metadata?.department_id || null,
        department_name: profile?.department_id ? departmentNames.get(String(profile.department_id)) || null : null,
        job_position: profile?.job_position || user.user_metadata?.job_position || null,
        employment_status: profile?.employment_status || user.user_metadata?.employment_status || null,
        avatar_url: user.user_metadata?.avatar_url || profile?.avatar_url || null,
        role: profile?.role || user.app_metadata?.role || user.user_metadata?.role || null,
        phone: profile?.phone || user.user_metadata?.phone || null,
        courier_id: profile?.courier_id || null,
        created_at: profile?.created_at || user.created_at,
        last_sign_in_at: user.last_sign_in_at || null,
        email_confirmed_at: user.email_confirmed_at || null,
        account_status: user.banned_until && new Date(user.banned_until).getTime() > Date.now() ? "Locked" : user.email_confirmed_at ? "Active" : "Pending activation",
        locked: Boolean(user.banned_until && new Date(user.banned_until).getTime() > Date.now()),
        banned_until: user.banned_until || null,
        passkey_count: passkeyCount,
        passkey_status: passkeyCount === null
          ? storedPasskeyStatus?.status || "Not Enabled"
          : passkeyCount > 0 ? "Registered" : storedPasskeyStatus?.status || "Not Enabled",
        passkey_registered_at: passkeyCount !== null && passkeyCount > 0 ? storedPasskeyStatus?.registered_at || null : null,
        passkey_enrollment_enabled: Boolean(storedPasskeyStatus?.enrollment_enabled),
        mfa_status: mfaStatuses.get(user.id) ?? null,
      };
    }));
  } catch (error) {
    console.error("Admin user list error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  let body: {
    email?: unknown; first_name?: unknown; middle_name?: unknown; last_name?: unknown;
    suffix?: unknown; phone?: unknown; employee_id_number?: unknown; department_id?: unknown;
    job_position?: unknown; employment_status?: unknown; role?: unknown; enable_passkey_enrollment?: unknown;
  };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 }); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const firstName = typeof body.first_name === "string" ? body.first_name.trim() : "";
  const middleName = typeof body.middle_name === "string" ? body.middle_name.trim() : "";
  const lastName = typeof body.last_name === "string" ? body.last_name.trim() : "";
  const suffix = typeof body.suffix === "string" ? body.suffix.trim() : "";
  const fullName = [firstName, middleName, lastName, suffix].filter(Boolean).join(" ");
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const employeeId = typeof body.employee_id_number === "string" ? body.employee_id_number.trim() : "";
  const departmentId = typeof body.department_id === "string" ? body.department_id.trim() : "";
  const jobPosition = typeof body.job_position === "string" ? body.job_position.trim() : "";
  const employmentStatus = typeof body.employment_status === "string" ? body.employment_status.trim() : "";
  const role = typeof body.role === "string" ? body.role.trim() : "";
  const enablePasskeyEnrollment = body.enable_passkey_enrollment === true;
  const validEmploymentStatuses = ["active", "probationary", "contractual", "on_leave", "inactive"];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254
    || !firstName || firstName.length > 80 || !lastName || lastName.length > 80
    || middleName.length > 80 || suffix.length > 20 || fullName.length > 160
    || phone.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9._/-]{1,49}$/.test(employeeId)
    || !departmentId || jobPosition.length > 120 || !validEmploymentStatuses.includes(employmentStatus)) {
    return NextResponse.json({ error: "Complete the required name, email, employee ID, department, and employment status fields with valid values." }, { status: 400 });
  }
  if (!["admin", "fleet_manager", "finance", "dispatcher", "driver", "department_requester", "customer"].includes(role)) {
    return NextResponse.json({ error: "Choose a supported FTM role." }, { status: 400 });
  }

  const service = auth.context.serviceClient;
  const [{ data: department, error: departmentError }, { data: existingProfile, error: employeeLookupError }] = await Promise.all([
    service.from("ftm_departments").select("id,name").eq("id", departmentId).eq("is_active", true).maybeSingle(),
    service.from("users").select("id").eq("employee_id_number", employeeId).limit(1).maybeSingle(),
  ]);
  if (departmentError || employeeLookupError) {
    const details = departmentError?.message || employeeLookupError?.message || "Unknown profile validation error";
    return NextResponse.json({ error: "User profile fields are unavailable. Apply the FTM user employment profile migration and retry.", details }, { status: 503 });
  }
  if (!department) return NextResponse.json({ error: "Select an active FTM department." }, { status: 400 });
  if (existingProfile) return NextResponse.json({ error: "That employee ID is already assigned to an account." }, { status: 409 });

  const metadata = {
    first_name: firstName, middle_name: middleName || null, last_name: lastName,
    suffix: suffix || null, full_name: fullName, phone: phone || null, role,
    employee_id_number: employeeId, department_id: departmentId,
    job_position: jobPosition || null, employment_status: employmentStatus,
  };
  const { data: invited, error: inviteError } = await service.auth.admin.inviteUserByEmail(email, {
    data: metadata,
  });
  if (inviteError || !invited.user?.id) return NextResponse.json({ error: inviteError?.message || "Unable to create the account invitation." }, { status: 400 });

  const profile = {
    id: invited.user.id, email, full_name: fullName, first_name: firstName,
    middle_name: middleName || null, last_name: lastName, suffix: suffix || null,
    phone: phone || null, role, employee_id_number: employeeId,
    department_id: departmentId, job_position: jobPosition || null,
    employment_status: employmentStatus,
  };
  const { error: profileError } = await service.from("users").upsert(profile, { onConflict: "id" });
  if (profileError) {
    await service.auth.admin.deleteUser(invited.user.id);
    const duplicateEmployeeId = /idx_ftm_users_employee_id_number|duplicate key/i.test(profileError.message);
    return NextResponse.json({ error: duplicateEmployeeId ? "That employee ID is already assigned to an account." : "The account invitation was rolled back because its FTM profile could not be saved.", details: profileError.message }, { status: duplicateEmployeeId ? 409 : 500 });
  }

  if (enablePasskeyEnrollment) {
    const { error: passkeyStatusError } = await service.from("ftm_passkey_enrollment_status").upsert({
      user_id: invited.user.id, status: "Not Enabled", enrollment_enabled: true, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (passkeyStatusError) {
      await service.from("users").delete().eq("id", invited.user.id);
      await service.auth.admin.deleteUser(invited.user.id);
      return NextResponse.json({ error: "The account invitation was rolled back because passkey enrollment authorization could not be saved.", details: passkeyStatusError.message }, { status: 500 });
    }
  }

  const audit = await service.from("ftm_system_settings_audit").insert({ category: "accounts", action: "account_invited", new_config: { user_id: invited.user.id, email, role, employee_id_number: employeeId, department_id: departmentId, passkey_enrollment_enabled: enablePasskeyEnrollment }, actor_id: auth.context.user.id });
  if (audit.error) {
    await service.from("users").delete().eq("id", invited.user.id);
    await service.auth.admin.deleteUser(invited.user.id);
    return NextResponse.json({ error: "The invitation was rolled back because its audit record could not be saved.", details: audit.error.message }, { status: 500 });
  }
  return NextResponse.json({ user: { id: invited.user.id, email, full_name: fullName, phone: phone || null, role, employee_id_number: employeeId, department_id: departmentId, department_name: department.name, job_position: jobPosition || null, employment_status: employmentStatus, account_status: "Pending activation", email_confirmed_at: null, created_at: invited.user.created_at, passkey_enrollment_enabled: enablePasskeyEnrollment, passkey_status: "Not Enabled" }, message: `Invitation sent. The user must verify their email and set a password before account activation.${enablePasskeyEnrollment ? " Passkey enrollment is authorized; send its separate invitation after email verification." : ""}` }, { status: 201 });
}
