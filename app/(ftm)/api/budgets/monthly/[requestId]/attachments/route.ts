import { NextResponse } from "next/server";
import { hasPermission } from "../../../../../lib/permissions";
import { authenticateFtmRequest, type FtmRequestContext } from "../../../../../lib/server/ftmRequestAuth";

export const dynamic = "force-dynamic";
const BUCKET = "transport-budget-documents";
const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
type Params = { params: Promise<{ requestId: string }> };

async function access(request: Request, requestId: string): Promise<{ response: NextResponse } | { context: FtmRequestContext; request: { id: string; requester_id: string } }> {
  const auth = await authenticateFtmRequest(request);
  if (!("context" in auth)) return { response: auth.response };
  const { context } = auth;
  if (!hasPermission(context.user.role, "costAnalysis", "view")) return { response: NextResponse.json({ error: "Permission denied: costAnalysis.view" }, { status: 403 }) };
  const { data, error } = await context.serviceClient.from("ftm_monthly_budget_requests").select("id,requester_id").eq("id", requestId).maybeSingle();
  if (error) return { response: NextResponse.json({ error: error.message }, { status: 503 }) };
  if (!data) return { response: NextResponse.json({ error: "Monthly budget request not found." }, { status: 404 }) };
  if (!(context.user.role === "admin" || context.user.role === "finance") && data.requester_id !== context.user.id) return { response: NextResponse.json({ error: "You cannot access these monthly request documents." }, { status: 403 }) };
  return { context, request: data };
}

export async function GET(request: Request, { params }: Params) {
  const { requestId } = await params; const result = await access(request, requestId);
  if (!("context" in result)) return result.response;
  const { data, error } = await result.context.serviceClient.from("ftm_monthly_budget_attachments").select("id,request_id,file_name,content_type,file_size,uploaded_by,created_at,storage_path").eq("request_id", requestId).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 503 });
  const attachments = await Promise.all((data || []).map(async (item) => {
    const { data: signed, error: signedError } = await result.context.serviceClient.storage.from(BUCKET).createSignedUrl(item.storage_path, 300);
    return { ...item, signed_url: signedError ? null : signed?.signedUrl || null };
  }));
  return NextResponse.json({ attachments });
}

export async function POST(request: Request, { params }: Params) {
  const { requestId } = await params; const result = await access(request, requestId);
  if (!("context" in result)) return result.response;
  if (!(result.context.user.role === "admin" || result.request.requester_id === result.context.user.id)) return NextResponse.json({ error: "Only the request owner can upload monthly budget documents." }, { status: 403 });
  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: "A multipart upload is required." }, { status: 400 }); }
  const file = form.get("file");
  if (!(file instanceof File) || file.size <= 0 || file.size > 10 * 1024 * 1024 || !ALLOWED.has(file.type)) return NextResponse.json({ error: "Choose a supported PDF, image, Word, or Excel document up to 10 MB." }, { status: 400 });
  const name = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-140) || "supporting-document";
  const path = `monthly/${requestId}/${crypto.randomUUID()}-${name}`;
  const { error: uploadError } = await result.context.serviceClient.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return NextResponse.json({ error: `Unable to upload document: ${uploadError.message}` }, { status: 503 });
  const { data, error } = await result.context.serviceClient.from("ftm_monthly_budget_attachments").insert({ request_id: requestId, storage_path: path, file_name: name, content_type: file.type, file_size: file.size, uploaded_by: result.context.user.id }).select("id,request_id,file_name,content_type,file_size,created_at").single();
  if (error) { await result.context.serviceClient.storage.from(BUCKET).remove([path]); return NextResponse.json({ error: `Attachment record could not be saved: ${error.message}` }, { status: 503 }); }
  return NextResponse.json({ attachment: data }, { status: 201 });
}
