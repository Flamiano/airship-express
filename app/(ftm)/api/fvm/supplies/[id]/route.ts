import { NextResponse } from "next/server";
import { authenticateFtmRequest } from "../../../../lib/server/ftmRequestAuth";

type RouteContext = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

const READ_ONLY_ERROR =
  "Supply Chain inventory records are managed exclusively by Supply Chain and cannot be modified or deleted from FTM.";

export async function PATCH(request: Request, _context: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  return NextResponse.json({ error: READ_ONLY_ERROR }, { status: 403 });
}

export async function DELETE(request: Request, _context: RouteContext) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  return NextResponse.json({ error: READ_ONLY_ERROR }, { status: 403 });
}
