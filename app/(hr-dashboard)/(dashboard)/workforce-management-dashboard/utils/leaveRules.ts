/**
 * Leave filing rules shared by the leave form (client) and POST /api/leave (server),
 * so both sides enforce exactly the same thing.
 */

export const LEAVE_TYPES = ['Vacation', 'Sick', 'Maternity', 'Paternity', 'Bereavement', 'Unpaid'] as const;
export type FormLeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_DOCUMENT_BUCKET = 'leave-documents';
export const MAX_LEAVE_DOCUMENT_BYTES = 5 * 1024 * 1024;

export const LEAVE_DOCUMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};
export const LEAVE_DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png';

interface DocumentRule {
  /** What the employee should attach. */
  label: string;
  /** Returns true when an attachment is mandatory for a request of this many days. */
  required: (days: number) => boolean;
}

export const LEAVE_DOCUMENT_RULES: Record<FormLeaveType, DocumentRule> = {
  Vacation: { label: 'Supporting document', required: () => false },
  Sick: { label: 'Medical certificate (required for more than 2 days)', required: (days) => days > 2 },
  Maternity: { label: 'Medical certificate or proof of pregnancy', required: () => true },
  Paternity: { label: "Child's birth certificate or spouse's proof of pregnancy", required: () => true },
  Bereavement: { label: 'Death certificate', required: () => true },
  Unpaid: { label: 'Supporting document', required: () => false },
};

/** Balance columns in hr2_leave_balances per leave type, with the defaults used elsewhere. Unpaid has no cap. */
export const LEAVE_BALANCE_FIELDS: Partial<Record<FormLeaveType, { total: string; used: string; defaultTotal: number }>> = {
  Vacation: { total: 'vacation_total', used: 'vacation_used', defaultTotal: 15 },
  Sick: { total: 'sick_total', used: 'sick_used', defaultTotal: 15 },
  Maternity: { total: 'maternity_total', used: 'maternity_used', defaultTotal: 105 },
  Paternity: { total: 'paternity_total', used: 'paternity_used', defaultTotal: 7 },
  Bereavement: { total: 'bereavement_total', used: 'bereavement_used', defaultTotal: 3 },
};

export function isLeaveType(value: unknown): value is FormLeaveType {
  return typeof value === 'string' && (LEAVE_TYPES as readonly string[]).includes(value);
}

/** Inclusive calendar days between two YYYY-MM-DD dates, or null if the range is invalid. */
export function leaveDays(start: string, end: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return Math.round((e - s) / 86_400_000) + 1;
}

export function documentRequired(type: FormLeaveType, days: number): boolean {
  return LEAVE_DOCUMENT_RULES[type].required(days);
}

/** Checks a file's name, type and size. Returns an error message, or null if it is acceptable. */
export function checkLeaveDocument(file: { name: string; type: string; size: number }): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = LEAVE_DOCUMENT_TYPES[extension];
  if (!mime || (file.type && file.type !== mime)) return 'The document must be a PDF, JPG or PNG file.';
  if (file.size === 0) return 'The document is empty.';
  if (file.size > MAX_LEAVE_DOCUMENT_BYTES) return 'The document must be 5 MB or smaller.';
  return null;
}
