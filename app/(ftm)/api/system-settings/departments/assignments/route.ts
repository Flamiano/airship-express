import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });

  let body: { userId?: unknown; departmentId?: unknown };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (typeof body.userId !== "string" || !UUID_PATTERN.test(body.userId)) return NextResponse.json({ error: "A valid user ID is required." }, { status: 400 });
  if (body.departmentId !== null && (typeof body.departmentId !== "string" || !UUID_PATTERN.test(body.departmentId))) return NextResponse.json({ error: "The department ID must be a UUID or null." }, { status: 400 });

  const { data, error } = await auth.context.serviceClient.rpc("ftm_assign_user_department", {
    p_user_id: body.userId,
    p_department_id: body.departmentId,
    p_actor_id: auth.context.user.id,
  });
  if (error) {
    const missing = /ftm_assign_user_department|department_id/i.test(error.message) && /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: missing ? "Department settings database migration is required." : "Unable to assign the account to a department.", details: error.message }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ user: data });
}
