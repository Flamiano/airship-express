import { NextResponse } from "next/server";
import { hasPermission } from "../../../../lib/permissions";
import { authenticateFtmRequest, type FtmRequestContext } from "../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
const BUCKET = "transport-budget-documents";
const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);

async function requestAccess(request: Request, requestId: string): Promise<{ response: NextResponse } | { context: FtmRequestContext; request: { id: string; requester_id: string } }> {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return { response: auth.response };
  const { context } = auth;
  if (!hasPermission(context.user.role, "costAnalysis", "view")) return { response: NextResponse.json({ error: "Permission denied: costAnalysis.view" }, { status: 403 }) };
  const { data, error } = await context.serviceClient.from("transport_budget_requests").select("id,requester_id").eq("id", requestId).maybeSingle();
  if (error) return { response: NextResponse.json({ error: error.message }, { status: 503 }) };
  if (!data) return { response: NextResponse.json({ error: "Budget request not found." }, { status: 404 }) };
  if (!["admin", "finance"].includes(context.user.role) && data.requester_id !== context.user.id) return { response: NextResponse.json({ error: "You cannot access this request's documents." }, { status: 403 }) };
  return { context, request: data };
}

export async function GET(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;
  const access = await requestAccess(request, requestId);
  if (!("context" in access)) return access.response;
  const { data, error } = await access.context.serviceClient.from("transport_budget_request_attachments").select("*").eq("request_id", requestId).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 503 });
  const attachments = await Promise.all((data || []).map(async (item) => {
    const { data: signed, error: signError } = await access.context.serviceClient.storage.from(BUCKET).createSignedUrl(item.storage_path, 60 * 5);
    return { ...item, signed_url: signError ? null : signed?.signedUrl || null };
  }));
  return NextResponse.json({ attachments });
}

export async function POST(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;
  const access = await requestAccess(request, requestId);
  if (!("context" in access)) return access.response;
  const { context } = access;
  if (!["admin", "fleet_manager"].includes(context.user.role) || access.request.requester_id !== context.user.id) return NextResponse.json({ error: "Only the request owner can upload supporting documents." }, { status: 403 });
  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: "A multipart document upload is required." }, { status: 400 }); }
  const file = form.get("file");
  if (!(file instanceof File) || file.size <= 0 || file.size > 10 * 1024 * 1024 || !ALLOWED.has(file.type)) return NextResponse.json({ error: "Choose a supported PDF, image, Word, or Excel document up to 10 MB." }, { status: 400 });
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "supporting-document";
  const path = `${requestId}/${crypto.randomUUID()}-${safeName}`;
  const { error: uploadError } = await context.serviceClient.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return NextResponse.json({ error: `Unable to store document: ${uploadError.message}` }, { status: 503 });
  const { data, error } = await context.serviceClient.from("transport_budget_request_attachments").insert({ request_id: requestId, storage_path: path, file_name: safeName, content_type: file.type, file_size: file.size, uploaded_by: context.user.id }).select("id,request_id,file_name,content_type,file_size,created_at").single();
  if (error) {
    await context.serviceClient.storage.from(BUCKET).remove([path]);
    return NextResponse.json({ error: `Document metadata could not be saved: ${error.message}` }, { status: 503 });
  }
  return NextResponse.json({ attachment: data }, { status: 201 });
}
