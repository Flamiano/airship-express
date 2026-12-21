import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '';
const serviceRoleKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    '';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
});

interface RawBranch {
    id?: unknown;
    branch_code?: unknown;
    branch_name?: unknown;
    branch_address?: unknown;
    city_municipality?: unknown;
    barangay?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    status?: unknown;
}

function normalizeBranch(raw: RawBranch) {
    return {
        id: String(raw.id ?? ''),
        branch_code: String(raw.branch_code ?? ''),
        branch_name: String(raw.branch_name ?? ''),
        branch_address: String(raw.branch_address ?? ''),
        city_municipality: typeof raw.city_municipality === 'string' ? raw.city_municipality : undefined,
        barangay: typeof raw.barangay === 'string' ? raw.barangay : undefined,
        latitude: typeof raw.latitude === 'number' ? raw.latitude : null,
        longitude: typeof raw.longitude === 'number' ? raw.longitude : null,
        status: typeof raw.status === 'string' ? raw.status : undefined,
    };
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

        const explicitBaseUrl = (process.env.FTM_BRANCHES_API_BASE_URL || '').trim().replace(/\/+$/, '');
        const baseUrl = explicitBaseUrl || new URL(request.url).origin;

        const headers: Record<string, string> = {
            Accept: 'application/json',
        };
        const fleetApiKey = (process.env.SC_FLEET_API_KEY || '').trim();
        const integrationSecret = (process.env.SC_FTM_INTEGRATION_SECRET || '').trim();
        if (fleetApiKey) {
            headers['x-api-key'] = fleetApiKey;
        }
        if (integrationSecret) {
            headers['x-airship-integration-secret'] = integrationSecret;
        }

        let lastErrorMessage = 'Failed to fetch branches from FTM API.';

        try {
            const upstreamRes = await fetch(`${baseUrl}/api/branches?status=active`, {
                headers,
                cache: 'no-store',
            });

            if (upstreamRes.ok) {
                const payload = (await upstreamRes.json()) as { branches?: RawBranch[] };
                const rawList = Array.isArray(payload.branches) ? payload.branches : [];
                const branches = rawList
                    .map(normalizeBranch)
                    .filter((b) => b.id && b.branch_name);

                return NextResponse.json(
                    {
                        success: true,
                        branches,
                        total: branches.length,
                    },
                    {
                        headers: {
                            'Cache-Control': 'no-store, max-age=0',
                        },
                    }
                );
            }

            const errBody = await upstreamRes.text().catch(() => '');
            lastErrorMessage = `FTM branches API returned ${upstreamRes.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}`;
        } catch (fetchErr: unknown) {
            lastErrorMessage =
                fetchErr instanceof Error ? fetchErr.message : 'Unable to reach FTM branches API.';
        }

        return NextResponse.json({ message: lastErrorMessage }, { status: 502 });
    } catch (err: unknown) {
        return NextResponse.json(
            { message: err instanceof Error ? err.message : 'Failed to load branches.' },
            { status: 500 }
        );
    }
}
