"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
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

function getStatusClass(status: string) {
  switch (status) {
    case "Prepared":
      return "bg-slate-50 text-slate-700 ring-1 ring-inset ring-slate-200";
    case "Sent":
      return "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200";
    case "Accepted":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200";
    case "Declined":
      return "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200";
    default:
      return "bg-gray-100 text-gray-700 ring-1 ring-inset ring-gray-200";
  }
}

function formatDate(date: string | null) {
  if (!date) return "Not set";
  return new Date(date).toLocaleDateString("en-PH", {
    dateStyle: "medium",
  });
}

export default function JobOffersPage() {
  const supabase = createClient();

  const [offers, setOffers] = useState<JobOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  async function loadOffers() {
    setLoading(true);
    setError("");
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
        .order("created_at", { ascending: false });

      if (fetchError) throw fetchError;

      const mapped = ((data as unknown[]) ?? []).map((row: unknown) => {
        const r = row as {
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
        return {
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
      });

      setOffers(mapped);
    } catch (err: unknown) {
      console.error("JOB OFFERS LOAD ERROR:", err);
      setError(
        `Unable to load job offers: ${err instanceof Error ? err.message : "Unexpected error"}`,
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(offerId: string, applicantName: string) {
    const confirmed = window.confirm(
      `Are you sure you want to delete the job offer for "${applicantName}"? This cannot be undone.`,
    );
    if (!confirmed) return;

    try {
      const { error: deleteError } = await supabase
        .from("hr1_job_offers")
        .delete()
        .eq("id", offerId);

      if (deleteError) throw deleteError;

      setOffers((current) => current.filter((offer) => offer.id !== offerId));
      setError("");
    } catch (err: unknown) {
      console.error("JOB OFFER DELETE ERROR:", err);
      setError(
        `Delete failed: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    }
  }

  const filteredOffers = useMemo(() => {
    if (statusFilter === "ALL") return offers;
    return offers.filter((offer) => offer.offer_status === statusFilter);
  }, [offers, statusFilter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadOffers();
  }, []);

  return (
    <main className="min-h-screen bg-[#f8f9fa] pb-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 pt-6 sm:pt-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-[#121212]">Job Offers</h2>
            <p className="mt-1 text-xs text-gray-500">
              Track job offer records per applicant from prepared to accepted or declined.
            </p>
          </div>
          <Link
            href="/recruitment-core-hub-dashboard/recruitment/job-offers/new"
            className="inline-flex items-center justify-center rounded-xl bg-[#e5167e] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#b3115f] active:scale-[0.99]"
          >
            + Create Offer
          </Link>
        </div>

        {error && (
          <div className="mb-6 flex items-center justify-between rounded-xl border border-red-100 bg-red-50 p-4 text-xs font-semibold text-red-700">
            <span>{error}</span>
            <button onClick={() => setError("")} className="font-bold text-red-500 hover:text-red-700">
              ✕
            </button>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-gray-100 px-4 sm:px-6 py-4 md:flex-row md:items-center md:justify-between">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs text-gray-800 outline-none transition focus:border-[#e5167e]"
            >
              <option value="ALL">All Offers</option>
              <option value="Prepared">Prepared</option>
              <option value="Sent">Sent</option>
              <option value="Accepted">Accepted</option>
              <option value="Declined">Declined</option>
            </select>

            <button
              type="button"
              onClick={loadOffers}
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <svg className="h-3.5 w-3.5 animate-spin text-[#e5167e]" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>Refreshing...</span>
                </>
              ) : (
                "Refresh List"
              )}
            </button>
          </div>

          {loading && (
            <div className="flex min-h-[320px] items-center justify-center p-8">
              <div className="flex flex-col items-center gap-3">
                <div className="relative flex h-12 w-12 items-center justify-center">
                  <div className="absolute h-12 w-12 animate-ping rounded-full bg-[#e5167e]/10 opacity-75" />
                  <svg className="h-7 w-7 animate-spin text-[#e5167e]" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                </div>
                <p className="text-xs font-semibold text-gray-500">Loading job offers...</p>
              </div>
            </div>
          )}

          {!loading && filteredOffers.length === 0 && (
            <div className="flex min-h-[340px] flex-col items-center justify-center p-8 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-pink-50 text-2xl shadow-sm ring-8 ring-pink-50/50">
                📄
              </div>
              <h3 className="text-sm font-bold text-[#121212]">No job offers</h3>
              <p className="mt-1 max-w-sm text-xs text-gray-400 leading-relaxed">
                {statusFilter !== "ALL"
                  ? "No records match your selected status filter. Try a different filter."
                  : "Create your first job offer for a hired applicant."}
              </p>
              {statusFilter === "ALL" && (
                <Link
                  href="/recruitment-core-hub-dashboard/recruitment/job-offers/new"
                  className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#e5167e] px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#b3115f]"
                >
                  + Create First Offer
                </Link>
              )}
            </div>
          )}

          {!loading && filteredOffers.length > 0 && (
            <div className="max-w-full overflow-x-auto" tabIndex={0} aria-label="Job offers table; scroll horizontally to see all columns">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-gray-100 bg-gray-50/70 uppercase tracking-wider text-gray-400 font-semibold">
                  <tr>
                    <th className="px-6 py-3.5">Applicant Name</th>
                    <th className="px-6 py-3.5 text-right">Position</th>
                    <th className="px-6 py-3.5 text-right">Offer Date</th>
                    <th className="px-6 py-3.5 text-right">Status</th>
                    <th className="px-6 py-3.5 text-right">Applicant Status</th>
                    <th className="px-6 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                  {filteredOffers.map((offer) => (
                    <tr key={offer.id} className="transition hover:bg-gray-50/50">
                      <td className="px-6 py-4">
                        <span className="font-bold text-[#121212]">{offer.applicant_name || "Unknown Applicant"}</span>
                      </td>
                      <td className="px-6 py-4 text-gray-600 whitespace-nowrap text-right">
                        {offer.job_position_title || "Not assigned"}
                      </td>
                      <td className="px-6 py-4 text-gray-600 whitespace-nowrap text-right">
                        {formatDate(offer.offer_date)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${getStatusClass(offer.offer_status)}`}>
                          {offer.offer_status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-gray-600 whitespace-nowrap text-right">
                        {offer.applicant_status ?? "Unknown"}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <Link
                          href={`/recruitment-core-hub-dashboard/recruitment/job-offers/edit/${offer.id}`}
                          className="text-[#e5167e] text-xs font-semibold hover:underline"
                        >
                          Edit
                        </Link>
                        {offer.offer_status === "Prepared" ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(offer.id, offer.applicant_name || "this applicant")}
                            className="ml-2 text-xs font-semibold text-red-600 hover:underline"
                          >
                            Delete
                          </button>
                        ) : (
                          <span className="ml-2 text-xs text-gray-400">locked</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
