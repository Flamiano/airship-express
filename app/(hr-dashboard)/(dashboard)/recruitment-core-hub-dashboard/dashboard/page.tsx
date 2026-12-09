"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type DashboardStats = {
  applicants: number;
  openPositions: number;
  onboarding: number;
  activeEmployees: number;
};

type ApplicantRecord = { status: string | null; created_at: string };
type InterviewRecord = { status: string | null; outcome: string | null };
type ChartItem = { name: string; value: number };

const CHART_COLORS = ["#e5167e", "#2563EB", "#F59E0B", "#10B981", "#7C3AED", "#64748B"];

type ActivityItem = {
  id: string;
  type: "applicant" | "onboarding";
  title: string;
  subtitle: string;
  date: string;
  status: string;
};

type RecentApplicant = {
  id: string;
  first_name: string;
  last_name: string;
  created_at: string;
  status: string | null;
};

type RecentOnboarding = {
  id: string;
  created_at: string;
  completed_at: string | null;
  hr1_applicants:
    | { first_name: string; last_name: string }
    | { first_name: string; last_name: string }[]
    | null;
};

export default function DashboardPage() {
  const supabase = useMemo(() => createClient(), []);

  const [stats, setStats] = useState<DashboardStats>({
    applicants: 0,
    openPositions: 0,
    onboarding: 0,
    activeEmployees: 0,
  });

  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [applicantStatuses, setApplicantStatuses] = useState<ChartItem[]>([]);
  const [applicantTrend, setApplicantTrend] = useState<ChartItem[]>([]);
  const [interviewSummary, setInterviewSummary] = useState({ total: 0, completed: 0, passed: 0, failed: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [
        applicantRes,
        positionRes,
        onboardingRes,
        employeeRes,
        recentApplicantsRes,
        recentOnboardingsRes,
        applicantBreakdownRes,
        interviewsRes,
      ] = await Promise.all([
        supabase
          .from("hr1_applicants")
          .select("*", { count: "exact", head: true }),
        supabase
          .from("hr1_job_positions")
          .select("*", { count: "exact", head: true })
          .eq("is_active", true),
        supabase
          .from("hr1_onboardings")
          .select("*", { count: "exact", head: true })
          .is("completed_at", null),
        supabase
  .from("hr1_employees")
  .select("*", { count: "exact", head: true })
  .eq("status", "active"),
supabase
  .from("hr1_applicants")
  .select("id, first_name, last_name, created_at, status")
  .order("created_at", { ascending: false })
  .limit(5),
        supabase
          .from("hr1_onboardings")
          .select(`
            id,
            created_at,
            completed_at,
            hr1_applicants(first_name, last_name)
          `)
          .order("created_at", { ascending: false })
          .limit(5),
        supabase.from("hr1_applicants").select("status, created_at"),
        supabase.from("hr1_interviews").select("status, outcome"),
      ]);

      if (applicantRes.error) throw new Error(`Applicants query failed: ${applicantRes.error.message}`);
      if (positionRes.error) throw new Error(`Positions query failed: ${positionRes.error.message}`);
      if (onboardingRes.error) throw new Error(`Onboarding query failed: ${onboardingRes.error.message}`);
      if (employeeRes.error) throw new Error(`Employees query failed: ${employeeRes.error.message}`);
      if (applicantBreakdownRes.error) throw new Error(`Applicant chart query failed: ${applicantBreakdownRes.error.message}`);
      if (interviewsRes.error) throw new Error(`Interview summary query failed: ${interviewsRes.error.message}`);

      setStats({
        applicants: applicantRes.count ?? 0,
        openPositions: positionRes.count ?? 0,
        onboarding: onboardingRes.count ?? 0,
        activeEmployees: employeeRes.count ?? 0,
      });

      const applicantRows = (applicantBreakdownRes.data ?? []) as ApplicantRecord[];
      const statusMap = new Map<string, number>();
      for (const row of applicantRows) {
        const label = row.status?.trim() || "Pending";
        statusMap.set(label, (statusMap.get(label) ?? 0) + 1);
      }
      setApplicantStatuses(Array.from(statusMap, ([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value));

      const monthKeys = Array.from({ length: 6 }, (_, index) => {
        const date = new Date();
        date.setDate(1);
        date.setMonth(date.getMonth() - (5 - index));
        return { key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`, name: date.toLocaleDateString(undefined, { month: "short" }) };
      });
      const monthMap = new Map(monthKeys.map((month) => [month.key, 0]));
      for (const row of applicantRows) {
        const date = new Date(row.created_at);
        if (Number.isNaN(date.getTime())) continue;
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
        if (monthMap.has(key)) monthMap.set(key, (monthMap.get(key) ?? 0) + 1);
      }
      setApplicantTrend(monthKeys.map((month) => ({ name: month.name, value: monthMap.get(month.key) ?? 0 })));

      const interviewRows = (interviewsRes.data ?? []) as InterviewRecord[];
      setInterviewSummary({
        total: interviewRows.length,
        completed: interviewRows.filter((row) => row.status?.toLowerCase() === "completed").length,
        passed: interviewRows.filter((row) => row.outcome?.toLowerCase() === "passed").length,
        failed: interviewRows.filter((row) => row.outcome?.toLowerCase() === "failed").length,
      });

      const formattedApplicants: ActivityItem[] = (recentApplicantsRes.data || []).map((item: RecentApplicant) => ({
        id: item.id,
        type: "applicant" as const,
        title: `${item.first_name} ${item.last_name}`,
        subtitle: "Submitted an application",
        date: item.created_at,
        status: item.status || "Pending",
      }));

      const formattedOnboardings: ActivityItem[] = (recentOnboardingsRes.data || []).map((item: RecentOnboarding) => {
        const relatedApplicant = Array.isArray(item.hr1_applicants)
          ? item.hr1_applicants[0]
          : item.hr1_applicants;

        return {
          id: item.id,
          type: "onboarding" as const,
          title: relatedApplicant
            ? `${relatedApplicant.first_name} ${relatedApplicant.last_name}`
            : "New Hire",
          subtitle: "Entered onboarding stage",
          date: item.created_at,
          status: item.completed_at ? "Completed" : "In Progress",
        };
      });

      const combined = [...formattedApplicants, ...formattedOnboardings].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );

      setActivities(combined.slice(0, 6));
    } catch (err: unknown) {
      console.error("DASHBOARD LOAD ERROR:", JSON.stringify(err, null, 2));
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load dashboard statistics and activity feed."
      );
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    // Initial dashboard hydration runs after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDashboardData();
  }, [loadDashboardData]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
      {/* Page Header */}
      <div className="mb-5 flex flex-col gap-3 border-b border-gray-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-[#121212] sm:text-2xl">
            Dashboard
          </h1>
          <p className="mt-0.5 text-xs text-gray-500">
            Overview of your recruitment pipeline, active positions, and staff metrics.
          </p>
        </div>

        <button
          onClick={loadDashboardData}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 shadow-2xs transition hover:bg-gray-50 hover:border-gray-300 disabled:opacity-50 active:scale-[0.98]"
        >
          <svg
            className={`h-3.5 w-3.5 text-gray-500 ${loading ? "animate-spin" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
          Refresh Data
        </button>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="mb-5 flex items-start justify-between gap-4 rounded-xl border border-red-100 bg-red-50 p-3.5 text-sm text-red-700 shadow-2xs">
          <div className="flex items-start gap-3">
            <svg className="h-4 w-4 shrink-0 text-red-500 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div>
              <p className="font-bold text-xs">Failed to load dashboard</p>
              <p className="mt-0.5 text-xs text-red-600 leading-relaxed">{error}</p>
            </div>
          </div>
          <button
            onClick={loadDashboardData}
            className="shrink-0 rounded-lg bg-red-600 px-3 py-1 text-xs font-bold text-white hover:bg-red-700 transition"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Stats Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Applicants */}
        <div className="rounded-xl bg-white p-4 shadow-2xs border border-gray-100 flex items-center gap-3 transition hover:shadow-xs hover:-translate-y-0.5">
          <div className="rounded-lg bg-[#e5167e]/10 p-2 text-[#e5167e] shrink-0">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 whitespace-nowrap block">
              Total Applicants
            </span>
            <div className="mt-0.5">
              {loading ? (
                <div className="h-6 w-14 animate-pulse rounded-md bg-gray-100" />
              ) : (
                <p className="text-xl font-black tracking-tight text-[#121212] leading-none">
                  {stats.applicants}
                </p>
              )}
            </div>
            <p className="text-[10px] text-gray-400 whitespace-nowrap leading-tight">All registered candidates</p>
          </div>
        </div>

        {/* Open Positions */}
        <div className="rounded-xl bg-white p-4 shadow-2xs border border-gray-100 flex items-center gap-3 transition hover:shadow-xs hover:-translate-y-0.5">
          <div className="rounded-lg bg-blue-50 p-2 text-blue-600 shrink-0">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 whitespace-nowrap block">
              Open Positions
            </span>
            <div className="mt-0.5">
              {loading ? (
                <div className="h-6 w-14 animate-pulse rounded-md bg-gray-100" />
              ) : (
                <p className="text-xl font-black tracking-tight text-[#121212] leading-none">
                  {stats.openPositions}
                </p>
              )}
            </div>
            <p className="text-[10px] text-gray-400 whitespace-nowrap leading-tight">Active job listings</p>
          </div>
        </div>

        {/* In Onboarding */}
        <div className="rounded-xl bg-white p-4 shadow-2xs border border-gray-100 flex items-center gap-3 transition hover:shadow-xs hover:-translate-y-0.5">
          <div className="rounded-lg bg-amber-50 p-2 text-amber-600 shrink-0">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 whitespace-nowrap block">
              In Onboarding
            </span>
            <div className="mt-0.5">
              {loading ? (
                <div className="h-6 w-14 animate-pulse rounded-md bg-gray-100" />
              ) : (
                <p className="text-xl font-black tracking-tight text-[#121212] leading-none">
                  {stats.onboarding}
                </p>
              )}
            </div>
            <p className="text-[10px] text-gray-400 whitespace-nowrap leading-tight">Candidates submitting requirements</p>
          </div>
        </div>

        {/* Active Employees */}
        <div className="rounded-xl bg-white p-4 shadow-2xs border border-gray-100 flex items-center gap-3 transition hover:shadow-xs hover:-translate-y-0.5">
          <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600 shrink-0">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 012-2h2a2 2 0 012 2v1m-6 0h6" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400 whitespace-nowrap block">
              Active Employees
            </span>
            <div className="mt-0.5">
              {loading ? (
                <div className="h-6 w-14 animate-pulse rounded-md bg-gray-100" />
              ) : (
                <p className="text-xl font-black tracking-tight text-[#121212] leading-none">
                  {stats.activeEmployees}
                </p>
              )}
            </div>
            <p className="text-[10px] text-gray-400 whitespace-nowrap leading-tight">Hired staff records</p>
          </div>
        </div>
      </div>

      {/* Charts Section */}
      <section className="mt-4 grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2 rounded-xl border border-gray-100 bg-white p-4 shadow-2xs transition hover:shadow-xs">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-[#121212]">Applicants by Status</h2>
            <p className="mt-0.5 text-xs text-gray-500">Current application pipeline based on applicant records.</p>
          </div>
          {loading ? <div className="h-52 animate-pulse rounded-xl bg-gray-50" /> : applicantStatuses.length === 0 ? <p className="py-16 text-center text-sm text-gray-500">No applicant data yet.</p> : <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center"><div className="h-52 w-full sm:w-1/2"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={applicantStatuses} dataKey="value" nameKey="name" innerRadius={45} outerRadius={72} paddingAngle={3}>{applicantStatuses.map((item, index) => <Cell key={item.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div><ul className="w-full space-y-1.5 sm:w-1/2">{applicantStatuses.map((item, index) => <li key={item.name} className="flex items-center justify-between gap-2 text-xs"><span className="flex items-center gap-2 text-gray-600"><i className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />{item.name}</span><strong>{item.value}</strong></li>)}</ul></div>}
        </div>
        <div className="lg:col-span-3 rounded-xl border border-gray-100 bg-white p-4 shadow-2xs transition hover:shadow-xs">
          <div className="mb-3">
            <h2 className="text-sm font-bold text-[#121212]">Application Trend</h2>
            <p className="mt-0.5 text-xs text-gray-500">Applications received per month over the last six months.</p>
          </div>
          {loading ? <div className="h-52 animate-pulse rounded-xl bg-gray-50" /> : <div className="h-52"><ResponsiveContainer width="100%" height="100%"><BarChart data={applicantTrend} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} /><Tooltip /><Bar dataKey="value" name="Applicants" fill="#e5167e" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>}
        </div>
      </section>

      {/* Interview Progress */}
      <section className="mt-4 rounded-xl border border-gray-100 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#121212]">Interview Progress</h2>
            <p className="mt-0.5 text-xs text-gray-500">Based on scheduled interview records and recorded outcomes.</p>
          </div>
          <Link href="/recruitment-core-hub-dashboard/recruitment/interviews" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-2xs transition hover:border-[#e5167e] hover:text-[#e5167e]">
            Manage interviews
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>
        {loading ? <div className="mt-3 h-16 animate-pulse rounded-xl bg-gray-50" /> : <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[{ label: "Interview records", value: interviewSummary.total }, { label: "Completed", value: interviewSummary.completed }, { label: "Passed", value: interviewSummary.passed }, { label: "Failed", value: interviewSummary.failed }].map((item) => <div key={item.label} className="rounded-lg bg-gray-50 p-3 transition hover:bg-gray-100"><p className="text-[10px] text-gray-500">{item.label}</p><p className="mt-1 text-lg font-bold text-gray-900">{item.value}</p></div>)}</div>}
      </section>

      {/* Recent Activity + Quick Control */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {/* Activity List */}
        <div className="lg:col-span-2 rounded-xl bg-white p-5 shadow-2xs border border-gray-100 flex flex-col">
          <div>
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#121212]">Recent Activity Pipeline</h3>
                <p className="text-xs text-gray-400 mt-0.5">Real-time candidate submissions and updates</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-600 border border-emerald-100">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Live Feed
              </span>
            </div>

            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-12 animate-pulse rounded-lg bg-gray-50 border border-gray-100/60" />
                ))}
              </div>
            ) : activities.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="rounded-full bg-gray-50 p-3 text-gray-400 mb-2 border border-gray-100">
                  <svg className="h-6 w-6 text-gray-400" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <p className="text-sm font-bold text-gray-800">No recent activities</p>
                <p className="text-xs text-gray-400 mt-1 max-w-xs">New candidate submissions and onboarding steps will appear here automatically.</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {activities.map((item) => (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3 first:pt-0 last:pb-0 transition hover:bg-gray-50/50 rounded-lg px-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`rounded-lg p-2 text-xs font-black shrink-0 shadow-2xs ${
                        item.type === 'applicant' ? 'bg-[#e5167e]/10 text-[#e5167e]' : 'bg-amber-50 text-amber-600'
                      }`}>
                        {item.type === 'applicant' ? 'APP' : 'ONB'}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#121212] truncate">{item.title}</p>
                        <p className="text-xs text-gray-400 mt-0.5 truncate">
                          {item.subtitle} • <span className="font-medium text-gray-500">{new Date(item.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-gray-50 px-2.5 py-1 text-[10px] font-bold text-gray-600 border border-gray-200/60 shadow-2xs">
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Portal Card */}
        <div className="rounded-xl bg-[#121212] p-5 text-white shadow-sm flex flex-col justify-between relative overflow-hidden">
          {/* Background decorative glow */}
          <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[#e5167e]/20 blur-3xl pointer-events-none" />

          <div>
            <span className="inline-block text-[10px] font-black tracking-widest text-[#e5167e] uppercase mb-1.5">
              Airship Express
            </span>
            <h2 className="text-lg font-black tracking-tight text-white">
              Quick Control
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-gray-400">
              Manage candidate screenings, schedule interviews, and process new hires seamlessly across your recruitment pipelines.
            </p>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            <Link
              href="/recruitment-core-hub-dashboard/applicants"
              className="w-full rounded-lg bg-white/10 px-4 py-2.5 text-center text-xs font-bold text-white hover:bg-white/20 transition shadow-2xs border border-white/5 active:scale-[0.98]"
            >
              Manage Applicants
            </Link>
            <Link
              href="/recruitment-core-hub-dashboard/onboarding"
              className="w-full rounded-lg bg-[#e5167e] px-4 py-2.5 text-center text-xs font-bold text-white hover:bg-[#b3115f] transition shadow-xs active:scale-[0.98]"
            >
              View Onboarding
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
