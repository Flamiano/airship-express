import {
  authenticateBranchManageRequest,
  authenticateBranchReadRequest,
  createBranch,
  jsonWithCors,
  listBranches,
  optionsResponse,
  type BranchRepoError,
} from "../../lib/server/ftmBranchLocations";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(request: Request) {
  const auth = await authenticateBranchReadRequest(request);
  if (!("context" in auth)) return auth.response;

  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "active";
    const q = url.searchParams.get("q") || "";
    const city = url.searchParams.get("city") || "";
    const includeLocations =
      url.searchParams.get("includeLocations") === "true" ||
      url.searchParams.get("includeLocations") === "1";

    const result = await listBranches(auth.context.serviceClient, {
      status,
      q,
      city,
      includeLocations,
    });

    return jsonWithCors(request, {
      branches: result.branches,
      total: result.branches.length,
      migrationPending: result.migrationPending,
    });
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to load branches." },
      e.status || 500
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticateBranchManageRequest(request);
  if (!("context" in auth)) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "A valid JSON request body is required." }, 400);
  }

  try {
    const result = await createBranch(auth.context.serviceClient, body);
    return jsonWithCors(
      request,
      { branch: result.branch, migrationPending: result.migrationPending },
      201
    );
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to create branch." },
      e.status || 500
    );
  }
}
