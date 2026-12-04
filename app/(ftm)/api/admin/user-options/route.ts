import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";
import { createFtmHrServiceClient } from "../../../lib/server/ftmSupabase";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  }

  const { data: departments, error: departmentsError } = await auth.context.serviceClient
    .from("ftm_departments")
    .select("id, name")
    .eq("is_active", true)
    .order("name");
  if (departmentsError) {
    return NextResponse.json({ error: "Unable to load active departments.", details: departmentsError.message }, { status: 500 });
  }

  let positions: { id: string; title: string }[] = [];
  try {
    const hr = createFtmHrServiceClient();
    if (hr) {
      const { data, error } = await hr.from("hr1_job_positions").select("id, title").order("title");
      if (!error && data) positions = data.filter((item) => typeof item.title === "string" && item.title.trim()).map((item) => ({ id: String(item.id), title: item.title.trim() }));
    }
  } catch {
    // Position is optional; keep the form usable when the separate HR service is unavailable.
  }

  return NextResponse.json({ departments: departments || [], positions });
}
