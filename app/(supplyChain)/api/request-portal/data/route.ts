import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createPurchaseRequest } from '../../../(pages)/inventory/server/query';

export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '';
const serviceRoleKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    '';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
});

const ALLOWED_DEPARTMENTS = [
    'Warehouse',
    'Fleet',
    'Operations',
    'Office',
    'Procurement',
    'IT',
    'HR',
    'Finance',
    'Other',
] as const;

function normalizeDepartment(raw?: string | null): string {
    const clean = (raw || '').trim();
    if (!clean) return 'Other';
    const exact = ALLOWED_DEPARTMENTS.find((d) => d.toLowerCase() === clean.toLowerCase());
    if (exact) return exact;
    const lower = clean.toLowerCase();
    if (lower.includes('warehouse')) return 'Warehouse';
    if (lower.includes('fleet') || lower.includes('driver') || lower.includes('rider')) return 'Fleet';
    if (lower.includes('operat') || lower.includes('logistics') || lower.includes('supply')) return 'Operations';
    if (lower.includes('office') || lower.includes('admin')) return 'Office';
    if (lower.includes('procur') || lower.includes('purchas')) return 'Procurement';
    if (lower.includes('it') || lower.includes('tech')) return 'IT';
    if (lower.includes('hr') || lower.includes('human')) return 'HR';
    if (lower.includes('financ') || lower.includes('account')) return 'Finance';
    return 'Other';
}

async function verifyRequester(request: Request) {
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
        return { ok: false as const, status: 401, message: 'Unauthorized. Please sign in.' };
    }

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user) {
        return { ok: false as const, status: 401, message: 'Session expired. Please sign in again.' };
    }

    const email = (userData.user.email || '').toLowerCase().trim();
    const { data: userRec, error: recErr } = await supabaseAdmin
        .from('users')
        .select('id, email, display_name, role, department, position, status, can_request_items')
        .or(`id.eq.${userData.user.id},email.eq.${email}`)
        .limit(1)
        .maybeSingle();

    if (recErr || !userRec || (userRec.status || '').toLowerCase() !== 'active' || !userRec.can_request_items) {
        return { ok: false as const, status: 403, message: 'Request Portal access denied.' };
    }

    return { ok: true as const, user: userRec };
}

