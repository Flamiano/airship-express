import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/app/(hr-dashboard)/supabase/server";
import { supabaseAdmin } from "@/app/(hr-dashboard)/supabase/admin-client";
import { resolveHrAccountForSession } from "@/app/(hr-dashboard)/lib/hr-account";

export const dynamic = "force-dynamic";
const HR_ROLES = new Set(["super_admin", "hr_recruitment_admin"]);
const ALLOWED_STATUSES = new Set(["Prepared", "Sent", "Accepted", "Declined"]);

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

export async function GET(request: Request) {
  const auth = await requireRecruitmentHr();
  if ("response" in auth) return auth.response;

  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get("status");
  const applicantId = searchParams.get("applicant_id");

  let query = supabaseAdmin
    .from("hr1_job_offers")
    .select(`
      id,
      applicant_id,
      job_position_id,
      offer_status,
      offer_date,
      offer_details,
      created_at,
      updated_at,
      applicants:hr1_applicants (
        id,
        first_name,
        last_name,
        email,
        status
      ),
      job_positions:hr1_job_positions (
        id,
        title,
        department
      )
    `)
    .order("created_at", { ascending: false });

  if (statusFilter && ALLOWED_STATUSES.has(statusFilter)) {
    query = query.eq("offer_status", statusFilter);
  }
  if (applicantId) {
    query = query.eq("applicant_id", applicantId);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "Unable to load job offers." }, { status: 500 });
  }

  const offers = (data ?? []).map((row: unknown) => {
    const r = row as {
      id: string;
      applicant_id: string;
      job_position_id: string | null;
      offer_status: string;
      offer_date: string | null;
      offer_details: string | null;
      created_at: string;
      updated_at: string;
      applicants: { id: string; first_name: string; last_name: string; email: string; status: string } | null;
      job_positions: { id: string; title: string; department: string } | null;
    };
    return {
      id: r.id,
      applicant_id: r.applicant_id,
      applicant_name: r.applicants ? `${r.applicants.first_name} ${r.applicants.last_name}` : null,
      applicant_email: r.applicants?.email ?? null,
      applicant_status: r.applicants?.status ?? null,
      job_position_id: r.job_position_id,
      job_position_title: r.job_positions?.title ?? null,
      job_position_department: r.job_positions?.department ?? null,
      offer_status: r.offer_status,
      offer_date: r.offer_date,
      offer_details: r.offer_details,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  return NextResponse.json({ offers }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await requireRecruitmentHr();
  if ("response" in auth) return auth.response;

  let body: { applicant_id?: unknown; job_position_id?: unknown; offer_details?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }

  const applicantId = typeof body.applicant_id === "string" ? body.applicant_id.trim() : "";
  if (!applicantId) {
    return NextResponse.json({ error: "Applicant ID is required." }, { status: 400 });
  }

  const jobPositionId = typeof body.job_position_id === "string" ? body.job_position_id.trim() || null : null;
  const offerDetails = typeof body.offer_details === "string" ? body.offer_details.trim() || null : null;

  const { data: applicant, error: applicantError } = await supabaseAdmin
    .from("hr1_applicants")
    .select("id, status")
    .eq("id", applicantId)
    .maybeSingle();
  if (applicantError || !applicant) {
    return NextResponse.json({ error: "Applicant not found." }, { status: 404 });
  }

  if (jobPositionId) {
    const { data: position, error: positionError } = await supabaseAdmin
      .from("hr1_job_positions")
      .select("id")
      .eq("id", jobPositionId)
      .maybeSingle();
    if (positionError || !position) {
      return NextResponse.json({ error: "Job position not found." }, { status: 404 });
    }
  }

  const { data: offer, error: offerError } = await supabaseAdmin
    .from("hr1_job_offers")
    .insert({
      applicant_id: applicantId,
      job_position_id: jobPositionId,
      offer_status: "Prepared",
      offer_date: new Date().toISOString(),
      offer_details: offerDetails,
    })
    .select()
    .single();

  if (offerError) {
    return NextResponse.json({ error: "Unable to create job offer." }, { status: 500 });
  }

  return NextResponse.json({ offer }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
