import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/app/(hr-dashboard)/supabase/server";
import { supabaseAdmin } from "@/app/(hr-dashboard)/supabase/admin-client";
import { resolveHrAccountForSession } from "@/app/(hr-dashboard)/lib/hr-account";

export const dynamic = "force-dynamic";
const HR_ROLES = new Set(["super_admin", "hr_recruitment_admin"]);
const ALLOWED_STATUSES = new Set(["Prepared", "Sent", "Accepted", "Declined"]);

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  Prepared: ["Sent"],
  Sent: ["Accepted", "Declined"],
  Accepted: [],
  Declined: [],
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

async function resolveOffer(id: string) {
  const { data, error } = await supabaseAdmin
    .from("hr1_job_offers")
    .select(`
      id,
      applicant_id,
      job_position_id,
      offer_status,
      offer_date,
      offer_details,
      created_at,
      updated_at
    `)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data as {
    id: string;
    applicant_id: string;
    job_position_id: string | null;
    offer_status: string;
    offer_date: string | null;
    offer_details: string | null;
    created_at: string;
    updated_at: string;
  };
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRecruitmentHr();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const offer = await resolveOffer(id);
  if (!offer) {
    return NextResponse.json({ error: "Job offer not found." }, { status: 404 });
  }

  return NextResponse.json({ offer }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRecruitmentHr();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const offer = await resolveOffer(id);
  if (!offer) {
    return NextResponse.json({ error: "Job offer not found." }, { status: 404 });
  }

  let body: { offer_status?: unknown; offer_date?: unknown; offer_details?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }); }

  const updates: Record<string, unknown> = {};

  if (body.offer_status !== undefined) {
    const nextStatus = typeof body.offer_status === "string" ? body.offer_status.trim() : "";
    if (!ALLOWED_STATUSES.has(nextStatus)) {
      return NextResponse.json({ error: `Invalid offer status: ${nextStatus}.` }, { status: 400 });
    }

    const allowed = ALLOWED_TRANSITIONS[offer.offer_status] ?? [];
    if (!allowed.includes(nextStatus)) {
      return NextResponse.json(
        { error: `Invalid status transition from "${offer.offer_status}" to "${nextStatus}".` },
        { status: 409 }
      );
    }

    updates.offer_status = nextStatus;
  }

  if (body.offer_date !== undefined) {
    const offerDate = typeof body.offer_date === "string" ? body.offer_date.trim() || null : null;
    updates.offer_date = offerDate;
  }

  if (body.offer_details !== undefined) {
    const offerDetails = typeof body.offer_details === "string" ? body.offer_details.trim() || null : null;
    updates.offer_details = offerDetails;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No fields to update." }, { status: 400 });
  }

  updates.updated_at = new Date().toISOString();

  const { error: updateError } = await supabaseAdmin
    .from("hr1_job_offers")
    .update(updates)
    .eq("id", id);

  if (updateError) {
    return NextResponse.json({ error: "Unable to update job offer." }, { status: 500 });
  }

  const updated = await resolveOffer(id);
  return NextResponse.json({ offer: updated }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRecruitmentHr();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;

  const offer = await resolveOffer(id);
  if (!offer) {
    return NextResponse.json({ error: "Job offer not found." }, { status: 404 });
  }

  if (offer.offer_status !== "Prepared") {
    return NextResponse.json(
      { error: `Cannot delete a ${offer.offer_status} offer. Only Prepared offers can be deleted.` },
      { status: 409 }
    );
  }

  const { error: deleteError } = await supabaseAdmin
    .from("hr1_job_offers")
    .delete()
    .eq("id", id);

  if (deleteError) {
    return NextResponse.json({ error: "Unable to delete job offer." }, { status: 500 });
  }

  return NextResponse.json({ message: "Job offer deleted." }, { headers: { "Cache-Control": "no-store" } });
}
