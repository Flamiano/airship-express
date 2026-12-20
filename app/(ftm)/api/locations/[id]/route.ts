import {
  authenticateBranchManageRequest,
  authenticateBranchReadRequest,
  deactivateBranchLocation,
  jsonWithCors,
  listLocations,
  optionsResponse,
  updateBranchLocation,
  type BranchRepoError,
} from "../../../lib/server/ftmBranchLocations";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateBranchReadRequest(request);
  if (!("context" in auth)) return auth.response;

  try {
    const { id } = await context.params;
    const { locations, migrationPending } = await listLocations(auth.context.serviceClient, {
      status: "all",
    });
    const found = locations.find((l) => l.id === id) || null;
    if (!found) return jsonWithCors(request, { error: "Location not found." }, 404);
    return jsonWithCors(request, { location: found, migrationPending });
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(request, { error: e.message || "Unable to load location." }, e.status || 500);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateBranchManageRequest(request);
  if (!("context" in auth)) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "A valid JSON request body is required." }, 400);
  }

  try {
    const { id } = await context.params;
    const result = await updateBranchLocation(auth.context.serviceClient, id, body);
    return jsonWithCors(request, result);
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(request, { error: e.message || "Unable to update location." }, e.status || 500);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateBranchManageRequest(request);
  if (!("context" in auth)) return auth.response;

  try {
    const { id } = await context.params;
    const result = await deactivateBranchLocation(auth.context.serviceClient, id);
    return jsonWithCors(request, {
      ...result,
      message: "Location deactivated. Historical delivery references are preserved.",
    });
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to deactivate location." },
      e.status || 500
    );
  }
}
