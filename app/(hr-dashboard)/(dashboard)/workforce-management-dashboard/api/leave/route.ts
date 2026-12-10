import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../lib/supabaseAdmin';
import { canApproveLeave } from '../../utils/rbac';
import { getRequestProfileAppRouter } from '../../lib/apiAuthAppRouter';
import type { UpdateLeavePayload } from '../../types/api';
import {
  LEAVE_BALANCE_FIELDS,
  LEAVE_DOCUMENT_BUCKET,
  LEAVE_DOCUMENT_RULES,
  LEAVE_DOCUMENT_TYPES,
  checkLeaveDocument,
  documentRequired,
  isLeaveType,
  leaveDays,
} from '../../utils/leaveRules';

const formatLeave = (row: any) => {
  if (!row) return row;
  const emp = row.employee;
  const mappedEmployee = emp
    ? {
        id: emp.id,
        email: emp.email || '',
        full_name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'Employee',
        role: emp.job_position?.title || emp.department || 'Staff',
        avatar_initials: `${emp.first_name?.[0] || ''}${emp.last_name?.[0] || ''}`.toUpperCase() || 'E',
        terminal: emp.department || 'HQ',
        created_at: emp.date_hired || row.created_at,
        rfid_uid: null,
      }
    : undefined;

  return {
    ...row,
    employee: mappedEmployee,
  };
};

export async function GET() {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('hr2_leave_requests')
    .select('*, employee:hr1_employees(*, job_position:hr1_job_positions(title))')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data: (data || []).map(formatLeave) });
}

