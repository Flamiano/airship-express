import {
  authenticateBranchManageRequest,
  authenticateBranchReadRequest,
  createBranchLocation,
  getBranchById,
  jsonWithCors,
  listLocationsForBranch,
  optionsResponse,
  type BranchRepoError,
} from "../../../../lib/server/ftmBranchLocations";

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
    const status = url.searchParams.get("status") || "active";
    const q = url.searchParams.get("q") || "";

    const branchCheck = await getBranchById(auth.context.serviceClient, id, {
      includeLocations: false,
    });
    if (!branchCheck.branch) {
      return jsonWithCors(request, { error: "Branch not found." }, 404);
    }

    const result = await listLocationsForBranch(auth.context.serviceClient, id, {
      status,
      q,
    });

    return jsonWithCors(request, {
      branch: branchCheck.branch,
      locations: result.locations,
      total: result.locations.length,
      migrationPending: result.migrationPending,
    });
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to load branch locations." },
      e.status || 500
    );
  }
}

export async function POST(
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
    const result = await createBranchLocation(auth.context.serviceClient, id, body);
    return jsonWithCors(
      request,
      { location: result.location, migrationPending: result.migrationPending },
      201
    );
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to create branch location." },
      e.status || 500
    );
  }
}
