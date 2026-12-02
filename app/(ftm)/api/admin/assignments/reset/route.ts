import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (auth.context.user.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
  }

  let body: { confirmation?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  if (body.confirmation !== "RESET ALL") {
    return NextResponse.json({ error: 'Type "RESET ALL" to confirm this operation.' }, { status: 400 });
  }

  const { data, error } = await auth.context.serviceClient.rpc("reset_ftm_assignment_links");
  if (error) {
    console.error("FTM assignment reset failed:", error.message);
    if (/function .*reset_ftm_assignment_links.* does not exist|schema cache/i.test(error.message)) {
      return NextResponse.json({
        error: "The assignment reset function is not installed in Main FTM Supabase.",
        migration: "supabase/migrations/20261129_admin_reset_ftm_assignment_links.sql",
      }, { status: 503 });
    }
    return NextResponse.json({ error: "Unable to reset FTM assignment links." }, { status: 500 });
  }

  return NextResponse.json({ result: data });
}
