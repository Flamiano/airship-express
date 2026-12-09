"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";
import { Search, Filter, ArrowUpDown, RefreshCw } from "lucide-react";

type ApplicantRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  status: string | null;
  created_at: string | null;
  job_position_id: string | null;
};

type JobPositionRow = { id: string; title: string | null };

type InterviewRow = { id: string; status: string | null; outcome: string | null; applicant_id?: string | null };

type OnboardingRow = { id: string; completed_at: string | null };

type PositionRow = { id: string; is_active: boolean; posting_status: string | null };

type KanbanColumn = {
  key: string;
  label: string;
  color: string;
  statuses: string[];
};

const COLUMNS: KanbanColumn[] = [
  { key: "applied", label: "Applied", color: "bg-gray-100 text-gray-700", statuses: ["applied", "pending"] },
  { key: "screening", label: "Screening", color: "bg-blue-50 text-blue-700", statuses: ["under review", "screening"] },
  { key: "shortlisted", label: "Shortlisted", color: "bg-indigo-50 text-indigo-700", statuses: ["shortlisted"] },
  { key: "interview", label: "Interview", color: "bg-purple-50 text-purple-700", statuses: ["interview scheduled", "initial interview", "final interview", "rescheduled"] },
  { key: "passed", label: "Passed", color: "bg-emerald-50 text-emerald-700", statuses: ["passed", "passed interview"] },
  { key: "hired", label: "Hired", color: "bg-green-100 text-green-800", statuses: ["hired", "for onboarding", "onboarding"] },
  { key: "rejected", label: "Rejected", color: "bg-red-50 text-red-700", statuses: ["rejected", "failed interview"] },
];

function normalizeStatus(status: string | null): string {
  return (status ?? "").toLowerCase().trim();
}

function getColumnKey(status: string | null): string {
  const s = normalizeStatus(status);
  for (const col of COLUMNS) {
    if (col.statuses.includes(s)) return col.key;
  }
  return "applied";
}

const links = {
  applicants: "/recruitment-core-hub-dashboard/applicants",
  jobs: "/recruitment-core-hub-dashboard/job-posting",
  requests: "/recruitment-core-hub-dashboard/manpower-requests",
  screening: "/recruitment-core-hub-dashboard/screening",
  interviews: "/recruitment-core-hub-dashboard/recruitment/interviews",
  onboarding: "/recruitment-core-hub-dashboard/onboarding",
  jobOffers: "/recruitment-core-hub-dashboard/recruitment/job-offers",
};

