import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readFields(body: Record<string, unknown>) {
  const id = typeof body.id === "string" && body.id ? body.id : null;
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const contactEmail = typeof body.contact_email === "string" ? body.contact_email.trim() : "";
  const contactPhone = typeof body.contact_phone === "string" ? body.contact_phone.trim() : "";
  const headUserId = typeof body.head_user_id === "string" && body.head_user_id ? body.head_user_id : null;
  const parentDepartmentId = typeof body.parent_department_id === "string" && body.parent_department_id ? body.parent_department_id : null;
  const isActive = body.is_active !== false;
  return { id, code, name, contactEmail, contactPhone, headUserId, parentDepartmentId, isActive };
}

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  const supabase = auth.context.serviceClient;
  const [{ data: departments, error: departmentsError }, { data: users, error: usersError }] = await Promise.all([
    supabase.from("ftm_departments").select("id,code,name,head_user_id,contact_email,contact_phone,parent_department_id,is_active,created_at,updated_at").order("name"),
    supabase.from("users").select("id,email,full_name,role,department_id").order("full_name"),
  ]);
  const error = departmentsError || usersError;
  if (error) {
    const missing = /ftm_departments|department_id/i.test(error.message) && /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: missing ? "Department settings database migration is required." : "Unable to load departments.", details: error.message }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ departments: departments || [], users: users || [] });
}

async function saveDepartment(request: Request, method: "POST" | "PATCH") {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  let raw: unknown;
  try { raw = await request.json(); } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return NextResponse.json({ error: "Department details are required." }, { status: 400 });
  const fields = readFields(raw as Record<string, unknown>);
  if (method === "POST" && fields.id) return NextResponse.json({ error: "Do not include an ID when creating a department." }, { status: 400 });
  if (method === "PATCH" && !fields.id) return NextResponse.json({ error: "A department ID is required." }, { status: 400 });
  if ([fields.id, fields.headUserId, fields.parentDepartmentId].some((value) => value !== null && !UUID_PATTERN.test(value))) return NextResponse.json({ error: "Department, head, or parent IDs must be valid UUIDs." }, { status: 400 });
  if (!/^[A-Z0-9_-]{2,24}$/.test(fields.code)) return NextResponse.json({ error: "Department code must be 2–24 letters, numbers, underscores, or hyphens." }, { status: 400 });
  if (!fields.name || fields.name.length > 120) return NextResponse.json({ error: "Department name is required and must be 120 characters or fewer." }, { status: 400 });
  if (fields.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.contactEmail)) return NextResponse.json({ error: "Enter a valid department contact email." }, { status: 400 });
  if (fields.contactPhone.length > 40 || fields.contactEmail.length > 200) return NextResponse.json({ error: "Department contact details exceed the allowed length." }, { status: 400 });

  const { data, error } = await auth.context.serviceClient.rpc("ftm_save_department", {
    p_id: fields.id,
    p_code: fields.code,
    p_name: fields.name,
    p_head_user_id: fields.headUserId,
    p_contact_email: fields.contactEmail,
    p_contact_phone: fields.contactPhone,
    p_parent_department_id: fields.parentDepartmentId,
    p_is_active: fields.isActive,
    p_actor_id: auth.context.user.id,
  });
  if (error) {
    const missing = /ftm_save_department|ftm_departments/i.test(error.message) && /does not exist|schema cache/i.test(error.message);
    const duplicate = /duplicate key|already exists/i.test(error.message);
    return NextResponse.json({ error: missing ? "Department settings database migration is required." : duplicate ? "A department already uses this code." : "Unable to save department.", details: error.message }, { status: missing ? 503 : duplicate ? 409 : 500 });
  }
  return NextResponse.json({ department: data }, { status: method === "POST" ? 201 : 200 });
}

export async function POST(request: Request) { return saveDepartment(request, "POST"); }
export async function PATCH(request: Request) { return saveDepartment(request, "PATCH"); }
