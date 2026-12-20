import { NextResponse } from "next/server";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (!hasPermission(auth.context.user.role, "fvm", "view")) {
    return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });
  }

  return NextResponse.json(
    {
      error:
        "Direct access to Supply Chain inventory is restricted in FTM. View FTM-requested supplies via /api/fvm/supplies.",
    },
    { status: 403, headers: { "Cache-Control": "private, no-store" } }
  );
}
