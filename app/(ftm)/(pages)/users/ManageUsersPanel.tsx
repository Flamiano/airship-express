"use client";

import { useEffect, useRef, useState } from "react";
import RoleRestricted from "../../components/global/RoleRestricted";
import GlobalNavbar from "../../components/global/GlobalNavbar";
import { fetchJson, getAdminUsers, getFtmApiAccessToken, lockAdminUser, unlockAdminUser, updateAdminUserRole } from "../../lib/api";
import { supabase } from "../../lib/supabase/supabaseClient";
import { useFtmProfileAvatar } from "../../components/providers/FtmProfileAvatarProvider";
import FtmProfileAvatar from "../../components/global/FtmProfileAvatar";

type PasskeyEnrollmentStatus = "Not Enabled" | "Invitation Sent" | "Pending Registration" | "Registered" | "Expired" | "Revoked";
type PasskeyEnrollment = { userId: string; email?: string; emailVerified: boolean; enabled: boolean; status: PasskeyEnrollmentStatus; registeredAt: string | null; authenticatorInfo: { id: string; friendlyName: string; authenticatorAttachment?: string | null; createdAt: string | null; lastUsedAt: string | null }[]; invite: { id: string; status: string; sentAt: string; expiresAt: string; usedAt: string | null; revokedAt: string | null } | null };
type PasskeyConfirmation = { kind: "credential"; user: FtmUser; credential: PasskeyEnrollment["authenticatorInfo"][number] } | { kind: "disable" | "revoke-invitation"; user: FtmUser };
type FtmUser = { id: string; email?: string; full_name?: string; first_name?: string | null; middle_name?: string | null; last_name?: string | null; suffix?: string | null; employee_id_number?: string | null; department_id?: string | null; department_name?: string | null; job_position?: string | null; employment_status?: string | null; account_status?: string; email_confirmed_at?: string | null; mfa_status?: string | null; phone?: string | null; avatar_url?: string | null; role?: string | null; last_sign_in_at?: string | null; created_at?: string | null; locked?: boolean; banned_until?: string | null; passkey_count?: number | null; passkey_status?: PasskeyEnrollmentStatus | "Pending"; passkey_registered_at?: string | null; passkey_enrollment_enabled?: boolean };
type UserOptions = { departments: { id: string; name: string }[]; positions: { id: string; title: string }[] };
const EMPTY_NEW_USER = { first_name: "", middle_name: "", last_name: "", suffix: "", email: "", phone: "", employee_id_number: "", department_id: "", job_position: "", employment_status: "active", role: "dispatcher", enable_passkey_enrollment: false };
const ROLES = ["admin", "fleet_manager", "finance", "dispatcher", "driver", "department_requester", "customer"];
type AccessFilter = "all" | "active" | "locked" | "never_signed_in";
type SortOption = "recent" | "name" | "role";