/** Checks that the file's first bytes match its extension (so a renamed .exe can't pass as a PDF). */
function hasValidSignature(extension: string, bytes: Buffer): boolean {
  if (extension === 'pdf') return bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  if (extension === 'jpg' || extension === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (extension === 'png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return false;
}

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

interface ActiveLeaveRow {
  status: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days_count: number | null;
  is_deleted?: boolean | null;
}

/**
 * Files a leave request. Accepts multipart/form-data (with an optional `document` file)
 * or JSON (no document). Enforces the rules in utils/leaveRules.ts: valid date range,
 * no overlap with pending/approved leave, enough balance, and a document where required.
 */
export async function POST(request: NextRequest) {
  const auth = await getRequestProfileAppRouter();

  let fields: Record<string, unknown>;
  let document: File | null = null;
  if ((request.headers.get('content-type') || '').includes('multipart/form-data')) {
    let form: FormData;
    try { form = await request.formData(); } catch { return fail('Invalid upload form.'); }
    fields = Object.fromEntries(['employee_id', 'leave_type', 'start_date', 'end_date', 'reason'].map((k) => [k, form.get(k)]));
    const file = form.get('document');
    if (file instanceof File && file.size > 0) document = file;
  } else {
    try { fields = await request.json(); } catch { return fail('Invalid request body.'); }
  }

  const { leave_type, start_date, end_date } = fields;
  const reason = typeof fields.reason === 'string' && fields.reason.trim() ? fields.reason.trim().slice(0, 2000) : null;
  const employeeId = (typeof fields.employee_id === 'string' && fields.employee_id) || auth.userId;

  if (!employeeId) return fail('Select the employee this leave is for.');
  if (!isLeaveType(leave_type)) return fail('Choose a valid leave type.');
  if (typeof start_date !== 'string' || typeof end_date !== 'string') return fail('Start and end dates are required.');
  const days = leaveDays(start_date, end_date);
  if (days === null) return fail('The end date cannot be before the start date.');

  // Document: required for some leave types, always validated when present.
  if (documentRequired(leave_type, days) && !document) {
    return fail(`${leave_type} leave needs an attachment: ${LEAVE_DOCUMENT_RULES[leave_type].label}.`);
  }
  let docBytes: Buffer | null = null;
  let docExtension = '';
  if (document) {
    const problem = checkLeaveDocument(document);
    if (problem) return fail(problem);
    docExtension = document.name.split('.').pop()!.toLowerCase();
    docBytes = Buffer.from(await document.arrayBuffer());
    if (!hasValidSignature(docExtension, docBytes)) return fail('The document does not match its file type.');
  }

  const supabase = getSupabaseAdmin();

  // Overlap + balance: look at this employee's pending and approved requests.
  const { data: existing, error: existingError } = await supabase
    .from('hr2_leave_requests')
    .select('*')
    .eq('employee_id', employeeId)
    .in('status', ['Pending HR Review', 'Approved']);
  if (existingError) return fail(existingError.message, 500);
  const active = ((existing || []) as ActiveLeaveRow[]).filter((r) => r.is_deleted !== true);

  const overlap = active.find((r) => r.start_date <= end_date && r.end_date >= start_date);
  if (overlap) {
    return fail(`These dates overlap an existing ${overlap.status === 'Approved' ? 'approved' : 'pending'} ${overlap.leave_type} leave (${overlap.start_date} to ${overlap.end_date}).`, 409);
  }

  const balanceField = LEAVE_BALANCE_FIELDS[leave_type];
  if (balanceField) {
    const { data: balance, error: balanceError } = await supabase
      .from('hr2_leave_balances')
      .select('*')
      .eq('employee_id', employeeId)
      .maybeSingle();
    if (balanceError) return fail(balanceError.message, 500);
    const balanceRow = (balance ?? {}) as Record<string, number | null | undefined>;
    const total = balanceRow[balanceField.total] ?? balanceField.defaultTotal;
    const used = balanceRow[balanceField.used] ?? 0;
    // Pending requests aren't deducted yet, but they will be if approved.
    const pending = active
      .filter((r) => r.status === 'Pending HR Review' && r.leave_type === leave_type)
      .reduce((sum, r) => sum + (r.days_count || 0), 0);
    const remaining = total - used - pending;
    if (days > remaining) {
      return fail(`Not enough ${leave_type} leave balance: ${days} day${days !== 1 ? 's' : ''} requested, ${Math.max(0, remaining)} available${pending ? ` (${pending} already pending)` : ''}.`);
    }
  }

  // Upload the document first; remove it again if saving the request fails.
  let documentPath: string | null = null;
  if (document && docBytes) {
    documentPath = `${employeeId}/${crypto.randomUUID()}.${docExtension}`;
    const { error: uploadError } = await supabase.storage
      .from(LEAVE_DOCUMENT_BUCKET)
      .upload(documentPath, docBytes, { contentType: LEAVE_DOCUMENT_TYPES[docExtension], upsert: false });
    if (uploadError) {
      console.error('Leave document upload failed:', uploadError.message);
      return fail('The document could not be uploaded. Has the leave-documents migration been run?', 500);
    }
  }

  const { data, error } = await supabase
    .from('hr2_leave_requests')
    .insert({
      employee_id: employeeId,
      leave_type,
      start_date,
      end_date,
      days_count: days,
      reason,
      status: 'Pending HR Review',
      ...(documentPath && document
        ? { document_path: documentPath, document_name: document.name.slice(0, 255), document_mime: LEAVE_DOCUMENT_TYPES[docExtension] }
        : {}),
    })
    .select('*, employee:hr1_employees(*, job_position:hr1_job_positions(title))')
    .single();

  if (error) {
    if (documentPath) await supabase.storage.from(LEAVE_DOCUMENT_BUCKET).remove([documentPath]);
    return fail(error.message, 500);
  }
  return NextResponse.json({ data: formatLeave(data) }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await getRequestProfileAppRouter();
  if (!canApproveLeave(auth.role)) {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
  }

  const body = await request.json();
  const { id, status } = body as UpdateLeavePayload;
  if (!id || !status) {
    return NextResponse.json({ error: 'Missing id or status' }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('hr2_leave_requests')
    .update({ status })
    .eq('id', id)
    .select('*, employee:hr1_employees(*, job_position:hr1_job_positions(title))')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data: formatLeave(data) });
}
