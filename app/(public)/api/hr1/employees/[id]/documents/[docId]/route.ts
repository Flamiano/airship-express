import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/app/(hr-dashboard)/supabase/server";
import { resolveHrAccountForSession } from "@/app/(hr-dashboard)/lib/hr-account";
import { supabaseAdmin } from "@/app/(hr-dashboard)/supabase/admin-client";

export const dynamic = "force-dynamic";
const HR_ROLES = new Set(["super_admin", "hr_recruitment_admin"]);

function getEmployeeDocumentPath(value: string, employeeId: string): string | null {
  let path = value.trim();
  if (!path) return null;

  if (/^https?:\/\//i.test(path)) {
    try {
      const pathname = new URL(path).pathname;
      const markers = ["/storage/v1/object/public/resumes/", "/storage/v1/object/sign/resumes/"];
      const marker = markers.find((candidate) => pathname.includes(candidate));
      if (!marker) return null;
      path = pathname.slice(pathname.indexOf(marker) + marker.length);
      path = decodeURIComponent(path);
    } catch {
      return null;
    }
  }

  path = path.replace(/^\/+/, "");
  const prefix = `employees/${employeeId}/`;
  if (!path.startsWith(prefix) || path.includes("..") || path.includes("\\")) return null;
  return path;
}

export async function GET(request: Request, context: { params: Promise<{ id: string; docId: string }> }) {
  const sessionClient = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await sessionClient.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const account = await resolveHrAccountForSession(user.id);
  if (!account || account.accountType !== "hr_admin" || !HR_ROLES.has(account.role)) {
    return NextResponse.json({ error: "HR Recruitment Admin access required." }, { status: 403 });
  }

  const { id: employeeId, docId } = await context.params;

  const { data: document, error } = await supabaseAdmin
    .from("hr1_applicant_documents")
    .select("storage_path")
    .eq("id", docId)
    .eq("employee_id", employeeId)
    .maybeSingle();

  if (error || !document) {
    return NextResponse.json({ error: "Employee document not found." }, { status: 404 });
  }

  const savedPath = document.storage_path ?? "";
  const path = getEmployeeDocumentPath(savedPath, employeeId);
  if (!path) {
    return NextResponse.json({ error: "This employee has no supported stored document." }, { status: 404 });
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const filename = path.split("/").at(-1) || "document";
  const { data, error: signingError } = await supabaseAdmin.storage
    .from("resumes")
    .createSignedUrl(path, 60, { download: download ? filename : false });

  if (signingError || !data?.signedUrl) {
    console.error("HR1 employee document signed URL creation failed:", signingError?.message);
    return NextResponse.json({ error: "The stored document is unavailable." }, { status: 404 });
  }

  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}
