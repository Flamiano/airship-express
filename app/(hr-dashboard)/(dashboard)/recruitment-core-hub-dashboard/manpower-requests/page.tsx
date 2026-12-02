"use client";

import { useCallback, useEffect, useState } from "react";
import StatusBadge from "../components/StatusBadge";

type RequestRow = {
  id: string; department: string; position_title: string; number_of_positions: number;
  job_description: string; requirements: string; reason_for_request: string;
  duties_and_responsibilities?: string | null;
  salary_range: string | null; employment_type: string | null;
  work_arrangement: string | null; work_location: string | null;
  benefits?: string | null; hiring_deadline?: string | null; date_of_availability?: string | null;
  requested_by: string | null;
  status: string; review_remarks: string | null; reviewed_at: string | null; created_at: string;
  submitted_on_behalf?: boolean;
};
const inputClass = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 focus:border-pink-500 focus:outline-none focus:ring-1 focus:ring-pink-500";
const emptyRequest = {
  on_behalf_department: "",
  position_title: "",
  number_of_positions: "1",
  job_description: "",
  requirements: "",
  reason_for_request: "",
  duties_and_responsibilities: "",
  salary_range: "",
  employment_type: "",
  work_arrangement: "",
  work_location: "",
  date_of_availability: "",
  hiring_deadline: "",
  benefits: "",
};

const SALARY_SUGGESTIONS = [
  "₱15,000", "₱16,000", "₱18,000", "₱19,000", "₱20,000", "₱22,000", "₱25,000", "₱28,000", "₱30,000", "₱35,000", "₱40,000",
];

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function parseSalaryRange(value: string | null): { min: string; max: string } {
  if (!value) return { min: "", max: "" };
  const trimmed = value.trim();
  if (!trimmed) return { min: "", max: "" };
  const match = trimmed.match(/([₱\s\d,]+)\s*[-–—]\s*([₱\s\d,]+)/);
  if (match) {
    const min = match[1].replace(/[^0-9]/g, "");
    const max = match[2].replace(/[^0-9]/g, "");
    if (min && max) {
      return { min: formatPesoNumber(min), max: formatPesoNumber(max) };
    }
  }
  const single = trimmed.replace(/[^0-9]/g, "");
  if (single) {
    return { min: formatPesoNumber(single), max: "" };
  }
  return { min: trimmed, max: "" };
}

function formatPesoNumber(numStr: string): string {
  const num = parseInt(numStr.replace(/,/g, ""), 10);
  if (Number.isNaN(num)) return numStr;
  return `₱${num.toLocaleString("en-PH")}`;
}

function formatPesoInput(value: string): string {
  const digits = value.replace(/[^0-9]/g, "");
  if (!digits) return "";
  const num = parseInt(digits, 10);
  if (Number.isNaN(num)) return "";
  return `₱${num.toLocaleString("en-PH")}`;
}

