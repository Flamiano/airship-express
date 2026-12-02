"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/app/(hr-dashboard)/supabase/client";

type Department = {
  id: string;
  department_code: string;
  name: string;
  description: string | null;
  parent_department_id: string | null;
  is_active: boolean;
  created_at?: string | null;
  updated_at?: string | null;
};

type DepartmentFormState = {
  department_code: string;
  name: string;
  description: string;
  parent_department_id: string;
  is_active: boolean;
};

const emptyForm: DepartmentFormState = {
  department_code: "",
  name: "",
  description: "",
  parent_department_id: "",
  is_active: true,
};

function normalizeCode(value: string) {
  return value.trim().toUpperCase();
}

function formatSupabaseError(error: { message?: string; code?: string; details?: string; hint?: string } | null | undefined, fallback: string) {
  if (!error) return fallback;
  if (error.code === "23505") {
    return "Department code must be unique. A department with this code already exists.";
  }
  if (error.code === "23514") {
    return "Invalid parent department selection.";
  }
  if (error.code === "42P01") {
    return "The hr1_departments table was not found. Apply the HR1 departments migration in the database, then try again.";
  }
  const parts = [error.message, error.details, error.hint, error.code ? `Code: ${error.code}` : ""].filter(Boolean);
  return parts.join(" | ") || fallback;
}

