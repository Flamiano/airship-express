import { NextResponse } from "next/server";
import { VEHICLE_CATEGORY_ORDER, type VehicleCategoryKey } from "../../../lib/driverIncentives";
import type { OperationalPerformanceStatus } from "../../../lib/driverOperationalPerformance";
import { hasPermission } from "../../../lib/permissions";
import { buildDriverOperationalPerformanceSnapshot } from "../../../lib/server/ftmDriverOperationalPerformance";
import { todayManilaDateKey } from "../../../lib/server/ftmDriverIncentives";
import { authenticateFtmRequest } from "../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return auth.response;
  const { context } = auth;

  const isDriver = context.user.role === "driver";
  if (
    !isDriver &&
    !hasPermission(context.user.role, "vrds", "view") &&
    !hasPermission(context.user.role, "driverPerformance", "view")
  ) {
    return NextResponse.json(
      { error: "Permission denied: vrds.view or driverPerformance.view" },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const rawDate = url.searchParams.get("date");
  const anchorDate =
    rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayManilaDateKey();
  const rawStart = url.searchParams.get("startDate");
  const rawEnd = url.searchParams.get("endDate");
  const startDate =
    rawStart && /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : undefined;
  const endDate =
    rawEnd && /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : undefined;

  const rawCategory = url.searchParams.get("category") || "all";
  const categoryFilter: VehicleCategoryKey | "all" =
    rawCategory !== "all" && VEHICLE_CATEGORY_ORDER.includes(rawCategory as VehicleCategoryKey)
      ? (rawCategory as VehicleCategoryKey)
      : "all";

  const rawPerfStatus = url.searchParams.get("performanceStatus") || "all";
  const validStatuses: OperationalPerformanceStatus[] = [
    "Top Performer",
    "On Track",
    "Needs Review",
    "At Risk",
  ];
  const performanceStatusFilter: OperationalPerformanceStatus | "all" =
    rawPerfStatus !== "all" && validStatuses.includes(rawPerfStatus as OperationalPerformanceStatus)
      ? (rawPerfStatus as OperationalPerformanceStatus)
      : "all";

  try {
    const snapshot = await buildDriverOperationalPerformanceSnapshot(context.serviceClient, {
      anchorDate,
      startDate,
      endDate,
      scopedDriverId: isDriver ? context.user.id : null,
      categoryFilter,
      performanceStatusFilter,
    });
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      {
        error: "Unable to load driver operational performance data.",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
