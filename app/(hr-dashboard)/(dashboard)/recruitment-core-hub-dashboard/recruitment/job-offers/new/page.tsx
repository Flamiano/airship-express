"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";

type Applicant = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  status: string;
};

type JobPosition = {
  id: string;
  title: string;
  department: string | null;
};

export default function NewJobOfferPage() {
  const router = useRouter();
  const supabase = createClient();

  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [jobPositions, setJobPositions] = useState<JobPosition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [applicantId, setApplicantId] = useState("");
  const [jobPositionId, setJobPositionId] = useState("");
  const [offerDate, setOfferDate] = useState("");
  const [offerDetails, setOfferDetails] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const [applicantsRes, positionsRes] = await Promise.all([
        supabase
          .from("hr1_applicants")
          .select("id, first_name, last_name, email, status")
          .order("first_name", { ascending: true }),
        supabase
          .from("hr1_job_positions")
          .select("id, title, department")
          .order("title", { ascending: true }),
      ]);

      if (applicantsRes.error) throw applicantsRes.error;
      if (positionsRes.error) throw positionsRes.error;

      setApplicants((applicantsRes.data ?? []) as Applicant[]);
      setJobPositions((positionsRes.data ?? []) as JobPosition[]);
    } catch (err: unknown) {
      console.error("NEW OFFER LOAD ERROR:", err);
      setError(
        `Unable to load applicants and positions: ${err instanceof Error ? err.message : "Unexpected error"}`,
      );
    } finally {
      setLoading(false);
    }
  }

  function applicantLabel(applicant: Applicant) {
    return `${applicant.first_name} ${applicant.last_name} (${applicant.email}) · ${applicant.status}`;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);

    try {
      const response = await fetch("/api/hr1/job-offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicant_id: applicantId.trim(),
          job_position_id: jobPositionId.trim() || null,
          offer_date: offerDate.trim() || null,
          offer_details: offerDetails.trim() || null,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to create job offer.");
      }

      router.push("/recruitment-core-hub-dashboard/recruitment/job-offers");
    } catch (err: unknown) {
      console.error("NEW OFFER CREATE ERROR:", err);
      setError(
        err instanceof Error ? err.message : "Unable to create job offer.",
      );
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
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
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#121212]">Create Job Offer</h2>
          <p className="mt-1 text-xs text-gray-500">
            Select an applicant and optional position to prepare a job offer.
          </p>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-red-100 bg-red-50 p-4 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-6">
            <div>
              <label htmlFor="applicant" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                Applicant <span className="text-[#e5167e]">*</span>
              </label>
              <select
                id="applicant"
                value={applicantId}
                onChange={(e) => setApplicantId(e.target.value)}
                required
                className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-medium text-gray-800 outline-none focus:border-[#e5167e]"
              >
                <option value="">Select an applicant</option>
                {applicants.map((applicant) => (
                  <option key={applicant.id} value={applicant.id}>
                    {applicantLabel(applicant)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="job_position" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                Job Position <span className="text-gray-400">(optional)</span>
              </label>
              <select
                id="job_position"
                value={jobPositionId}
                onChange={(e) => setJobPositionId(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-medium text-gray-800 outline-none focus:border-[#e5167e]"
              >
                <option value="">No position assigned</option>
                {jobPositions.map((position) => (
                  <option key={position.id} value={position.id}>
                    {position.title}{position.department ? ` · ${position.department}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="offer_date" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-700">
                Offer Date <span className="text-gray-400">(optional)</span>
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
                Offer Details <span className="text-gray-400">(optional)</span>
              </label>
              <textarea
                id="offer_details"
                rows={3}
                value={offerDetails}
                onChange={(e) => setOfferDetails(e.target.value)}
                className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-xs font-medium text-gray-800 outline-none focus:border-[#e5167e]"
                placeholder="Compensation, start date, benefits, terms..."
              />
            </div>

            <div className="pt-4 flex items-center gap-3">
              <button
                type="submit"
                disabled={saving || !applicantId}
                className="inline-flex items-center justify-center rounded-xl bg-[#e5167e] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#b3115f] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Creating..." : "Create Offer"}
              </button>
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
