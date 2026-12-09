"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";
import StatusBadge from "../../components/StatusBadge";

type Employee = {
  id: string;
  applicant_id: string | null;
  employee_id_number: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string | null;
  department: string;
  date_hired: string;
  status: string;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  license_expiry_date: string | null;
  medical_cert_expiry_date: string | null;
  job_positions:
    | {
        title: string;
      }
    | null;

  manager_id: string | null;

  managers:
    | {
        first_name: string;
        last_name: string;
      }
    | null;
};

type EmployeeDocument = {
  id: string;
  document_type: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  submission_status: string;
  verification_status: string;
  verification_remarks: string | null;
  created_at: string;
};

type EmployeeHistory = {
  id: string;
  action_type: string;
  changed_at: string;
  changed_by: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  employee_id_number: string | null;
  first_name: string | null;
  last_name: string | null;
  department: string | null;
  status: string | null;
};

export default function EmployeeDetailsPage() {
  const params = useParams();
  const supabase = createClient();

  const employeeId = params.id as string;

  const [employee, setEmployee] = useState<Employee | null>(null);
  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);
  const [employeeDocuments, setEmployeeDocuments] = useState<EmployeeDocument[]>([]);
  const [history, setHistory] = useState<EmployeeHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [employeeDocsLoading, setEmployeeDocsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState("");
  const [employeeDocsError, setEmployeeDocsError] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState("");
  const [docType, setDocType] = useState("contract");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadEmployee() {
      try {
        setLoading(true);
        setError("");

        const { data, error } = await supabase
          .from("hr1_employees")
          .select(`
            id,
            applicant_id,
            employee_id_number,
            first_name,
            last_name,
            email,
            phone,
            address,
            department,
            date_hired,
            status,
            emergency_contact_name,
            emergency_contact_phone,
            license_expiry_date,
            medical_cert_expiry_date,
            manager_id,
            job_positions:hr1_job_positions (
              title
            ),
            managers:hr1_employees (
              first_name,
              last_name
            )
          `)
          .eq("id", employeeId)
          .single();

        if (error) {
          console.error("EMPLOYEE DETAILS ERROR:", error);
          setError(`Unable to load employee: ${error.message}`);
          setLoading(false);
          return;
        }

        const employeeRecord = data as unknown as Employee;
        setEmployee(employeeRecord);

        // Fetch applicant-submitted documents
        if (employeeRecord.applicant_id) {
          setDocumentsLoading(true);
          const { data: documentRows, error: documentsLoadError } = await supabase
            .from("hr1_applicant_documents")
            .select("id, document_type, original_filename, mime_type, size_bytes, submission_status, verification_status, verification_remarks, created_at")
            .eq("applicant_id", employeeRecord.applicant_id)
            .order("created_at", { ascending: false });

          if (documentsLoadError) {
            console.error("EMPLOYEE DOCUMENTS LOAD ERROR:", documentsLoadError);
            setDocumentsError("Could not load this employee's submitted files.");
          } else {
            setDocuments((documentRows ?? []) as EmployeeDocument[]);
          }
          setDocumentsLoading(false);
        }

        // Fetch employee-owned documents
        setEmployeeDocsLoading(true);
        const { data: empDocRows, error: empDocsLoadError } = await supabase
          .from("hr1_applicant_documents")
          .select("id, document_type, original_filename, mime_type, size_bytes, submission_status, verification_status, verification_remarks, created_at")
          .eq("employee_id", employeeId)
          .order("created_at", { ascending: false });

        if (empDocsLoadError) {
          console.error("EMPLOYEE OWNED DOCS LOAD ERROR:", empDocsLoadError);
          setEmployeeDocsError("Could not load this employee's documents.");
        } else {
          setEmployeeDocuments((empDocRows ?? []) as EmployeeDocument[]);
        }
        setEmployeeDocsLoading(false);

        // Fetch employee history
        setHistoryLoading(true);
        const { data: historyRows, error: historyLoadError } = await supabase
          .from("hr1_employee_history")
          .select("id, action_type, changed_at, changed_by, old_data, new_data, employee_id_number, first_name, last_name, department, status")
          .eq("employee_id", employeeId)
          .order("changed_at", { ascending: false });

        if (historyLoadError) {
          console.error("EMPLOYEE HISTORY LOAD ERROR:", historyLoadError);
          setHistoryError("Could not load employee history.");
        } else {
          setHistory((historyRows ?? []) as EmployeeHistory[]);
        }
        setHistoryLoading(false);
      } catch (err: unknown) {
        console.error("EMPLOYEE DETAILS CATCH ERROR:", err);
        setDocumentsLoading(false);
        setError(`Unable to load employee: ${err instanceof Error ? err.message : "Unknown error"}`);
      } finally {
        setLoading(false);
      }
    }

    if (employeeId) {
      loadEmployee();
    }
  }, [employeeId, supabase]);

  function getStatusClass(status: string) {
    switch (status) {
      case "Active":
        return "bg-emerald-50 text-emerald-700 ring-emerald-600/20";
      case "Probationary":
        return "bg-sky-50 text-sky-700 ring-sky-600/20";
      case "Regular":
        return "bg-purple-50 text-purple-700 ring-purple-600/20";
      case "Resigned":
        return "bg-amber-50 text-amber-700 ring-amber-600/20";
      case "Terminated":
        return "bg-rose-50 text-rose-700 ring-rose-600/20";
      case "Archived":
        return "bg-gray-100 text-gray-600 ring-gray-500/20";
      default:
        return "bg-gray-50 text-gray-700 ring-gray-600/20";
    }
  }

  function formatDate(date: string) {
    if (!date) return "—";
    return new Date(`${date}T00:00:00`).toLocaleDateString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function getExpiryStatus(dateStr: string | null): { label: string; className: string } {
    if (!dateStr) return { label: "Not Provided", className: "bg-gray-100 text-gray-600" };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = new Date(`${dateStr}T00:00:00`);
    const diffDays = Math.ceil((expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) return { label: "Expired", className: "bg-rose-50 text-rose-700" };
    if (diffDays <= 30) return { label: "Expiring Soon", className: "bg-amber-50 text-amber-700" };
    return { label: "Valid", className: "bg-emerald-50 text-emerald-700" };
  }

  function formatFileSize(sizeBytes: number) {
    if (sizeBytes < 1024 * 1024) return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
    return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function getDocumentTypeLabel(type: string) {
    const labels: Record<string, string> = {
      resume: "Resume / CV",
      government_id: "Government ID",
      diploma: "Diploma / Certificate of Graduation",
      academic_record: "Transcript of Records / Grades",
      other_certificate: "Other Certificate",
      contract: "Contract",
      certificate: "Certificate",
      medical: "Medical Certificate",
      other: "Other",
    };
    return labels[type] ?? type.replaceAll("_", " ");
  }

  function renderUpdateDiff(oldData: Record<string, unknown>, newData: Record<string, unknown>) {
    const changes = getChangedFields(oldData, newData);
    if (changes.length === 0) return <p className="mt-1 text-xs text-gray-500">No tracked field changes.</p>;
    return (
      <div className="mt-2 space-y-1">
        {changes.map((change, idx) => (
          <div key={idx} className="text-xs text-gray-700">
            <span className="font-medium">{change.label}:</span>{" "}
            <span className="text-gray-400 line-through">{change.oldVal}</span>
            {" → "}
            <span className="font-medium text-gray-900">{change.newVal}</span>
          </div>
        ))}
      </div>
    );
  }

  async function handleDocumentUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    if (!allowedTypes.includes(file.type)) {
      setUploadError("Only PDF, DOC, and DOCX files are allowed.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("File size must be 5 MB or less.");
      return;
    }

    setUploadingDoc(true);
    setUploadError("");
    setUploadSuccess("");

    const filePath = `employees/${employeeId}/${crypto.randomUUID()}-${file.name}`;

    try {
      const { error: uploadError } = await supabase.storage
        .from("resumes")
        .upload(filePath, file, { upsert: false });

      if (uploadError) throw uploadError;

      const { error: insertError } = await supabase
        .from("hr1_applicant_documents")
        .insert({
          employee_id: employeeId,
          applicant_id: null,
          document_type: docType,
          original_filename: file.name,
          storage_path: filePath,
          mime_type: file.type,
          size_bytes: file.size,
          submission_status: "Submitted",
          verification_status: "Pending Verification",
        });

      if (insertError) {
        await supabase.storage.from("resumes").remove([filePath]);
        throw insertError;
      }

      setUploadSuccess("Document uploaded successfully.");
      // Refresh employee documents
      const { data: empDocRows } = await supabase
        .from("hr1_applicant_documents")
        .select("id, document_type, original_filename, mime_type, size_bytes, submission_status, verification_status, verification_remarks, created_at")
        .eq("employee_id", employeeId)
        .order("created_at", { ascending: false });
      setEmployeeDocuments((empDocRows ?? []) as EmployeeDocument[]);
    } catch (err: unknown) {
      setUploadError(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploadingDoc(false);
      event.target.value = "";
    }
  }

  const FIELD_LABELS: Record<string, string> = {
    manager_id: "Manager",
    department: "Department",
    job_position_id: "Job Position",
    status: "Status",
    date_hired: "Date Hired",
    employee_id_number: "Employee ID Number",
    first_name: "First Name",
    last_name: "Last Name",
    email: "Email",
    phone: "Phone",
    address: "Address",
    birthdate: "Birthdate",
    emergency_contact_name: "Emergency Contact Name",
    emergency_contact_phone: "Emergency Contact Phone",
    license_expiry_date: "License Expiry",
    medical_cert_expiry_date: "Medical Cert Expiry",
  };

  function formatDateTime(value: string) {
    if (!value) return "—";
    return new Date(value).toLocaleString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function formatValue(value: unknown): string {
    if (value === null || value === undefined) return "—";
    if (typeof value === "string") {
      if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
        try {
          return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-PH", {
            year: "numeric", month: "short", day: "numeric",
          });
        } catch {
          return value;
        }
      }
      return value;
    }
    return String(value);
  }

  function getChangedFields(oldData: Record<string, unknown> | null, newData: Record<string, unknown> | null): { label: string; oldVal: string; newVal: string }[] {
    if (!oldData || !newData) return [];
    const result: { label: string; oldVal: string; newVal: string }[] = [];
    for (const key of Object.keys(newData)) {
      if (key in oldData) {
        if (oldData[key] !== newData[key]) {
          result.push({
            label: FIELD_LABELS[key] ?? key.replaceAll("_", " "),
            oldVal: formatValue(oldData[key]),
            newVal: formatValue(newData[key]),
          });
        }
      }
    }
    return result;
  }

  function getDocumentTypeLabel(type: string) {
    const labels: Record<string, string> = {
      resume: "Resume / CV",
      government_id: "Government ID",
      diploma: "Diploma / Certificate of Graduation",
      academic_record: "Transcript of Records / Grades",
      other_certificate: "Other Certificate",
    };
    return labels[type] ?? type.replaceAll("_", " ");
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50/50 p-4">
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-8 shadow-sm ring-1 ring-gray-200/70">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#e5167e] border-t-transparent" />
          <p className="text-xs font-medium text-gray-500">
            Loading employee details...
          </p>
        </div>
      </main>
    );
  }

  if (error || !employee) {
    return (
      <main className="min-h-screen bg-gray-50/50 pb-12">

        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-12">
          <div className="rounded-2xl bg-white p-6 sm:p-8 shadow-sm ring-1 ring-gray-200/70 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>

            <h2 className="text-base sm:text-lg font-bold text-gray-900">
              Employee record not found
            </h2>

            <p className="mt-1 text-xs text-red-600">
              {error || "The requested employee record could not be found."}
            </p>

            <Link
              href="/recruitment-core-hub-dashboard/employees"
              className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-gray-100 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200 transition"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              Back to Employees
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50/50 pb-12">
      {/* Header */}

      {/* Content */}
      <div className="mx-auto max-w-4xl px-4 sm:px-6 pt-8">
        
        {/* Navigation Breadcrumb & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <Link
            href="/recruitment-core-hub-dashboard/employees"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 transition hover:text-gray-900"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            Back to Employees
          </Link>

          <Link
              href={`/recruitment-core-hub-dashboard/employees/edit/${employee.id}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#e5167e] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#d8177f] focus:ring-2 focus:ring-[#e5167e]/30"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Edit Employee
          </Link>
        </div>

        {/* Hero Banner Card */}
        <div className="mt-6 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-200/75">
          <div className="bg-gradient-to-r from-gray-900 to-gray-800 px-6 sm:px-8 py-6 text-white">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 font-bold text-white text-lg ring-1 ring-white/20 backdrop-blur-sm">
                  {employee.first_name[0]}{employee.last_name[0]}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                      {employee.first_name} {employee.last_name}
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${getStatusClass(
                        employee.status
                      )}`}
                    >
                      {employee.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-gray-300">
                    {employee.job_positions?.title || "No position assigned"} • {employee.department}
                  </p>
                </div>
              </div>

              <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-white/10">
                <p className="text-[10px] uppercase font-bold tracking-wider text-gray-400">
                  Employee ID
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold text-pink-300">
                  {employee.employee_id_number}
                </p>
              </div>
            </div>
          </div>

          <div className="divide-y divide-gray-100 p-6 sm:p-8">
            
            {/* Section: Personal Information */}
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-400">
                <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                Personal Information
              </div>

              <div className="mt-4 grid gap-4 sm:gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Employee ID
                  </p>
                  <p className="mt-1 text-xs font-semibold text-gray-900 font-mono">
                    {employee.employee_id_number}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Full Name
                  </p>
                  <p className="mt-1 text-xs font-semibold text-gray-900">
                    {employee.first_name} {employee.last_name}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Email Address
                  </p>
                  <a
                    href={`mailto:${employee.email}`}
                    className="mt-1 inline-block text-xs font-medium text-[#e5167e] hover:underline break-all"
                  >
                    {employee.email}
                  </a>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Phone Number
                  </p>
                  <p className="mt-1 text-xs font-medium text-gray-900">
                    {employee.phone}
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <p className="text-[11px] font-medium text-gray-500">
                    Residential Address
                  </p>
                  <p className="mt-1 text-xs text-gray-700 leading-relaxed">
                    {employee.address || "—"}
                  </p>
                </div>
              </div>
            </div>

            {/* Section: Employment Information */}
            <div className="pt-6 sm:pt-8 mt-6 sm:mt-8">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-400">
                <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 13V6a2 2 0 00-2-2h-5m-6 0H5a2 2 0 00-2 2v7m0 0h18" />
                </svg>
                Employment Information
              </div>

              <div className="mt-4 grid gap-4 sm:gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Job Position
                  </p>
                  <p className="mt-1 text-xs font-semibold text-gray-900">
                    {employee.job_positions?.title || "No position"}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Department
                  </p>
                  <div className="mt-1">
                    <span className="inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                      {employee.department}
                    </span>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Manager
                  </p>
                  <p className="mt-1 text-xs font-medium text-gray-900">
                    {employee.managers
                      ? `${employee.managers.first_name} ${employee.managers.last_name}`
                      : "No Manager Assigned"}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Date Hired
                  </p>
                  <p className="mt-1 text-xs font-medium text-gray-900">
                    {formatDate(employee.date_hired)}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Employment Status
                  </p>
                  <div className="mt-1">
                    <StatusBadge status={employee.status} />
                  </div>
                </div>
              </div>
            </div>

            {/* Section: Submitted Documents */}
            <div className="mt-6 border-t border-gray-100 pt-6 sm:mt-8 sm:pt-8">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Applicant Documents
                </h3>
                <p className="mt-1 text-xs text-gray-500">
                  Documents submitted by the linked applicant ({documents.length}).
                  </p>
                </div>
                {employee.applicant_id && (
                  <Link
                    href={`/recruitment-core-hub-dashboard/applicants/${employee.applicant_id}/edit`}
                    className="text-xs font-semibold text-[#e5167e] hover:underline"
                  >
                    Open Applicant Profile
                  </Link>
                )}
              </div>

              {documentsLoading ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">Loading submitted files…</p>
              ) : documentsError ? (
                <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">{documentsError}</p>
              ) : !employee.applicant_id ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">
                  This employee record is not linked to an applicant record, so no submitted application files can be shown here.
                </p>
              ) : documents.length === 0 ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">No files have been submitted for the linked applicant.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {documents.map((document) => (
                    <article key={document.id} className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="break-all text-xs font-semibold text-gray-900">{document.original_filename}</p>
                        <p className="mt-1 text-[11px] text-gray-500">
                          {getDocumentTypeLabel(document.document_type)} · {document.mime_type} · {formatFileSize(document.size_bytes)} · Submitted {formatDate(document.created_at.slice(0, 10))}
                        </p>
                        <p className="mt-1 text-[11px] font-medium text-gray-600">
                          {document.submission_status} · {document.verification_status}
                          {document.verification_remarks ? ` · ${document.verification_remarks}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-4 text-xs font-semibold">
                        <a
                          href={`/api/hr1/applicants/${employee.applicant_id}/resume?document=${encodeURIComponent(document.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 hover:underline"
                        >
                          View
                        </a>
                        <a
                          href={`/api/hr1/applicants/${employee.applicant_id}/resume?document=${encodeURIComponent(document.id)}&download=1`}
                          className="text-blue-700 hover:underline"
                        >
                          Download
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* Section: Employee Documents / 201 File */}
            <div className="mt-6 border-t border-gray-100 pt-6 sm:mt-8 sm:pt-8">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                    Employee Documents / 201 File
                  </h3>
                  <p className="mt-1 text-xs text-gray-500">
                    HR-uploaded documents for this employee ({employeeDocuments.length}).
                  </p>
                </div>
              </div>

              {/* Upload Section */}
              <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50/50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700"
                  >
                    <option value="contract">Contract</option>
                    <option value="government_id">Government ID</option>
                    <option value="certificate">Certificate</option>
                    <option value="medical">Medical Certificate</option>
                    <option value="other">Other</option>
                  </select>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#e5167e] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#d8177f]">
                    {uploadingDoc ? "Uploading..." : "Upload Document"}
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={handleDocumentUpload}
                      disabled={uploadingDoc}
                      className="hidden"
                    />
                  </label>
                </div>
                {uploadError && (
                  <p role="alert" className="mt-2 text-xs text-red-600">{uploadError}</p>
                )}
                {uploadSuccess && (
                  <p className="mt-2 text-xs text-emerald-600">{uploadSuccess}</p>
                )}
                <p className="mt-2 text-[11px] text-gray-400">PDF, DOC, or DOCX. Maximum 5 MB.</p>
              </div>

              {employeeDocsLoading ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">Loading employee documents...</p>
              ) : employeeDocsError ? (
                <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">{employeeDocsError}</p>
              ) : employeeDocuments.length === 0 ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">No employee documents uploaded yet.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {employeeDocuments.map((doc) => (
                    <article key={doc.id} className="flex flex-col gap-3 rounded-xl border border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="break-all text-xs font-semibold text-gray-900">{doc.original_filename}</p>
                        <p className="mt-1 text-[11px] text-gray-500">
                          {getDocumentTypeLabel(doc.document_type)} · {doc.mime_type} · {formatFileSize(doc.size_bytes)} · Uploaded {formatDate(doc.created_at.slice(0, 10))}
                        </p>
                        <p className="mt-1 text-[11px] font-medium text-gray-600">
                          {doc.submission_status} · {doc.verification_status}
                          {doc.verification_remarks ? ` · ${doc.verification_remarks}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-4 text-xs font-semibold">
                        <a
                          href={`/api/hr1/employees/${employeeId}/documents/${doc.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 hover:underline"
                        >
                          View
                        </a>
                        <a
                          href={`/api/hr1/employees/${employeeId}/documents/${doc.id}?download=1`}
                          className="text-blue-700 hover:underline"
                        >
                          Download
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* Section: Emergency Contact */}
            <div className="pt-6 sm:pt-8 mt-6 sm:mt-8">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-400">
                <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                </svg>
                Emergency Contact
              </div>

              <div className="mt-4 grid gap-4 sm:gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Contact Name
                  </p>
                  <p className="mt-1 text-xs font-medium text-gray-900">
                    {employee.emergency_contact_name || "—"}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-gray-500">
                    Contact Phone
                  </p>
                  <p className="mt-1 text-xs font-medium text-gray-900">
                    {employee.emergency_contact_phone || "—"}
                  </p>
                </div>
              </div>
            </div>

            {/* Section: License & Medical Expiry */}
            <div className="mt-6 border-t border-gray-100 pt-6 sm:mt-8 sm:pt-8">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-400">
                <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                License & Medical Certificate
              </div>
              <div className="mt-4 grid gap-4 sm:gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium text-gray-500">Driver&apos;s License Expiry</p>
                  <div className="mt-1 flex items-center gap-2">
                    <p className="text-xs font-medium text-gray-900">
                      {employee.license_expiry_date ? formatDate(employee.license_expiry_date) : "Not Provided"}
                    </p>
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${getExpiryStatus(employee.license_expiry_date).className}`}>
                      {getExpiryStatus(employee.license_expiry_date).label}
                    </span>
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-gray-500">Medical Certificate Expiry</p>
                  <div className="mt-1 flex items-center gap-2">
                    <p className="text-xs font-medium text-gray-900">
                      {employee.medical_cert_expiry_date ? formatDate(employee.medical_cert_expiry_date) : "Not Provided"}
                    </p>
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${getExpiryStatus(employee.medical_cert_expiry_date).className}`}>
                      {getExpiryStatus(employee.medical_cert_expiry_date).label}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Section: Employee History Timeline */}
            <div className="mt-6 border-t border-gray-100 pt-6 sm:mt-8 sm:pt-8">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-400">
                <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Employee History Timeline
              </div>

              {historyLoading ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">Loading history...</p>
              ) : historyError ? (
                <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">{historyError}</p>
              ) : history.length === 0 ? (
                <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">No history records found for this employee.</p>
              ) : (
                <div className="mt-4 space-y-4">
                  {history.map((entry) => (
                    <div key={entry.id} className="relative border-l-2 border-[#e5167e]/30 pl-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          entry.action_type === "INSERT" ? "bg-emerald-50 text-emerald-700" :
                          entry.action_type === "UPDATE" ? "bg-blue-50 text-blue-700" :
                          entry.action_type === "DELETE" ? "bg-rose-50 text-rose-700" :
                          "bg-gray-100 text-gray-600"
                        }`}>
                          {entry.action_type}
                        </span>
                        <span className="text-[11px] text-gray-500">{formatDateTime(entry.changed_at)}</span>
                      </div>

                      {entry.action_type === "INSERT" && entry.new_data && (
                        <p className="mt-1 text-xs text-gray-600">Employee record created.</p>
                      )}

                      {entry.action_type === "UPDATE" && entry.old_data && entry.new_data && renderUpdateDiff(entry.old_data, entry.new_data)}

                      {entry.action_type === "DELETE" && entry.old_data && (
                        <p className="mt-1 text-xs text-gray-600">Employee record deleted.</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        </div>

      </div>
    </main>
  );
}