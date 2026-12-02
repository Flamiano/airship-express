"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";

type JobOffer = {
  id: string;
  applicant_id: string;
  job_position_id: string | null;
  offer_status: string;
  offer_date: string | null;
  offer_details: string | null;
  created_at: string;
  updated_at: string;
  applicant_name: string | null;
  applicant_email: string | null;
  applicant_status: string | null;
  job_position_title: string | null;
  job_position_department: string | null;
};

function allowedTransitions(current: string): string[] {
  switch (current) {
    case "Prepared":
      return ["Sent"];
    case "Sent":
      return ["Accepted", "Declined"];
    default:
      return [];
  }
}

export default function EditJobOfferPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const supabase = createClient();

  const [offer, setOffer] = useState<JobOffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [offerDate, setOfferDate] = useState("");
  const [offerDetails, setOfferDetails] = useState("");
  const [offerStatus, setOfferStatus] = useState("");

  async function loadOffer() {
    setLoading(true);
    setError("");
    const { id } = await params;
    try {
      const { data, error: fetchError } = await supabase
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
        .eq("id", id)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!data) {
        setError("Job offer not found.");
        setLoading(false);
        return;
      }

      const r = data as {
        id: string;
        applicant_id: string;
        job_position_id: string | null;
        offer_status: string;
        offer_date: string | null;
        offer_details: string | null;
        created_at: string;
        updated_at: string;
        applicants:
          | {
              id: string;
              first_name: string;
              last_name: string;
              email: string;
              status: string;
            }
          | null;
        job_positions: { id: string; title: string; department: string } | null;
      };

      const mapped: JobOffer = {
        id: r.id,
        applicant_id: r.applicant_id,
        job_position_id: r.job_position_id,
        offer_status: r.offer_status,
        offer_date: r.offer_date,
        offer_details: r.offer_details,
        created_at: r.created_at,
        updated_at: r.updated_at,
        applicant_name: r.applicants
          ? `${r.applicants.first_name} ${r.applicants.last_name}`
          : null,
        applicant_email: r.applicants?.email ?? null,
        applicant_status: r.applicants?.status ?? null,
        job_position_title: r.job_positions?.title ?? null,
        job_position_department: r.job_positions?.department ?? null,
      };

      setOffer(mapped);
      setOfferDate(r.offer_date ?? "");
      setOfferDetails(r.offer_details ?? "");
      setOfferStatus(r.offer_status);
    } catch (err: unknown) {
      console.error("EDIT OFFER LOAD ERROR:", err);
      setError(`Unable to load job offer: ${err instanceof Error ? err.message : "Unexpected error"}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);

    const current = offer;
    if (!current) return;

    const updates: Record<string, unknown> = {};

    if (offerStatus !== current.offer_status) {
      const permitted = allowedTransitions(current.offer_status);
      if (!permitted.includes(offerStatus)) {
        setError(`Cannot transition from "${current.offer_status}" to "${offerStatus}".`);
        setSaving(false);
        return;
      }
      updates.offer_status = offerStatus;
    }

    if (offerDate !== (current.offer_date ?? "")) {
      updates.offer_date = offerDate.trim() || null;
    }

    if (offerDetails !== (current.offer_details ?? "")) {
      updates.offer_details = offerDetails.trim() || null;
    }

    if (Object.keys(updates).length === 0) {
      setSaving(false);
      return;
    }

    try {
      const response = await fetch(`/api/hr1/job-offers/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update job offer.");
      }

      setOffer((prev) => (prev ? { ...prev, ...updates } : prev));
      setError("");
    } catch (err: unknown) {
      console.error("EDIT OFFER SAVE ERROR:", err);
      setError(err instanceof Error ? err.message : "Unable to update job offer.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!offer) return;
    if (offer.offer_status !== "Prepared") {
      setError("Only Prepared offers can be deleted.");
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to delete the job offer for "${offer.applicant_name || "this applicant"}` +
      `". This cannot be undone.`,
    );
    if (!confirmed) return;

    setDeleting(true);
    setError("");

    try {
      const { error: deleteError } = await supabase
        .from("hr1_job_offers")
        .delete()
        .eq("id", offer.id);

      if (deleteError) throw deleteError;

      router.push("/recruitment-core-hub-dashboard/recruitment/job-offers");
    } catch (err: unknown) {
      console.error("EDIT OFFER DELETE ERROR:", err);
      setError(err instanceof Error ? err.message : "Unable to delete job offer.");
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadOffer();
  }, []);

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f8f9fa] pb-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 pt-6 sm:pt-10">
          <div className="flex min-h-[320px] items-center justify-center p-8">
            <div className="flex flex-col items-center gap-3">
              <div className="relative flex h-12 w-12 items-center justify-center">
                <div className="absolute h-12 w-12 animate-ping rounded-full bg-[#e5167e]/10 opacity-75" />
                <svg className="h-7 w-7 animate-spin text-[#e5167e]" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
              </div>
              <p className="text-xs font-semibold text-gray-500">Loading...</p>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (!offer) {
    return (
      <main className="min-h-screen bg-[#f8f9fa] pb-16">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 pt-6 sm:pt-10">
          <div className="rounded-xl border border-red-100 bg-red-50 p-6 text-xs font-semibold text-red-700">
            {error || "Job offer not found."}
          </div>
          <p className="mt-4">
            <Link
              href="/recruitment-core-hub-dashboard/recruitment/job-offers"
              className="text-xs font-semibold text-[#e5167e] hover:underline"
            >
              Back to Job Offers
            </Link>
          </p>
        </div>
      </main>
    );
  }

  const isTerminal = offer.offer_status === "Accepted" || offer.offer_status === "Declined";
  const canDelete = offer.offer_status === "Prepared";

  return (
    <main className="min-h-screen bg-[#f8f9fa] pb-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 pt-6 sm:pt-10">
        <Link
          href="/recruitment-core-hub-dashboard/recruitment/job-offers"
          className="mb-6 inline-flex items-center gap-2 text-xs font-semibold text-[#e5167e] hover:underline"
        >
          <svg
            className="h-4 w-4 transition-transform hover:-translate-x-1"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth="2.5"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
          </svg>
          Back to Job Offers
        </Link>

        <div className="mb-6 sm:mb-8 mt-4 sm:mt-6">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#121212]">Edit Job Offer</h2>
          <p className="mt-1 text-xs text-gray-500">
            Update offer details and status. Applicant status is not affected by offer changes.
          </p>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-red-100 bg-red-50 p-4 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                  Applicant
                </label>
                <p className="text-xs font-medium text-gray-800">{offer.applicant_name || "Unknown Applicant"}</p>
                <p className="mt-1 text-xs text-gray-500">{offer.applicant_email || "No email"}</p>
                <p className="mt-1 text-xs text-gray-500">
                  Applicant status: <span className="font-semibold">{offer.applicant_status || "Unknown"}</span>
                </p>
              </div>
              <div>
                <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                  Position
                </label>
                <p className="text-xs font-medium text-gray-800">{offer.job_position_title || "Not assigned"}</p>
                {offer.job_position_department && (
                  <p className="mt-1 text-xs text-gray-500">{offer.job_position_department}</p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="offer_status" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                Offer Status <span className="text-[#e5167e]">*</span>
              </label>
              <select
                id="offer_status"
                value={offerStatus}
                onChange={(e) => setOfferStatus(e.target.value)}
                disabled={isTerminal}
                className={`w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-medium outline-none focus:border-[#e5167e] ${isTerminal ? "text-gray-500 bg-gray-50 cursor-not-allowed" : "text-gray-800"}`}
              >
                {["Prepared", "Sent", "Accepted", "Declined"].map((status) => {
                  const permitted = allowedTransitions(offer.offer_status).includes(status);
                  const current = status === offer.offer_status;
                  if (isTerminal && current) {
                    return (
                      <option key={status} value={status}>
                        {status} (current, terminal)
                      </option>
                    );
                  }
                  if (!permitted && !current) {
                    return (
                      <option key={status} value={status} disabled>
                        {status} (not permitted)
                      </option>
                    );
                  }
                  return <option key={status} value={status}>{status}</option>;
                })}
              </select>
              {isTerminal && (
                <p className="mt-1 text-xs text-gray-500">
                  {offer.offer_status === "Accepted" || offer.offer_status === "Declined"
                    ? "This is a terminal status and cannot be changed."
                    : ""}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="offer_date" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                Offer Date
              </label>
              <input
                id="offer_date"
                type="date"
                value={offerDate}
                onChange={(e) => setOfferDate(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-medium text-gray-800 outline-none focus:border-[#e5167e]"
              />
            </div>

            <div>
              <label htmlFor="offer_details" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                Offer Details
              </label>
              <textarea
                id="offer_details"
                rows={4}
                value={offerDetails}
                onChange={(e) => setOfferDetails(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-medium text-gray-800 outline-none focus:border-[#e5167e]"
                placeholder="Compensation, start date, benefits, terms..."
              />
            </div>

            <div className="pt-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="submit"
                disabled={saving || isTerminal}
                className="inline-flex items-center justify-center rounded-xl bg-[#e5167e] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#b3115f] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>

              {canDelete ? (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="ml-2 inline-flex items-center justify-center rounded-xl border border-red-200 bg-white px-5 py-2.5 text-xs font-bold text-red-600 shadow-sm transition hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {deleting ? "Deleting..." : "Delete Offer"}
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => router.push("/recruitment-core-hub-dashboard/recruitment/job-offers")}
                className="ml-2 inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-5 py-2.5 text-xs font-bold text-gray-600 shadow-sm transition hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>
    </main>
  );
}
