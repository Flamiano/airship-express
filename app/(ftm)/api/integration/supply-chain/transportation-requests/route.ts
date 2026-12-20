import { NextResponse } from "next/server";
import { createFtmServiceClient } from "../../../../lib/server/ftmSupabase";
import {
  createIncomingTransportationRequest,
  listIncomingTransportationRequests,
  verifyScIntegrationSecret,
  type CreateIncomingTransportPayload,
  type IncomingTransportAttachmentUpload,
  type IncomingTransportError,
} from "../../../../lib/server/ftmIncomingTransport";
import type { TransportAttachmentCategory } from "../../../../lib/incomingTransportTypes";

export const dynamic = "force-dynamic";

const CATEGORIES = new Set<TransportAttachmentCategory>([
  "delivery_documents",
  "packing_list",
  "supporting_documents",
  "additional_photos",
]);

function handleError(error: unknown, fallback: string) {
  const err = error as Partial<IncomingTransportError>;
  const status = typeof err?.statusCode === "number" ? err.statusCode : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallback, ...(err?.details || {}) },
    { status }
  );
}

export async function GET(request: Request) {
  const auth = verifyScIntegrationSecret(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "FTM service role is not configured." }, { status: 503 });
  }

  const url = new URL(request.url);
  const requestReference = (url.searchParams.get("request_reference") || "").trim();
  const requesterEmail = (url.searchParams.get("requester_email") || "").trim().toLowerCase();
  const department = (url.searchParams.get("department") || "").trim().toLowerCase();

  try {
    const rows = await listIncomingTransportationRequests(serviceClient, {
      search: requestReference || undefined,
    });
    const filtered = rows.filter((row) => {
      if (requestReference && row.request_reference !== requestReference) return false;
      if (requesterEmail && (row.requester_email || "").toLowerCase() !== requesterEmail) return false;
      if (department && row.requesting_department.toLowerCase() !== department) return false;
      return true;
    });
    return NextResponse.json({
      success: true,
      requests: filtered,
      synced_at: new Date().toISOString(),
    });
  } catch (error) {
    return handleError(error, "Unable to list Supply Chain transportation requests.");
  }
}

export async function POST(request: Request) {
  const auth = verifyScIntegrationSecret(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const serviceClient = createFtmServiceClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "FTM service role is not configured." }, { status: 503 });
  }

  let body: CreateIncomingTransportPayload & {
    attachments?: Array<{
      category?: string;
      file_name?: string;
      content_type?: string;
      base64?: string;
    }>;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "A valid JSON payload is required." }, { status: 400 });
  }

  const uploads: IncomingTransportAttachmentUpload[] = [];
  if (Array.isArray(body.attachments)) {
    for (const att of body.attachments) {
      const cat = String(att?.category || "") as TransportAttachmentCategory;
      if (!CATEGORIES.has(cat) || !att?.file_name || !att?.content_type || !att?.base64) {
        return NextResponse.json(
          { error: "Each base64 attachment requires category, file_name, content_type, and base64 content." },
          { status: 400 }
        );
      }
      uploads.push({
        category: cat,
        file_name: String(att.file_name),
        content_type: String(att.content_type),
        buffer: Buffer.from(String(att.base64), "base64"),
      });
    }
  }

  try {
    const created = await createIncomingTransportationRequest(serviceClient, body, uploads);
    return NextResponse.json({ success: true, request: created }, { status: 201 });
  } catch (error) {
    return handleError(error, "Unable to accept Supply Chain transportation request.");
  }
}
