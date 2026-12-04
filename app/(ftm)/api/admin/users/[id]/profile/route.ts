import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  const { id } = await params;
  let body: { full_name?: unknown; phone?: unknown; employee_id_number?: unknown; department_id?: unknown; job_position?: unknown; employment_status?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 }); }
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const employeeId = typeof body.employee_id_number === "string" ? body.employee_id_number.trim() : "";
  const departmentId = typeof body.department_id === "string" ? body.department_id.trim() : "";
  const jobPosition = typeof body.job_position === "string" ? body.job_position.trim() : "";
  const employmentStatus = typeof body.employment_status === "string" ? body.employment_status.trim() : "";
  const validEmploymentStatuses = ["active", "probationary", "contractual", "on_leave", "inactive"];
  if (!id || !fullName || fullName.length > 160 || phone.length > 40
    || !/^[A-Za-z0-9][A-Za-z0-9._/-]{1,49}$/.test(employeeId) || !departmentId
    || jobPosition.length > 120 || !validEmploymentStatuses.includes(employmentStatus)) {
    return NextResponse.json({ error: "Enter a valid name, employee ID, department, and employment status. Phone and job position must be within the allowed length." }, { status: 400 });
  }

  const service = auth.context.serviceClient;
  const [{ data: previous, error: readError }, { data: department, error: departmentError }, { data: duplicateEmployee, error: duplicateError }] = await Promise.all([
    service.from("users").select("full_name, phone, employee_id_number, department_id, job_position, employment_status").eq("id", id).maybeSingle(),
    service.from("ftm_departments").select("id").eq("id", departmentId).eq("is_active", true).maybeSingle(),
    service.from("users").select("id").eq("employee_id_number", employeeId).neq("id", id).limit(1).maybeSingle(),
  ]);
  if (readError || !previous) return NextResponse.json({ error: "Unable to load the FTM account profile.", details: readError?.message }, { status: 404 });
  if (departmentError || duplicateError) return NextResponse.json({ error: "Unable to validate department or employee ID.", details: departmentError?.message || duplicateError?.message }, { status: 503 });
  if (!department) return NextResponse.json({ error: "Select an active department." }, { status: 400 });
  if (duplicateEmployee) return NextResponse.json({ error: "That employee ID is already assigned to another account." }, { status: 409 });
  const { data: authUserResult, error: authUserReadError } = await service.auth.admin.getUserById(id);
  if (authUserReadError || !authUserResult.user) return NextResponse.json({ error: "Unable to load the Supabase Auth account." }, { status: 404 });
  const nextProfile = { full_name: fullName, phone: phone || null, employee_id_number: employeeId, department_id: departmentId, job_position: jobPosition || null, employment_status: employmentStatus, updated_at: new Date().toISOString() };
  const { error: profileError } = await service.from("users").update(nextProfile).eq("id", id);
  if (profileError) return NextResponse.json({ error: "Unable to save the FTM account profile.", details: profileError.message }, { status: 500 });
  const authMetadata = authUserResult.user.user_metadata || {};
  const nextMetadata = { ...authMetadata, full_name: fullName, phone: phone || null, employee_id_number: employeeId, department_id: departmentId, job_position: jobPosition || null, employment_status: employmentStatus };
  const { error: authError } = await service.auth.admin.updateUserById(id, { user_metadata: nextMetadata });
  if (authError) {
    await service.from("users").update({ ...previous, updated_at: new Date().toISOString() }).eq("id", id);
    return NextResponse.json({ error: "The profile update was rolled back because Supabase Auth could not be updated.", details: authError.message }, { status: 500 });
  }
  const audit = await service.from("ftm_system_settings_audit").insert({ category: "accounts", action: "account_profile_updated", old_config: previous, new_config: nextProfile, actor_id: auth.context.user.id });
  if (audit.error) {
    await service.from("users").update({ ...previous, updated_at: new Date().toISOString() }).eq("id", id);
    await service.auth.admin.updateUserById(id, { user_metadata: { ...authMetadata, full_name: previous.full_name, phone: previous.phone, employee_id_number: previous.employee_id_number, department_id: previous.department_id, job_position: previous.job_position, employment_status: previous.employment_status } });
    return NextResponse.json({ error: "The profile change was rolled back because its audit record could not be saved.", details: audit.error.message }, { status: 500 });
  }
  const { data: updatedDepartment } = await service.from("ftm_departments").select("name").eq("id", departmentId).maybeSingle();
  return NextResponse.json({ user: { id, ...nextProfile, department_name: updatedDepartment?.name || null } });
}