export default function RecruitmentOverviewPage() {
  const supabase = useMemo(() => createClient(), []);
  const [applicants, setApplicants] = useState<ApplicantRow[]>([]);
  const [positions, setPositions] = useState<JobPositionRow[]>([]);
  const [interviews, setInterviews] = useState<InterviewRow[]>([]);
  const [onboardings, setOnboardings] = useState<OnboardingRow[]>([]);
  const [jobPositions, setJobPositions] = useState<PositionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<"name" | "date">("date");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [applicantsRes, positionsRes, interviewsRes, onboardingRes, jobPositionsRes] = await Promise.all([
        supabase.from("hr1_applicants").select("id, first_name, last_name, status, created_at, job_position_id"),
        supabase.from("hr1_job_positions").select("id, title"),
        supabase.from("hr1_interviews").select("id, status, outcome, applicant_id"),
        supabase.from("hr1_onboardings").select("id, completed_at"),
        supabase.from("hr1_job_positions").select("id, is_active, posting_status"),
      ]);

      const failed = [applicantsRes, positionsRes, interviewsRes, onboardingRes, jobPositionsRes].find((r) => r.error);
      if (failed?.error) throw new Error(failed.error.message);

      setApplicants((applicantsRes.data ?? []) as ApplicantRow[]);
      setPositions((positionsRes.data ?? []) as JobPositionRow[]);
      setInterviews((interviewsRes.data ?? []) as InterviewRow[]);
      setOnboardings((onboardingRes.data ?? []) as OnboardingRow[]);
      setJobPositions((jobPositionsRes.data ?? []) as PositionRow[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load recruitment records.");
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    // The initial Supabase read hydrates this page after the component mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const positionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of positions) {
      if (p.id && p.title) map.set(p.id, p.title);
    }
    return map;
  }, [positions]);

  const interviewMap = useMemo(() => {
    const map = new Map<string, InterviewRow>();
    for (const iv of interviews) {
      if (iv.applicant_id) map.set(iv.applicant_id, iv);
    }
    return map;
  }, [interviews]);

  const filteredApplicants = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    let base = applicants;
    if (statusFilter !== "ALL") {
      base = base.filter((a) => normalizeStatus(a.status) === statusFilter.toLowerCase());
    }
    if (query) {
      base = base.filter((a) => {
        const name = `${a.first_name ?? ""} ${a.last_name ?? ""}`.toLowerCase();
        const pos = positionMap.get(a.job_position_id ?? "") ?? "";
        return name.includes(query) || pos.toLowerCase().includes(query);
      });
    }
    const sorted = [...base].sort((a, b) => {
      if (sortBy === "name") {
        const nameA = `${a.first_name ?? ""} ${a.last_name ?? ""}`;
        const nameB = `${b.first_name ?? ""} ${b.last_name ?? ""}`;
        return nameA.localeCompare(nameB);
      }
      return new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime();
    });
    return sorted;
  }, [applicants, searchQuery, statusFilter, sortBy, positionMap]);

  const columns = useMemo(() => {
    const grouped: Record<string, ApplicantRow[]> = {};
    for (const col of COLUMNS) grouped[col.key] = [];
    for (const a of filteredApplicants) {
      const key = getColumnKey(a.status);
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(a);
    }
    return grouped;
  }, [filteredApplicants]);

  const stats = useMemo(() => {
    if (!applicants.length && !jobPositions.length) return [];
    return [
      { label: "Applicants", value: applicants.length, href: links.applicants, detail: "All submitted applications" },
      { label: "Published vacancies", value: jobPositions.filter((p) => p.is_active && p.posting_status === "Published").length, href: links.jobs, detail: "Active and published" },
      { label: "Interviews scheduled", value: interviews.filter((i) => (i.status ?? "").toLowerCase().includes("scheduled")).length, href: links.interviews, detail: "Based on interview status" },
      { label: "Hired applicants", value: applicants.filter((a) => normalizeStatus(a.status) === "hired").length, href: links.applicants, detail: "Based on applicant status" },
      { label: "Active onboarding", value: onboardings.filter((o) => !o.completed_at).length, href: links.onboarding, detail: "Not yet completed" },
    ];
  }, [applicants, jobPositions, interviews, onboardings]);

  const allStatuses = useMemo(() => {
    return [...new Set(applicants.map((a) => a.status).filter(Boolean))].sort() as string[];
  }, [applicants]);

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#e5167e]">HR1 · Recruitment</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">Recruitment Pipeline</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">
            Track candidates through the recruitment workflow from application to hire.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-[#e5167e] disabled:opacity-50">
          {loading ? "Refreshing…" : "Refresh records"}
        </button>
      </header>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Could not load recruitment data: {error}</div>}

      {/* Stats Row */}
      <section aria-label="Recruitment statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {(loading && !applicants.length ? Array.from({ length: 5 }, (_, i) => ({ label: `Loading ${i + 1}`, value: "—", href: "#", detail: "Loading live records" })) : stats).map((stat) => (
          <Link key={stat.label} href={stat.href} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-pink-200 hover:shadow-md">
            <p className="text-sm font-medium text-slate-500">{stat.label}</p>
            <p className="mt-3 text-3xl font-bold text-slate-950">{stat.value}</p>
            <p className="mt-2 text-xs text-slate-500">{stat.detail}</p>
          </Link>
        ))}
      </section>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search candidates or positions..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pl-10 pr-4 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#e5167e] focus:bg-white focus:ring-2 focus:ring-[#e5167e]/15"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Filter className="h-4 w-4 text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#e5167e] focus:bg-white focus:ring-2 focus:ring-[#e5167e]/15"
            >
              <option value="ALL">All Statuses</option>
              {allStatuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="h-4 w-4 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "name" | "date")}
              className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#e5167e] focus:bg-white focus:ring-2 focus:ring-[#e5167e]/15"
            >
              <option value="date">Sort by Date</option>
              <option value="name">Sort by Name</option>
            </select>
          </div>
        </div>
      </div>

      {/* Kanban Board */}
      {loading && !applicants.length ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <RefreshCw className="h-6 w-6 animate-spin text-[#e5167e]" />
            <p className="text-sm text-slate-500">Loading pipeline...</p>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto pb-4">
          <div className="flex gap-4" style={{ minWidth: "max-content" }}>
            {COLUMNS.map((col) => {
              const cards = columns[col.key] || [];
              return (
                <div key={col.key} className="w-72 shrink-0">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${col.color}`}>
                        {col.label}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">{cards.length}</span>
                    </div>
                  </div>
                  <div className="space-y-3 rounded-2xl bg-slate-50/80 p-3 min-h-[200px]">
                    {cards.length === 0 ? (
                      <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white/50 text-xs text-slate-400">
                        No candidates
                      </div>
                    ) : (
                      cards.map((applicant) => {
                        const name = `${applicant.first_name ?? ""} ${applicant.last_name ?? ""}`.trim() || "Unnamed";
                        const initials = `${applicant.first_name?.[0] ?? ""}${applicant.last_name?.[0] ?? ""}`.toUpperCase();
                        const position = positionMap.get(applicant.job_position_id ?? "") ?? "Not assigned";
                        const iv = interviewMap.get(applicant.id);
                        return (
                          <Link
                            key={applicant.id}
                            href={`/recruitment-core-hub-dashboard/applicants/${applicant.id}/edit`}
                            className="block rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-pink-200 hover:shadow-md"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e5167e]/10 text-[10px] font-black text-[#e5167e]">
                                {initials}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold text-slate-900">{name}</p>
                                <p className="truncate text-xs text-slate-500">{position}</p>
                              </div>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-400">
                              <span>
                                {applicant.created_at
                                  ? new Date(applicant.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })
                                  : "—"}
                              </span>
                              {iv && (
                                <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700">
                                  {iv.status ?? "Interview"}
                                </span>
                              )}
                            </div>
                          </Link>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Actions */}
      <section className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Link href={links.screening} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-pink-300 hover:text-pink-700">Open AI Screening</Link>
        <Link href={links.interviews} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-pink-300 hover:text-pink-700">Manage interviews</Link>
        <Link href={links.applicants} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-pink-300 hover:text-pink-700">View applicants</Link>
        <Link href={links.jobOffers} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-pink-300 hover:text-pink-700">Job offers</Link>
      </section>
    </main>
  );
}