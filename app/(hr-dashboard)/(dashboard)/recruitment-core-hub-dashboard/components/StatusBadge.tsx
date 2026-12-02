"use client";

type StatusBadgeProps = {
  status?: string | null;
  className?: string;
};

function getBadgeClass(status?: string | null) {
  const s = (status || "").toLowerCase().trim();

  if (
    s === "approved" ||
    s === "published" ||
    s === "hired" ||
    s === "completed" ||
    s === "active" ||
    s === "regular" ||
    s === "for onboarding" ||
    s === "training"
  ) {
    return "bg-emerald-50 text-emerald-700 ring-emerald-600/20";
  }

  if (
    s === "pending" ||
    s === "scheduled" ||
    s === "in progress" ||
    s === "rescheduled" ||
    s === "probationary" ||
    s === "revision requested" ||
    s === "on hold"
  ) {
    return "bg-amber-50 text-amber-700 ring-amber-600/20";
  }

  if (
    s === "rejected" ||
    s === "cancelled" ||
    s === "canceled" ||
    s === "failed" ||
    s === "closed" ||
    s === "overdue" ||
    s === "terminated"
  ) {
    return "bg-rose-50 text-rose-700 ring-rose-600/20";
  }

  if (
    s === "interview" ||
    s === "assessment" ||
    s === "shortlisted" ||
    s === "under review" ||
    s === "screening"
  ) {
    return "bg-sky-50 text-sky-700 ring-sky-600/20";
  }

  if (
    s === "interview scheduled" ||
    s === "initial interview" ||
    s === "final interview" ||
    s === "passed interview" ||
    s === "passed"
  ) {
    return "bg-purple-50 text-purple-700 ring-purple-600/20";
  }

  if (
    s === "draft" ||
    s === "inactive" ||
    s === "not started" ||
    s === "unknown" ||
    s === "applied" ||
    s === "resigned" ||
    s === "archived"
  ) {
    return "bg-gray-100 text-gray-700 ring-gray-500/20";
  }

  return "bg-gray-100 text-gray-700 ring-gray-500/20";
}

export default function StatusBadge({ status, className = "" }: StatusBadgeProps) {
  if (!status) return null;
  return (
    <span className={"inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + getBadgeClass(status) + " " + className}>
      {status}
    </span>
  );
}

