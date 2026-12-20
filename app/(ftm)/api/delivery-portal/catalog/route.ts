import { NextResponse } from "next/server";
import { authenticateDepartmentPortalRequest } from "../../../lib/server/ftmDepartmentPortalAuth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;

  return NextResponse.json(
    {
      error:
        "Direct browsing of the Supply Chain inventory catalog is disabled. Select an approved Supply Chain supply request instead.",
    },
    { status: 403, headers: { "Cache-Control": "private, no-store" } }
  );
}
