import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/app/(hr-dashboard)/supabase/server";
import { supabaseAdmin } from "@/app/(hr-dashboard)/supabase/admin-client";
import { resolveHrAccountForSession } from "@/app/(hr-dashboard)/lib/hr-account";

export const dynamic = "force-dynamic";
const HR_ROLES = new Set(["super_admin", "hr_recruitment_admin"]);

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  applied: ["For Screening", "Rejected"],
  "for screening": ["Interview Scheduled", "Rejected"],
  "interview scheduled": ["Interviewed", "Rejected"],
  interviewed: ["Hired", "Rejected"],
  hired: [],
  onboarding: [],
  rejected: [],
};

async function requireRecruitmentHr() {
  const sessionClient = await createServerSupabaseClient();
  const { data: { user }, error } = await sessionClient.auth.getUser();
  if (error || !user) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const account = await resolveHrAccountForSession(user.id);
  if (!account || account.accountType !== "hr_admin" || !HR_ROLES.has(account.role)) {
    return { response: NextResponse.json({ error: "HR Recruitment Admin or Super Admin access required" }, { status: 403 }) };
  }
  return { user, account, sessionClient };
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRecruitmentHr();
  if ("response" in auth) return auth.response;

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Applicant ID is required" }, { status: 400 });

  let body: { status?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
  if (!nextStatus) return NextResponse.json({ error: "Status is required" }, { status: 400 });

  const { data: current, error: readError } = await supabaseAdmin
    .from("hr1_applicants")
    .select("id, status")
    .eq("id", id)
    .maybeSingle();
  if (readError || !current) return NextResponse.json({ error: "Applicant not found" }, { status: 404 });

  const currentKey = String(current.status ?? "").trim().toLowerCase();
  const allowed = ALLOWED_TRANSITIONS[currentKey] ?? [];
  if (!allowed.some((s) => s.toLowerCase() === nextStatus.toLowerCase())) {
    return NextResponse.json({ error: `Invalid status transition from "${current.status}" to "${nextStatus}".` }, { status: 409 });
  }

  const canonical = allowed.find((s) => s.toLowerCase() === nextStatus.toLowerCase()) ?? nextStatus;

  const { data, error: updateError } = await supabaseAdmin
    .from("hr1_applicants")
    .update({ status: canonical, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id, status")
    .single();
  if (updateError) {
    console.error("HR1 applicant status update failed:", updateError.message);
    return NextResponse.json({ error: "Unable to update applicant status" }, { status: 500 });
  }
  return NextResponse.json({ applicant: data });
}
