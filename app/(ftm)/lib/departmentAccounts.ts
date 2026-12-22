/**
 * Shared validation rules and labels for FTM Delivery Request Portal
 * department accounts. Pure and safe for both server and client bundles.
 */

export const DEPARTMENT_ACCOUNT_AUDIT_CATEGORY = "department_accounts";

export const DEPARTMENT_AUDIT_ACTION_LABELS: Record<string, string> = {
  department_account_registered: "Account Registered",
  department_access_updated: "Access Updated",
  department_account_activated: "Account Activated",
  department_account_deactivated: "Account Deactivated",
  department_temp_password_issued: "Temp Password Issued",
  department_portal_login: "Portal Sign-In",
  department_password_changed: "Password Changed",
  department_password_reset_requested: "Reset Code Sent",
  department_password_reset_completed: "Password Reset",
};

const GMAIL_DOMAIN_RE = /^[^\s@]+@(gmail\.com|googlemail\.com)$/i;

export function isValidGmailAddress(email: unknown): boolean {
  const clean = String(email ?? "").trim().toLowerCase();
  if (!clean || clean.length > 254) return false;
  return GMAIL_DOMAIN_RE.test(clean);
}

export type PasswordStrengthResult = {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  noEdgeSpaces: boolean;
  score: number;
  valid: boolean;
};

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const minLength = password.length >= 10 && password.length <= 128;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(password);
  const noEdgeSpaces = password.length > 0 && password === password.trim();
  const score = [minLength, hasUpper, hasLower, hasNumber, hasSymbol].filter(Boolean).length;
  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSymbol,
    noEdgeSpaces,
    score,
    valid: minLength && hasUpper && hasLower && hasNumber && hasSymbol && noEdgeSpaces,
  };
}

export function validateDepartmentPassword(
  password: unknown
): { valid: true } | { valid: false; errors: string[] } {
  if (typeof password !== "string") {
    return { valid: false, errors: ["Password must be a valid text string."] };
  }
  const s = evaluatePasswordStrength(password);
  const errors: string[] = [];
  if (!s.minLength) errors.push("Password must be 10–128 characters long.");
  if (!s.hasUpper) errors.push("Include at least one uppercase letter (A–Z).");
  if (!s.hasLower) errors.push("Include at least one lowercase letter (a–z).");
  if (!s.hasNumber) errors.push("Include at least one number (0–9).");
  if (!s.hasSymbol) errors.push("Include at least one special character (!@#$%&*?-_).");
  if (!s.noEdgeSpaces) errors.push("Password must not start or end with spaces.");
  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}
