import { NextResponse } from "next/server";
import { authenticateDepartmentPortalRequest } from "../../../lib/server/ftmDepartmentPortalAuth";
import {
  createDepartmentPortalDeliveryRequest,
  fetchRegisteredLocations,
  listDepartmentPortalRequests,
  type CreateDepartmentPortalRequestPayload,
  type IncomingTransportAttachmentUpload,
  type IncomingTransportError,
} from "../../../lib/server/ftmIncomingTransport";
import { fetchSupplyChainWarehouseLocations } from "../../../lib/server/supplyChainApiClient";
import type { TransportAttachmentCategory } from "../../../lib/incomingTransportTypes";

export const dynamic = "force-dynamic";

const ATTACHMENT_FIELD_MAP: Record<string, TransportAttachmentCategory> = {
  delivery_documents: "delivery_documents",
  packing_list: "packing_list",
  supporting_documents: "supporting_documents",
  additional_photos: "additional_photos",
};

function handleError(error: unknown, fallback: string) {
  const err = error as Partial<IncomingTransportError>;
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallback, ...(err?.details || {}) },
    { status }
  );
}

export async function GET(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;
  const { serviceClient, user } = auth.context;

  const url = new URL(request.url);
  const status = url.searchParams.get("status") || undefined;
  const priority = url.searchParams.get("priority") || undefined;
  const requestType = url.searchParams.get("request_type") || undefined;
  const search = url.searchParams.get("search") || undefined;
  const includeLocations = url.searchParams.get("includeLocations") !== "false";

  try {
    const { requests, summary } = await listDepartmentPortalRequests(serviceClient, user, {
      status,
      priority,
      request_type: requestType,
      search,
    });

    let registeredLocations: Awaited<ReturnType<typeof fetchRegisteredLocations>> = [];
    if (includeLocations) {
      const zoneRes = await fetchSupplyChainWarehouseLocations().catch(() => ({
        warehouses: [],
        warnings: [],
      }));
      registeredLocations = await fetchRegisteredLocations(serviceClient, zoneRes.warehouses).catch(
        () => []
      );
    }

    const { data: activeDepartments } = await serviceClient
      .from("ftm_departments")
      .select("id, name")
      .eq("is_active", true)
      .order("name", { ascending: true });

    return NextResponse.json({
      user,
      requests,
      summary,
      registeredLocations,
      departments: activeDepartments || [],
      synced_at: new Date().toISOString(),
    });
  } catch (error) {
    return handleError(error, "Unable to load department delivery requests.");
  }
}

export async function POST(request: Request) {
  const auth = await authenticateDepartmentPortalRequest(request);
  if (!("context" in auth)) return auth.response;
  const { serviceClient, user } = auth.context;

  let payload: CreateDepartmentPortalRequestPayload;
  const uploads: IncomingTransportAttachmentUpload[] = [];
  const contentType = (request.headers.get("content-type") || "").toLowerCase();

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const rawPayload = formData.get("payload");
      if (typeof rawPayload !== "string") {
        return NextResponse.json(
          { error: "Missing JSON payload field in multipart form submission." },
          { status: 400 }
        );
      }
      payload = JSON.parse(rawPayload) as CreateDepartmentPortalRequestPayload;

      let totalBytes = 0;
      for (const [fieldName, category] of Object.entries(ATTACHMENT_FIELD_MAP)) {
        const files = formData.getAll(fieldName);
        for (const item of files) {
          if (item instanceof File && item.size > 0) {
            totalBytes += item.size;
            if (item.size > 10 * 1024 * 1024 || totalBytes > 25 * 1024 * 1024 || uploads.length >= 10) return NextResponse.json({ error: "Upload at most 10 files, up to 10 MB each and 25 MB in total." }, { status: 413 });
            const arrayBuffer = await item.arrayBuffer();
            uploads.push({
              category,
              file_name: item.name || `${category}.bin`,
              content_type: item.type || "application/octet-stream",
              buffer: Buffer.from(arrayBuffer),
            });
          }
        }
      }
    } else {
      payload = (await request.json()) as CreateDepartmentPortalRequestPayload;
    }
  } catch {
    return NextResponse.json({ error: "A valid delivery request payload is required." }, { status: 400 });
  }

  try {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "A delivery request object is required." }, { status: 400 });
    const created = await createDepartmentPortalDeliveryRequest(
      serviceClient,
      user,
      payload,
      uploads
    );
    return NextResponse.json(
      {
        success: true,
        request: created,
        message: `Delivery request ${created.request_reference} submitted to FTM.`,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleError(error, "Unable to submit delivery request.");
  }
}
