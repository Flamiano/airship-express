"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";

type JobPosition = {
  id: string;
  title: string;
  department: string;
  description: string;
  requirements: string;
  is_active: boolean;
  manpower_request_id: string | null;
  posting_status: string | null;
};

type FormState = {
  title: string;
  department: string;
  description: string;
  requirements: string;
};

const emptyForm: FormState = {
  title: "",
  department: "",
  description: "",
  requirements: "",
};

export default function JobPositionsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [positions, setPositions] = useState<JobPosition[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [assignedCount, setAssignedCount] = useState<number | null>(null);
  const [assignmentError, setAssignmentError] = useState(false);
  const [impactAcknowledged, setImpactAcknowledged] = useState(false);

  const loadPositions = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data, error: loadError } = await supabase
      .from("hr1_job_positions")
      .select("id, title, department, description, requirements, is_active, manpower_request_id, posting_status")
      .order("title", { ascending: true });

    if (loadError) {
      console.error("JOB POSITIONS LOAD ERROR:", loadError);
      setError(loadError.message || "Unable to load job positions.");
      setPositions([]);
      setLoading(false);
      return;
    }

    setPositions((data ?? []) as JobPosition[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPositions();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPositions]);

  async function loadAssignedCount(positionId: string) {
    setAssignmentError(false);
    const { count, error: countError } = await supabase
      .from("hr1_employees")
      .select("id", { count: "exact", head: true })
      .eq("job_position_id", positionId);

    if (countError) {
      console.error("ASSIGNED EMPLOYEES COUNT ERROR:", countError);
      setAssignedCount(null);
      setAssignmentError(true);
      return;
    }
    setAssignedCount(count ?? 0);
  }

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    setAssignedCount(null);
    setAssignmentError(false);
    setImpactAcknowledged(false);
  }

  function startEdit(position: JobPosition) {
    if (position.manpower_request_id) return;
    setError(null);
    setSuccess(null);
    setEditingId(position.id);
    setImpactAcknowledged(false);
    setAssignmentError(false);
    setAssignedCount(null);
    setForm({
      title: position.title ?? "",
      department: position.department ?? "",
      description: position.description ?? "",
      requirements: position.requirements ?? "",
    });
    setImpactAcknowledged(false);
    setShowForm(true);
    void loadAssignedCount(position.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function validateForm(): string | null {
    if (!form.title.trim()) return "Position title is required.";
    if (!form.department.trim()) return "Department is required.";
    if (!form.description.trim()) return "Description is required.";
    if (!form.requirements.trim()) return "Requirements is required.";

    if (editingId) {
      const editing = positions.find((p) => p.id === editingId);
      if (editing && editing.manpower_request_id) {
        return "Recruitment-linked positions cannot be edited.";
      }
    }

    // duplicate check among standalone positions in same department (case-insensitive)
    const duplicate = positions.find((p) => {
      if (editingId && p.id === editingId) return false;
      if (p.manpower_request_id) return false;
      return (
        p.department.trim().toLowerCase() === form.department.trim().toLowerCase() &&
        p.title.trim().toLowerCase() === form.title.trim().toLowerCase()
      );
    });
    if (duplicate) return "A standalone position with this title already exists in this department.";

    return null;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    // If editing and assignments exist, require impact acknowledgment before changing title/department
    if (editingId) {
      const original = positions.find((p) => p.id === editingId);
      const titleChanged = original && original.title.trim() !== form.title.trim();
      const deptChanged = original && original.department.trim() !== form.department.trim();

      if (assignmentError && (titleChanged || deptChanged)) {
        setError("Employee assignments could not be verified. Please retry before changing title or department.");
        setSaving(false);
        return;
      }

      if (assignedCount !== null && assignedCount > 0 && (titleChanged || deptChanged) && !impactAcknowledged) {
        setError("Employees are assigned to this position. Acknowledge the impact before changing title or department.");
        setSaving(false);
        return;
      }
    }

    setSaving(true);

    if (editingId) {
      const { data: updatedRows, error: updateError } = await supabase
        .from("hr1_job_positions")
        .update({
          title: form.title.trim(),
          department: form.department.trim(),
          description: form.description.trim(),
          requirements: form.requirements.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", editingId)
        .is("manpower_request_id", null)
        .select("id");

      if (updateError) {
        console.error("JOB POSITION UPDATE ERROR:", updateError);
        setError(updateError.message || "Unable to update job position.");
        setSaving(false);
        return;
      }

      if (!updatedRows || updatedRows.length === 0) {
        setError("Position not found or no longer editable. Please refresh the list.");
        setSaving(false);
        return;
      }
      setSuccess("Job position updated successfully.");
    } else {
      const { error: insertError } = await supabase
        .from("hr1_job_positions")
        .insert({
          title: form.title.trim(),
          department: form.department.trim(),
          description: form.description.trim(),
          requirements: form.requirements.trim(),
          manpower_request_id: null,
          posting_status: "Legacy",
          is_active: true,
        });

      if (insertError) {
        console.error("JOB POSITION INSERT ERROR:", insertError);
        setError(insertError.message || "Unable to add job position.");
        setSaving(false);
        return;
      }
      setSuccess("Job position added successfully.");
    }

    resetForm();
    await loadPositions();
    setSaving(false);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#e5167e]">Core Human Capital Management</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Job Position Management</h1>
          <p className="mt-2 text-sm text-gray-500">
            Manage standalone HR1 job position master records. Recruitment-linked positions remain read-only.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setSuccess(null);
              if (showForm && !editingId) {
                resetForm();
              } else {
                resetForm();
                setShowForm(true);
              }
            }}
            className="inline-flex w-fit rounded-lg bg-[#e5167e] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#c01268]"
          >
            {showForm && !editingId ? "Cancel" : "Add Position"}
          </button>
          <button
            type="button"
            onClick={() => void loadPositions()}
            className="inline-flex w-fit rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:border-[#e5167e] hover:text-[#e5167e]"
          >
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          {success}
        </div>
      )}

      {showForm && (
        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-gray-900">{editingId ? "Edit Job Position" : "Add Job Position"}</h2>
          <p className="mt-1 text-sm text-gray-500">
            {editingId
              ? "Update the selected standalone job position."
              : "Create a new standalone job position master record."}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 grid gap-4 md:grid-cols-2">
            <label className="space-y-2 text-sm font-medium text-gray-700">
              Position Title <span className="text-rose-500">*</span>
              <input
                required
                value={form.title}
                onChange={(e) => setForm((c) => ({ ...c, title: e.target.value }))}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
                maxLength={150}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-gray-700">
              Department <span className="text-rose-500">*</span>
              <input
                required
                value={form.department}
                onChange={(e) => setForm((c) => ({ ...c, department: e.target.value }))}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
                maxLength={150}
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-gray-700 md:col-span-2">
              Description <span className="text-rose-500">*</span>
              <textarea
                required
                rows={3}
                value={form.description}
                onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
              />
            </label>
            <label className="space-y-2 text-sm font-medium text-gray-700 md:col-span-2">
              Requirements <span className="text-rose-500">*</span>
              <textarea
                required
                rows={3}
                value={form.requirements}
                onChange={(e) => setForm((c) => ({ ...c, requirements: e.target.value }))}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
              />
            </label>

            {editingId && assignedCount !== null && assignedCount > 0 && (
              <div className="md:col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                <p className="font-semibold">{assignedCount} employee(s) are assigned to this position.</p>
                <p className="mt-1">Changing title or department may be disruptive. Review the impact before proceeding.</p>
                <label className="mt-3 flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={impactAcknowledged}
                    onChange={(e) => setImpactAcknowledged(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-[#e5167e] focus:ring-[#e5167e]"
                  />
                  I understand the impact of changing title or department
                </label>
              </div>
            )}

            {assignmentError && (
              <div className="md:col-span-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                Employee assignments could not be verified. Please retry before changing title or department.
              </div>
            )}
            <div className="md:col-span-2 flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#e5167e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#c01268] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? "Saving..." : editingId ? "Save Changes" : "Add Position"}
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:border-gray-400"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 p-5">
          <h2 className="text-lg font-bold text-gray-900">Job Position List</h2>
          <p className="mt-1 text-sm text-gray-500">View and manage standalone job positions. Recruitment-linked positions are read-only.</p>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-gray-500">Loading job positions...</div>
        ) : positions.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-gray-700">No job positions found.</p>
            <p className="mt-1 text-xs text-gray-500">Add a standalone position using the button above.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-5 py-4">Position Title</th>
                  <th className="px-5 py-4">Department</th>
                  <th className="px-5 py-4">Description</th>
                  <th className="px-5 py-4">Requirements</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4">Position Type</th>
                  <th className="px-5 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {positions.map((position) => {
                  const isLinked = Boolean(position.manpower_request_id);
                  return (
                    <tr key={position.id} className="align-top hover:bg-gray-50/60">
                      <td className="px-5 py-4 font-semibold text-gray-900">{position.title}</td>
                      <td className="px-5 py-4 text-gray-700">{position.department}</td>
                      <td className="px-5 py-4 text-gray-600">
                        <span className="line-clamp-3 whitespace-pre-wrap">{position.description || "—"}</span>
                      </td>
                      <td className="px-5 py-4 text-gray-600">
                        <span className="line-clamp-3 whitespace-pre-wrap">{position.requirements || "—"}</span>
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                            position.is_active
                              ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                              : "bg-gray-100 text-gray-700 ring-gray-500/20"
                          }`}
                        >
                          {position.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        {isLinked ? (
                          <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-600/20">
                            Recruitment-linked
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700 ring-1 ring-inset ring-gray-500/20">
                            Standalone
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          {isLinked ? (
                            <span className="text-xs text-gray-400">Read-only</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startEdit(position)}
                              className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 hover:border-[#e5167e] hover:text-[#e5167e]"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
