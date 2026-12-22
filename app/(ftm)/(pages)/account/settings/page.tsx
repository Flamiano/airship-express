"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentRole, getDashboardRouteForRole, getRoleForAuthUser } from "../../../lib/roleAccess";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import GlobalFooter from "../../../components/global/GlobalFooter";
import ThemeToggle from "../../../components/global/ThemeToggle";
import { FTM_SYSTEM_CONFIG_CHANGED_EVENT, persistFtmSettings, readFtmSettings, useFtmSettings, type FtmSystemSettings } from "../../../components/providers/FtmSettingsProvider";
import { supabase } from "../../../lib/supabase/supabaseClient";
import { getOtpExpirationPolicy, recordPasskeyUserOnDevice, updateOtpExpirationPolicy } from "../../../lib/auth";
import { useFtmProfileAvatar } from "../../../components/providers/FtmProfileAvatarProvider";
import FtmProfileAvatar from "../../../components/global/FtmProfileAvatar";
import ManageUsersPage from "../../users/ManageUsersPanel";
import DepartmentAccountManagementPanel from "./components/DepartmentAccountManagementPanel";
import ScheduleManagementPanel from "./components/ScheduleManagementPanel";
import { exportSystemBackup, fetchJson } from "../../../lib/api";
import type { SecurityPolicyKey } from "../../../lib/securityPolicy";
import { PERMISSIONS, type PermissionModule } from "../../../lib/permissions";
import * as XLSX from "xlsx";

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

// Tabs were consolidated: Tracking + Map + Operations -> "mapOperations"
// (they were three near-identical map/display-preference screens);
// Accessibility -> folded into Appearance (it only duplicated the
// reduce-motion toggle); Sessions -> folded into Security (it was a
// dead end with no real functionality of its own).
type TabKey =
  | "overview"
  | "userManagement"
  | "departmentAccounts"
  | "scheduleManagement"
  | "general"
  | "rolePermissions"
  | "organization"
  | "integrations"
  | "appearance"
  | "security"
  | "notifications"
  | "data"
  | "auditLogs"
  | "systemMonitoring"
  // Retained for type safety of dormant legacy sections. The tab parser no
  // longer accepts these keys, so they cannot appear in Settings navigation.
  | "departments" | "privacy" | "mapOperations" | "about" | "workspace" | "activity";

type SettingsDirectoryItem = {
  title: string;
  description: string;
  icon: string;
  tab?: TabKey;
  href?: string;
  adminOnly?: boolean;
};

const SETTINGS_DIRECTORY: SettingsDirectoryItem[] = [
  { title: "General Settings", description: "Regional defaults and application-wide preferences.", icon: "tune", tab: "general", adminOnly: true },
  { title: "Account & User Management", description: "Administer FTM accounts, access, and role assignments.", icon: "group", tab: "userManagement", adminOnly: true },
  { title: "Department Account Management", description: "Register department Gmail accounts, assign portal access, issue temp passwords, and view audit logs.", icon: "domain_add", tab: "departmentAccounts", adminOnly: true },
  { title: "Schedule Management", description: "Set delivery operating hours, slot capacity, holidays, and blocked dates.", icon: "calendar_month", tab: "scheduleManagement", adminOnly: true },
  { title: "Roles & Permissions", description: "Review module access rules for each supported FTM role.", icon: "verified_user", tab: "rolePermissions", adminOnly: true },
  { title: "Organization Information", description: "Maintain organization details, departments, and account assignments.", icon: "apartment", tab: "organization", adminOnly: true },
  { title: "Security & Access Policies", description: "Manage sign-in protections, passkeys, and access controls.", icon: "lock", tab: "security", adminOnly: true },
  { title: "Notifications & Preferences", description: "Control personal FTM notification and alert preferences.", icon: "notifications_active", tab: "notifications" },
  { title: "Appearance & Customization", description: "Choose theme, motion, and layout density for this device.", icon: "palette", tab: "appearance" },
  { title: "Integrations & API Configuration", description: "Check connected FTM services without exposing credentials.", icon: "cable", tab: "integrations", adminOnly: true },
  { title: "Data Management & Backup", description: "Export actual FTM records and manage local preferences.", icon: "database", tab: "data" },
  { title: "Audit Logs", description: "Review saved configuration changes and their actors.", icon: "history", tab: "auditLogs", adminOnly: true },
  { title: "System Monitoring", description: "Check FTM application, database, and routing service health.", icon: "monitor_heart", tab: "systemMonitoring", adminOnly: true },
];

type NotificationPrefs = FtmSystemSettings["notifications"];
type BackupDownloadKind = "system" | "account";
type GeneralSystemConfig = Record<string, string>;
type FtmDepartment = { id: string; code: string; name: string; head_user_id: string | null; contact_email: string | null; contact_phone: string | null; parent_department_id: string | null; is_active: boolean };
type DepartmentAccount = { id: string; email?: string | null; full_name?: string | null; role?: string | null; department_id?: string | null };
type SystemHealthSnapshot = {
  application: { status: string; responseMs: number; nodeVersion: string; uptimeSeconds: number };
  database: { status: string; responseMs: number; detail: string };
  routing: { status: string; responseMs: number; detail: string };
  checkedAt: string;
};

const EMPTY_GENERAL_SYSTEM_CONFIG: GeneralSystemConfig = {
  systemName: "",
  language: "English",
  timezone: "Asia/Manila",
  dateFormat: "MM/DD/YYYY",
  timeFormat: "12-hour",
  currency: "PHP",
  distanceUnit: "km",
  weightUnit: "kg",
  volumeUnit: "L",
  landingPage: "Role dashboard",
};

type AlertPrefs = {
  leadTimeMinutes: "5" | "10" | "15" | "30";
  escalateUnacknowledged: boolean;
};

type SecuritySettingKey = keyof FtmSystemSettings["security"];
type SecuritySettings = FtmSystemSettings["security"];

type SecurityModal = "password" | "sessions" | null;

type PasskeyDevice = {
  id: string;
  friendly_name?: string;
  created_at: string;
  last_used_at?: string;
};

function formatPasskeyDate(value?: string) {
  if (!value) return "Not used yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not available"
    : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

const SECURITY_SETTINGS_STORAGE_KEY = "ftm-security-settings";
const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  rbacEnabled: true,
  passkeyMode: "software",
  otpLifetimeSeconds: 60,
  hashFunction: "Argon2id",
  sessionTimeoutMinutes: 5,
  lockoutThreshold: 5,
  lockoutDurationMinutes: 15,
  maxUsersPerDevice: 1,
};

/* ------------------------------------------------------------------ */
/*  Soft 3D / Inflated Styling Helpers                               */
/* ------------------------------------------------------------------ */

// Soft UI inflated card effect
const INFLATED_CARD =
  "settings-soft-card rounded-[28px] border border-white/80 bg-gradient-to-b from-white/95 to-pink-50/35 p-6 shadow-[0_16px_34px_rgba(190,24,93,0.08),inset_1px_1px_0_rgba(255,255,255,1),inset_-4px_-6px_12px_rgba(244,114,182,0.12)] backdrop-blur-md";

// Soft UI button/pill standard
const INFLATED_BUTTON =
  "settings-soft-button transition-all duration-200 active:scale-95 shadow-[0_7px_16px_rgba(190,24,93,0.1),inset_1px_1px_0_rgba(255,255,255,0.85),inset_-2px_-3px_6px_rgba(190,24,93,0.08)]";

function SecurityControlCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className={INFLATED_CARD}>
      <div className="mb-4">
        <h3 className="text-base font-black text-slate-800">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed font-medium text-slate-500">{description}</p>
      </div>
      {children}
    </div>
  );
}

