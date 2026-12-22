import { NextResponse } from "next/server";
import { hasPermission } from "../../lib/permissions";
import { authenticateFtmRequest } from "../../lib/server/ftmRequestAuth";
import { listBranches } from "../../lib/server/ftmBranchLocations";
import { formatBranchLocationAddress, resolveBranchLocationCoords } from "../../lib/branchLocations";
import { isMetroManilaLocation } from "../../lib/metroManilaGeo";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  if (!hasPermission(auth.context.user.role, "vrds", "view")) {
    return NextResponse.json({ error: "Permission denied: vrds.view" }, { status: 403 });
  }

  const combined: Array<{
    id: string;
    name: string;
    address: string;
    latitude: number | null;
    longitude: number | null;
    is_active: boolean;
    branch_id?: string;
    branch_code?: string;
    branch_name?: string;
    location_id?: string;
    source?: string;
  }> = [];

  const { data, error } = await auth.context.serviceClient
    .from("locations")
    .select("id,name,address,latitude,longitude,is_active")
    .or("is_active.eq.true,is_active.is.null")
    .order("name", { ascending: true });

  if (error && !/could not find the table|schema cache|relation .* does not exist/i.test(error.message)) {
    return NextResponse.json({ error: `Unable to load route locations: ${error.message}` }, { status: 500 });
  }

  for (const row of ((data || []) as Array<Record<string, unknown>>)) {
    combined.push({
      id: String(row.id),
      name: String(row.name || ""),
      address: String(row.address || ""),
      latitude: row.latitude != null ? Number(row.latitude) : null,
      longitude: row.longitude != null ? Number(row.longitude) : null,
      is_active: row.is_active !== false,
      source: "ftm_location",
    });
  }

  try {
    const { branches } = await listBranches(auth.context.serviceClient, {
      status: "active",
      includeLocations: true,
    });
    for (const branch of branches) {
      combined.push({
        id: `branch:${branch.id}`,
        name: `${branch.branch_name} (${branch.branch_code})`,
        address: branch.branch_address,
        latitude: branch.latitude,
        longitude: branch.longitude,
        is_active: true,
        branch_id: branch.id,
        branch_code: branch.branch_code,
        branch_name: branch.branch_name,
        source: "branch",
      });
      for (const loc of branch.locations || []) {
        const coords = resolveBranchLocationCoords(branch, loc);
        combined.push({
          id: `branch-loc:${loc.id}`,
          name: `${branch.branch_name} — ${loc.location_name}`,
          address: formatBranchLocationAddress(branch, loc),
          latitude: coords.latitude,
          longitude: coords.longitude,
          is_active: true,
          branch_id: branch.id,
          branch_code: branch.branch_code,
          branch_name: branch.branch_name,
          location_id: loc.id,
          source: "branch_location",
        });
      }
    }
  } catch {
    // Non-blocking: preserve legacy locations even if branch directory fails
  }

  // Airship Express FTM operates in Metro Manila (NCR) only.
  return NextResponse.json(
    combined.filter((loc) =>
      isMetroManilaLocation({ lat: loc.latitude, lng: loc.longitude, address: loc.address }).ok
    )
  );
}
