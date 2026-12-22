"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  CircleAlert,
  Edit3,
  History,
  KeyRound,
  Loader2,
  Mail,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";
import { fetchJson } from "../../../../lib/api";
import {
  DEPARTMENT_AUDIT_ACTION_LABELS,
  isValidGmailAddress,
} from "../../../../lib/departmentAccounts";

type DepartmentRow = {
  id: string;
  code: string;
  name: string;
  contact_email: string | null;
  contact_phone: string | null;
  is_active: boolean;
};

type DepartmentAccountRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  job_position: string | null;
  role: string;
  department_id: string | null;
  department_name: string;
  is_active: boolean;
  portal_access_enabled: boolean;
  must_change_password: boolean;
  password_changed_at: string | null;
  last_sign_in_at: string | null;
  created_at: string | null;
  account_status: string;
};

type AuditLogRow = {
  id: string;
  action: string;
  email: string | null;
  department_name: string | null;
  actor_email: string;
  created_at: string;
};

type PanelTab = "accounts" | "register" | "audit";

function statusBadgeClass(status: string): string {
  if (status === "Active") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "Pending Password Change") return "border-amber-200 bg-amber-50 text-amber-800";
  if (status === "Access Disabled") return "border-slate-200 bg-slate-100 text-slate-700";
  return "border-rose-200 bg-rose-50 text-rose-700";
}

