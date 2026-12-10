import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { LEAVE_DOCUMENT_BUCKET } from '../../../utils/leaveRules';

export async function GET() {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('hr2_leave_requests')
    .select('*, employee:hr1_employees(id, first_name, last_name, department, job_position:hr1_job_positions(title))')
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Attached documents live in a private bucket: hand out short-lived signed links (1 hour).
  const paths = (data || [])
    .map((req) => (req as { document_path?: string | null }).document_path)
    .filter((path): path is string => Boolean(path));
  const signedUrls = new Map<string, string>();
  if (paths.length) {
    const { data: signed, error: signError } = await supabase.storage
      .from(LEAVE_DOCUMENT_BUCKET)
      .createSignedUrls(paths, 60 * 60);
    if (signError) console.error('Leave document signing failed:', signError.message);
    for (const item of signed || []) {
      if (item.path && item.signedUrl) signedUrls.set(item.path, item.signedUrl);
    }
  }

  const mapped = (data || []).map((req: any) => {
    const emp = req.employee;
    return {
      ...req,
      document_url: req.document_path ? signedUrls.get(req.document_path) ?? null : null,
      employee: emp
        ? {
            ...emp,
            full_name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'Employee',
            role: emp.job_position?.title || emp.department || 'Staff',
          }
        : null,
    };
  });

  return NextResponse.json({ data: mapped });
}