function InflatedToggle({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      onClick={onChange}
      aria-pressed={checked}
      className={`relative inline-flex h-7 w-12 items-center rounded-full p-1 transition-colors duration-200 shadow-[inset_2px_2px_4px_rgba(0,0,0,0.15)] ${
        checked ? "bg-pink-500" : "bg-slate-300"
      }`}
    >
      <span
        className={`h-5 w-5 rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.2)] transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function SoftModal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
      <div className={`relative z-10 w-full max-w-md ${INFLATED_CARD}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-black text-slate-900">{title}</h3>
            {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className={`rounded-[14px] bg-white px-2.5 py-1.5 text-xs font-black text-slate-600 ${INFLATED_BUTTON}`}>
            Close
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main component                                                    */
/* ------------------------------------------------------------------ */

export default function ProfilePage() {
  const { settings, updateSettings, resetPersonalization } = useFtmSettings();
  const generalPreferences = settings.preferences;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const supportedTabs: TabKey[] = ["overview", "userManagement", "departmentAccounts", "scheduleManagement", "general", "rolePermissions", "organization", "appearance", "security", "notifications", "integrations", "data", "auditLogs", "systemMonitoring"];
  const requestedTab = searchParams.get("tab") as TabKey | null;
  const activeTab = requestedTab && supportedTabs.includes(requestedTab) ? requestedTab : "overview";
  const [role, setRole] = useState<string>("User");
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("account@airship.com");
  const [displayName, setDisplayName] = useState("Account");
  const { avatarUrl, previewUrl, pendingImage, busy: avatarBusy, progress: avatarProgress, error: avatarError, chooseFile, save: saveAvatar, remove: removeAvatar } = useFtmProfileAvatar();
  const [settingsSearch, setSettingsSearch] = useState("");

  const selectTab = (tab: TabKey) => {
    router.replace(`${pathname}?tab=${encodeURIComponent(tab)}`, { scroll: false });
  };

  // Profile editing
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [tempDisplayName, setTempDisplayName] = useState(displayName);
  const [tempEmail, setTempEmail] = useState(email);

  // Notifications
  const [notifications, setNotifications] = useState<NotificationPrefs>(() => readFtmSettings().notifications);
  const [alertPrefs, setAlertPrefs] = useState<AlertPrefs>(() => {
    const defaults: AlertPrefs = { leadTimeMinutes: "15", escalateUnacknowledged: true };
    if (typeof window === "undefined") return defaults;
    try { return { ...defaults, ...JSON.parse(window.localStorage.getItem("ftm-alert-preferences") || "{}") }; } catch { return defaults; }
  });
  const [reducedMotion, setReducedMotion] = useState(() => readFtmSettings().appearance.reducedMotion);
  const [advancedPreferences, setAdvancedPreferences] = useState(() => {
    const synced = readFtmSettings();
    return {
      profileVisibility: synced.privacy.profileVisibility,
      locationTracking: synced.privacy.locationTracking,
      activeTripTracking: synced.privacy.activeTripTracking,
      mapView: synced.operations.mapView,
      tripFilter: synced.operations.tripFilter,
      vehicleMarkers: synced.operations.vehicleMarkers,
      driverMarkers: synced.operations.driverMarkers,
      routeLines: synced.operations.routeLines,
      courierWaypoints: synced.operations.courierWaypoints,
      autoCenter: synced.operations.autoCenter,
    };
  });

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  useAutoDismissNotice(statusMessage, setStatusMessage, null);
  const [statusTone, setStatusTone] = useState<"good" | "bad">("good");
  const [generalSystemConfig, setGeneralSystemConfig] = useState<GeneralSystemConfig>(EMPTY_GENERAL_SYSTEM_CONFIG);
  const [organizationConfig, setOrganizationConfig] = useState<GeneralSystemConfig>({ companyName: "", companyAddress: "", contactEmail: "", contactPhone: "", description: "" });
  const [systemConfigSaving, setSystemConfigSaving] = useState(false);
  const [systemConfigError, setSystemConfigError] = useState<string | null>(null);
  const [systemSettingsAudit, setSystemSettingsAudit] = useState<Array<{ id: number | string; category: string; action: string; actor_id: string | null; created_at: string }>>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealthSnapshot | null>(null);
  const [systemHealthError, setSystemHealthError] = useState<string | null>(null);
  const [departmentList, setDepartmentList] = useState<FtmDepartment[]>([]);
  const [departmentAccounts, setDepartmentAccounts] = useState<DepartmentAccount[]>([]);
  const [departmentDraft, setDepartmentDraft] = useState({ id: "", code: "", name: "", head_user_id: "", contact_email: "", contact_phone: "", parent_department_id: "", is_active: true });
  const [departmentError, setDepartmentError] = useState<string | null>(null);
  const [departmentSaving, setDepartmentSaving] = useState(false);
  const securitySettings = useMemo<SecuritySettings>(() => {
    const saved = { ...DEFAULT_SECURITY_SETTINGS, ...settings.security };
    return { ...saved, rbacEnabled: true, passkeyMode: "software" };
  }, [settings.security]);
  const securitySettingsRef = useRef(securitySettings);
  const securitySaveInFlight = useRef(false);
  const [securitySaving, setSecuritySaving] = useState(false);

  useEffect(() => {
    securitySettingsRef.current = securitySettings;
  }, [securitySettings]);

  // Personal account security (available to every role, not just admins)
  const [securityModal, setSecurityModal] = useState<SecurityModal>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyDevices, setPasskeyDevices] = useState<PasskeyDevice[]>([]);
  const [passkeyActionId, setPasskeyActionId] = useState<string | null>(null);
  const [passkeyRegistrationOpen, setPasskeyRegistrationOpen] = useState(false);
  const [passkeyAccountConfirmed, setPasskeyAccountConfirmed] = useState(false);
  const [backupVerificationOpen, setBackupVerificationOpen] = useState(false);
  const [backupPassword, setBackupPassword] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupProgress, setBackupProgress] = useState(0);
  const [backupDownloadKind, setBackupDownloadKind] = useState<BackupDownloadKind>("system");

  const updateSecuritySetting = useCallback(
    <K extends SecuritySettingKey>(key: K, value: SecuritySettings[K]) => {
      const nextState = { ...securitySettingsRef.current, [key]: value } as SecuritySettings;
      securitySettingsRef.current = nextState;

      const providerSettings = readFtmSettings();
      const providerNext = { ...providerSettings, security: { ...providerSettings.security, ...nextState } };

      window.localStorage.setItem(SECURITY_SETTINGS_STORAGE_KEY, JSON.stringify(nextState));
      persistFtmSettings(providerNext);
      window.dispatchEvent(new CustomEvent("ftm:security-settings-changed", { detail: nextState }));
      updateSettings("security", nextState);
    },
    [updateSettings]
  );

  const updateOtpExpiration = async (seconds: number) => {
    const previousValue = securitySettings.otpLifetimeSeconds;
    updateSecuritySetting("otpLifetimeSeconds", seconds);

    try {
      const result = await updateOtpExpirationPolicy(seconds);
      updateSecuritySetting("otpLifetimeSeconds", result.otpLifetimeSeconds);
      showToast(`OTP expiration is now ${result.otpLifetimeSeconds / 60} minute${result.otpLifetimeSeconds === 60 ? "" : "s"} for all FTM sign-ins.`);
    } catch (error) {
      updateSecuritySetting("otpLifetimeSeconds", previousValue);
      showToast(error instanceof Error ? error.message : "Unable to update the OTP expiration policy.", "bad");
    }
  };

  const showToast = useCallback((message: string, tone: "good" | "bad" = "good") => {
    setStatusMessage(message);
    setStatusTone(tone);
  }, []);

  const saveSecuritySetting = async (key: SecurityPolicyKey, value: number) => {
    if (securitySaveInFlight.current) return;
    securitySaveInFlight.current = true;
    setSecuritySaving(true);
    try {
      await fetchJson("/api/system-settings", {
        method: "PATCH",
        body: JSON.stringify({ category: "security", config: { [key]: String(value) } }),
      });
      updateSecuritySetting(key, value);
      showToast("Security setting saved.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Unable to save security settings. Please try again.", "bad");
    } finally {
      securitySaveInFlight.current = false;
      setSecuritySaving(false);
    }
  };

  useEffect(() => {
    if (!String(role).toLowerCase().replace(/[_\s]/g, "").includes("admin")) return;
    let active = true;
    void fetch("/api/system-settings", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Unable to load application settings.");
        if (!active) return;
        const general = Array.isArray(body.settings) ? body.settings.find((item: { category?: string }) => item.category === "general") : null;
        const organization = Array.isArray(body.settings) ? body.settings.find((item: { category?: string }) => item.category === "organization") : null;
        if (general?.config && typeof general.config === "object") {
          setGeneralSystemConfig({ ...EMPTY_GENERAL_SYSTEM_CONFIG, ...general.config });
        }
        if (organization?.config && typeof organization.config === "object") {
          setOrganizationConfig((current) => ({ ...current, ...organization.config }));
        }
        setSystemSettingsAudit(Array.isArray(body.audit) ? body.audit : []);
        setSystemConfigError(null);
      })
      .catch((error: unknown) => {
        if (active) setSystemConfigError(error instanceof Error ? error.message : "Unable to load application settings.");
      });
    return () => { active = false; };
  }, [role]);

  const fetchDepartmentDirectory = async () => {
    const response = await fetch("/api/system-settings/departments", { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.details || result.error || "Unable to load department settings.");
    setDepartmentList(Array.isArray(result.departments) ? result.departments : []);
    setDepartmentAccounts(Array.isArray(result.users) ? result.users : []);
    setDepartmentError(null);
  };

  useEffect(() => {
    if (activeTab !== "organization" || !String(role).toLowerCase().replace(/[_\s]/g, "").includes("admin")) return;
    let active = true;
    void fetch("/api/system-settings/departments", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.details || result.error || "Unable to load department settings.");
        if (!active) return;
        setDepartmentList(Array.isArray(result.departments) ? result.departments : []);
        setDepartmentAccounts(Array.isArray(result.users) ? result.users : []);
        setDepartmentError(null);
      })
      .catch((error: unknown) => { if (active) setDepartmentError(error instanceof Error ? error.message : "Unable to load department settings."); });
    return () => { active = false; };
  }, [activeTab, role]);

  const saveDepartment = async () => {
    setDepartmentSaving(true);
    setDepartmentError(null);
    try {
      const response = await fetch("/api/system-settings/departments", {
        method: departmentDraft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...departmentDraft, head_user_id: departmentDraft.head_user_id || null, parent_department_id: departmentDraft.parent_department_id || null }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to save department.");
      await fetchDepartmentDirectory();
      setDepartmentDraft({ id: "", code: "", name: "", head_user_id: "", contact_email: "", contact_phone: "", parent_department_id: "", is_active: true });
      showToast(departmentDraft.id ? "Department updated and audited." : "Department created and audited.");
    } catch (error) {
      setDepartmentError(error instanceof Error ? error.message : "Unable to save department.");
    } finally {
      setDepartmentSaving(false);
    }
  };

  const assignDepartment = async (userId: string, departmentId: string) => {
    setDepartmentError(null);
    try {
      const response = await fetch("/api/system-settings/departments/assignments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, departmentId: departmentId || null }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to assign department.");
      setDepartmentAccounts((current) => current.map((account) => account.id === userId ? { ...account, department_id: departmentId || null } : account));
      showToast("Department assignment updated and audited.");
    } catch (error) {
      setDepartmentError(error instanceof Error ? error.message : "Unable to assign department.");
    }
  };

  const refreshSystemHealth = useCallback(() => {
    setSystemHealthError(null);
    void fetch("/api/system-settings/health", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Unable to check system health.");
        setSystemHealth(result as SystemHealthSnapshot);
      })
      .catch((error: unknown) => setSystemHealthError(error instanceof Error ? error.message : "Unable to check system health."));
  }, []);

  useEffect(() => {
    if (!(activeTab === "systemMonitoring" || activeTab === "integrations") || !String(role).toLowerCase().replace(/[_\s]/g, "").includes("admin")) return;
    const timer = window.setTimeout(refreshSystemHealth, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, role, refreshSystemHealth]);

  const saveGeneralSystemConfig = async () => {
    if (!generalSystemConfig.systemName.trim()) {
      setSystemConfigError("System name is required.");
      return;
    }
    setSystemConfigSaving(true);
    setSystemConfigError(null);
    try {
      const response = await fetch("/api/system-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "general", config: generalSystemConfig }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to save application settings.");
      window.dispatchEvent(new CustomEvent(FTM_SYSTEM_CONFIG_CHANGED_EVENT, { detail: generalSystemConfig }));
      const auditResponse = await fetch("/api/system-settings", { cache: "no-store" });
      const auditResult = await auditResponse.json().catch(() => ({}));
      if (auditResponse.ok && Array.isArray(auditResult.audit)) setSystemSettingsAudit(auditResult.audit);
      showToast("General system settings saved and audit logged.");
    } catch (error) {
      setSystemConfigError(error instanceof Error ? error.message : "Unable to save application settings.");
    } finally {
      setSystemConfigSaving(false);
    }
  };

  const saveOrganizationConfig = async () => {
    if (!organizationConfig.companyName.trim()) {
      setSystemConfigError("Organization name is required.");
      return;
    }
    setSystemConfigSaving(true);
    setSystemConfigError(null);
    try {
      const response = await fetch("/api/system-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "organization", config: organizationConfig }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.details || result.error || "Unable to save organization information.");
      window.dispatchEvent(new CustomEvent(FTM_SYSTEM_CONFIG_CHANGED_EVENT, { detail: { ...generalSystemConfig, ...organizationConfig } }));
      const auditResponse = await fetch("/api/system-settings", { cache: "no-store" });
      const auditResult = await auditResponse.json().catch(() => ({}));
      if (auditResponse.ok && Array.isArray(auditResult.audit)) setSystemSettingsAudit(auditResult.audit);
      showToast("Organization information saved and audit logged.");
    } catch (error) {
      setSystemConfigError(error instanceof Error ? error.message : "Unable to save organization information.");
    } finally {
      setSystemConfigSaving(false);
    }
  };

  // This stable callback is intentionally retained by the settings effect.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const loadPasskeyDevices = useCallback(async () => {
    const { data: passkeys, error } = await supabase.auth.passkey.list();
    if (error) {
      showToast(error.message || "Unable to load registered passkeys.", "bad");
      return [];
    }

    const devices = Array.isArray(passkeys) ? (passkeys as PasskeyDevice[]) : [];
    setPasskeyDevices(devices);
    return devices;
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  }, [showToast]);

  useEffect(() => {
    const loadUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      try {
        const policy = await getOtpExpirationPolicy();
        if ([60, 120, 240, 300, 600].includes(policy.otpLifetimeSeconds)) {
          updateSecuritySetting("otpLifetimeSeconds", policy.otpLifetimeSeconds);
        }
      } catch {
        // Keep the local value when the policy endpoint is temporarily unavailable.
      }
      const savedEmail = window.localStorage.getItem("email") || "account@airship.com";
      const savedName = window.localStorage.getItem("displayName") || "Account";
      const nextEmail = user?.email || savedEmail;
      const nextName = user?.user_metadata?.full_name || user?.email || savedName;
      setRole(getRoleForAuthUser(user) ?? getCurrentRole() ?? "User");
      setCurrentUserId(user?.id ?? null);
      setEmail(nextEmail);
      setTempEmail(nextEmail);
      setDisplayName(nextName);
      setTempDisplayName(nextName);
      const passkeys = await loadPasskeyDevices();
      if (user && passkeys.length > 0) {
        recordPasskeyUserOnDevice(user.id);
        window.localStorage.setItem("ftm-passkey-registration", JSON.stringify({ userId: user.id, email: user.email, count: passkeys.length }));
      }
    };
    void loadUser();
    const { data: authSubscription } = supabase.auth.onAuthStateChange(() => void loadUser());
    return () => {
      authSubscription.subscription.unsubscribe();
    };
  }, [loadPasskeyDevices, showToast, updateSecuritySetting]);

  const updateReducedMotion = (value: boolean) => {
    setReducedMotion(value);
    window.localStorage.setItem("ftm-reduced-motion", String(value));
    updateSettings("appearance", { reducedMotion: value });
  };

  const updateAdvancedPreference = (key: keyof typeof advancedPreferences, value: string | boolean) => {
    setAdvancedPreferences((current) => {
      const next = { ...current, [key]: value };
      window.localStorage.setItem("ftm-advanced-preferences", JSON.stringify(next));
      updateSettings("privacy", { profileVisibility: next.profileVisibility, locationTracking: next.locationTracking, activeTripTracking: next.activeTripTracking });
      updateSettings("operations", { mapView: next.mapView, tripFilter: next.tripFilter, vehicleMarkers: next.vehicleMarkers, driverMarkers: next.driverMarkers, routeLines: next.routeLines, courierWaypoints: next.courierWaypoints, autoCenter: next.autoCenter });
      return next;
    });
  };

  const updateAlertPreference = <K extends keyof AlertPrefs>(key: K, value: AlertPrefs[K]) => {
    setAlertPrefs((current) => {
      const next = { ...current, [key]: value };
      window.localStorage.setItem("ftm-alert-preferences", JSON.stringify(next));
      return next;
    });
  };

  const updateNotificationPreference = <K extends keyof FtmSystemSettings["notifications"]>(key: K, value: FtmSystemSettings["notifications"][K]) => {
    setNotifications((current) => {
      const next = { ...current, [key]: value } as FtmSystemSettings["notifications"];
      updateSettings("notifications", next);
      return next;
    });
  };

  const normalizedRole = useMemo(() => String(role).toLowerCase().replace(/[_\s]/g, ""), [role]);
  const isAdmin = normalizedRole.includes("admin");

  const visibleSettingsDirectory = SETTINGS_DIRECTORY.filter((item) =>
    (!item.adminOnly || isAdmin)
    && `${item.title} ${item.description}`.toLowerCase().includes(settingsSearch.trim().toLowerCase())
  );
  const openSettingsCategory = (item: SettingsDirectoryItem) => { if (item.tab) selectTab(item.tab); };

  const onAvatarFile = (file: File | null) => {
    void chooseFile(file);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    void (async () => {
      const { error } = await supabase.auth.updateUser({ email: tempEmail, data: { full_name: tempDisplayName } });
      if (error) {
        showToast(error.message, "bad");
        return;
      }
      setDisplayName(tempDisplayName);
      setEmail(tempEmail);
      window.localStorage.setItem("displayName", tempDisplayName);
      window.localStorage.setItem("email", tempEmail);
      setIsEditingProfile(false);
      showToast("Profile updated successfully.");
    })();
  };

  const closeSecurityModal = () => {
    setSecurityModal(null);
    setNewPassword("");
    setConfirmPassword("");
  };

  const changePassword = async () => {
    if (newPassword.length < 8) {
      showToast("Password must be at least 8 characters.", "bad");
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast("Passwords do not match.", "bad");
      return;
    }
    setPasswordBusy(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPasswordBusy(false);
    if (error) {
      showToast(error.message, "bad");
      return;
    }
    showToast("Password changed successfully.");
    closeSecurityModal();
  };

  const registerSoftwarePasskey = async () => {
    setPasskeyRegistrationOpen(false);
    showToast("Passkey enrollment must be started from an active invitation sent by an FTM administrator.", "bad");
  };

  const openPasskeyRegistration = () => {
    setPasskeyAccountConfirmed(false);
    showToast("Ask an FTM administrator to enable passkey enrollment and send an invitation.", "bad");
  };

  const confirmPasskeyRegistration = () => {
    if (currentUserId) {
      void registerSoftwarePasskey();
      return;
    }

    showToast("Your account session has expired. Sign in again before registering a passkey.", "bad");
  };

  const renamePasskey = async (device: PasskeyDevice) => {
    const nextName = window.prompt("Name this passkey device", device.friendly_name || "My device")?.trim();
    if (!nextName || nextName === device.friendly_name) return;

    setPasskeyActionId(device.id);
    const { data, error } = await supabase.auth.passkey.update({ passkeyId: device.id, friendlyName: nextName });
    setPasskeyActionId(null);
    if (error) {
      showToast(error.message || "Unable to rename this passkey.", "bad");
      return;
    }

    setPasskeyDevices((current) => current.map((item) => item.id === device.id ? { ...item, ...(data as PasskeyDevice) } : item));
    showToast("Passkey device name updated.");
  };

  const removePasskey = async (device: PasskeyDevice) => {
    const lastDeviceWarning = passkeyDevices.length === 1
      ? " This is the last registered passkey, so you will need to register a new one before passkey-only sign-in can work."
      : "";
    if (!window.confirm(`Remove ${device.friendly_name || "this passkey device"}?${lastDeviceWarning}`)) return;

    setPasskeyActionId(device.id);
    const { error } = await supabase.auth.passkey.delete({ passkeyId: device.id });
    setPasskeyActionId(null);
    if (error) {
      showToast(error.message || "Unable to remove this passkey.", "bad");
      return;
    }

    setPasskeyDevices((current) => current.filter((item) => item.id !== device.id));
    showToast("Passkey device removed.");
  };

  const signOutOtherSessions = async () => {
    const { error } = await supabase.auth.signOut({ scope: "others" });
    if (error) {
      showToast(error.message, "bad");
      return;
    }
    showToast("Other sessions have been signed out.");
    closeSecurityModal();
  };

  const downloadAccountData = () => {
    setBackupDownloadKind("account");
    setBackupVerificationOpen(true);
  };

  const buildAccountDataWorkbook = () => {
    const payload = {
      profile: { displayName, email, role },
      generalPreferences,
      advancedPreferences,
      notifications,
      alertPrefs,
      reducedMotion,
      systemSettings: settings,
      exportedAt: new Date().toISOString(),
    };
    const rows = [["Section", "Setting", "Value"]];
    Object.entries(payload).forEach(([section, value]) => {
      if (section === "exportedAt") {
        rows.push(["Export", "Exported at", String(value)]);
        return;
      }
      if (typeof value === "object" && value !== null) {
        Object.entries(value).forEach(([key, nestedValue]) => {
          rows.push([section, key, typeof nestedValue === "object" ? JSON.stringify(nestedValue) : String(nestedValue)]);
        });
      } else {
        rows.push([section, "Value", String(value)]);
      }
    });
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = [{ wch: 24 }, { wch: 34 }, { wch: 90 }];
    XLSX.utils.book_append_sheet(workbook, sheet, "Account Data");
    return new Blob([XLSX.write(workbook, { bookType: "xlsx", type: "array" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  };

  const downloadSystemBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupProgress(1);
    let progressTimer: number | undefined;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.email || !backupPassword) {
        throw new Error("Enter your account password to verify this backup download.");
      }

      setBackupProgress(20);
      const { error: verificationError } = await supabase.auth.signInWithPassword({ email: user.email, password: backupPassword });
      if (verificationError) throw new Error("Password verification failed. Check your password and try again.");

      setBackupProgress(40);
      progressTimer = window.setInterval(() => {
        setBackupProgress((current) => Math.min(85, current + 1));
      }, 350);
      const blob = backupDownloadKind === "system" ? await exportSystemBackup() : buildAccountDataWorkbook();
      if (progressTimer) window.clearInterval(progressTimer);
      progressTimer = undefined;
      setBackupProgress(85);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = backupDownloadKind === "system"
        ? `airship-express-supabase-backup-${new Date().toISOString().slice(0, 10)}.xlsx`
        : `airship-express-account-data-${new Date().toISOString().slice(0, 10)}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
      setBackupProgress(100);
      setBackupVerificationOpen(false);
      setBackupPassword("");
      showToast(backupDownloadKind === "system" ? "The Supabase system backup was downloaded." : "Your account data was downloaded as an Excel workbook.");
    } catch (error) {
      if (progressTimer) window.clearInterval(progressTimer);
      setBackupProgress(0);
      showToast(error instanceof Error ? error.message : "The system backup could not be created.", "bad");
    } finally {
      if (progressTimer) window.clearInterval(progressTimer);
      setBackupBusy(false);
    }
  };

  const closeBackupVerification = () => {
    if (backupBusy) return;
    setBackupVerificationOpen(false);
    setBackupPassword("");
    setBackupProgress(0);
    setBackupDownloadKind("system");
  };

  return (
    <div className="settings-soft-shell min-h-screen flex flex-col text-slate-800 font-sans selection:bg-pink-500 selection:text-white">
      <GlobalNavbar />

      <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 py-6 sm:px-6 lg:px-8">
        <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)] xl:items-start">
          <aside className="settings-soft-hero rounded-[28px] p-4 xl:sticky xl:top-6">
            <div className="flex items-center gap-3 border-b border-pink-100/80 pb-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px] bg-gradient-to-br from-pink-500 to-rose-600 text-xl font-black text-white shadow-[0_8px_20px_rgba(244,63,94,0.35),inset_1.5px_1.5px_0_rgba(255,255,255,0.4),inset_-3px_-4px_8px_rgba(0,0,0,0.2)]">
                <FtmProfileAvatar name={displayName} src={avatarUrl} className="flex h-full w-full items-center justify-center rounded-[20px] object-cover" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-base font-black text-slate-900">{displayName}</div>
                <div className="truncate text-[11px] font-semibold text-slate-500">{email}</div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 rounded-[20px] border border-pink-100 bg-white/70 p-3">
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-pink-500">Role</div>
                <div className="mt-1 text-sm font-black text-slate-800">{String(role).replace(/_/g, " ")}</div>
              </div>
              <a
                href={getDashboardRouteForRole(role)}
                className={`inline-flex items-center justify-center rounded-[14px] border border-white/80 bg-gradient-to-b from-white to-slate-100 px-3 py-2 text-[10px] font-extrabold text-slate-700 hover:text-pink-600 ${INFLATED_BUTTON}`}
              >
                Dashboard
              </a>
            </div>

            <label className="mt-5 flex items-center gap-2 rounded-2xl border border-pink-100 bg-white/75 px-3 py-2.5 shadow-[inset_2px_2px_5px_rgba(190,24,93,0.05)]">
              <span className="material-symbols-outlined text-[18px] text-slate-400">search</span>
              <input value={settingsSearch} onChange={(event) => setSettingsSearch(event.target.value)} placeholder="Search settings..." className="min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400" aria-label="Search settings" />
            </label>

            <nav className="mt-3 max-h-[58vh] space-y-1 overflow-y-auto pr-1" aria-label="Settings categories">
              <button type="button" onClick={() => selectTab("overview")} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-xs font-extrabold transition ${activeTab === "overview" ? "bg-pink-100 text-pink-800 shadow-[0_7px_16px_rgba(190,24,93,0.1),inset_1px_1px_0_white]" : "text-slate-600 hover:bg-white/80"}`}>
                <span className="material-symbols-outlined text-[18px] text-pink-600">apps</span>All Settings
              </button>
              {visibleSettingsDirectory.map((item) => {
                const selected = item.tab === activeTab;
                return <button key={item.title} type="button" onClick={() => openSettingsCategory(item)} title={item.title} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-xs font-bold transition ${selected ? "bg-pink-100 text-pink-800 shadow-[0_7px_16px_rgba(190,24,93,0.1),inset_1px_1px_0_white]" : "text-slate-600 hover:bg-white/80"}`}>
                  <span className={`material-symbols-outlined text-[18px] ${selected ? "text-pink-600" : "text-pink-500"}`}>{item.icon}</span><span className="min-w-0 flex-1 truncate">{item.title}</span>{selected && <span className="text-pink-600">›</span>}
                </button>;
              })}
            </nav>
          </aside>

          <div className="space-y-6">
            <header className="settings-soft-hero rounded-[30px] p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-500">Airship Express · Configuration Center</p>
                  <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">System Settings</h1>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectTab("overview")}
                    className={`rounded-[16px] border border-white/80 bg-white/70 px-3 py-2 text-[11px] font-black text-slate-700 ${INFLATED_BUTTON}`}
                  >
                    Overview
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab("security")}
                    className={`rounded-[16px] bg-gradient-to-b from-pink-500 to-pink-600 px-3 py-2 text-[11px] font-black text-white ${INFLATED_BUTTON}`}
                  >
                    Security
                  </button>
                </div>
              </div>
            </header>

            {/* Global Toast / Feedback Messages */}
            {statusMessage && (
              <div className={`rounded-[24px] border p-4 text-xs font-bold shadow-[inset_1px_1px_0_rgba(255,255,255,0.8)] animate-fadeIn ${statusTone === "good" ? "border-emerald-200/80 bg-emerald-100/70 text-emerald-900" : "border-rose-200/80 bg-rose-100/70 text-rose-900"}`}>
                {statusMessage}
              </div>
            )}
            {/* =================================-------------------------------- */}
            {/* TAB CONTENTS                                                     */}
            {/* =================================-------------------------------- */}

        {/* ---------------- Overview Tab ---------------- */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            <section className="settings-soft-hero overflow-hidden rounded-[28px] border border-white/90 bg-gradient-to-r from-white via-pink-50 to-pink-100/80 p-4 shadow-[0_18px_36px_rgba(190,24,93,0.1),inset_1px_1px_0_white] sm:p-5">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px] bg-gradient-to-br from-pink-500 to-rose-600 text-white shadow-[0_10px_18px_rgba(190,24,93,0.25),inset_1px_1px_0_rgba(255,255,255,0.55)]"><span className="material-symbols-outlined text-[30px]">settings</span></div>
                  <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">Configuration Center</p><h2 className="mt-1 text-xl font-black tracking-tight text-slate-900">Welcome to System Settings</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">Manage FTM accounts, access, organization details, application preferences, and connected services.</p></div>
                </div>
                <div className="rounded-2xl border border-white/90 bg-white/70 px-3 py-2 text-[11px] font-bold text-pink-800 shadow-[inset_1px_1px_0_white]">{isAdmin ? "Administrator access" : `Signed in as ${String(role).replace(/_/g, " ")}`}</div>
              </div>
            </section>

            <section aria-label="Settings categories" className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {visibleSettingsDirectory.map((item) => {
                return <button key={item.title} type="button" onClick={() => openSettingsCategory(item)} className="group flex min-h-[98px] items-center gap-3 rounded-[22px] border border-white/90 bg-gradient-to-b from-white to-pink-50/55 p-3 text-left shadow-[0_10px_20px_rgba(190,24,93,0.08),inset_1px_1px_0_white,inset_-2px_-3px_7px_rgba(244,114,182,0.08)] transition duration-200 hover:-translate-y-0.5 hover:border-pink-200 hover:shadow-[0_14px_24px_rgba(190,24,93,0.13)]">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white bg-gradient-to-br from-pink-100 to-pink-200 text-pink-700 shadow-[0_5px_10px_rgba(190,24,93,0.14),inset_2px_2px_4px_white]"><span className="material-symbols-outlined text-[23px]">{item.icon}</span></span>
                  <span className="min-w-0 flex-1"><span className="block text-xs font-black text-slate-900">{item.title}</span><span className="mt-1 block text-[10px] leading-snug text-slate-500">{item.description}</span></span>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-pink-100 bg-pink-50 text-base font-black text-pink-700 transition group-hover:translate-x-0.5">›</span>
                </button>;
              })}
            </section>

            <div className="grid gap-6 md:grid-cols-2">
              <div className={INFLATED_CARD}>
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Personal Info</p>
                  <button
                    onClick={() => setIsEditingProfile(!isEditingProfile)}
                    className="text-xs font-extrabold text-pink-600 hover:underline"
                  >
                    {isEditingProfile ? "Cancel" : "Edit Profile"}
                  </button>
                </div>

                {!isEditingProfile ? (
                  <div className="mt-4 flex items-center gap-4">
                    <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[20px] bg-slate-200/60 text-lg font-black text-slate-700 shadow-[inset_2px_2px_5px_rgba(0,0,0,0.08)]">
                      <FtmProfileAvatar name={displayName} src={previewUrl || avatarUrl} className="flex h-full w-full items-center justify-center object-cover" />
                      <label className="absolute inset-0 flex cursor-pointer items-center justify-center bg-slate-900/45 text-[9px] font-black text-white opacity-0 transition-opacity hover:opacity-100">
                        Edit
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => onAvatarFile(event.target.files?.[0] ?? null)} />
                      </label>
                    </div>
                    <div className="overflow-hidden">
                      <div className="truncate text-lg font-black text-slate-900">{displayName}</div>
                      <div className="truncate text-xs font-semibold text-slate-500">{email}</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {pendingImage && <button type="button" onClick={() => void saveAvatar()} disabled={avatarBusy} className="text-[10px] font-black text-pink-600">{avatarBusy ? `Saving... ${avatarProgress}%` : "Save photo"}</button>}
                        {avatarUrl && <button type="button" onClick={() => void removeAvatar()} disabled={avatarBusy} className="text-[10px] font-black text-slate-500">Remove photo</button>}
                      </div>
                      {avatarError && <p className="mt-1 text-[10px] font-semibold text-rose-600">{avatarError}</p>}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Display Name</label>
                      <input
                        type="text"
                        value={tempDisplayName}
                        onChange={(e) => setTempDisplayName(e.target.value)}
                        className="w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-[inset_2px_2px_4px_rgba(0,0,0,0.04)] focus:outline-none focus:ring-2 focus:ring-pink-400"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Email Address</label>
                      <input
                        type="email"
                        value={tempEmail}
                        onChange={(e) => setTempEmail(e.target.value)}
                        className="w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-[inset_2px_2px_4px_rgba(0,0,0,0.04)] focus:outline-none focus:ring-2 focus:ring-pink-400"
                        required
                      />
                    </div>
                    <button
                      type="submit"
                      className={`rounded-[18px] bg-gradient-to-b from-slate-800 to-slate-900 px-5 py-2 text-xs font-black text-white ${INFLATED_BUTTON}`}
                    >
                      Save Profile
                    </button>
                  </form>
                )}
              </div>

              <div className={INFLATED_CARD}>
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Role Boundary</p>
                <div className="mt-3 text-lg font-black text-slate-900">{String(role).replace(/_/g, " ")}</div>
                <p className="mt-1 text-xs font-medium text-slate-500 leading-relaxed">
                  Your identity is secured under RBAC rules. System options adapt dynamically to your active permissions tier.
                </p>
              </div>
            </div>

          </div>
        )}

        {/* ---------------- User Management Tab ---------------- */}
        {activeTab === "userManagement" && isAdmin && <ManageUsersPage embedded />}
        {activeTab === "departmentAccounts" && isAdmin && <DepartmentAccountManagementPanel />}
        {activeTab === "scheduleManagement" && isAdmin && <ScheduleManagementPanel />}

        {activeTab === "rolePermissions" && isAdmin && (
          <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">Access policy</p><h2 className="mt-1 text-lg font-black text-slate-900">Role permission matrix</h2><p className="mt-1 max-w-3xl text-xs text-slate-500">This matrix reflects the permission rules currently enforced by FTM route guards and server APIs. Assign roles in Account &amp; User Management; custom per-user overrides are not supported.</p></div><span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[10px] font-extrabold text-emerald-700">Server enforced</span></div>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-pink-100 bg-white/80"><table className="w-full min-w-[850px] text-left text-xs"><thead className="bg-pink-50/80 text-[10px] uppercase tracking-wider text-slate-500"><tr><th className="px-3 py-3">Module</th>{Object.keys(PERMISSIONS).map((roleName) => <th key={roleName} className="px-3 py-3 capitalize">{roleName.replace(/_/g, " ")}</th>)}</tr></thead><tbody className="divide-y divide-pink-50">{(["operations", "alerts", "costAnalysis", "driverPerformance", "fuelManagement", "gallery", "fvm", "vrds", "userManagement", "roleManagement", "systemSettings"] as PermissionModule[]).map((module) => <tr key={module}><td className="px-3 py-3 font-bold text-slate-800">{module.replace(/([A-Z])/g, " $1").replace(/^./, (value) => value.toUpperCase())}</td>{Object.entries(PERMISSIONS).map(([roleName, permissions]) => <td key={roleName} className="px-3 py-3 text-slate-600">{permissions[module].length ? permissions[module].map((action) => action[0].toUpperCase()).join(" · ") : "No access"}</td>)}</tr>)}</tbody></table></div>
            <p className="mt-3 text-[10px] text-slate-500">Legend: V view · C create · U update · D delete. To change policy rules, update the FTM permission definitions and deploy them; this screen is intentionally read-only so it cannot display unsaved policy changes.</p>
          </section>
        )}

        {activeTab === "organization" && isAdmin && (
          <div className="space-y-4">
            <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-black text-slate-900">Organization profile</h2><p className="mt-1 text-xs text-slate-500">Official organization contact and identity values stored in FTM Supabase.</p></div><span className="rounded-full border border-pink-100 bg-pink-50 px-3 py-1.5 text-[10px] font-extrabold text-pink-700">Admin managed · audited</span></div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {([ ["companyName", "Registered organization name", "text"], ["contactEmail", "Organization email", "email"], ["contactPhone", "Organization phone", "tel"], ["companyAddress", "Office address", "text"] ] as const).map(([key, label, type]) => <label key={key} className="block text-[11px] font-bold text-slate-600">{label}<input type={type} maxLength={300} value={organizationConfig[key] || ""} onChange={(event) => setOrganizationConfig((current) => ({ ...current, [key]: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800" /></label>)}
                <label className="block text-[11px] font-bold text-slate-600 sm:col-span-2">Organization description<textarea maxLength={500} rows={2} value={organizationConfig.description || ""} onChange={(event) => setOrganizationConfig((current) => ({ ...current, description: event.target.value }))} className="ftm-soft-control mt-1.5 w-full resize-y rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800" /></label>
              </div>
              {systemConfigError && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{systemConfigError}</p>}
              <div className="mt-4 flex justify-end"><button type="button" onClick={() => void saveOrganizationConfig()} disabled={systemConfigSaving} className="settings-soft-button rounded-xl bg-gradient-to-b from-pink-500 to-rose-600 px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-60">{systemConfigSaving ? "Saving..." : "Save organization profile"}</button></div>
            </section>
            <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">Organization</p><h2 className="mt-1 text-lg font-black text-slate-900">Departments</h2><p className="mt-1 text-xs text-slate-500">Manage the department directory and assign existing FTM accounts.</p></div><span className="rounded-full bg-pink-50 px-3 py-1.5 text-[10px] font-extrabold text-pink-700">{departmentList.filter((department) => department.is_active).length} active</span></div>
              {departmentError && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{departmentError}</p>}
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <label className="text-[11px] font-bold text-slate-600">Department name<input maxLength={120} value={departmentDraft.name} onChange={(event) => setDepartmentDraft((current) => ({ ...current, name: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" placeholder="e.g. Fleet Management" /></label>
                <label className="text-[11px] font-bold text-slate-600">Department code<input maxLength={24} value={departmentDraft.code} onChange={(event) => setDepartmentDraft((current) => ({ ...current, code: event.target.value.toUpperCase() }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs uppercase" placeholder="e.g. FLEET" /></label>
                <label className="text-[11px] font-bold text-slate-600">Department head<select value={departmentDraft.head_user_id} onChange={(event) => setDepartmentDraft((current) => ({ ...current, head_user_id: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="">Not assigned</option>{departmentAccounts.map((account) => <option key={account.id} value={account.id}>{account.full_name || account.email || account.id}</option>)}</select></label>
                <label className="text-[11px] font-bold text-slate-600">Contact email<input type="email" maxLength={200} value={departmentDraft.contact_email} onChange={(event) => setDepartmentDraft((current) => ({ ...current, contact_email: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600">Contact phone<input type="tel" maxLength={40} value={departmentDraft.contact_phone} onChange={(event) => setDepartmentDraft((current) => ({ ...current, contact_phone: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs" /></label>
                <label className="text-[11px] font-bold text-slate-600">Parent department<select value={departmentDraft.parent_department_id} onChange={(event) => setDepartmentDraft((current) => ({ ...current, parent_department_id: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs"><option value="">No parent</option>{departmentList.filter((department) => department.id !== departmentDraft.id && department.is_active).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              </div>
              <div className="mt-4 flex flex-wrap justify-end gap-2">{departmentDraft.id && <button type="button" onClick={() => setDepartmentDraft({ id: "", code: "", name: "", head_user_id: "", contact_email: "", contact_phone: "", parent_department_id: "", is_active: true })} className="ftm-soft-button rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-600">Cancel edit</button>}<button type="button" disabled={departmentSaving} onClick={() => void saveDepartment()} className="settings-soft-button rounded-xl bg-gradient-to-b from-pink-500 to-rose-600 px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-60">{departmentSaving ? "Saving..." : departmentDraft.id ? "Save department" : "Add department"}</button></div>
            </section>

            <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
              <h3 className="text-sm font-black text-slate-900">Department directory</h3>
              <div className="mt-3 overflow-x-auto rounded-2xl border border-pink-100 bg-white/80"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-pink-50/80 text-[10px] uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Department</th><th className="px-4 py-3">Code</th><th className="px-4 py-3">Head</th><th className="px-4 py-3">Accounts</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead><tbody className="divide-y divide-pink-50">{departmentList.map((department) => { const head = departmentAccounts.find((account) => account.id === department.head_user_id); return <tr key={department.id} className="text-slate-700"><td className="px-4 py-3 font-bold text-slate-900">{department.name}</td><td className="px-4 py-3 font-mono">{department.code}</td><td className="px-4 py-3">{head?.full_name || head?.email || "Unassigned"}</td><td className="px-4 py-3">{departmentAccounts.filter((account) => account.department_id === department.id).length}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${department.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{department.is_active ? "Active" : "Inactive"}</span></td><td className="px-4 py-3"><button type="button" onClick={() => setDepartmentDraft({ id: department.id, code: department.code, name: department.name, head_user_id: department.head_user_id || "", contact_email: department.contact_email || "", contact_phone: department.contact_phone || "", parent_department_id: department.parent_department_id || "", is_active: department.is_active })} className="font-bold text-pink-700 hover:underline">Edit</button><button type="button" onClick={() => void fetch("/api/system-settings/departments", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: department.id, code: department.code, name: department.name, head_user_id: department.head_user_id, contact_email: department.contact_email, contact_phone: department.contact_phone, parent_department_id: department.parent_department_id, is_active: !department.is_active }) }).then(async (response) => { const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.details || result.error); await fetchDepartmentDirectory(); showToast(department.is_active ? "Department deactivated." : "Department activated."); }).catch((error: unknown) => setDepartmentError(error instanceof Error ? error.message : "Unable to update department."))} className="ml-3 font-bold text-slate-500 hover:underline">{department.is_active ? "Deactivate" : "Activate"}</button></td></tr>; })}</tbody></table>{departmentList.length === 0 && <p className="p-6 text-center text-xs text-slate-500">No departments have been configured.</p>}</div>
            </section>

            <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
              <h3 className="text-sm font-black text-slate-900">Account department assignments</h3><p className="mt-1 text-xs text-slate-500">Assignments update the existing FTM user record and are included in the configuration audit.</p>
              <div className="mt-3 overflow-x-auto rounded-2xl border border-pink-100 bg-white/80"><table className="w-full min-w-[560px] text-left text-xs"><thead className="bg-pink-50/80 text-[10px] uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Account</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Department</th></tr></thead><tbody className="divide-y divide-pink-50">{departmentAccounts.map((account) => <tr key={account.id}><td className="px-4 py-3"><span className="block font-bold text-slate-900">{account.full_name || "Unnamed account"}</span><span className="text-[10px] text-slate-500">{account.email || account.id}</span></td><td className="px-4 py-3 capitalize text-slate-600">{(account.role || "unassigned").replace(/_/g, " ")}</td><td className="px-4 py-3"><select value={account.department_id || ""} onChange={(event) => void assignDepartment(account.id, event.target.value)} className="ftm-soft-control min-w-48 rounded-lg px-2.5 py-2 text-xs"><option value="">No department</option>{departmentList.filter((department) => department.is_active).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></td></tr>)}</tbody></table></div>
            </section>
          </div>
        )}

        {/* ---------------- General Tab ---------------- */}
        {activeTab === "general" && (
          <div className="space-y-5">
            {isAdmin && <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-base font-black text-slate-900">Application configuration</h2><p className="mt-1 text-xs text-slate-500">These organization-wide values are stored in FTM Supabase and change history is recorded.</p></div>
                <span className={`rounded-full border px-3 py-1.5 text-[10px] font-extrabold ${systemConfigError ? "border-amber-200 bg-amber-50 text-amber-800" : "border-pink-100 bg-pink-50 text-pink-700"}`}>{systemConfigError ? "Setup required" : "Supabase backed · audited"}</span>
              </div>
              {systemConfigError && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{systemConfigError}</p>}
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <label className="block text-[11px] font-bold text-slate-600">System name<input type="text" maxLength={120} value={generalSystemConfig.systemName || ""} onChange={(event) => setGeneralSystemConfig((current) => ({ ...current, systemName: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800" /></label>
                {([ ["language", "Default language", ["English"]], ["timezone", "Default timezone", ["Asia/Manila", "UTC"]], ["dateFormat", "Date format", ["MM/DD/YYYY", "DD/MM/YYYY", "YYYY-MM-DD"]], ["timeFormat", "Time format", ["12-hour", "24-hour"]], ["currency", "Currency", ["PHP", "USD", "EUR", "JPY"]], ["distanceUnit", "Distance unit", ["km", "mi"]], ["weightUnit", "Weight unit", ["kg", "lb"]], ["volumeUnit", "Volume unit", ["L", "gal"]], ["landingPage", "Default landing page", ["Role dashboard", "Operations center"]] ] as const).map(([key, label, options]) => <label key={key} className="block text-[11px] font-bold text-slate-600">{label}<select value={generalSystemConfig[key]} onChange={(event) => setGeneralSystemConfig((current) => ({ ...current, [key]: event.target.value }))} className="ftm-soft-control mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800">{options.map((option) => <option key={option}>{option}</option>)}</select></label>)}
              </div>
              <div className="mt-4 flex justify-end"><button type="button" onClick={() => void saveGeneralSystemConfig()} disabled={systemConfigSaving} className="settings-soft-button inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-pink-500 to-rose-600 px-4 py-2.5 text-xs font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-60"><span className="material-symbols-outlined text-[16px]">save</span>{systemConfigSaving ? "Saving..." : "Save general settings"}</button></div>
            </section>}
            <div className="grid gap-6 md:grid-cols-2">
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">System controls</h2>
              <p className="mt-1 text-xs text-slate-500">These controls apply immediately to every FTM page in this browser.</p>
              <div className="mt-5 space-y-3">
                <div className="flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4"><div><p className="text-xs font-black text-slate-800">Route prefetching</p><p className="text-[11px] text-slate-500">Preload linked FTM pages for smoother navigation</p></div><InflatedToggle checked={settings.system.navigationPrefetch} onChange={() => updateSettings("system", { navigationPrefetch: !settings.system.navigationPrefetch })} /></div>
                <div className="flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4"><div><p className="text-xs font-black text-slate-800">Connection notices</p><p className="text-[11px] text-slate-500">Show offline and slow-network status across the app</p></div><InflatedToggle checked={settings.system.networkNotices} onChange={() => updateSettings("system", { networkNotices: !settings.system.networkNotices })} /></div>
              </div>
            </div>
            </div>
          </div>
        )}

        {/* ---------------- Appearance Tab (includes former Accessibility) ---------------- */}
        {activeTab === "appearance" && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Appearance</h2>
              <p className="mt-1 text-xs text-slate-500">Choose how the application is presented on this device.</p>
              <div className="mt-5 flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4"><div><p className="text-xs font-black text-slate-800">Theme</p><p className="text-[11px] text-slate-500">Light or dark mode</p></div><ThemeToggle /></div>
              <div className="mt-3 flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4"><div><p className="text-xs font-black text-slate-800">Reduce motion</p><p className="text-[11px] text-slate-500">Minimize decorative transitions</p></div><InflatedToggle checked={reducedMotion} onChange={() => updateReducedMotion(!reducedMotion)} /></div>
              <div className="mt-3 flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4"><div><p className="text-xs font-black text-slate-800">Compact layout</p><p className="text-[11px] text-slate-500">Use denser spacing across FTM pages</p></div><InflatedToggle checked={settings.appearance.density === "compact"} onChange={() => updateSettings("appearance", { density: settings.appearance.density === "compact" ? "comfortable" : "compact" })} /></div>
            </div>
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Accessibility</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">Use browser zoom and operating-system accessibility tools for text sizing and contrast. The application does not currently expose a separate font-size preference.</p>
              <div className="mt-5 rounded-[22px] border border-emerald-200/70 bg-emerald-100/60 p-4 text-xs font-bold text-emerald-800">Keyboard navigation remains enabled throughout the app.</div>
            </div>
          </div>
        )}

        {/* ---------------- Security Tab ---------------- */}
        {activeTab === "security" && (
          <div className="space-y-6">
            <div className={INFLATED_CARD}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-slate-900">Account security</h2>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">Password, passkey, and active sessions</p>
                </div>
                <span className="inline-flex items-center rounded-full border border-emerald-300/60 bg-emerald-100/80 px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-emerald-800 shadow-[inset_1px_1px_0_rgba(255,255,255,0.9)]">MFA removed</span>
              </div>

              <div className="mt-6 grid gap-6 lg:grid-cols-3">
                <SecurityControlCard title="Password" description="Update the password used to sign in to your account.">
                  <button type="button" onClick={() => setSecurityModal("password")} className={`w-full rounded-[18px] bg-white px-4 py-2.5 text-xs font-black text-slate-700 ${INFLATED_BUTTON}`}>Change password</button>
                </SecurityControlCard>
                <SecurityControlCard title="Active sessions" description="Sign out of every other device where you're logged in.">
                  <button type="button" onClick={() => setSecurityModal("sessions")} className={`w-full rounded-[18px] bg-white px-4 py-2.5 text-xs font-black text-slate-700 ${INFLATED_BUTTON}`}>Manage sessions</button>
                </SecurityControlCard>
                <SecurityControlCard title="Passkey devices" description="Register multiple passkeys and remove devices you no longer trust.">
                  <div className="space-y-3">
                    {passkeyDevices.length === 0 ? (
                      <div className="rounded-[18px] border border-pink-100 bg-pink-50/60 px-4 py-3 text-xs font-bold text-pink-700">
                        No passkey devices registered yet.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {passkeyDevices.map((device, index) => (
                          <div key={device.id} className="rounded-[18px] border border-white/90 bg-white/75 p-3 shadow-[inset_1px_1px_0_rgba(255,255,255,0.9),0_5px_12px_rgba(190,24,93,0.06)]">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-black text-slate-800">{device.friendly_name || `Passkey device ${index + 1}`}</p>
                                <p className="mt-1 text-[10px] font-semibold text-slate-500">Added {formatPasskeyDate(device.created_at)}</p>
                                <p className="text-[10px] font-semibold text-slate-500">Last used {formatPasskeyDate(device.last_used_at)}</p>
                              </div>
                              <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[9px] font-black uppercase tracking-wider text-emerald-700">Active</span>
                            </div>
                            <div className="mt-3 flex gap-2">
                              <button type="button" onClick={() => void renamePasskey(device)} disabled={passkeyActionId === device.id} className={`flex-1 rounded-[12px] bg-white px-2 py-1.5 text-[10px] font-black text-slate-600 ${INFLATED_BUTTON}`}>
                                Rename
                              </button>
                              <button type="button" onClick={() => void removePasskey(device)} disabled={passkeyActionId === device.id} className="flex-1 rounded-[12px] border border-rose-200 bg-rose-50 px-2 py-1.5 text-[10px] font-black text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60">
                                {passkeyActionId === device.id ? "Updating..." : "Remove"}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <button type="button" onClick={openPasskeyRegistration} disabled={passkeyBusy} className={`w-full rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-60 ${INFLATED_BUTTON}`}>
                      {passkeyBusy ? "Waiting for passkey setup..." : "Request a passkey invitation"}
                    </button>
                    <p className="text-[10px] font-semibold text-slate-500">Use a separate passkey for each trusted phone, computer, or security key.</p>
                  </div>
                </SecurityControlCard>
              </div>
            </div>

            {isAdmin && (
              <div className={INFLATED_CARD}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black text-slate-900">Security Engine Settings</h2>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">Organization-wide policy — administrators only</p>
                  </div>
                  <span className="inline-flex items-center rounded-full border border-emerald-300/60 bg-emerald-100/80 px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-emerald-800 shadow-[inset_1px_1px_0_rgba(255,255,255,0.9)]">
                    Active
                  </span>
                </div>

                <div className="mt-6 grid gap-6 lg:grid-cols-2">
                  <SecurityControlCard
                    title="Passkeys Strategy"
                    description="Software passkeys are required for the FTM web portal and driver app."
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between rounded-[20px] bg-slate-800 p-3 text-xs font-black text-white shadow-[0_6px_16px_rgba(0,0,0,0.2),inset_1px_1px_0_rgba(255,255,255,0.2)]">
                        <span>Software passkey</span>
                        <span className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-wider ${passkeyDevices.length > 0 ? "bg-emerald-500" : "bg-pink-500"}`}>
                          {passkeyDevices.length > 0 ? `Registered${passkeyDevices.length > 1 ? ` (${passkeyDevices.length})` : ""}` : "Not registered"}
                        </span>
                      </div>
                      {passkeyDevices.length > 0 ? (
                        <div className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-center text-xs font-black text-emerald-700">
                          Passkey registered for this account
                        </div>
                      ) : (
                        <button type="button" onClick={openPasskeyRegistration} disabled={passkeyBusy} className={`w-full rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-60 ${INFLATED_BUTTON}`}>
                          {passkeyBusy ? "Waiting for passkey setup..." : "Request a passkey invitation"}
                        </button>
                      )}
                      <p className="mt-2 text-[10px] font-semibold text-slate-500">Windows may offer Windows Hello, which can use your device PIN. The browser controls the available passkey choices.</p>
                    </div>
                  </SecurityControlCard>

                  <SecurityControlCard
                    title="Users per device"
                    description="Limit how many separate FTM accounts may register passkeys in this browser device profile."
                  >
                    <div className="grid grid-cols-4 gap-2">
                      {[1, 2, 3, 5, 10].map((limit) => {
                        const selected = securitySettings.maxUsersPerDevice === limit;
                        return (
                          <button
                            key={limit}
                            type="button"
                            aria-pressed={selected}
                            disabled={securitySaving} onClick={() => void saveSecuritySetting("maxUsersPerDevice", limit)}
                            className={`rounded-[16px] px-2 py-3 text-xs font-black transition-all ${selected ? "bg-pink-600 text-white shadow-[inset_2px_2px_5px_rgba(126,0,58,0.35),0_5px_12px_rgba(190,24,93,0.2)]" : "border border-white/80 bg-white/70 text-slate-700 hover:border-pink-200 hover:bg-pink-50"}`}
                          >
                            {limit}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-3 text-center text-xs font-black text-slate-700">Up to {securitySettings.maxUsersPerDevice} account{securitySettings.maxUsersPerDevice === 1 ? "" : "s"} per browser device</p>
                    <p className="mt-1 text-[10px] font-semibold text-slate-500">Each account keeps its own Supabase passkey. The limit is enforced locally for this browser profile and origin.</p>
                  </SecurityControlCard>

                  <SecurityControlCard title="Session timeout" description="Minutes of inactivity before a dispatcher or admin session expires.">
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {[3, 4, 5, 10, 15, 30].map((minutes) => {
                        const selected = securitySettings.sessionTimeoutMinutes === minutes;
                        return (
                          <button
                            key={minutes}
                            type="button"
                            aria-pressed={selected}
                            disabled={securitySaving} onClick={() => void saveSecuritySetting("sessionTimeoutMinutes", minutes)}
                            className={`rounded-[16px] px-3 py-3 text-xs font-black transition-all ${selected ? "bg-pink-600 text-white shadow-[inset_2px_2px_5px_rgba(126,0,58,0.35),0_5px_12px_rgba(190,24,93,0.2)]" : "border border-white/80 bg-white/70 text-slate-700 shadow-[2px_2px_6px_rgba(148,163,184,0.16),inset_1px_1px_0_rgba(255,255,255,0.9)] hover:border-pink-200 hover:bg-pink-50"}`}
                          >
                            {minutes} min
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-3 text-center text-xs font-black text-slate-700">Auto logout after {securitySettings.sessionTimeoutMinutes} minutes of inactivity</p>
                  </SecurityControlCard>

                  <SecurityControlCard title="OTP expiration" description="Organization-wide lifetime for the six-digit sign-in code and its live countdown.">
                    <div className="grid grid-cols-5 gap-2">
                      {[1, 2, 4, 5, 10].map((minutes) => {
                        const seconds = minutes * 60;
                        const selected = securitySettings.otpLifetimeSeconds === seconds;
                        return <button key={minutes} type="button" aria-pressed={selected} onClick={() => void updateOtpExpiration(seconds)} className={`rounded-[16px] px-2 py-3 text-xs font-black transition-all ${selected ? "bg-pink-600 text-white shadow-[inset_2px_2px_5px_rgba(126,0,58,0.35),0_5px_12px_rgba(190,24,93,0.2)]" : "border border-white/80 bg-white/70 text-slate-700 hover:border-pink-200 hover:bg-pink-50"}`}>{minutes} min</button>;
                      })}
                    </div>
                    <p className="mt-3 text-center text-xs font-black text-slate-700">Sign-in codes expire after {securitySettings.otpLifetimeSeconds / 60} minute{securitySettings.otpLifetimeSeconds === 60 ? "" : "s"}</p>
                  </SecurityControlCard>

                  <SecurityControlCard title="Login lockout" description="Failed attempts allowed before an account is temporarily locked.">
                    <div className="space-y-4">
                      <div>
                        <p className="mb-2 text-[11px] font-bold text-slate-600">Failed attempts</p>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {[3, 4, 5, 6, 8, 10].map((threshold) => {
                            const selected = securitySettings.lockoutThreshold === threshold;
                            return (
                              <button
                                key={threshold}
                                type="button"
                                aria-pressed={selected}
                                disabled={securitySaving} onClick={() => void saveSecuritySetting("lockoutThreshold", threshold)}
                                className={`rounded-[16px] px-3 py-3 text-xs font-black transition-all ${selected ? "bg-pink-600 text-white shadow-[inset_2px_2px_5px_rgba(126,0,58,0.35),0_5px_12px_rgba(190,24,93,0.2)]" : "border border-white/80 bg-white/70 text-slate-700 shadow-[2px_2px_6px_rgba(148,163,184,0.16),inset_1px_1px_0_rgba(255,255,255,0.9)] hover:border-pink-200 hover:bg-pink-50"}`}
                              >
                                {threshold}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-[11px] font-bold text-slate-600">Lockout duration</p>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {[5, 10, 15, 30, 45, 60].map((minutes) => {
                            const selected = securitySettings.lockoutDurationMinutes === minutes;
                            return (
                              <button
                                key={minutes}
                                type="button"
                                aria-pressed={selected}
                                disabled={securitySaving} onClick={() => void saveSecuritySetting("lockoutDurationMinutes", minutes)}
                                className={`rounded-[16px] px-3 py-3 text-xs font-black transition-all ${selected ? "bg-pink-600 text-white shadow-[inset_2px_2px_5px_rgba(126,0,58,0.35),0_5px_12px_rgba(190,24,93,0.2)]" : "border border-white/80 bg-white/70 text-slate-700 shadow-[2px_2px_6px_rgba(148,163,184,0.16),inset_1px_1px_0_rgba(255,255,255,0.9)] hover:border-pink-200 hover:bg-pink-50"}`}
                              >
                                {minutes} min
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <p className="text-center text-xs font-black text-slate-700">Lock after {securitySettings.lockoutThreshold} failed attempts for {securitySettings.lockoutDurationMinutes} minutes</p>
                    </div>
                  </SecurityControlCard>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ---------------- Notifications Tab ---------------- */}
        {activeTab === "notifications" && (
          <div className="space-y-6">
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900 mb-4">Notification Preferences</h2>
              <div className="space-y-3">
                {[
                  { key: "dispatch", title: "Dispatch Notifications", desc: "Assignments, driver changes, route changes, and trip status." },
                  { key: "fleet", title: "Fleet Notifications", desc: "Maintenance, vehicle availability, and vehicle issues." },
                  { key: "safety", title: "Safety Notifications", desc: "Emergency events, breakdowns, and safety incidents." },
                  { key: "system", title: "System Notifications", desc: "Account activity, maintenance, and important announcements." },
                ].map((item) => {
                  const k = item.key as keyof NotificationPrefs;
                  return (
                    <div key={item.key} className="flex items-center justify-between rounded-[24px] border border-white/80 bg-white/60 p-4 shadow-[inset_1px_1px_3px_rgba(0,0,0,0.02)]">
                      <div>
                        <p className="text-xs font-black text-slate-800">{item.title}</p>
                        <p className="text-[11px] font-medium text-slate-500">{item.desc}</p>
                      </div>
                      <InflatedToggle checked={notifications[k]} onChange={() => updateNotificationPreference(k, !notifications[k])} />
                    </div>
                  );
                })}
              </div>
            </div>
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Alert thresholds</h2>
              <p className="mt-1 text-xs text-slate-500">Controls how urgently safety and dispatch alerts are surfaced to you.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="block text-xs font-bold text-slate-700">Alert lead time before ETA<select value={alertPrefs.leadTimeMinutes} onChange={(event) => updateAlertPreference("leadTimeMinutes", event.target.value as AlertPrefs["leadTimeMinutes"])} className="mt-1.5 w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2.5 text-xs font-bold text-slate-800">{["5", "10", "15", "30"].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
                <div className="flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4"><div><p className="text-xs font-black text-slate-800">Escalate unacknowledged alerts</p><p className="text-[11px] text-slate-500">Re-notify if a safety alert isn&apos;t acknowledged</p></div><InflatedToggle checked={alertPrefs.escalateUnacknowledged} onChange={() => updateAlertPreference("escalateUnacknowledged", !alertPrefs.escalateUnacknowledged)} /></div>
              </div>
            </div>
          </div>
        )}

        {/* ---------------- Privacy Tab ---------------- */}
        {activeTab === "privacy" && (
          <div className={INFLATED_CARD}>
            <h2 className="text-base font-black text-slate-900">Privacy</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">Privacy controls are limited to preferences currently supported by this application.</p>
            <label className="mt-5 flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4 text-xs font-bold text-slate-700">Profile visibility<select value={advancedPreferences.profileVisibility} onChange={(event) => updateAdvancedPreference("profileVisibility", event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"><option>Team</option><option>Private</option></select></label>
            <div className="mt-3 space-y-3">
              {([["locationTracking", "Share my live location with dispatch"], ["activeTripTracking", "Share active-trip location with the assigned team"]] as const).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4 text-xs font-bold text-slate-700">
                  <span>{label}</span>
                  <InflatedToggle checked={advancedPreferences[key]} onChange={() => updateAdvancedPreference(key, !advancedPreferences[key])} />
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-slate-400">Location and operational records remain governed by dispatch and fleet permissions regardless of this setting.</p>
          </div>
        )}

        {/* ---------------- Map & Operations Tab (merged Tracking + Map + Operations) ---------------- */}
        {activeTab === "mapOperations" && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Map view & filters</h2>
              <p className="mt-1 text-xs text-slate-500">Personal display preferences only; fleet records are not changed here.</p>
              <div className="mt-5 space-y-4">
                <label className="block text-xs font-bold text-slate-700">Default map view<select value={advancedPreferences.mapView} onChange={(event) => updateAdvancedPreference("mapView", event.target.value)} className="mt-1.5 w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2.5 text-xs font-bold text-slate-800">{["Active dispatch", "Fleet overview", "Route planning"].map((option) => <option key={option}>{option}</option>)}</select></label>
                <label className="block text-xs font-bold text-slate-700">Default trip filter<select value={advancedPreferences.tripFilter} onChange={(event) => updateAdvancedPreference("tripFilter", event.target.value)} className="mt-1.5 w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2.5 text-xs font-bold text-slate-800">{["Active trips", "All trips", "Delayed trips"].map((option) => <option key={option}>{option}</option>)}</select></label>
              </div>
            </div>
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Map display elements</h2>
              <p className="mt-1 text-xs text-slate-500">These settings affect map presentation where supported by each module.</p>
              <div className="mt-5 grid gap-3">
                {([["vehicleMarkers", "Vehicle markers"], ["driverMarkers", "Driver markers"], ["routeLines", "Route lines"], ["courierWaypoints", "Courier waypoints"], ["autoCenter", "Auto-center"]] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between rounded-[22px] border border-white/80 bg-white/60 p-4 text-xs font-bold text-slate-700">
                    <span>{label}</span>
                    <InflatedToggle checked={advancedPreferences[key]} onChange={() => updateAdvancedPreference(key, !advancedPreferences[key])} />
                  </label>
                ))}
              </div>
              <p className="mt-4 text-[11px] text-slate-400">Live GPS status and update frequency are unavailable from the current account APIs.</p>
            </div>
          </div>
        )}

        {/* ---------------- Data & Storage Tab ---------------- */}
        {activeTab === "data" && (
          <div className="space-y-6">
            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Data export and backup access</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">FTM can export actual records available to its Supabase service. Automated backup schedules and retention are managed in the connected Supabase project; this page does not start or report backup jobs.</p>



              {isAdmin && (
                <button type="button" onClick={() => setBackupVerificationOpen(true)} className={`mt-5 rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2 text-xs font-black text-white ${INFLATED_BUTTON}`}>
                  Download full Supabase backup
                </button>
              )}
              {!isAdmin && <p className="mt-5 text-[11px] font-semibold text-slate-400">Full system backups are available to administrators only.</p>}
            </div>

            <div className={INFLATED_CARD}>
              <h2 className="text-base font-black text-slate-900">Local data controls</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">Clear local preferences and cached display choices, or download a copy of your saved settings. Operational records are never changed from this page.</p>
              <div className="mt-5 rounded-[22px] border border-white/80 bg-white/60 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-black text-slate-800">Backup provider status</p>
                    <p className="mt-1 text-[11px] font-medium text-slate-500">FTM does not receive backup job status. Scheduled backups and retention are managed by Supabase.</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-600">External</span>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="button" onClick={() => { resetPersonalization(); showToast("Personal settings reset across FTM."); }} className={`rounded-[18px] bg-white px-4 py-2 text-xs font-black text-slate-700 ${INFLATED_BUTTON}`}>Reset personal settings</button>
                <button type="button" onClick={downloadAccountData} className={`rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2 text-xs font-black text-white ${INFLATED_BUTTON}`}>Download my data</button>
              </div>
            </div>
          </div>
        )}

        {/* ---------------- About Tab ---------------- */}
        {activeTab === "about" && <div className="grid gap-6 md:grid-cols-2"><div className={INFLATED_CARD}><h2 className="text-base font-black text-slate-900">About Airship Express</h2><p className="mt-3 text-xs leading-relaxed text-slate-500">Fleet & Transportation Management System</p><p className="mt-1 text-xs font-bold text-slate-700">Version 1.0.0</p></div><div className={INFLATED_CARD}><h2 className="text-base font-black text-slate-900">Help & support</h2><p className="mt-2 text-xs text-slate-500">For account or access support, contact the operations administrator.</p><a href="mailto:airshipexpress.s@gmail.com" className="mt-4 inline-flex text-xs font-bold text-pink-700 hover:underline">Contact support</a></div></div>}

        {activeTab === "auditLogs" && isAdmin && (
          <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">Protected history</p><h2 className="mt-1 text-lg font-black text-slate-900">System settings and account audit</h2><p className="mt-1 text-xs text-slate-500">Includes saved system settings, department changes, account access changes, and role history.</p></div><span className="rounded-full bg-pink-50 px-3 py-1.5 text-[10px] font-extrabold text-pink-700">{systemSettingsAudit.length} records</span></div>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-pink-100 bg-white/80">
              <table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-pink-50/80 text-[10px] uppercase tracking-wider text-slate-500"><tr><th className="px-4 py-3">Date &amp; time</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Actor ID</th></tr></thead><tbody className="divide-y divide-pink-50">{systemSettingsAudit.map((entry) => <tr key={entry.id} className="text-slate-700"><td className="px-4 py-3">{new Date(entry.created_at).toLocaleString()}</td><td className="px-4 py-3 font-bold capitalize">{entry.category.replace(/_/g, " ")}</td><td className="px-4 py-3">{entry.action}</td><td className="px-4 py-3 font-mono text-[10px]">{entry.actor_id || "System"}</td></tr>)}</tbody></table>
              {systemSettingsAudit.length === 0 && <p className="px-4 py-8 text-center text-xs text-slate-500">No system configuration changes have been recorded yet.</p>}
            </div>
            {systemConfigError && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{systemConfigError}</p>}
          </section>
        )}

        {activeTab === "integrations" && isAdmin && (
          <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">Connected services</p><h2 className="mt-1 text-lg font-black text-slate-900">Integration health</h2><p className="mt-1 max-w-3xl text-xs text-slate-500">Credentials are read from server environment configuration and are never returned to this page. Use the live check to verify the configured FTM database and routing service.</p></div><button type="button" onClick={() => void refreshSystemHealth()} className="ftm-soft-button inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-700"><span className="material-symbols-outlined text-[16px]">sync</span>Test connections</button></div>
            {systemHealthError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{systemHealthError}</p>}
            {!systemHealth && !systemHealthError && <p role="status" className="mt-4 rounded-xl border border-pink-100 bg-white/80 px-3 py-4 text-xs text-slate-500">Checking configured integrations…</p>}
            {systemHealth && <div className="mt-4 grid gap-3 md:grid-cols-2">{([ ["FTM Supabase", systemHealth.database], ["OSRM routing", systemHealth.routing] ] as const).map(([label, service]) => <article key={label} className="rounded-[20px] border border-white bg-gradient-to-b from-white to-pink-50/65 p-4 shadow-[0_8px_16px_rgba(190,24,93,0.07),inset_1px_1px_0_white]"><div className="flex items-center justify-between"><h3 className="text-sm font-black text-slate-900">{label}</h3><span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold capitalize ${service.status === "available" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{service.status}</span></div><p className="mt-2 text-xs text-slate-600">{service.detail}</p><p className="mt-1 text-[10px] text-slate-500">Response {service.responseMs} ms · checked {new Date(systemHealth.checkedAt).toLocaleString()}</p></article>)}</div>}
            <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-600">Endpoint URLs and secret keys are server-managed. Configure them in the FTM deployment environment; this screen does not store credentials in the browser.</p>
          </section>
        )}

        {activeTab === "systemMonitoring" && isAdmin && (
          <section className={`${INFLATED_CARD} !p-4 sm:!p-5`}>
            <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">System monitoring</p><h2 className="mt-1 text-lg font-black text-slate-900">Live service health</h2><p className="mt-1 text-xs text-slate-500">Checks the FTM database query and the configured OSRM service from the server.</p></div><button type="button" onClick={refreshSystemHealth} className="ftm-soft-button inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-700"><span className="material-symbols-outlined text-[16px]">refresh</span>Refresh</button></div>
            {systemHealthError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{systemHealthError}</p>}
            {!systemHealth && !systemHealthError && <p role="status" className="mt-4 rounded-xl border border-pink-100 bg-white/80 px-3 py-4 text-xs text-slate-500">Checking live FTM services…</p>}
            {systemHealth && <>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {([ ["Application API", systemHealth.application.status, `${systemHealth.application.responseMs} ms response`, "monitor_heart"], ["FTM Supabase", systemHealth.database.status, `${systemHealth.database.responseMs} ms · ${systemHealth.database.detail}`, "database"], ["OSRM routing", systemHealth.routing.status, `${systemHealth.routing.responseMs} ms · ${systemHealth.routing.detail}`, "route"] ] as const).map(([label, status, detail, icon]) => <article key={label} className="rounded-[20px] border border-white bg-gradient-to-b from-white to-pink-50/65 p-4 shadow-[0_8px_16px_rgba(190,24,93,0.07),inset_1px_1px_0_white]"><div className="flex items-center justify-between"><span className="material-symbols-outlined text-[20px] text-pink-600">{icon}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold capitalize ${status === "available" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{status}</span></div><h3 className="mt-3 text-xs font-black text-slate-900">{label}</h3><p className="mt-1 text-[10px] leading-relaxed text-slate-500">{detail}</p></article>)}
              </div>
              <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 rounded-2xl border border-pink-100 bg-white/75 px-4 py-3 text-[11px] text-slate-600"><span>Node {systemHealth.application.nodeVersion}</span><span>Process uptime {Math.floor(systemHealth.application.uptimeSeconds / 3600)}h {Math.floor((systemHealth.application.uptimeSeconds % 3600) / 60)}m</span><span>Checked {new Date(systemHealth.checkedAt).toLocaleString()}</span></div>
            </>}
          </section>
        )}

          </div>
        </div>
      </main>

      <GlobalFooter />

      {securityModal === "password" && (
        <SoftModal title="Change password" subtitle="Use at least 8 characters." onClose={closeSecurityModal}>
          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-700">New password<input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-1.5 w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2.5 text-xs font-bold text-slate-800" /></label>
            <label className="block text-xs font-bold text-slate-700">Confirm new password<input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-1.5 w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2.5 text-xs font-bold text-slate-800" /></label>
            <button type="button" onClick={changePassword} disabled={passwordBusy} className={`w-full rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2.5 text-xs font-black text-white disabled:opacity-60 ${INFLATED_BUTTON}`}>{passwordBusy ? "Updating…" : "Update password"}</button>
          </div>
        </SoftModal>
      )}

      {securityModal === "sessions" && (
        <SoftModal title="Manage sessions" subtitle="Sign out of every other device where you're logged in." onClose={closeSecurityModal}>
          <div className="space-y-4">
            <div className="rounded-[22px] border border-white/80 bg-white/60 p-4 text-xs text-slate-600">
              This device stays signed in. Any other browser or device using your account will be signed out immediately.
            </div>
            <button type="button" onClick={signOutOtherSessions} className={`w-full rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2.5 text-xs font-black text-white ${INFLATED_BUTTON}`}>Sign out other sessions</button>
          </div>
        </SoftModal>
      )}

      {passkeyRegistrationOpen && (
        <SoftModal
          title="Request a passkey invitation"
          subtitle="Register this device for the signed-in system user."
          onClose={() => {
            if (passkeyBusy) return;
            setPasskeyRegistrationOpen(false);
            setPasskeyAccountConfirmed(false);
          }}
        >
          <div className="space-y-4">
            <div className="rounded-[22px] border border-pink-100 bg-pink-50/60 p-4">
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-pink-600">System user</p>
              <p className="mt-2 text-sm font-black text-slate-800">{displayName}</p>
              <p className="mt-0.5 break-all text-xs font-bold text-slate-600">{email}</p>
              <p className="mt-1 text-[10px] font-black uppercase tracking-wider text-pink-600">{String(role).replace(/_/g, " ")}</p>
              <p className="mt-3 text-[11px] font-semibold leading-5 text-slate-500">The device will be registered to this system user. Their existing passkeys remain available, and this device can be used for the same account.</p>
            </div>
            {isAdmin && <p className="rounded-[18px] border border-white/80 bg-white/70 p-3 text-xs font-semibold leading-5 text-slate-600">This dialog registers a passkey only for your signed-in account. Passkey enrollment requires a secure invitation sent to the verified account email.</p>}
            <label className="flex cursor-pointer items-start gap-3 rounded-[18px] border border-white/80 bg-white/70 p-3 text-xs font-bold text-slate-700 shadow-[inset_1px_1px_0_rgba(255,255,255,0.9)]">
              <input
                type="checkbox"
                checked={passkeyAccountConfirmed}
                onChange={(event) => setPasskeyAccountConfirmed(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-pink-600"
              />
              <span>I confirm this is my signed-in account and I want to register this device passkey.</span>
            </label>
            <button
              type="button"
              onClick={confirmPasskeyRegistration}
              disabled={!passkeyAccountConfirmed || passkeyBusy || !currentUserId}
              className={`w-full rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-50 ${INFLATED_BUTTON}`}
            >
              {passkeyBusy ? "Waiting for device registration..." : "Okay, register this device"}
            </button>
          </div>
        </SoftModal>
      )}

      {backupVerificationOpen && (
        <SoftModal
          title={backupDownloadKind === "system" ? "Verify backup download" : "Verify account data download"}
          subtitle={backupDownloadKind === "system" ? "Enter your current account password before exporting system data." : "Enter your current account password before exporting your settings."}
          onClose={closeBackupVerification}
        >
          <div className="space-y-4">
            <label className="block text-xs font-bold text-slate-700">
              Account password
              <input
                type="password"
                value={backupPassword}
                onChange={(event) => setBackupPassword(event.target.value)}
                disabled={backupBusy}
                autoFocus
                className="mt-1.5 w-full rounded-[18px] border border-slate-200/80 bg-white px-4 py-2.5 text-xs font-bold text-slate-800"
              />
            </label>

            <div aria-live="polite" className="space-y-2">
              <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
                <span>{backupProgress === 100 ? "Backup ready" : backupBusy ? "Preparing backup" : "Waiting for verification"}</span>
                <span>{backupProgress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-200/80 shadow-inner">
                <div className="h-full rounded-full bg-gradient-to-r from-pink-500 to-rose-600 transition-[width] duration-300" style={{ width: `${backupProgress}%` }} />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void downloadSystemBackup()}
              disabled={backupBusy || !backupPassword}
              className={`w-full rounded-[18px] bg-gradient-to-b from-pink-500 to-pink-600 px-4 py-2.5 text-xs font-black text-white disabled:cursor-not-allowed disabled:opacity-60 ${INFLATED_BUTTON}`}
            >
              {backupBusy ? `Preparing download (${backupProgress}%)...` : backupProgress === 100 ? "Download complete" : "Verify and download"}
            </button>
          </div>
        </SoftModal>
      )}
    </div>
  );
}