export default function ManageUsersPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { avatarUrl: currentAvatarUrl } = useFtmProfileAvatar();
  const [users, setUsers] = useState<FtmUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchText, setSearchText] = useState("");
  const [roleChange, setRoleChange] = useState<{ user: FtmUser; role: string } | null>(null);
  const [verificationPassword, setVerificationPassword] = useState("");
  const [verificationError, setVerificationError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [selectedUser, setSelectedUser] = useState<FtmUser | null>(null);
  const [passkeyNotice, setPasskeyNotice] = useState<{ message: string; tone: "good" | "bad" } | null>(null);
  const [passkeyEnrollment, setPasskeyEnrollment] = useState<PasskeyEnrollment | null>(null);
  const [passkeyActionBusy, setPasskeyActionBusy] = useState(false);
  const [passkeyConfirmation, setPasskeyConfirmation] = useState<PasskeyConfirmation | null>(null);
  const [lockChange, setLockChange] = useState<{ user: FtmUser; locked: boolean } | null>(null);
  const [roleFilter, setRoleFilter] = useState("all");
  const [accessFilter, setAccessFilter] = useState<AccessFilter>("all");
  const [sortOption, setSortOption] = useState<SortOption>("recent");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createUserBusy, setCreateUserBusy] = useState(false);
  const [createUserMessage, setCreateUserMessage] = useState("");
  const [passwordResetBusy, setPasswordResetBusy] = useState(false);
  const [passwordResetMessage, setPasswordResetMessage] = useState("");
  const [createUserForm, setCreateUserForm] = useState(EMPTY_NEW_USER);
  const [userOptions, setUserOptions] = useState<UserOptions>({ departments: [], positions: [] });
  const [userOptionsLoading, setUserOptionsLoading] = useState(false);
  const [editUserOpen, setEditUserOpen] = useState(false);
  const [editUserBusy, setEditUserBusy] = useState(false);
  const [editUserForm, setEditUserForm] = useState({ full_name: "", phone: "", employee_id_number: "", department_id: "", job_position: "", employment_status: "active" });
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [modalOffset, setModalOffset] = useState({ x: 0, y: 0 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!createUserOpen && !editUserOpen) return;
    let active = true;
    void fetchJson("/api/admin/user-options")
      .then((result) => {
        if (!active) return;
        setUserOptions({
          departments: Array.isArray(result.departments) ? result.departments : [],
          positions: Array.isArray(result.positions) ? result.positions : [],
        });
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load department and position choices.");
      })
      .finally(() => { if (active) setUserOptionsLoading(false); });
    return () => { active = false; };
  }, [createUserOpen, editUserOpen]);

  const fetchPasskeyAdminApi = async (url: string, init: RequestInit = {}) => {
    const accessToken = await getFtmApiAccessToken();
    if (!accessToken) throw new Error("Your admin session has expired. Sign in again.");
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(url, { ...init, headers, credentials: init.credentials ?? "omit" });
  };

  const loadPasskeyEnrollment = async (user: FtmUser, quiet = false) => {
    if (!quiet) setPasskeyActionBusy(true);
    try {
      const response = await fetchPasskeyAdminApi(`/api/admin/users/${encodeURIComponent(user.id)}/passkey-enrollment`, { cache: "no-store" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to load enrollment status.");
      const enrollment = result as PasskeyEnrollment;
      setPasskeyEnrollment(enrollment);
      setSelectedUser((current) => current?.id === user.id ? { ...current, passkey_count: enrollment.authenticatorInfo.length, passkey_status: enrollment.status, passkey_registered_at: enrollment.registeredAt, passkey_enrollment_enabled: enrollment.enabled } : current);
      setUsers((current) => current.map((item) => item.id === user.id ? { ...item, passkey_count: enrollment.authenticatorInfo.length, passkey_status: enrollment.status, passkey_registered_at: enrollment.registeredAt, passkey_enrollment_enabled: enrollment.enabled } : item));
      if (!quiet) setPasskeyNotice({ message: "Enrollment status refreshed from Supabase Auth.", tone: "good" });
    } catch (requestError) {
      if (!quiet) setPasskeyNotice({ message: requestError instanceof Error ? requestError.message : "Unable to load passkey status.", tone: "bad" });
    } finally {
      if (!quiet) setPasskeyActionBusy(false);
    }
  };

  const runPasskeyEnrollmentAction = async (user: FtmUser, action: "enable" | "send" | "resend" | "disable" | "revoke-invitation") => {
    setPasskeyActionBusy(true);
    setPasskeyNotice(null);
    try {
      const method = action === "disable" ? "PATCH" : action === "revoke-invitation" ? "DELETE" : "POST";
      const body = action === "disable" ? { enabled: false } : action === "revoke-invitation" ? undefined : { action };
      const response = await fetchPasskeyAdminApi(`/api/admin/users/${encodeURIComponent(user.id)}/passkey-enrollment`, {
        method,
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to update passkey enrollment.");
      setPasskeyNotice({ message: result.auditWarning || result.message || `Passkey enrollment: ${result.status || (result.enabled ? "Invitation Sent" : "Disabled")}.`, tone: result.auditWarning ? "bad" : "good" });
      await loadPasskeyEnrollment(user, true);
      setRefreshNonce((current) => current + 1);
    } catch (requestError) {
      setPasskeyNotice({ message: requestError instanceof Error ? requestError.message : "Unable to update passkey enrollment.", tone: "bad" });
    } finally {
      setPasskeyActionBusy(false);
    }
  };

  const revokePasskeyCredential = async (user: FtmUser, credential: PasskeyEnrollment["authenticatorInfo"][number]) => {
    setPasskeyActionBusy(true);
    setPasskeyNotice(null);
    try {
      const response = await fetchPasskeyAdminApi(`/api/admin/users/${encodeURIComponent(user.id)}/passkey-enrollment/credentials/${encodeURIComponent(credential.id)}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to revoke the passkey credential.");
      setPasskeyNotice({ message: result.auditWarning || "Passkey credential revoked and recorded.", tone: result.auditWarning ? "bad" : "good" });
      await loadPasskeyEnrollment(user, true);
      setRefreshNonce((current) => current + 1);
    } catch (requestError) {
      setPasskeyNotice({ message: requestError instanceof Error ? requestError.message : "Unable to revoke passkey.", tone: "bad" });
    } finally {
      setPasskeyActionBusy(false);
    }
  };

  const confirmPasskeyAction = () => {
    const pending = passkeyConfirmation;
    setPasskeyConfirmation(null);
    if (!pending) return;
    if (pending.kind === "credential") void revokePasskeyCredential(pending.user, pending.credential);
    else void runPasskeyEnrollmentAction(pending.user, pending.kind);
  };

  const handleModalPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragStart({ x: event.clientX - modalOffset.x, y: event.clientY - modalOffset.y });
  };

  const handleModalPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const modal = modalRef.current;
    if (!modal) return;

    const margin = 16;
    const bounds = modal.getBoundingClientRect();
    const baseLeft = bounds.left - modalOffset.x;
    const baseTop = bounds.top - modalOffset.y;
    const nextX = event.clientX - dragStart.x;
    const nextY = event.clientY - dragStart.y;
    const minX = margin - baseLeft;
    const maxX = window.innerWidth - margin - bounds.width - baseLeft;
    const minY = margin - baseTop;
    const maxY = window.innerHeight - margin - bounds.height - baseTop;

    setModalOffset({
      x: Math.min(Math.max(nextX, minX), Math.max(minX, maxX)),
      y: Math.min(Math.max(nextY, minY), Math.max(minY, maxY)),
    });
  };

  const handleModalPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragStart(null);
  };

  const closeUserDetails = () => {
    if (passkeyActionBusy) return;
    setPasskeyNotice(null);
    setPasskeyEnrollment(null);
    setSelectedUser(null);
    setModalOffset({ x: 0, y: 0 });
    setDragStart(null);
  };


  useEffect(() => {
    let active = true;
    const loadUsers = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!active) return;
        if (!sessionData.session?.access_token) {
          setError("Your admin session has expired. Please sign in again.");
          return;
        }
        const data = await getAdminUsers();
        if (active) {
          const nextUsers = Array.isArray(data) ? data : [];
          const { data: currentUserData } = await supabase.auth.getUser();
          if (currentUserData.user) {
            setCurrentUserId(currentUserData.user.id);
            setUsers(nextUsers.map((user) => user.id === currentUserData.user?.id
              ? {
                ...user,
                avatar_url: currentAvatarUrl || user.avatar_url || null,
              }
              : user));
          } else {
            setUsers(nextUsers);
          }
        }
      } catch (requestError) {
        if (!active) return;
        const message = requestError instanceof Error ? requestError.message : "Unable to load users";
        setError(/401|403|bearer|session|unauthorized/i.test(message)
          ? "Your admin session is no longer valid. Please sign in again."
          : message);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadUsers();
    return () => { active = false; };
  }, [currentAvatarUrl, refreshNonce]);

  useEffect(() => {
    const selectedUserId = selectedUser?.id;
    if (!selectedUserId) return;
    let active = true;
    const refreshStatus = async () => {
      try {
        const response = await fetchPasskeyAdminApi(`/api/admin/users/${encodeURIComponent(selectedUserId)}/passkey-enrollment`, { cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!active || !response.ok) return;
        setPasskeyEnrollment(result as PasskeyEnrollment);
        setSelectedUser((current) => current?.id === selectedUserId ? { ...current, passkey_count: result.authenticatorInfo?.length || 0, passkey_status: result.status, passkey_registered_at: result.registeredAt, passkey_enrollment_enabled: Boolean(result.enabled) } : current);
      } catch { /* Keep the status panel usable when a background refresh is unavailable. */ }
    };
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedUser?.id]);

  useEffect(() => {
    const updateOwnAvatar = (avatarUrl: string | null) => {
      if (!currentUserId) return;
      setUsers((currentUsers) => currentUsers.map((user) => user.id === currentUserId ? { ...user, avatar_url: avatarUrl } : user));
      setSelectedUser((user) => user?.id === currentUserId ? { ...user, avatar_url: avatarUrl } : user);
    };
    const onAvatarChanged = (event: Event) => updateOwnAvatar((event as CustomEvent<string | null>).detail ?? null);
    const onStorageChanged = (event: StorageEvent) => {
      if (event.key === "avatarUrl") updateOwnAvatar(event.newValue);
    };
    window.addEventListener("ftm:avatar-changed", onAvatarChanged);
    window.addEventListener("storage", onStorageChanged);
    return () => {
      window.removeEventListener("ftm:avatar-changed", onAvatarChanged);
      window.removeEventListener("storage", onStorageChanged);
    };
  }, [currentUserId]);

  const requestRoleChange = (user: FtmUser, role: string) => {
    if (role === user.role) return;
    setVerificationError("");
    setVerificationPassword("");
    setRoleChange({ user, role });
  };

  const cancelRoleChange = () => {
    setRoleChange(null);
    setVerificationPassword("");
    setVerificationError("");
  };

  const verifyAndChangeRole = async () => {
    if (!roleChange || !verificationPassword) return;
    setError("");
    setVerificationError("");
    setVerifying(true);
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser?.email) throw new Error("The current admin session has no email address.");
      const { error: passwordError } = await supabase.auth.signInWithPassword({ email: currentUser.email, password: verificationPassword });
      if (passwordError) throw new Error("Password verification failed. The role was not changed.");

      const updated = await updateAdminUserRole(roleChange.user.id, roleChange.role);
      setUsers((current) => current.map((item) => item.id === roleChange.user.id ? { ...item, ...updated, role: roleChange.role } : item));
      cancelRoleChange();
    } catch (requestError) {
      setVerificationError(requestError instanceof Error ? requestError.message : "Unable to verify password");
    } finally {
      setVerifying(false);
    }
  };

  const requestLockChange = (user: FtmUser) => {
    setVerificationError("");
    setVerificationPassword("");
    setLockChange({ user, locked: !user.locked });
  };

  const verifyAndChangeLockState = async () => {
    if (!lockChange || !verificationPassword) return;
    setError("");
    setVerificationError("");
    setVerifying(true);
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser?.email) throw new Error("The current admin session has no email address.");
      const { error: passwordError } = await supabase.auth.signInWithPassword({ email: currentUser.email, password: verificationPassword });
      if (passwordError) throw new Error("Password verification failed. The account lock state was not changed.");

      const result = lockChange.locked
        ? await lockAdminUser(lockChange.user.id)
        : await unlockAdminUser(lockChange.user.id);
      setUsers((current) => current.map((item) => item.id === lockChange.user.id ? { ...item, locked: result.locked, banned_until: result.locked_until } : item));
      setLockChange(null);
      setVerificationPassword("");
    } catch (requestError) {
      setVerificationError(requestError instanceof Error ? requestError.message : "Unable to verify password");
    } finally {
      setVerifying(false);
    }
  };

  const cancelSecurityVerification = () => {
    if (verifying) return;
    setRoleChange(null);
    setLockChange(null);
    setVerificationPassword("");
    setVerificationError("");
  };

  const adminCount = users.filter((user) => user.role === "admin").length;
  const dispatcherCount = users.filter((user) => user.role === "dispatcher").length;
  const activeCount = users.filter((user) => user.last_sign_in_at).length;
  const lockedCount = users.filter((user) => user.locked).length;
  const neverSignedInCount = users.filter((user) => !user.last_sign_in_at).length;
  const filteredUsers = users.filter((user) => {
    const query = searchText.trim().toLowerCase();
    const matchesQuery = !query || [user.full_name, user.email, user.role, user.id]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
    const matchesRole = roleFilter === "all" || user.role === roleFilter;
    const matchesAccess = accessFilter === "all"
      || (accessFilter === "locked" && user.locked)
      || (accessFilter === "active" && !user.locked)
      || (accessFilter === "never_signed_in" && !user.last_sign_in_at);
    return matchesQuery && matchesRole && matchesAccess;
  }).sort((left, right) => {
    if (sortOption === "name") return String(left.full_name || left.email || "").localeCompare(String(right.full_name || right.email || ""));
    if (sortOption === "role") return String(left.role || "").localeCompare(String(right.role || ""));
    return new Date(right.last_sign_in_at || 0).getTime() - new Date(left.last_sign_in_at || 0).getTime();
  });

  const formatRole = (role?: string | null) => (role || "Unassigned").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

  const roleBadge = (role?: string | null) => {
    if (role === "admin") return "border-rose-200 bg-rose-50 text-rose-700";
    if (role === "dispatcher") return "border-pink-200 bg-pink-50 text-pink-700";
    if (role === "fleet_manager") return "border-violet-200 bg-violet-50 text-violet-700";
    if (role === "driver") return "border-sky-200 bg-sky-50 text-sky-700";
    return "border-slate-200 bg-slate-50 text-slate-600";
  };

  const createUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!userOptions.departments.some((department) => department.id === createUserForm.department_id)) {
      setError("Select an active department before creating the account.");
      return;
    }
    setCreateUserBusy(true);
    setError("");
    try {
      const result = await fetchJson("/api/admin/users", { method: "POST", body: JSON.stringify(createUserForm) });
      setUsers((current) => [result.user as FtmUser, ...current]);
      setCreateUserForm(EMPTY_NEW_USER);
      setCreateUserOpen(false);
      setCreateUserMessage(result.message || "Account invitation created.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create account.");
    } finally {
      setCreateUserBusy(false);
    }
  };

  const saveUserProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedUser) return;
    setEditUserBusy(true);
    try {
      const result = await fetchJson(`/api/admin/users/${encodeURIComponent(selectedUser.id)}/profile`, { method: "PATCH", body: JSON.stringify(editUserForm) });
      const nextUser = { ...selectedUser, ...result.user } as FtmUser;
      setUsers((current) => current.map((user) => user.id === selectedUser.id ? { ...user, ...nextUser } : user));
      setSelectedUser(nextUser);
      setEditUserOpen(false);
      setCreateUserMessage("Account profile updated and recorded.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update account profile.");
    } finally {
      setEditUserBusy(false);
    }
  };

  const sendPasswordReset = async (user: FtmUser) => {
    setPasswordResetBusy(true);
    setPasswordResetMessage("");
    try {
      const result = await fetchJson(`/api/admin/users/${encodeURIComponent(user.id)}/password-reset`, { method: "POST" });
      setPasswordResetMessage(result.message || "Password reset email sent.");
    } catch (requestError) {
      setPasswordResetMessage(requestError instanceof Error ? requestError.message : "Unable to send the password reset email.");
    } finally {
      setPasswordResetBusy(false);
    }
  };

  const exportUsers = () => {
    const header = ["Name", "Email", "Role", "Access", "Last sign-in", "User ID"];
    const rows = filteredUsers.map((user) => [
      user.full_name || "Unnamed user",
      user.email || "",
      formatRole(user.role),
      user.locked ? "Locked" : "Active",
      user.last_sign_in_at || "Never signed in",
      user.id,
    ]);
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ftm-user-directory.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <RoleRestricted allowedRoles={["admin"]}>
      {!embedded && <GlobalNavbar />}
      <main className={embedded ? "w-full text-slate-800" : "ftm-soft-shell min-h-screen px-4 py-8 text-slate-800 sm:px-6 lg:px-10"}>
        <div className={embedded ? "w-full" : "mx-auto w-full max-w-[1920px]"}>
          {!embedded && <section className="ftm-soft-hero relative mb-8 overflow-hidden rounded-[2rem] p-6 backdrop-blur-md md:p-8">
            <div className="pointer-events-none absolute -right-20 -top-20 h-48 w-48 rounded-full bg-pink-200/20 blur-3xl" />
            <div className="relative z-10 flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-2xl">
                <div className="ftm-soft-inset inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold text-pink-700">
                  <span className="material-symbols-outlined text-[16px]">admin_panel_settings</span>
                  FTM Administration Hub
                </div>
                <h1 className="mt-4 text-3xl font-black tracking-tight text-slate-900 sm:text-4xl lg:text-5xl">Manage Users & Access</h1>
                <p className="mt-3 text-base leading-relaxed text-slate-600">Manage FTM account roles and keep access aligned with each team member&apos;s operational responsibility.</p>
                <div className="mt-6 flex flex-wrap gap-2.5">
                  <span className="ftm-soft-inset inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" />Role protection active</span>
                  <span className="ftm-soft-inset inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-pink-700"><span className="material-symbols-outlined text-[15px]">shield</span>Admin controls</span>
                </div>
              </div>
              <div className="grid w-full grid-cols-2 gap-3 lg:max-w-xl xl:grid-cols-4">
                {[
                  { label: "Total users", value: users.length, icon: "group" },
                  { label: "Active users", value: activeCount, icon: "verified_user" },
                  { label: "Admins", value: adminCount, icon: "shield_person" },
                  { label: "Dispatchers", value: dispatcherCount, icon: "local_shipping" },
                  { label: "Locked", value: lockedCount, icon: "lock" },
                ].map((stat) => <div key={stat.label} className="ftm-soft-stat rounded-2xl p-4 backdrop-blur-sm"><span className="material-symbols-outlined text-pink-600">{stat.icon}</span><div className="mt-2 text-2xl font-black text-slate-900">{stat.value}</div><div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{stat.label}</div></div>)}
              </div>
            </div>
          </section>}

          {error && <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          {createUserMessage && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{createUserMessage}<button type="button" onClick={() => setCreateUserMessage("")} className="ml-3 underline">Dismiss</button></div>}
          <section className={`ftm-soft-panel rounded-2xl ${embedded ? "p-3 sm:p-4" : "p-5"}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="text-lg font-black text-slate-900">User Directory</h2><p className="text-sm text-slate-500">Role changes take effect on the user&apos;s next authenticated request.</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => { setUserOptionsLoading(true); setCreateUserOpen(true); }} className="ftm-soft-button inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-3 py-2 text-xs font-bold text-white"><span className="material-symbols-outlined text-[16px]">person_add</span>Create account</button>
                <button type="button" onClick={() => setRefreshNonce((value) => value + 1)} className="ftm-soft-button inline-flex items-center gap-1.5 rounded-xl bg-slate-100/70 px-3 py-2 text-xs font-bold text-slate-600 hover:text-pink-700"><span className="material-symbols-outlined text-[16px]">refresh</span>Refresh</button>
                <button type="button" onClick={exportUsers} className="ftm-soft-button inline-flex items-center gap-1.5 rounded-xl bg-pink-100/70 px-3 py-2 text-xs font-bold text-pink-700"><span className="material-symbols-outlined text-[16px]">download</span>Export CSV</button>
                <span className="ftm-soft-inset inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-pink-700"><span className="material-symbols-outlined text-[15px]">group</span>{filteredUsers.length} shown</span>
              </div>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} className="ftm-soft-control rounded-xl px-3 py-2.5 text-xs font-semibold"><option value="all">All roles</option>{ROLES.map((role) => <option key={role} value={role}>{formatRole(role)}</option>)}</select>
              <select value={accessFilter} onChange={(event) => setAccessFilter(event.target.value as AccessFilter)} className="ftm-soft-control rounded-xl px-3 py-2.5 text-xs font-semibold"><option value="all">All access states</option><option value="active">Active accounts</option><option value="locked">Locked accounts</option><option value="never_signed_in">Never signed in</option></select>
              <select value={sortOption} onChange={(event) => setSortOption(event.target.value as SortOption)} className="ftm-soft-control rounded-xl px-3 py-2.5 text-xs font-semibold"><option value="recent">Sort: Recent sign-in</option><option value="name">Sort: Name</option><option value="role">Sort: Role</option></select>
            </div>
            <div className="relative mt-4 max-w-xl">
              <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[19px] text-slate-400">search</span>
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Search by name, email, role, or user ID"
                aria-label="Search users"
                className="ftm-soft-control w-full rounded-xl py-2.5 pl-10 pr-10 text-sm"
              />
              {searchText && <button type="button" onClick={() => setSearchText("")} aria-label="Clear user search" className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-[18px] text-slate-400 hover:text-pink-600">close</button>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500"><span className="rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">{lockedCount} locked</span><span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-700">{neverSignedInCount} never signed in</span><span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">{activeCount} with sign-in history</span></div>
          </section>

          <section className={`ftm-soft-table ${embedded ? "mt-3 rounded-2xl" : "mt-6 rounded-3xl"} overflow-hidden`}>
            {loading ? <div className="space-y-3 p-6">{[1, 2, 3].map((row) => <div key={row} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div> : filteredUsers.length === 0 ? <div className="p-12 text-center"><span className="material-symbols-outlined text-4xl text-pink-300">person_search</span><p className="mt-3 font-bold text-slate-700">No matching users</p><p className="mt-1 text-sm text-slate-500">Try a different name, email, role, or user ID.</p><button type="button" onClick={() => setSearchText("")} className="mt-4 rounded-xl border border-pink-300 bg-pink-50 px-4 py-2 text-xs font-semibold text-pink-700 hover:bg-pink-100">Clear search</button></div> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-white/70 bg-slate-100/60 text-[10px] font-extrabold uppercase tracking-[0.18em] text-slate-500">
                    <tr><th className="px-5 py-4">User</th><th className="px-5 py-4">Role</th><th className="px-5 py-4">Passkey</th><th className="px-5 py-4">Last sign-in</th><th className="px-5 py-4">Access</th><th className="px-5 py-4">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((user) => <tr key={user.id} onClick={() => { setPasskeyNotice(null); setPasskeyEnrollment(null); setSelectedUser(user); }} className="cursor-pointer transition-colors hover:bg-pink-50/50">
                      <td className="px-5 py-4"><div className="flex items-center gap-3"><FtmProfileAvatar name={user.full_name || user.email || "User"} userId={user.id} src={user.avatar_url} className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-[#b80049] text-xs font-black text-white" /><div><div className="font-bold text-slate-900">{user.full_name || "Unnamed user"}</div><div className="text-xs text-slate-500">{user.email || "No email"}</div></div></div></td>
                      <td className="px-5 py-4"><div className="flex items-center gap-2"><span className={`rounded-full border px-2.5 py-1 text-xs font-bold ${roleBadge(user.role)}`}>{formatRole(user.role)}</span><select value={user.role || ""} onClick={(event) => event.stopPropagation()} onChange={(event) => requestRoleChange(user, event.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600" aria-label={`Change role for ${user.email || user.id}`}>{ROLES.map((role) => <option key={role} value={role}>{formatRole(role)}</option>)}</select></div></td>
                      <td className="px-5 py-4"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${user.passkey_count == null ? "bg-slate-100 text-slate-600" : user.passkey_count > 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}><span className="material-symbols-outlined text-[14px]">key</span>{user.passkey_count == null ? "Unavailable" : user.passkey_status || (user.passkey_count > 0 ? "Registered" : "Pending")}{user.passkey_count != null && user.passkey_count > 1 ? ` (${user.passkey_count})` : ""}</span></td>
                      <td className="px-5 py-4 text-xs text-slate-500">{user.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString() : "Never signed in"}</td>
                      <td className="px-5 py-4"><div className="flex items-center gap-2"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${user.locked ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}><span className={`h-1.5 w-1.5 rounded-full ${user.locked ? "bg-rose-500" : "bg-emerald-500"}`} />{user.locked ? "Locked" : "Active"}</span><button type="button" onClick={(event) => { event.stopPropagation(); requestLockChange(user); }} className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${user.locked ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50" : "border-rose-200 text-rose-700 hover:bg-rose-50"}`}>{user.locked ? "Unlock" : "Lock"}</button></div></td>
                      <td className="px-5 py-4"><button type="button" onClick={(event) => { event.stopPropagation(); setPasskeyNotice(null); setPasskeyEnrollment(null); setSelectedUser(user); }} className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1.5 text-xs font-bold text-pink-700 hover:bg-pink-100"><span className="material-symbols-outlined text-[15px]">visibility</span>View</button></td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
      {createUserOpen && <div className="fixed inset-0 z-[1350] flex items-center justify-center bg-slate-950/40 p-3 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true" aria-labelledby="create-user-heading">
        <form onSubmit={(event) => void createUser(event)} className="ftm-soft-panel flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white">
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-pink-100 px-5 py-4 sm:px-7">
            <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">New Account</p><h2 id="create-user-heading" className="mt-1 text-xl font-black text-slate-900">Create New User</h2><p className="mt-1 text-xs text-slate-500">Register a user account and assign the appropriate system access.</p></div>
            <button type="button" onClick={() => setCreateUserOpen(false)} aria-label="Close" className="ftm-soft-button rounded-xl bg-white px-3 py-2 text-lg leading-none text-slate-600">×</button>
          </header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-7">
            <section className="rounded-2xl border border-pink-100 bg-white p-4">
              <h3 className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-slate-700"><span className="mr-2 text-pink-600">01</span>Personal Information</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-[11px] font-bold text-slate-600">First name *<input required maxLength={80} autoComplete="given-name" placeholder="Enter first name" value={createUserForm.first_name} onChange={(event) => setCreateUserForm((current) => ({ ...current, first_name: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600">Middle name<input maxLength={80} autoComplete="additional-name" placeholder="Optional" value={createUserForm.middle_name} onChange={(event) => setCreateUserForm((current) => ({ ...current, middle_name: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600">Last name *<input required maxLength={80} autoComplete="family-name" placeholder="Enter last name" value={createUserForm.last_name} onChange={(event) => setCreateUserForm((current) => ({ ...current, last_name: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600">Suffix<input maxLength={20} placeholder="Optional" value={createUserForm.suffix} onChange={(event) => setCreateUserForm((current) => ({ ...current, suffix: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600 sm:col-span-2">Email address *<input required type="email" maxLength={254} autoComplete="email" placeholder="Enter a valid email address" value={createUserForm.email} onChange={(event) => setCreateUserForm((current) => ({ ...current, email: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600 sm:col-span-2">Contact number<input type="tel" maxLength={40} autoComplete="tel" placeholder="+63 XXX XXX XXXX" value={createUserForm.phone} onChange={(event) => setCreateUserForm((current) => ({ ...current, phone: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
              </div>
            </section>
            <section className="rounded-2xl border border-pink-100 bg-white p-4">
              <h3 className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-slate-700"><span className="mr-2 text-pink-600">02</span>Employment Information</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[11px] font-bold text-slate-600">Employee ID *<input required maxLength={50} placeholder="Enter employee ID" value={createUserForm.employee_id_number} onChange={(event) => setCreateUserForm((current) => ({ ...current, employee_id_number: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600">Department *<select required value={createUserForm.department_id} disabled={userOptionsLoading || userOptions.departments.length === 0} onChange={(event) => setCreateUserForm((current) => ({ ...current, department_id: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="">{userOptionsLoading ? "Loading departments…" : userOptions.departments.length ? "Select department" : "No active departments available"}</option>{userOptions.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
                <label className="text-[11px] font-bold text-slate-600">Job position<select value={createUserForm.job_position} onChange={(event) => setCreateUserForm((current) => ({ ...current, job_position: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="">Not specified</option>{userOptions.positions.map((position) => <option key={position.id} value={position.title}>{position.title}</option>)}</select></label>
                <label className="text-[11px] font-bold text-slate-600">Employment status<select required value={createUserForm.employment_status} onChange={(event) => setCreateUserForm((current) => ({ ...current, employment_status: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="active">Active</option><option value="probationary">Probationary</option><option value="contractual">Contractual</option><option value="on_leave">On leave</option><option value="inactive">Inactive</option></select></label>
              </div>
            </section>
            <section className="rounded-2xl border border-pink-100 bg-white p-4">
              <h3 className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-slate-700"><span className="mr-2 text-pink-600">03</span>System Access</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[11px] font-bold text-slate-600">System role *<select required value={createUserForm.role} onChange={(event) => setCreateUserForm((current) => ({ ...current, role: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs">{ROLES.map((item) => <option key={item} value={item}>{formatRole(item)}</option>)}</select><span className="mt-1 block font-normal text-slate-500">The assigned role determines the user’s system permissions.</span></label>
                <div className="text-[11px] font-bold text-slate-600">Account status<div className="mt-1.5 flex h-[38px] items-center rounded-xl border border-pink-100 bg-pink-50/50 px-3 text-xs font-bold text-pink-700">Pending activation</div></div>
                <div className="text-[11px] font-bold text-slate-600 sm:col-span-2">Account setup method<div className="mt-1.5 flex h-[38px] items-center rounded-xl border border-pink-100 bg-white px-3 text-xs font-semibold text-slate-700">Send email invitation</div></div>
              </div>
            </section>
            <section className="rounded-2xl border border-pink-100 bg-pink-50/40 p-4">
              <h3 className="mb-3 text-xs font-black uppercase tracking-[0.12em] text-slate-700"><span className="mr-2 text-pink-600">04</span>Account Setup</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-start gap-2.5 rounded-xl bg-white p-3"><span className="mt-0.5 text-sm font-black text-pink-600">✓</span><div><p className="text-[11px] font-bold text-slate-700">Require email verification <span className="ml-1 text-[9px] uppercase text-pink-700">Required</span></p><p className="mt-1 text-[10px] leading-relaxed text-slate-500">Verify the user’s email before account activation.</p></div></div>
                <div className="flex items-start gap-2.5 rounded-xl bg-white p-3"><span className="mt-0.5 text-sm font-black text-pink-600">✓</span><div><p className="text-[11px] font-bold text-slate-700">Require password setup <span className="ml-1 text-[9px] uppercase text-pink-700">Required</span></p><p className="mt-1 text-[10px] leading-relaxed text-slate-500">The user creates a password through the secure invitation.</p></div></div>
              </div>
              <p className="mt-3 text-[10px] text-slate-500">This creates an FTM account profile only. Driver Management records are created separately in Driver Management.</p>
            </section>
            <section className="rounded-2xl border border-pink-100 bg-white p-4">
              <h3 className="mb-2 text-xs font-black uppercase tracking-[0.12em] text-slate-700"><span className="mr-2 text-pink-600">05</span>Passkey Enrollment</h3>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-pink-100 bg-pink-50/40 p-3">
                <input type="checkbox" checked={createUserForm.enable_passkey_enrollment} onChange={(event) => setCreateUserForm((current) => ({ ...current, enable_passkey_enrollment: event.target.checked }))} className="mt-0.5 accent-pink-600" />
                <span><span className="block text-[11px] font-bold text-slate-700">Enable passkey enrollment</span><span className="mt-1 block text-[10px] leading-relaxed text-slate-500">Authorizes this account to enroll after email verification. The invitation is sent from User Details once the verified address is active; the user registers on their own device.</span></span>
              </label>
            </section>
          </div>
          <footer className="flex shrink-0 justify-end gap-2 border-t border-pink-100 bg-white px-5 py-3 sm:px-7">
            <button type="button" onClick={() => setCreateUserOpen(false)} className="ftm-soft-button rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-600">Cancel</button>
            <button type="submit" disabled={createUserBusy || userOptionsLoading || userOptions.departments.length === 0} className="ftm-soft-button rounded-xl bg-pink-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{createUserBusy ? "Sending invitation…" : "Create User"}</button>
          </footer>
        </form>
      </div>}
      {(roleChange || lockChange) && (
        <div className="fixed inset-0 z-[1400] flex items-start justify-center overflow-y-auto bg-slate-950/40 px-4 py-4 backdrop-blur-sm sm:items-center sm:px-5 sm:py-8" role="dialog" aria-modal="true" aria-labelledby="role-verification-title">
          <div className="ftm-soft-panel my-auto w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto rounded-3xl p-6 sm:max-h-[calc(100vh-4rem)]">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined flex h-11 w-11 items-center justify-center rounded-xl bg-pink-100 text-pink-700">password</span>
              <div><h2 id="role-verification-title" className="text-lg font-black text-slate-900">Verify security action</h2><p className="mt-1 text-sm text-slate-500">Enter your admin password to {roleChange ? <>change {roleChange.user.email || "this user"} to <strong>{formatRole(roleChange.role)}</strong></> : <>{lockChange?.locked ? "lock" : "unlock"} {lockChange?.user.email || "this account"}</>}.</p></div>
            </div>
            <label htmlFor="role-verification-password" className="mt-5 block text-xs font-bold uppercase tracking-wider text-slate-600">Admin password</label>
            <input id="role-verification-password" type="password" autoFocus value={verificationPassword} onChange={(event) => setVerificationPassword(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void (roleChange ? verifyAndChangeRole() : verifyAndChangeLockState()); }} className="ftm-soft-control mt-2 w-full rounded-xl px-4 py-3 text-sm text-slate-900" placeholder="Enter your password" />
            {verificationError && <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{verificationError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={cancelSecurityVerification} disabled={verifying} className="ftm-soft-button rounded-xl bg-slate-100/70 px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-50">Cancel</button>
              <button type="button" onClick={() => void (roleChange ? verifyAndChangeRole() : verifyAndChangeLockState())} disabled={verifying || !verificationPassword} className="ftm-soft-button rounded-xl bg-pink-600 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{verifying ? "Verifying..." : roleChange ? "Verify & change role" : "Verify & update account"}</button>
            </div>
          </div>
        </div>
      )}
      {selectedUser && (
        <div className="fixed inset-0 z-[1300] flex items-start justify-center overflow-y-auto bg-slate-950/40 p-4 backdrop-blur-sm sm:items-center sm:p-8" role="dialog" aria-modal="true" aria-labelledby="user-details-title" onClick={closeUserDetails}>
          <div ref={modalRef} style={{ transform: `translate(${modalOffset.x}px, ${modalOffset.y}px)` }} className="ftm-soft-panel my-auto w-full max-w-4xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl bg-white transition-transform sm:max-h-[calc(100dvh-4rem)]" onClick={(event) => event.stopPropagation()}>
            <div className={`flex touch-none items-start justify-between gap-4 border-b border-white/70 bg-white/35 px-6 py-5 ${dragStart ? "cursor-grabbing" : "cursor-grab"}`} onPointerDown={handleModalPointerDown} onPointerMove={handleModalPointerMove} onPointerUp={handleModalPointerUp} onPointerCancel={handleModalPointerUp}>
              <div className="flex min-w-0 items-center gap-3"><FtmProfileAvatar name={selectedUser.full_name || selectedUser.email || "User"} userId={selectedUser.id} src={selectedUser.avatar_url} className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#b80049] text-sm font-black text-white" /><div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">User Details</p><h2 id="user-details-title" className="mt-0.5 truncate text-lg font-black text-slate-900">{selectedUser.full_name || "Unnamed user"}</h2><p className="truncate text-xs text-slate-500">{selectedUser.email || "No email address"}</p><p className="mt-1 text-[11px] font-semibold text-slate-600">{formatRole(selectedUser.role)} · Airship Express</p></div></div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${selectedUser.account_status === "Active" ? "bg-emerald-50 text-emerald-700" : selectedUser.account_status === "Locked" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>{selectedUser.account_status || (selectedUser.locked ? "Locked" : "Active")}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${selectedUser.email_confirmed_at ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{selectedUser.email_confirmed_at ? "Verified" : "Unverified"}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">Passkey {selectedUser.passkey_count == null ? "Unavailable" : selectedUser.passkey_count > 0 ? "Registered" : "Not set"}</span></div>
              <button type="button" onClick={closeUserDetails} disabled={passkeyActionBusy} aria-label="Close user details" className="material-symbols-outlined rounded-full p-1.5 text-slate-400 hover:bg-pink-100 hover:text-pink-700 disabled:cursor-not-allowed disabled:opacity-40">close</button>
            </div>
            <div className="space-y-3 p-5 sm:p-6">
              <div>
                <div className="flex items-center justify-between gap-3"><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">01 — Personal Information</h3><button type="button" onClick={() => { setError(""); setUserOptionsLoading(true); setEditUserForm({ full_name: selectedUser.full_name || "", phone: selectedUser.phone || "", employee_id_number: selectedUser.employee_id_number || "", department_id: selectedUser.department_id || "", job_position: selectedUser.job_position || "", employment_status: selectedUser.employment_status || "active" }); setEditUserOpen(true); }} className="rounded-lg border border-pink-200 bg-white px-3 py-1.5 text-xs font-bold text-pink-700">Edit Profile</button></div>
                <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[["Full Name", selectedUser.full_name || "Not recorded"], ["Email Address", selectedUser.email || "Not recorded"], ["Contact Number", selectedUser.phone || "Not recorded"], ["Employee ID", selectedUser.employee_id_number || "Not recorded"], ["Department", selectedUser.department_name || "Not recorded"], ["Job Position", selectedUser.job_position || "Not recorded"]].map(([label, value]) => <div key={label} className="min-w-0 border-b border-pink-50 pb-2"><div className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-500">{label}</div><div className="mt-1 break-words text-xs font-bold text-slate-900">{value}</div></div>)}
                </div>
              </div>
              <section className="rounded-2xl border border-pink-100 bg-white p-4"><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">02 — Account Information</h3><div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">{[["User ID", selectedUser.id], ["Account Created", selectedUser.created_at ? new Date(selectedUser.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Unavailable"], ["Last Sign-in", selectedUser.last_sign_in_at ? new Date(selectedUser.last_sign_in_at).toLocaleString() : "Never signed in"], ["Email Verification", selectedUser.email_confirmed_at ? "Verified" : "Unverified"], ["Account Status", selectedUser.account_status || (selectedUser.locked ? "Locked" : "Active")]].map(([label, value]) => <div key={label} className="min-w-0"><div className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-500">{label}</div><div className="mt-1 break-words text-xs font-bold text-slate-900">{value}</div></div>)}</div></section>
              <section className="rounded-2xl border border-pink-100 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">03 — Role & Permissions</h3><p className="mt-2 text-xs font-bold text-slate-900">Assigned role: {formatRole(selectedUser.role)}</p><p className="mt-1 text-[11px] text-slate-500">Permissions are inherited from the assigned role and managed through Roles & Permissions.</p></div><button type="button" onClick={() => { closeUserDetails(); requestRoleChange(selectedUser, selectedUser.role || "driver"); }} className="rounded-lg border border-pink-200 bg-white px-3 py-1.5 text-[11px] font-bold text-pink-700">Change Role</button></div></section>
              <div className="rounded-2xl border border-pink-100 bg-white p-4">
                <h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">04 — Security Status</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><div><p className="text-[10px] font-bold uppercase text-slate-500">Account access</p><p className="mt-1 text-xs font-bold text-slate-900">{selectedUser.locked ? "Suspended / locked" : "Active"}</p></div><div><p className="text-[10px] font-bold uppercase text-slate-500">Passkey status</p><p className="mt-1 text-xs font-bold text-slate-900">{selectedUser.passkey_count == null ? "Unavailable" : selectedUser.passkey_count > 0 ? `Registered (${selectedUser.passkey_count})` : "Not registered"}</p>{selectedUser.passkey_registered_at && <p className="mt-1 text-[10px] text-slate-500">Registered {new Date(selectedUser.passkey_registered_at).toLocaleString()}</p>}</div><div><p className="text-[10px] font-bold uppercase text-slate-500">Banned until</p><p className="mt-1 text-xs font-bold text-slate-900">{selectedUser.banned_until ? new Date(selectedUser.banned_until).toLocaleString() : "Not banned"}</p></div><div><p className="text-[10px] font-bold uppercase text-slate-500">Email verification</p><p className="mt-1 text-xs font-bold text-slate-900">{selectedUser.email_confirmed_at ? "Verified" : "Unverified"}</p></div><div><p className="text-[10px] font-bold uppercase text-slate-500">MFA status</p><p className="mt-1 text-xs font-bold text-slate-900">{selectedUser.mfa_status || "Unavailable"}</p></div></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-pink-100 bg-white p-4"><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">05 — Active Sessions</h3><p className="mt-2 text-xs font-bold text-slate-900">Session information unavailable</p><p className="mt-1 text-[11px] leading-relaxed text-slate-500">Session inventory is not exposed through the current Supabase Auth endpoint.</p></div>
                <div className="rounded-2xl border border-pink-100 bg-white p-4"><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">06 — Recent Activity</h3><p className="mt-2 text-xs font-bold text-slate-900">{selectedUser.last_sign_in_at ? "Sign-in recorded" : "No sign-in recorded"}</p><p className="mt-1 text-[11px] leading-relaxed text-slate-500">{selectedUser.last_sign_in_at ? new Date(selectedUser.last_sign_in_at).toLocaleString() : "No sign-in timestamp is available."} · Detailed audit records depend on available audit data.</p></div>
              </div>
              <section className="rounded-2xl border border-pink-100 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">07 — Passkey Enrollment</h3><p className="mt-1 text-[11px] text-slate-500">Administrators authorize enrollment. The user registers on their own verified account and device.</p></div><span className="rounded-full bg-pink-50 px-2.5 py-1 text-[10px] font-bold text-pink-800">{passkeyEnrollment?.status || selectedUser.passkey_status || "Loading status"}</span></div>
                {passkeyNotice && <p role="status" className={`mt-3 rounded-xl border px-3 py-2 text-xs font-semibold ${passkeyNotice.tone === "good" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{passkeyNotice.message}</p>}
                <div className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2"><div className="rounded-xl bg-pink-50/50 p-3"><span className="font-bold text-slate-500">Authorization</span><p className="mt-1 font-bold text-slate-900">{passkeyEnrollment ? passkeyEnrollment.enabled ? "Enabled" : "Disabled" : selectedUser.passkey_enrollment_enabled ? "Enabled" : "Loading"}</p></div><div className="rounded-xl bg-pink-50/50 p-3"><span className="font-bold text-slate-500">Invitation</span><p className="mt-1 font-bold text-slate-900">{passkeyEnrollment?.invite ? `${passkeyEnrollment.invite.status.replaceAll("_", " ")} · expires ${new Date(passkeyEnrollment.invite.expiresAt).toLocaleString()}` : "No active invitation"}</p></div><div className="rounded-xl bg-pink-50/50 p-3"><span className="font-bold text-slate-500">Registration</span><p className="mt-1 font-bold text-slate-900">{passkeyEnrollment?.registeredAt ? new Date(passkeyEnrollment.registeredAt).toLocaleString() : "Not registered"}</p></div><div className="rounded-xl bg-pink-50/50 p-3"><span className="font-bold text-slate-500">Verified email</span><p className="mt-1 font-bold text-slate-900">{passkeyEnrollment ? passkeyEnrollment.emailVerified ? passkeyEnrollment.email : "Email is not verified" : selectedUser.email_confirmed_at ? "Verified" : "Unverified"}</p></div></div>
                {passkeyEnrollment?.authenticatorInfo?.length ? <div className="mt-3 space-y-2">{passkeyEnrollment.authenticatorInfo.map((credential) => <div key={credential.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-100 bg-white px-3 py-2"><div><p className="text-xs font-bold text-slate-900">{credential.friendlyName}</p><p className="text-[10px] text-slate-500">Authenticator: {credential.authenticatorAttachment || "WebAuthn (type unavailable)"} · Registered {credential.createdAt ? new Date(credential.createdAt).toLocaleString() : "date unavailable"}{credential.lastUsedAt ? ` · last used ${new Date(credential.lastUsedAt).toLocaleString()}` : ""}</p></div><button type="button" onClick={() => setPasskeyConfirmation({ kind: "credential", user: selectedUser, credential })} disabled={passkeyActionBusy} className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10px] font-bold text-rose-700 disabled:opacity-50">Revoke Credential</button></div>)}</div> : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void loadPasskeyEnrollment(selectedUser)} disabled={passkeyActionBusy} className="rounded-xl border border-pink-200 bg-white px-3 py-2 text-[11px] font-bold text-pink-700 disabled:opacity-50">{passkeyActionBusy ? "Loading..." : "View Enrollment Status"}</button>
                  {!passkeyEnrollment?.enabled && <button type="button" onClick={() => void runPasskeyEnrollmentAction(selectedUser, "enable")} disabled={passkeyActionBusy || !passkeyEnrollment?.emailVerified} title={!passkeyEnrollment?.emailVerified ? "The user must verify their email first." : undefined} className="rounded-xl bg-pink-700 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50">Enable Passkey Enrollment</button>}
                  {passkeyEnrollment?.enabled && !passkeyEnrollment.authenticatorInfo.length && <button type="button" onClick={() => void runPasskeyEnrollmentAction(selectedUser, passkeyEnrollment.invite && ["sent", "pending_registration"].includes(passkeyEnrollment.invite.status) ? "resend" : "send")} disabled={passkeyActionBusy || !passkeyEnrollment.emailVerified} title={!passkeyEnrollment.emailVerified ? "The user must verify their email first." : undefined} className="rounded-xl bg-pink-700 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50">{passkeyEnrollment.invite && ["sent", "pending_registration", "expired"].includes(passkeyEnrollment.invite.status) ? "Resend Invitation" : "Send Passkey Invitation"}</button>}
                  {passkeyEnrollment?.invite && ["sent", "pending_registration"].includes(passkeyEnrollment.invite.status) && <button type="button" onClick={() => setPasskeyConfirmation({ kind: "revoke-invitation", user: selectedUser })} disabled={passkeyActionBusy} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700 disabled:opacity-50">Revoke Invitation</button>}
                  {passkeyEnrollment?.enabled && <button type="button" onClick={() => setPasskeyConfirmation({ kind: "disable", user: selectedUser })} disabled={passkeyActionBusy} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-50">Disable Passkey Enrollment</button>}
                </div>
              </section>
              <div className="rounded-2xl border border-pink-100 bg-pink-50/50 p-4"><h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-pink-700">08 — Administrative Actions</h3><p className="mt-2 text-xs leading-relaxed text-slate-600">Disabling enrollment preserves registered credentials. Revoking a credential requires an explicit confirmation and is recorded in the security audit log.</p>{passwordResetMessage && <p role="status" className="mt-3 rounded-xl border border-pink-100 bg-white px-3 py-2 text-xs font-semibold text-slate-700">{passwordResetMessage}</p>}<div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => { closeUserDetails(); requestLockChange(selectedUser); }} className={`rounded-xl px-3 py-2 text-xs font-bold ${selectedUser.locked ? "border border-emerald-200 bg-white text-emerald-700" : "bg-rose-600 text-white"}`}>{selectedUser.locked ? "Reinstate account" : "Lock account"}</button><button type="button" onClick={() => void sendPasswordReset(selectedUser)} disabled={passwordResetBusy || !selectedUser.email} className="rounded-xl border border-pink-200 bg-white px-3 py-2 text-xs font-bold text-pink-700 disabled:opacity-50">{passwordResetBusy ? "Sending reset…" : "Send Password Reset"}</button></div></div>
            </div>
            <div className="flex justify-end border-t border-white/70 px-6 py-4"><button type="button" onClick={closeUserDetails} className="ftm-soft-button rounded-xl bg-pink-600 px-4 py-2.5 text-sm font-bold text-white">Close</button></div>
          </div>
        </div>
      )}
      {selectedUser && editUserOpen && <div className="fixed inset-0 z-[1450] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="edit-user-title"><form onSubmit={(event) => void saveUserProfile(event)} className="ftm-soft-panel max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-5" onClick={(event) => event.stopPropagation()}><h2 id="edit-user-title" className="text-lg font-black text-slate-900">Edit User Profile</h2><p className="mt-1 text-xs text-slate-500">Update the FTM profile. Email and role changes use their dedicated account workflows.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-[11px] font-bold text-slate-600 sm:col-span-2">Full name<input required maxLength={160} value={editUserForm.full_name} onChange={(event) => setEditUserForm((current) => ({ ...current, full_name: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label><label className="text-[11px] font-bold text-slate-600">Contact number<input type="tel" maxLength={40} value={editUserForm.phone} onChange={(event) => setEditUserForm((current) => ({ ...current, phone: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label><label className="text-[11px] font-bold text-slate-600">Employee ID<input required maxLength={50} value={editUserForm.employee_id_number} onChange={(event) => setEditUserForm((current) => ({ ...current, employee_id_number: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label><label className="text-[11px] font-bold text-slate-600">Department<select required value={editUserForm.department_id} disabled={userOptionsLoading || userOptions.departments.length === 0} onChange={(event) => setEditUserForm((current) => ({ ...current, department_id: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="">{userOptionsLoading ? "Loading departments..." : "Select department"}</option>{userOptions.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label className="text-[11px] font-bold text-slate-600">Job position<select value={editUserForm.job_position} onChange={(event) => setEditUserForm((current) => ({ ...current, job_position: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="">Not specified</option>{userOptions.positions.map((position) => <option key={position.id} value={position.title}>{position.title}</option>)}</select></label><label className="text-[11px] font-bold text-slate-600">Employment status<select required value={editUserForm.employment_status} onChange={(event) => setEditUserForm((current) => ({ ...current, employment_status: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="active">Active</option><option value="probationary">Probationary</option><option value="contractual">Contractual</option><option value="on_leave">On leave</option><option value="inactive">Inactive</option></select></label></div>
        <section className="mt-4 rounded-2xl border border-pink-100 bg-pink-50/40 p-4"><h3 className="text-xs font-black uppercase tracking-wider text-pink-800">Passkey Enrollment</h3><p className="mt-1 text-[10px] text-slate-600">Status: {passkeyEnrollment?.status || selectedUser.passkey_status || "Loading"} · {passkeyEnrollment?.enabled ? "Enrollment enabled" : "Enrollment disabled"}</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => void loadPasskeyEnrollment(selectedUser)} disabled={passkeyActionBusy} className="rounded-lg border border-pink-200 bg-white px-2.5 py-2 text-[10px] font-bold text-pink-700">View Enrollment Status</button>{!passkeyEnrollment?.enabled ? <button type="button" onClick={() => void runPasskeyEnrollmentAction(selectedUser, "enable")} disabled={passkeyActionBusy} className="rounded-lg bg-pink-700 px-2.5 py-2 text-[10px] font-bold text-white">Enable Passkey Enrollment</button> : <><button type="button" onClick={() => void runPasskeyEnrollmentAction(selectedUser, passkeyEnrollment.invite && ["sent", "pending_registration", "expired"].includes(passkeyEnrollment.invite.status) ? "resend" : "send")} disabled={passkeyActionBusy || !passkeyEnrollment.emailVerified || passkeyEnrollment.status === "Registered"} className="rounded-lg bg-pink-700 px-2.5 py-2 text-[10px] font-bold text-white">{passkeyEnrollment.invite ? "Resend Invitation" : "Send Passkey Invitation"}</button><button type="button" onClick={() => setPasskeyConfirmation({ kind: "disable", user: selectedUser })} disabled={passkeyActionBusy} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] font-bold text-slate-700">Disable Passkey Enrollment</button>{passkeyEnrollment.invite && ["sent", "pending_registration"].includes(passkeyEnrollment.invite.status) && <button type="button" onClick={() => setPasskeyConfirmation({ kind: "revoke-invitation", user: selectedUser })} disabled={passkeyActionBusy} className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[10px] font-bold text-rose-700">Revoke Invitation</button>}</>}</div></section>
        {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setEditUserOpen(false)} className="ftm-soft-button rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-600">Cancel</button><button type="submit" disabled={editUserBusy || userOptionsLoading} className="ftm-soft-button rounded-xl bg-pink-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{editUserBusy ? "Saving..." : "Save Profile"}</button></div></form></div>}
      {passkeyConfirmation && <div className="fixed inset-0 z-[1700] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby="passkey-confirmation-title" onClick={() => !passkeyActionBusy && setPasskeyConfirmation(null)}><section className="ftm-soft-panel w-full max-w-md rounded-3xl border border-pink-100 bg-white p-5 shadow-[0_24px_70px_rgba(190,24,93,0.2)]" onClick={(event) => event.stopPropagation()}><div className="flex items-start gap-3"><span className="material-symbols-outlined flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">{passkeyConfirmation.kind === "credential" ? "key_off" : passkeyConfirmation.kind === "disable" ? "passkey" : "link_off"}</span><div><h2 id="passkey-confirmation-title" className="text-base font-black text-slate-900">{passkeyConfirmation.kind === "credential" ? "Revoke this passkey?" : passkeyConfirmation.kind === "disable" ? "Disable passkey enrollment?" : "Revoke this invitation?"}</h2><p className="mt-1 text-xs leading-5 text-slate-600">{passkeyConfirmation.kind === "credential" ? <>Revoke <strong>{passkeyConfirmation.credential.friendlyName}</strong> for <strong>{passkeyConfirmation.user.email || "this account"}</strong>? Passkey sign-in will no longer accept this credential.</> : passkeyConfirmation.kind === "disable" ? "Future enrollment will be disabled and any active invitation revoked. Existing passkey credentials will remain registered." : "This invitation link will stop working immediately. You can send a new invitation later."}</p></div></div><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setPasskeyConfirmation(null)} disabled={passkeyActionBusy} className="ftm-soft-button rounded-xl border border-pink-100 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 disabled:opacity-50">Cancel</button><button type="button" onClick={confirmPasskeyAction} disabled={passkeyActionBusy} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-[0_5px_14px_rgba(225,29,72,0.2)] disabled:opacity-50">{passkeyActionBusy ? "Working..." : passkeyConfirmation.kind === "credential" ? "Revoke Credential" : passkeyConfirmation.kind === "disable" ? "Disable Enrollment" : "Revoke Invitation"}</button></div></section></div>}
    </RoleRestricted>
  );
}
