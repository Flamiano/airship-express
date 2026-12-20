import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";
import {
  fetchFtmSupplyRequestById,
  type SupplyRequestServiceError,
} from "../../../../lib/server/ftmSupplyRequests";

type RouteContext = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  if (!hasPermission(context.user.role, "fvm", "view")) {
    return NextResponse.json({ error: "Permission denied: fvm.view" }, { status: 403 });
  }

  const { id } = await params;
  try {
    const record = await fetchFtmSupplyRequestById(decodeURIComponent(id));
    if (!record) {
      return NextResponse.json({ error: "Supply request not found." }, { status: 404 });
    }
    return NextResponse.json({ request: record });
  } catch (error) {
    const err = error as Partial<SupplyRequestServiceError>;
    const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load supply request details." },
      { status }
    );
  }
}