export default function ManpowerRequestsPage() {
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [canSubmitOnBehalf, setCanSubmitOnBehalf] = useState(false);
  const [departments, setDepartments] = useState<string[]>([]);
  const [requestForm, setRequestForm] = useState(emptyRequest);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/hr1/manpower-requests", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load requests");
      if (data.role !== "hr") throw new Error("HR reviewer access required.");
      setRequests(data.requests ?? []);
      setCanSubmitOnBehalf(Boolean(data.can_submit_on_behalf));
      setDepartments(data.departments ?? []);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to load requests"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    // Load request data after mount; updates occur after the asynchronous fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function review(row: RequestRow, decision: "Approved" | "Rejected" | "Revision Requested") {
    const reviewRemarks = remarks[row.id]?.trim() ?? "";
    if (!window.confirm(`${decision} the request for ${row.position_title}?`)) return;
    setBusyId(row.id); setError(""); setMessage("");
    try {
      const response = await fetch("/api/hr1/manpower-requests", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, status: decision, review_remarks: reviewRemarks }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to record HR decision");
      setMessage(`${decision} decision saved.`); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to record decision"); }
    finally { setBusyId(""); }
  }

  async function submitOnBehalf(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSubmittingRequest(true); setError(""); setMessage("");

    // Validate salary range
    if (salaryMin || salaryMax) {
      const minDigits = salaryMin.replace(/[^0-9]/g, "");
      const maxDigits = salaryMax.replace(/[^0-9]/g, "");
      if (minDigits && maxDigits) {
        const minNum = parseInt(minDigits, 10);
        const maxNum = parseInt(maxDigits, 10);
        if (minNum > maxNum) {
          setError("Minimum salary must be less than or equal to maximum salary.");
          setSubmittingRequest(false);
          return;
        }
      }
    }

    let combinedSalary = requestForm.salary_range;
    if (salaryMin && salaryMax) {
      combinedSalary = `${salaryMin} - ${salaryMax}`;
    } else if (salaryMin) {
      combinedSalary = salaryMin;
    } else if (salaryMax) {
      combinedSalary = salaryMax;
    }

    try {
      const response = await fetch("/api/hr1/manpower-requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...requestForm, salary_range: combinedSalary, number_of_positions: Number(requestForm.number_of_positions) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to record department request");
      setRequestForm(emptyRequest);
      setSalaryMin("");
      setSalaryMax("");
      setMessage("Department request recorded by HR on behalf of the selected department and submitted for review.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to record department request"); }
    finally { setSubmittingRequest(false); }
  }

  function setRequestField(name: keyof typeof emptyRequest, value: string) {
    setRequestForm((current) => ({ ...current, [name]: value }));
  }

  // Initialize salary fields if editing existing data is added later; for now parse on load not needed
  // but ensure compatibility by not breaking existing values
  const visible = requests.filter((row) => {
    const term = search.toLowerCase();
    const match = [row.department, row.position_title, row.reason_for_request].some((value) => value?.toLowerCase().includes(term));
    return match && (status === "All" || row.status === status);
  });
  return <div className="mx-auto max-w-7xl space-y-6">
    <header><p className="text-sm font-medium text-pink-600">Recruitment Management</p><h1 className="mt-1 text-2xl font-bold text-gray-900">Manpower Requests</h1><p className="mt-2 text-sm text-gray-500">Review department-submitted staffing needs and record the decision before creating vacancies.</p></header>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
    {message && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">{message}</div>}
    {canSubmitOnBehalf && <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-6">
      <div><h2 className="text-lg font-bold">Hiring Need and Approved Requirements</h2><p className="mt-1 text-sm text-gray-600">Record a department request for HR review. HR is the submitting account for this entry.</p></div>
      <form onSubmit={submitOnBehalf} className="grid gap-5 md:grid-cols-2">
        <label className="space-y-2 text-sm font-medium md:col-span-2">Requesting department *<select required className={inputClass} value={requestForm.on_behalf_department} onChange={(e) => setRequestField("on_behalf_department", e.target.value)}><option value="">Choose a department</option>{departments.map((department) => <option key={department} value={department}>{department}</option>)}</select></label>
        <label className="space-y-2 text-sm font-medium">Position title *<input required maxLength={150} className={inputClass} value={requestForm.position_title} onChange={(e) => setRequestField("position_title", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Number needed *<input required type="number" min={1} max={10000} className={inputClass} value={requestForm.number_of_positions} onChange={(e) => setRequestField("number_of_positions", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Job description and responsibilities *<textarea required maxLength={5000} rows={4} className={inputClass} value={requestForm.job_description} onChange={(e) => setRequestField("job_description", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Qualifications and requirements *<textarea required maxLength={5000} rows={4} className={inputClass} value={requestForm.requirements} onChange={(e) => setRequestField("requirements", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Duties and Responsibilities *<textarea required maxLength={5000} rows={4} className={inputClass} placeholder="List the specific duties and responsibilities this employee will perform (separate from the job description)." value={requestForm.duties_and_responsibilities || ""} onChange={(e) => setRequestField("duties_and_responsibilities", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium md:col-span-2">Reason / staffing justification *<textarea required maxLength={3000} rows={3} className={inputClass} value={requestForm.reason_for_request} onChange={(e) => setRequestField("reason_for_request", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Proposed salary range
          <div className="grid grid-cols-2 gap-2">
            <div className="relative">
              <input
                list="salary-suggestions-min"
                className={inputClass}
                value={salaryMin}
                onChange={(e) => setSalaryMin(formatPesoInput(e.target.value))}
                placeholder="₱15,000"
              />
              <datalist id="salary-suggestions-min">
                {SALARY_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
              </datalist>
            </div>
            <div className="relative">
              <input
                list="salary-suggestions-max"
                className={inputClass}
                value={salaryMax}
                onChange={(e) => setSalaryMax(formatPesoInput(e.target.value))}
                placeholder="₱25,000"
              />
              <datalist id="salary-suggestions-max">
                {SALARY_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
              </datalist>
            </div>
          </div>
          <p className="text-xs text-gray-500">Enter minimum and maximum. Will be saved as &quot;₱X - ₱Y&quot;.</p>
        </label>
        <label className="space-y-2 text-sm font-medium">Preferred hiring deadline<input type="date" min={new Date().toLocaleDateString("en-CA")} className={inputClass} value={requestForm.hiring_deadline || ""} onChange={(e) => setRequestField("hiring_deadline", e.target.value)} /></label>
        <div className="space-y-2 text-sm font-medium">
          <span>Employment type</span>
          <div className="flex flex-wrap gap-4">
            {["Contractual", "Seasonal"].map((opt) => (
              <label key={opt} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="employment_type"
                  value={opt}
                  checked={requestForm.employment_type === opt}
                  onChange={(e) => setRequestField("employment_type", e.target.value)}
                  className="h-4 w-4 text-pink-600 focus:ring-pink-500"
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="space-y-2 text-sm font-medium">
          <span>Work arrangement</span>
          <div className="flex flex-wrap gap-4">
            {["On-site", "Work From Home", "Hybrid / Blended"].map((opt) => (
              <label key={opt} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="work_arrangement"
                  value={opt}
                  checked={requestForm.work_arrangement === opt}
                  onChange={(e) => setRequestField("work_arrangement", e.target.value)}
                  className="h-4 w-4 text-pink-600 focus:ring-pink-500"
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
        </div>
        <label className="space-y-2 text-sm font-medium">Work location<input maxLength={250} className={inputClass} value={requestForm.work_location} onChange={(e) => setRequestField("work_location", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Date of Availability<input type="date" className={inputClass} value={requestForm.date_of_availability || ""} onChange={(e) => setRequestField("date_of_availability", e.target.value)} /></label>
        <label className="space-y-2 text-sm font-medium">Benefits / additional information<textarea maxLength={3000} rows={3} className={inputClass} value={requestForm.benefits} onChange={(e) => setRequestField("benefits", e.target.value)} /></label>
        <div className="flex items-center justify-between gap-3 md:col-span-2"><p className="text-xs text-gray-500">Recorded by HR on behalf of the selected department.</p><button disabled={submittingRequest || departments.length === 0} className="shrink-0 rounded-lg bg-pink-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-60">{submittingRequest ? "Submitting…" : "Submit for HR Review"}</button></div>
      </form>
      {departments.length === 0 && <p className="text-sm text-amber-800">No active employee departments are available. Assign a department to an active employee first.</p>}
    </section>}
    <div className="grid gap-4 sm:grid-cols-3">{[{ label: "Total Requests", count: requests.length }, { label: "Pending Review", count: requests.filter((r) => r.status === "Pending").length }, { label: "Approved", count: requests.filter((r) => r.status === "Approved").length }].map((item) => <div key={item.label} className="rounded-xl border bg-white p-5"><p className="text-sm text-gray-500">{item.label}</p><p className="mt-2 text-3xl font-bold">{item.count}</p></div>)}</div>
    <section className="overflow-hidden rounded-xl border bg-white"><div className="flex flex-col gap-3 border-b p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-bold">Submitted Requests</h2><p className="mt-1 text-sm text-gray-500">Approval is required before creating a job posting.</p></div><div className="flex flex-col gap-2 sm:flex-row"><input className={inputClass} type="search" aria-label="Search requests" placeholder="Search position, department" value={search} onChange={(e) => setSearch(e.target.value)} /><select className={inputClass} aria-label="Filter requests" value={status} onChange={(e) => setStatus(e.target.value)}>{["All", "Pending", "Approved", "Rejected", "Revision Requested"].map((item) => <option key={item}>{item}</option>)}</select><button type="button" onClick={() => void load()} className="rounded-lg border px-4 py-2 text-sm">Refresh</button></div></div>
      {loading ? <p className="p-8 text-center text-sm text-gray-500">Loading requests…</p> : visible.length === 0 ? <p className="p-10 text-center text-sm text-gray-500">No requests found.</p> : <div className="divide-y">{visible.map((row) => <article key={row.id} className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">{row.position_title}</h3><p className="text-sm text-gray-500">{row.department} · {row.number_of_positions} needed · Submitted {new Date(row.created_at).toLocaleDateString()}</p>{row.submitted_on_behalf && <p className="mt-1 text-xs font-semibold text-pink-700">Recorded by HR on behalf of this department</p>}</div><StatusBadge status={row.status} /></div>
        <div className="grid gap-4 text-sm md:grid-cols-2"><div><p className="font-semibold">Staffing reason</p><p className="mt-1 whitespace-pre-wrap text-gray-600">{row.reason_for_request}</p></div><div><p className="font-semibold">Job description</p><p className="mt-1 whitespace-pre-wrap text-gray-600">{row.job_description}</p></div><div><p className="font-semibold">Duties and Responsibilities</p><p className="mt-1 whitespace-pre-wrap text-gray-600">{row.duties_and_responsibilities || "Not provided"}</p></div><div><p className="font-semibold">Qualifications and Requirements</p><p className="mt-1 whitespace-pre-wrap text-gray-600">{row.requirements}</p></div><div><p className="font-semibold">Date of Availability</p><p className="mt-1 text-gray-600">{row.date_of_availability ? new Date(`${row.date_of_availability}T00:00:00`).toLocaleDateString() : "Not provided"}</p></div><div><p className="font-semibold">Additional details</p><p className="mt-1 text-gray-600">Salary: {row.salary_range || "Not provided"} · Employment: {row.employment_type || "Not provided"} · Arrangement: {row.work_arrangement || "Not provided"} · Location: {row.work_location || "Not provided"} · Deadline: {row.hiring_deadline || "Not provided"}</p><p className="mt-1 text-gray-600">Benefits: {row.benefits || "Not provided"}</p></div></div>
        {row.review_remarks && <p className="text-sm text-gray-600">Previous HR remarks: {row.review_remarks}</p>}
        {(row.status === "Pending" || row.status === "Revision Requested") && <div className="space-y-3 border-t pt-4"><label className="block text-sm font-medium">Review remarks<textarea rows={2} maxLength={3000} className={`${inputClass} mt-1`} value={remarks[row.id] ?? ""} onChange={(e) => setRemarks((current) => ({ ...current, [row.id]: e.target.value }))} placeholder="Explain approval, rejection, or requested revisions." /></label><div className="flex flex-wrap gap-2"><button disabled={busyId === row.id} onClick={() => void review(row, "Approved")} className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve</button><button disabled={busyId === row.id} onClick={() => void review(row, "Revision Requested")} className="rounded-lg border border-amber-400 px-4 py-2 text-sm font-semibold text-amber-800 disabled:opacity-50">Request Revision</button><button disabled={busyId === row.id} onClick={() => void review(row, "Rejected")} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">Reject</button></div></div>}
      </article>)}</div>}
    </section>
  </div>;
}
