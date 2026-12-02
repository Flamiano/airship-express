import Link from "next/link";

const recruitmentLinks = [
  {
    label: "Applicants & Screening",
    description: "Review candidate profiles and AI-assisted screening results.",
    href: "/recruitment-core-hub-dashboard/applicants",
  },
  {
    label: "Interview Management",
    description: "Schedule interviews, assign interviewers, and record results.",
    href: "/recruitment-core-hub-dashboard/recruitment/interviews",
  },
  {
    label: "Job Postings",
    description: "Manage approved vacancies and published positions.",
    href: "/recruitment-core-hub-dashboard/job-posting",
  },
  {
    label: "Manpower Requests",
    description: "Review and approve department hiring requests.",
    href: "/recruitment-core-hub-dashboard/manpower-requests",
  },
  {
    label: "New Hire Onboarding",
    description: "Track requirements and prepare hired applicants.",
    href: "/recruitment-core-hub-dashboard/onboarding",
  },
];

export default function RecruitmentHubPage() {
  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#e5167e]">HR1 · Recruitment</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">Recruitment</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">
            Select a recruitment function to manage your hiring workflow.
          </p>
        </div>
      </header>

      <section aria-label="Recruitment functions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {recruitmentLinks.map((link) => (
          <Link
            key={link.label}
            href={link.href}
            className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-[#e5167e] transition-colors"
          >
            <h3 className="text-sm font-semibold text-slate-900">{link.label}</h3>
            <p className="mt-1 text-xs text-slate-500">{link.description}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