export default function DepartmentsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState<DepartmentFormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOriginalParentId, setEditingOriginalParentId] = useState<string | null>(null);

  const departmentById = useMemo(() => {
    const map = new Map<string, Department>();
    for (const department of departments) map.set(department.id, department);
    return map;
  }, [departments]);

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data, error: loadError } = await supabase
      .from("hr1_departments")
      .select("id, department_code, name, description, parent_department_id, is_active, created_at, updated_at")
      .order("name", { ascending: true });

    if (loadError) {
      console.error("DEPARTMENTS LOAD ERROR:", loadError);
      setError(formatSupabaseError(loadError, "Unable to load departments."));
      setDepartments([]);
      setLoading(false);
      return;
    }

    setDepartments((data ?? []) as Department[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDepartments();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadDepartments]);

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
    setEditingOriginalParentId(null);
  }

  function startEdit(department: Department) {
    setError(null);
    setSuccess(null);
    setEditingId(department.id);
    setEditingOriginalParentId(department.parent_department_id ?? null);
    setForm({
      department_code: department.department_code ?? "",
      name: department.name ?? "",
      description: department.description ?? "",
      parent_department_id: department.parent_department_id ?? "",
      is_active: department.is_active !== false,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function validateForm(
    nextForm: DepartmentFormState,
    currentEditingId: string | null,
    originalParentId: string | null
  ): string | null {
    const code = normalizeCode(nextForm.department_code);
    const name = nextForm.name.trim();

    if (!code) return "Department code is required.";
    if (!name) return "Department name is required.";

    if (currentEditingId && nextForm.parent_department_id === currentEditingId) {
      return "A department cannot select itself as its parent.";
    }

    if (nextForm.parent_department_id) {
      const parent = departmentById.get(nextForm.parent_department_id);
      if (!parent) {
        return "Selected parent department was not found. Refresh and try again.";
      }
      const isPreservedCurrentParent =
        currentEditingId !== null && nextForm.parent_department_id === originalParentId;
      if (!parent.is_active && !isPreservedCurrentParent) {
        return "Inactive departments cannot be selected as a new parent.";
      }
      if (currentEditingId && parent.id === currentEditingId) {
        return "A department cannot select itself as its parent.";
      }
    }

    const duplicate = departments.find(
      (department) =>
        normalizeCode(department.department_code) === code &&
        department.id !== currentEditingId
    );
    if (duplicate) {
      return "Department code must be unique. A department with this code already exists.";
    }

    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const validationError = validateForm(form, editingId, editingOriginalParentId);
    if (validationError) {
      setError(validationError);
      return;
    }

    const payload = {
      department_code: normalizeCode(form.department_code),
      name: form.name.trim(),
      description: form.description.trim() ? form.description.trim() : null,
      parent_department_id: form.parent_department_id || null,
      is_active: form.is_active,
      updated_at: new Date().toISOString(),
    };

    setSaving(true);

    if (editingId) {
      const { error: updateError } = await supabase
        .from("hr1_departments")
        .update(payload)
        .eq("id", editingId);

      if (updateError) {
        console.error("DEPARTMENT UPDATE ERROR:", updateError);
        setError(formatSupabaseError(updateError, "Unable to update department."));
        setSaving(false);
        return;
      }

      setSuccess("Department updated successfully.");
    } else {
      const { error: insertError } = await supabase
        .from("hr1_departments")
        .insert(payload);

      if (insertError) {
        console.error("DEPARTMENT INSERT ERROR:", insertError);
        setError(formatSupabaseError(insertError, "Unable to add department."));
        setSaving(false);
        return;
      }

      setSuccess("Department added successfully.");
    }

    resetForm();
    await loadDepartments();
    setSaving(false);
  }

  async function toggleActive(department: Department) {
    setError(null);
    setSuccess(null);
    setTogglingId(department.id);

    const nextActive = !department.is_active;
    const { error: updateError } = await supabase
      .from("hr1_departments")
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq("id", department.id);

    if (updateError) {
      console.error("DEPARTMENT STATUS TOGGLE ERROR:", updateError);
      setError(formatSupabaseError(updateError, "Unable to update department status."));
      setTogglingId(null);
      return;
    }

    setSuccess(nextActive ? "Department activated." : "Department deactivated.");
    await loadDepartments();
    setTogglingId(null);
  }

  const parentOptions = useMemo(() => {
    return departments.filter((department) => {
      if (editingId && department.id === editingId) return false;
      if (department.is_active) return true;
      if (editingId && editingOriginalParentId && department.id === editingOriginalParentId) {
        return true;
      }
      return false;
    });
  }, [departments, editingId, editingOriginalParentId]);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#e5167e]">Core Human Capital Management</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Department Management</h1>
          <p className="mt-2 text-sm text-gray-500">
            Manage HR1 department master records. This module does not modify existing employee, job-position, or recruitment department text fields.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadDepartments()}
          className="inline-flex w-fit rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:border-[#e5167e] hover:text-[#e5167e]"
        >
          Refresh
        </button>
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

      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{editingId ? "Edit Department" : "Add Department"}</h2>
            <p className="mt-1 text-sm text-gray-500">
              {editingId ? "Update the selected department record." : "Create a new department master record."}
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                resetForm();
                setError(null);
                setSuccess(null);
              }}
              className="inline-flex w-fit rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:border-gray-400"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="space-y-2 text-sm font-medium text-gray-700">
            Department Code <span className="text-rose-500">*</span>
            <input
              required
              value={form.department_code}
              onChange={(e) => setForm((current) => ({ ...current, department_code: e.target.value }))}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
              placeholder="e.g. HR, OPS, FIN"
              maxLength={50}
            />
          </label>

          <label className="space-y-2 text-sm font-medium text-gray-700">
            Department Name <span className="text-rose-500">*</span>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((current) => ({ ...current, name: e.target.value }))}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
              placeholder="e.g. Human Resources"
              maxLength={150}
            />
          </label>

          <label className="space-y-2 text-sm font-medium text-gray-700 md:col-span-2">
            Description
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((current) => ({ ...current, description: e.target.value }))}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
              placeholder="Optional description of the department's purpose."
              maxLength={1000}
            />
          </label>

            <label className="space-y-2 text-sm font-medium text-gray-700">
              Parent Department
              <select
                value={form.parent_department_id}
                onChange={(e) => setForm((current) => ({ ...current, parent_department_id: e.target.value }))}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-normal text-gray-900 focus:border-[#e5167e] focus:outline-none focus:ring-1 focus:ring-[#e5167e]"
              >
                <option value="">None</option>
                {parentOptions.map((department) => {
                  const isInactiveCurrentParent =
                    editingId !== null &&
                    department.id === editingOriginalParentId &&
                    !department.is_active;
                  return (
                    <option key={department.id} value={department.id}>
                      {department.name} ({department.department_code})
                      {isInactiveCurrentParent ? " — Inactive (current parent)" : ""}
                    </option>
                  );
                })}
              </select>
              <p className="text-xs font-normal text-gray-500">
                Only active departments can be selected as a new parent. A department cannot select itself. If the
                current parent is inactive, it remains assigned unless you change or remove it.
              </p>
            </label>

          <label className="space-y-2 text-sm font-medium text-gray-700">
            Active Status
            <div className="flex h-[42px] items-center gap-3 rounded-lg border border-gray-300 px-4">
              <input
                id="is_active"
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm((current) => ({ ...current, is_active: e.target.checked }))}
                className="h-4 w-4 rounded border-gray-300 text-[#e5167e] focus:ring-[#e5167e]"
              />
              <label htmlFor="is_active" className="text-sm font-normal text-gray-700">
                {form.is_active ? "Active" : "Inactive"}
              </label>
            </div>
            <p className="text-xs font-normal text-gray-500">Inactive departments remain in the list but cannot be chosen as a new parent.</p>
          </label>

          <div className="md:col-span-2 flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#e5167e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#c01268] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Saving..." : editingId ? "Save Changes" : "Add Department"}
            </button>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setError(null);
                setSuccess(null);
              }}
              className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-semibold text-gray-700 hover:border-gray-400"
            >
              Clear
            </button>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 p-5">
          <h2 className="text-lg font-bold text-gray-900">Department List</h2>
          <p className="mt-1 text-sm text-gray-500">View, edit, and activate or deactivate department records.</p>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-gray-500">Loading departments...</div>
        ) : departments.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-gray-700">No departments found.</p>
            <p className="mt-1 text-xs text-gray-500">Add a department using the form above to create the first HR1 department master record.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-5 py-4">Code</th>
                  <th className="px-5 py-4">Name</th>
                  <th className="px-5 py-4">Description</th>
                  <th className="px-5 py-4">Parent Department</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {departments.map((department) => {
                  const parent = department.parent_department_id ? departmentById.get(department.parent_department_id) : null;
                  const isToggling = togglingId === department.id;
                  return (
                    <tr key={department.id} className="align-top hover:bg-gray-50/60">
                      <td className="px-5 py-4 font-semibold text-gray-900">{department.department_code}</td>
                      <td className="px-5 py-4 text-gray-900">{department.name}</td>
                      <td className="px-5 py-4 text-gray-600">
                        <span className="line-clamp-3 whitespace-pre-wrap">{department.description || "—"}</span>
                      </td>
                      <td className="px-5 py-4 text-gray-700">
                        {parent ? (
                          <span>{parent.name} <span className="text-gray-400">({parent.department_code})</span></span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                            department.is_active
                              ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                              : "bg-gray-100 text-gray-700 ring-gray-500/20"
                          }`}
                        >
                          {department.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(department)}
                            className="rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 hover:border-[#e5167e] hover:text-[#e5167e]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => void toggleActive(department)}
                            className={`rounded-lg border px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
                              department.is_active
                                ? "border-amber-300 text-amber-700 hover:bg-amber-50"
                                : "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                            }`}
                          >
                            {isToggling ? "Updating..." : department.is_active ? "Deactivate" : "Activate"}
                          </button>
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
