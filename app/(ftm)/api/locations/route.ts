import {
  authenticateBranchManageRequest,
  authenticateBranchReadRequest,
  createBranchLocation,
  jsonWithCors,
  listLocations,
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
    const result = await listLocations(auth.context.serviceClient, {
      branchId: url.searchParams.get("branchId") || url.searchParams.get("branch_id") || "",
      branchCode: url.searchParams.get("branchCode") || url.searchParams.get("branch_code") || "",
      city: url.searchParams.get("city") || "",
      barangay: url.searchParams.get("barangay") || "",
      status: url.searchParams.get("status") || "active",
      q: url.searchParams.get("q") || "",
    });

    return jsonWithCors(request, {
      locations: result.locations,
      total: result.locations.length,
      migrationPending: result.migrationPending,
    });
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to load locations." },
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
    const branchId = String(body.branch_id ?? body.branchId ?? "").trim();
    const result = await createBranchLocation(auth.context.serviceClient, branchId, body);
    return jsonWithCors(
      request,
      { location: result.location, migrationPending: result.migrationPending },
      201
    );
  } catch (err) {
    const e = err as BranchRepoError;
    return jsonWithCors(
      request,
      { error: e.message || "Unable to create location." },
      e.status || 500
    );
  }
}