function fmtDate(val: string | null | undefined): string {
  if (!val) return "Never";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function DepartmentAccountManagementPanel() {
  const [tab, setTab] = useState<PanelTab>("accounts");
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [accounts, setAccounts] = useState<DepartmentAccountRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [auditSearch, setAuditSearch] = useState("");

  // Registration form
  const [createNewDept, setCreateNewDept] = useState(false);
  const [selectedDeptId, setSelectedDeptId] = useState("");
  const [deptCode, setDeptCode] = useState("");
  const [deptName, setDeptName] = useState("");
  const [gmail, setGmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [jobPosition, setJobPosition] = useState("Department Delivery Requester");
  const [submitting, setSubmitting] = useState(false);

  // Edit access modal
  const [editing, setEditing] = useState<DepartmentAccountRow | null>(null);
  const [editDeptId, setEditDeptId] = useState("");
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editJob, setEditJob] = useState("");
  const [editPortalEnabled, setEditPortalEnabled] = useState(true);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const res = (await fetchJson("/api/admin/department-accounts", {
        cache: "no-store",
      })) as {
        departments?: DepartmentRow[];
        accounts?: DepartmentAccountRow[];
        auditLogs?: AuditLogRow[];
        emailConfigured?: boolean;
      };
      const deptList = Array.isArray(res.departments) ? res.departments : [];
      setDepartments(deptList);
      setAccounts(Array.isArray(res.accounts) ? res.accounts : []);
      setAuditLogs(Array.isArray(res.auditLogs) ? res.auditLogs : []);
      setEmailConfigured(res.emailConfigured !== false);
      setSelectedDeptId((prev) => prev || deptList.find((d) => d.is_active)?.id || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load department accounts.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const kpis = useMemo(() => {
    const active = accounts.filter((a) => a.account_status === "Active").length;
    const pendingPw = accounts.filter((a) => a.must_change_password && a.is_active).length;
    const deactivated = accounts.filter((a) => !a.is_active).length;
    return { total: accounts.length, active, pendingPw, deactivated };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (deptFilter !== "all" && a.department_id !== deptFilter) return false;
      if (statusFilter !== "all" && a.account_status !== statusFilter) return false;
      if (!q) return true;
      return [a.email, a.full_name, a.department_name, a.job_position, a.account_status]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [accounts, search, deptFilter, statusFilter]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((l) =>
      [l.action, DEPARTMENT_AUDIT_ACTION_LABELS[l.action], l.email, l.department_name, l.actor_email]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [auditLogs, auditSearch]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");

    if (!isValidGmailAddress(gmail)) {
      setError("Enter a valid official Gmail address ending in @gmail.com.");
      return;
    }
    if (!fullName.trim()) {
      setError("Contact person / account display name is required.");
      return;
    }
    if (createNewDept && (!deptCode.trim() || !deptName.trim())) {
      setError("Enter both the department code and department name.");
      return;
    }
    if (!createNewDept && !selectedDeptId) {
      setError("Select an active department.");
      return;
    }

    setSubmitting(true);
    try {
      const res = (await fetchJson("/api/admin/department-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          create_new_department: createNewDept,
          department_id: createNewDept ? undefined : selectedDeptId,
          department_code: createNewDept ? deptCode.trim().toUpperCase() : undefined,
          department_name: createNewDept ? deptName.trim() : undefined,
          email: gmail.trim().toLowerCase(),
          full_name: fullName.trim(),
          phone: phone.trim(),
          job_position: jobPosition.trim(),
        }),
      })) as { message?: string };
      setNotice(res.message || "Department account registered and credentials sent via Gmail.");
      setGmail("");
      setFullName("");
      setPhone("");
      setDeptCode("");
      setDeptName("");
      setCreateNewDept(false);
      await loadData(true);
      setTab("accounts");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to register department account.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (acc: DepartmentAccountRow) => {
    const nextActive = !acc.is_active;
    const confirmed = window.confirm(
      `${nextActive ? "Activate" : "Deactivate"} portal access for ${acc.full_name} (${acc.email})?`
    );
    if (!confirmed) return;
    setBusyId(acc.id);
    setError("");
    setNotice("");
    try {
      const res = (await fetchJson(`/api/admin/department-accounts/${encodeURIComponent(acc.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_status", active: nextActive }),
      })) as { message?: string };
      setNotice(res.message || "Account status updated.");
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update account status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResetTempPassword = async (acc: DepartmentAccountRow) => {
    const confirmed = window.confirm(
      `Generate a new temporary password and send it via Gmail to ${acc.email}? The user will be required to change it on their next login.`
    );
    if (!confirmed) return;
    setBusyId(acc.id);
    setError("");
    setNotice("");
    try {
      const res = (await fetchJson(`/api/admin/department-accounts/${encodeURIComponent(acc.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_temp_password" }),
      })) as { message?: string };
      setNotice(res.message || "Temporary password emailed.");
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to issue temporary password.");
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (acc: DepartmentAccountRow) => {
    setEditing(acc);
    setEditDeptId(acc.department_id || "");
    setEditName(acc.full_name);
    setEditPhone(acc.phone || "");
    setEditJob(acc.job_position || "");
    setEditPortalEnabled(acc.portal_access_enabled);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusyId(editing.id);
    setError("");
    setNotice("");
    try {
      const res = (await fetchJson(`/api/admin/department-accounts/${encodeURIComponent(editing.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_access",
          department_id: editDeptId,
          full_name: editName.trim(),
          phone: editPhone.trim(),
          job_position: editJob.trim(),
          portal_access_enabled: editPortalEnabled,
        }),
      })) as { message?: string };
      setNotice(res.message || "Department access updated.");
      setEditing(null);
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update department access.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-pink-100 bg-white p-4 shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Building2 className="h-5 w-5 text-[#c2185b]" />
            <h2 className="text-lg font-black text-slate-900">Department Account Management</h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                emailConfigured
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              <Mail className="h-3 w-3" />
              {emailConfigured ? "Gmail SMTP Ready" : "SMTP Not Configured"}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Register official department Gmail accounts for the Delivery Request Portal. Temporary passwords are auto-generated, emailed securely, and must be changed on first sign-in.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData(true)}
          disabled={refreshing}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50 px-3 text-xs font-bold text-[#c2185b] hover:bg-pink-100 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Alerts */}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          { label: "Total Accounts", value: kpis.total, tone: "border-pink-100 bg-white text-slate-900" },
          { label: "Active", value: kpis.active, tone: "border-emerald-200 bg-emerald-50/50 text-emerald-800" },
          { label: "Temp PW Pending", value: kpis.pendingPw, tone: "border-amber-200 bg-amber-50/50 text-amber-800" },
          { label: "Deactivated", value: kpis.deactivated, tone: "border-rose-200 bg-rose-50/50 text-rose-800" },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border px-3.5 py-2.5 ${card.tone}`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{card.label}</p>
            <p className="mt-0.5 text-xl font-black tabular-nums">{loading ? "—" : card.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div role="tablist" className="flex flex-wrap gap-1 rounded-xl border border-pink-100 bg-white p-1">
        {(
          [
            { id: "accounts", label: `Accounts (${accounts.length})`, icon: ShieldCheck },
            { id: "register", label: "Register Department", icon: UserPlus },
            { id: "audit", label: `Audit Logs (${auditLogs.length})`, icon: History },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === id ? "bg-[#c2185b] text-white" : "text-slate-600 hover:bg-pink-50 hover:text-[#c2185b]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === "accounts" && (
        <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-sm">
          <div className="flex flex-wrap items-center gap-2 border-b border-pink-100 bg-[#fffafd] px-3 py-2.5">
            <label className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search department, Gmail, contact…"
                className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2.5 text-xs outline-none focus:border-[#c2185b]"
              />
            </label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 rounded-lg border border-pink-200 bg-white px-2 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Pending Password Change">Pending Password Change</option>
              <option value="Access Disabled">Access Disabled</option>
              <option value="Deactivated">Deactivated</option>
            </select>
          </div>

          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="sticky top-0 border-b border-pink-100 bg-[#fff7fb] text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Department</th>
                  <th className="px-3 py-2.5">Official Gmail</th>
                  <th className="px-3 py-2.5">Contact Person</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Last Sign-In</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pink-50">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#c2185b]" />
                    </td>
                  </tr>
                ) : filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                      No department portal accounts found. Use <strong>Register Department</strong> to create one.
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-pink-50/35">
                      <td className="px-3 py-2.5 font-bold text-slate-900">{acc.department_name}</td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700">{acc.email}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-800">{acc.full_name}</div>
                        {acc.job_position && <div className="text-[10px] text-slate-400">{acc.job_position}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(acc.account_status)}`}>
                          {acc.account_status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                        {fmtDate(acc.last_sign_in_at)}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === acc.id}
                            onClick={() => openEdit(acc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:border-pink-200 hover:text-[#c2185b]"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId === acc.id}
                            onClick={() => void handleResetTempPassword(acc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-pink-50 px-2 py-1 text-[10px] font-bold text-[#c2185b] hover:bg-pink-100 disabled:opacity-50"
                          >
                            <KeyRound className="h-3 w-3" />
                            Reset PW
                          </button>
                          <button
                            type="button"
                            disabled={busyId === acc.id}
                            onClick={() => void handleToggleActive(acc)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold disabled:opacity-50 ${
                              acc.is_active
                                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                          >
                            <Power className="h-3 w-3" />
                            {acc.is_active ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "register" && (
        <form onSubmit={handleRegister} className="space-y-4 rounded-2xl border border-pink-100 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-100 pb-3">
            <div>
              <h3 className="text-sm font-black text-slate-900">Register Department Portal Account</h3>
              <p className="text-[11px] text-slate-500">
                A strong temporary password is generated server-side and emailed directly via Gmail. It is never stored in plaintext or displayed here.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-pink-200 bg-pink-50 px-3 py-1.5 text-[11px] font-bold text-[#c2185b]">
              <input
                type="checkbox"
                checked={createNewDept}
                onChange={(e) => setCreateNewDept(e.target.checked)}
                className="accent-[#c2185b]"
              />
              Create new department
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            {createNewDept ? (
              <>
                <label className="font-bold text-slate-700">
                  Department Code *
                  <input
                    required
                    value={deptCode}
                    onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
                    placeholder="e.g. OPS-MNL"
                    className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3 font-mono outline-none focus:border-[#c2185b]"
                  />
                </label>
                <label className="font-bold text-slate-700">
                  Department Name *
                  <input
                    required
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    placeholder="e.g. Operations Support"
                    className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3 outline-none focus:border-[#c2185b]"
                  />
                </label>
              </>
            ) : (
              <label className="font-bold text-slate-700 sm:col-span-2">
                Department *
                <select
                  required
                  value={selectedDeptId}
                  onChange={(e) => setSelectedDeptId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-white px-3 outline-none focus:border-[#c2185b]"
                >
                  <option value="">Select active department…</option>
                  {departments.filter((d) => d.is_active).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="font-bold text-slate-700">
              Official Gmail Address *
              <input
                type="email"
                required
                value={gmail}
                onChange={(e) => setGmail(e.target.value)}
                placeholder="department@gmail.com"
                className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3 outline-none focus:border-[#c2185b]"
              />
            </label>

            <label className="font-bold text-slate-700">
              Contact Person / Display Name *
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Maria Santos"
                className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3 outline-none focus:border-[#c2185b]"
              />
            </label>

            <label className="font-bold text-slate-700">
              Contact Number
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0917 000 0000"
                className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3 outline-none focus:border-[#c2185b]"
              />
            </label>

            <label className="font-bold text-slate-700">
              Position / Role Title
              <input
                value={jobPosition}
                onChange={(e) => setJobPosition(e.target.value)}
                placeholder="Department Delivery Requester"
                className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3 outline-none focus:border-[#c2185b]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-pink-100 pt-3">
            <p className="text-[11px] text-slate-500">
              Credentials and portal login link will be sent immediately to the Gmail address above.
            </p>
            <button
              type="submit"
              disabled={submitting || !emailConfigured}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#c2185b] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#ad1457] disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
              {submitting ? "Registering & Sending Email…" : "Register & Send Credentials"}
            </button>
          </div>
        </form>
      )}

      {tab === "audit" && (
        <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-pink-100 bg-[#fffafd] px-3 py-2.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search audit action, Gmail, department, actor…"
              className="h-8 w-full rounded-lg border border-pink-200 bg-white px-2.5 text-xs outline-none focus:border-[#c2185b]"
            />
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="sticky top-0 border-b border-pink-100 bg-[#fff7fb] text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Timestamp</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Department</th>
                  <th className="px-3 py-2.5">Target Email</th>
                  <th className="px-3 py-2.5">Performed By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pink-50">
                {filteredAudit.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                      No department account audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredAudit.map((row) => (
                    <tr key={row.id} className="hover:bg-pink-50/35">
                      <td className="px-3 py-2 text-[11px] text-slate-500 whitespace-nowrap">{fmtDate(row.created_at)}</td>
                      <td className="px-3 py-2">
                        <span className="rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[10px] font-bold text-[#c2185b]">
                          {DEPARTMENT_AUDIT_ACTION_LABELS[row.action] || row.action}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-800">{row.department_name || "—"}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{row.email || "—"}</td>
                      <td className="px-3 py-2 text-[11px] text-slate-500">{row.actor_email}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Edit Access Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditing(null);
          }}
        >
          <form onSubmit={handleSaveEdit} className="w-full max-w-md space-y-3 rounded-2xl border border-pink-100 bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-pink-100 pb-2.5">
              <div>
                <h3 className="text-sm font-black text-slate-900">Edit Department Access</h3>
                <p className="font-mono text-[11px] text-slate-500">{editing.email}</p>
              </div>
              <button type="button" onClick={() => setEditing(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block font-bold text-slate-700">
                Department
                <select
                  required
                  value={editDeptId}
                  onChange={(e) => setEditDeptId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-slate-300 bg-white px-3"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}{d.is_active ? "" : " (Inactive)"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block font-bold text-slate-700">
                Display Name
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="font-bold text-slate-700">
                  Phone
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3"
                  />
                </label>
                <label className="font-bold text-slate-700">
                  Position
                  <input
                    value={editJob}
                    onChange={(e) => setEditJob(e.target.value)}
                    className="mt-1 h-9 w-full rounded-xl border border-slate-300 px-3"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 rounded-xl border border-pink-100 bg-[#fffafd] px-3 py-2 font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={editPortalEnabled}
                  onChange={(e) => setEditPortalEnabled(e.target.checked)}
                  className="accent-[#c2185b]"
                />
                Allow Delivery Request Portal access
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-pink-100 pt-3">
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={busyId === editing.id} className="rounded-xl bg-[#c2185b] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#ad1457] disabled:opacity-50">
                {busyId === editing.id ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
