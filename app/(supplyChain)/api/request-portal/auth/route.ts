import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '';
const serviceRoleKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    '';
const anonKey = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY || '';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
});

const supabaseAuth = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
});

async function getAuthorizedRequester(userId: string, email: string) {
    const { data: userRec, error } = await supabaseAdmin
        .from('users')
        .select('id, email, display_name, role, department, position, status, can_request_items')
        .or(`id.eq.${userId},email.eq.${email.toLowerCase().trim()}`)
        .limit(1)
        .maybeSingle();

    if (error) {
        if (error.message?.includes('can_request_items') || error.code === '42703') {
            return {
                ok: false as const,
                status: 403,
                message: 'Request Portal access column (can_request_items) is not configured yet in the users table.',
            };
        }
        return { ok: false as const, status: 500, message: error.message };
    }

    if (!userRec) {
        return { ok: false as const, status: 403, message: 'No portal profile found for this account.' };
    }

    if ((userRec.status || '').toLowerCase() !== 'active') {
        return { ok: false as const, status: 403, message: 'Your account is currently inactive.' };
    }

    if (!userRec.can_request_items) {
        return {
            ok: false as const,
            status: 403,
            message: 'You do not have Request Portal access. Ask an Admin to enable "Make Requester" for your account.',
        };
    }

    return { ok: true as const, user: userRec };
}

export async function POST(request: Request) {
    try {
        const { email, password } = await request.json();
        const cleanEmail = (email || '').trim().toLowerCase();

        if (!cleanEmail || !password) {
            return NextResponse.json({ message: 'Email and password are required.' }, { status: 400 });
        }

        const { data: signInData, error: signInErr } = await supabaseAuth.auth.signInWithPassword({
            email: cleanEmail,
            password,
        });

        if (signInErr || !signInData.user || !signInData.session) {
            return NextResponse.json(
                { message: signInErr?.message || 'Invalid email or password.' },
                { status: 401 }
            );
        }

        const authCheck = await getAuthorizedRequester(signInData.user.id, cleanEmail);
        if (!authCheck.ok) {
            return NextResponse.json({ message: authCheck.message }, { status: authCheck.status });
        }

        return NextResponse.json({
            success: true,
            access_token: signInData.session.access_token,
            user: authCheck.user,
        });
    } catch (err: any) {
        return NextResponse.json(
            { message: err?.message || 'Authentication failed.' },
            { status: 500 }
        );
    }
}

export async function GET(request: Request) {
    try {
        const authHeader = request.headers.get('authorization') || '';
        const token = authHeader.replace(/^Bearer\s+/i, '').trim();

        if (!token) {
            return NextResponse.json({ authenticated: false, message: 'Missing token.' }, { status: 401 });
        }

        const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
        if (userErr || !userData?.user) {
            return NextResponse.json({ authenticated: false, message: 'Session expired or invalid.' }, { status: 401 });
        }

        const authCheck = await getAuthorizedRequester(userData.user.id, userData.user.email || '');
        if (!authCheck.ok) {
            return NextResponse.json({ authenticated: false, message: authCheck.message }, { status: authCheck.status });
        }

        return NextResponse.json({
            authenticated: true,
            user: authCheck.user,
        });
    } catch (err: any) {
        return NextResponse.json(
            { authenticated: false, message: err?.message || 'Session check failed.' },
            { status: 500 }
        );
    }
}
