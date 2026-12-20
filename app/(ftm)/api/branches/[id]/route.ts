import {
  authenticateBranchManageRequest,
  authenticateBranchReadRequest,
  deactivateBranch,
  getBranchById,
  jsonWithCors,
  optionsResponse,
  updateBranch,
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
    const url = new URL(request.url);
    const includeLocations = url.searchParams.get("includeLocations") !== "false";
    const status = url.searchParams.get("status") || "all";
    const result = await getBranchById(auth.context.serviceClient, id, {
      includeLocations,
      status,
    });
    if (!result.branch) {
      return jsonWithCors(request, { error: "Branch not found." }, 404);
    }
    return jsonWithCors(request, result);
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(request, { error: e.message || "Unable to load branch." }, e.status || 500);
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
    const result = await updateBranch(auth.context.serviceClient, id, body);
    return jsonWithCors(request, result);
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(request, { error: e.message || "Unable to update branch." }, e.status || 500);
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
    const result = await deactivateBranch(auth.context.serviceClient, id);
    return jsonWithCors(request, {
      ...result,
      message: "Branch deactivated. Historical delivery references are preserved.",
    });
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(request, { error: e.message || "Unable to deactivate branch." }, e.status || 500);
  }
}
