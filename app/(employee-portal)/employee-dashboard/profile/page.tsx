import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/app/(hr-dashboard)/supabase/server";
import { resolveHrAccountForSession } from "@/app/(hr-dashboard)/lib/hr-account";

export const dynamic = "force-dynamic";

type EmployeeProfile = {
  employee_id_number: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  department: string | null;
  date_hired: string | null;
  status: string | null;
  job_positions: { title: string | null } | null;
};

function valueOrFallback(value: string | null | undefined) {
  if (typeof value !== "string") return "Not provided";
  const trimmed = value.trim();
  return trimmed ? trimmed : "Not provided";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Not provided";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6b7280]">{label}</p>
      <p className="mt-1 text-sm font-medium text-[#111827] break-words">{value}</p>
    </div>
  );
}

export default async function EmployeeProfilePage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) {
    redirect("/employeeAuth");
  }

  const account = await resolveHrAccountForSession(session.user.id);
  if (!account) {
    redirect("/employeeAuth");
  }
  if (account.accountType === "hr_admin") {
    redirect("/payroll-benefits-dashboard");
  }
  if (!account.employeeUuid) {
    return (
      <main className="min-h-screen bg-[#fcfbf9] px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#e5e7eb] bg-white p-6 sm:p-8">
          <h1 className="text-xl font-semibold text-[#111827]">My Profile</h1>
          <p className="mt-3 text-sm text-red-700">Unable to load your employee profile. Please contact HR.</p>
          <Link href="/employee-dashboard" className="mt-6 inline-flex rounded-lg border border-[#d1d5db] px-4 py-2 text-sm font-medium text-[#374151] hover:bg-gray-50">Back to Dashboard</Link>
        </div>
      </main>
    );
  }

  const { data, error } = await supabase
    .from("hr1_employees")
    .select(`
      employee_id_number,
      first_name,
      last_name,
      email,
      phone,
      address,
      emergency_contact_name,
      emergency_contact_phone,
      department,
      date_hired,
      status,
      job_positions:hr1_job_positions (
        title
      )
    `)
    .eq("id", account.employeeUuid)
    .maybeSingle();

  if (error || !data) {
    return (
      <main className="min-h-screen bg-[#fcfbf9] px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#e5e7eb] bg-white p-6 sm:p-8">
          <h1 className="text-xl font-semibold text-[#111827]">My Profile</h1>
          <p className="mt-3 text-sm text-red-700">Unable to retrieve your profile information. Please try again later or contact HR.</p>
          <Link href="/employee-dashboard" className="mt-6 inline-flex rounded-lg border border-[#d1d5db] px-4 py-2 text-sm font-medium text-[#374151] hover:bg-gray-50">Back to Dashboard</Link>
        </div>
      </main>
    );
  }

  const employee = data as EmployeeProfile;
  const positionTitle = employee.job_positions?.title ?? null;

  return (
    <main className="min-h-screen bg-[#fcfbf9] px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#6b7280]">Employee Self-Service</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#111827]">My Profile</h1>
            <p className="mt-1 text-sm text-[#6b7280]">View your personal and employment information.</p>
          </div>
          <Link href="/employee-dashboard" className="inline-flex w-fit rounded-lg border border-[#d1d5db] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-gray-50">Back to Dashboard</Link>
        </div>

        <section className="rounded-2xl border border-[#e5e7eb] bg-white p-5 sm:p-7">
          <h2 className="text-base font-semibold text-[#111827]">Personal Information</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <Field label="Employee ID" value={valueOrFallback(employee.employee_id_number)} />
            <Field label="Email" value={valueOrFallback(employee.email)} />
            <Field label="First Name" value={valueOrFallback(employee.first_name)} />
            <Field label="Last Name" value={valueOrFallback(employee.last_name)} />
            <Field label="Phone Number" value={valueOrFallback(employee.phone)} />
            <Field label="Address" value={valueOrFallback(employee.address)} />
            <Field label="Emergency Contact Name" value={valueOrFallback(employee.emergency_contact_name)} />
            <Field label="Emergency Contact Phone" value={valueOrFallback(employee.emergency_contact_phone)} />
          </div>
        </section>

        <section className="rounded-2xl border border-[#e5e7eb] bg-white p-5 sm:p-7">
          <h2 className="text-base font-semibold text-[#111827]">Employment Information</h2>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <Field label="Department" value={valueOrFallback(employee.department)} />
            <Field label="Position Title" value={valueOrFallback(positionTitle)} />
            <Field label="Date Hired" value={formatDate(employee.date_hired)} />
            <Field label="Employment Status" value={valueOrFallback(employee.status)} />
          </div>
        </section>
      </div>
    </main>
  );
}