export async function GET(request: Request) {
    try {
        const auth = await verifyRequester(request);
        if (!auth.ok) {
            return NextResponse.json({ message: auth.message }, { status: auth.status });
        }

        const safeDepartment = normalizeDepartment(auth.user.department);
        const requesterName = auth.user.display_name || auth.user.email;

        const [invRes, suppRes, reqRes] = await Promise.all([
            supabaseAdmin
                .from('inventory_items')
                .select('id, item_code, item_name, category, unit, current_stock, minimum_stock, status, description')
                .order('item_name', { ascending: true }),
            supabaseAdmin
                .from('suppliers')
                .select('category, is_active')
                .not('category', 'is', null)
                .order('category'),
            supabaseAdmin
                .from('purchase_requests')
                .select('*')
                .or(`department.eq.${safeDepartment},requested_by.eq.${requesterName},requester_contact.eq.${auth.user.email}`)
                .order('created_at', { ascending: false })
                .limit(50),
        ]);

        if (invRes.error) {
            return NextResponse.json({ message: invRes.error.message }, { status: 500 });
        }

        const categories = Array.from(
            new Set([
                ...(invRes.data || []).map((i: any) => (i.category || '').trim()).filter(Boolean),
                ...(suppRes.data || [])
                    .filter((s: any) => s.is_active !== false)
                    .map((s: any) => (s.category || '').trim())
                    .filter(Boolean),
            ])
        ).sort((a, b) => a.localeCompare(b));

        return NextResponse.json(
            {
                success: true,
                items: invRes.data || [],
                categories,
                myRequests: reqRes.data || [],
            },
            {
                headers: {
                    'Cache-Control': 'no-store, max-age=0',
                },
            }
        );
    } catch (err: any) {
        return NextResponse.json(
            { message: err?.message || 'Failed to load portal data.' },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    try {
        const auth = await verifyRequester(request);
        if (!auth.ok) {
            return NextResponse.json({ message: auth.message }, { status: auth.status });
        }

        const body = await request.json();
        const items = Array.isArray(body.items) ? body.items : [];

        if (items.length === 0) {
            return NextResponse.json({ message: 'Please add at least one item to your request.' }, { status: 400 });
        }

        for (let i = 0; i < items.length; i++) {
            const itm = items[i];
            if (!itm.name || !String(itm.name).trim()) {
                return NextResponse.json({ message: `Item #${i + 1} is missing an item name.` }, { status: 400 });
            }
            if (!itm.category || !String(itm.category).trim()) {
                return NextResponse.json({ message: `Item #${i + 1} (${itm.name}) is missing a category.` }, { status: 400 });
            }
            if (!itm.quantity || Number(itm.quantity) <= 0) {
                return NextResponse.json({ message: `Quantity for "${itm.name}" must be greater than 0.` }, { status: 400 });
            }
        }

        const priority = body.priority || 'Normal';
        if (priority !== 'Normal' && !(body.urgency_reason || '').trim()) {
            return NextResponse.json(
                { message: 'Urgency reason is required for Urgent or Critical requests.' },
                { status: 400 }
            );
        }

        const safeDepartment = normalizeDepartment(auth.user.department);
        const result = await createPurchaseRequest({
            request_type: 'Regular',
            type: 'Department Item Request',
            description: (body.purpose || '').trim() || 'Department item requisition via Request Portal',
            purpose: (body.purpose || '').trim() || 'Department operational requirement',
            requested_by: auth.user.display_name || auth.user.email,
            requester_position: auth.user.role || auth.user.position || 'Staff',
            requester_contact: auth.user.email,
            department: safeDepartment,
            requested_for: auth.user.department || safeDepartment,
            items: items.map((i: any) => ({
                name: String(i.name).trim(),
                category: String(i.category).trim(),
                quantity: Number(i.quantity),
                unit: String(i.unit || 'pcs').trim(),
                specs: String(i.specs || '').trim(),
            })),
            priority,
            needed_by_date: body.needed_by_date || undefined,
            urgency_reason: priority !== 'Normal' ? String(body.urgency_reason || '').trim() : undefined,
            requester_notes: String(body.requester_notes || '').trim(),
            branch: typeof body.branch === 'string' ? body.branch.trim() : undefined,
            delivery_location: typeof body.delivery_location === 'string' ? body.delivery_location.trim() : undefined,
        });

        if (!result.success) {
            return NextResponse.json(
                { message: result.error || 'Failed to submit request.' },
                { status: 400 }
            );
        }

        // Notify Admin users (non-critical: never fail request submission if notification insert fails)
        try {
            const requesterName = auth.user.display_name || auth.user.email || 'Department User';
            const itemSummary = items
                .slice(0, 3)
                .map((i: any) => `${String(i.name).trim()} (${Number(i.quantity)} ${String(i.unit || 'pcs').trim()})`)
                .join(', ');
            const extraCount = items.length > 3 ? ` +${items.length - 3} more` : '';
            const requestId = result.data?.id || null;
            const requestNumber = result.data?.request_number || null;

            await supabaseAdmin.from('notifications').insert({
                creator_name: requesterName,
                creator_email: auth.user.email || null,
                title: requestNumber
                    ? `New Department Request (${requestNumber})`
                    : 'New Department Item Request',
                message: `${requesterName} (${safeDepartment}) submitted a ${priority} request for ${items.length} item${items.length === 1 ? '' : 's'}: ${itemSummary}${extraCount}.`,
                type: 'purchase_request',
                link: '/inventory?tab=requests',
                role: ['Admin', 'Super Admin'],
                is_read: false,
                po_request_id: requestId,
                reference_type: 'purchase_request',
                reference_id: requestId,
            });
        } catch (notifErr) {
            console.error('Failed to create admin notification for request portal submission:', notifErr);
        }

        return NextResponse.json({
            success: true,
            message: result.message || 'Department request submitted successfully!',
            data: result.data,
        });
    } catch (err: any) {
        return NextResponse.json(
            { message: err?.message || 'Failed to submit department request.' },
            { status: 500 }
        );
    }
}
