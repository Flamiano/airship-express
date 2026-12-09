import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { extractClientIp } from '../../../../lib/utils/clientIp';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '';
const serviceRoleKey =
    process.env.SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    '';
const anonKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    process.env.SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    '';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
    },
});

interface RateLimitRecord {
    attempts: number;
    lockoutUntil?: number;
}

const verifyRateLimits = new Map<string, RateLimitRecord>();
const MAX_VERIFY_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

function checkRateLimit(key: string): { locked: boolean; remainingSeconds: number } {
    const now = Date.now();
    const entry = verifyRateLimits.get(key);
    if (entry && entry.lockoutUntil && entry.lockoutUntil > now) {
        return {
            locked: true,
            remainingSeconds: Math.ceil((entry.lockoutUntil - now) / 1000),
        };
    }
    return { locked: false, remainingSeconds: 0 };
}

function recordFailedAttempt(key: string): {
    locked: boolean;
    remainingSeconds: number;
    attemptsRemaining: number;
} {
    const now = Date.now();
    const entry = verifyRateLimits.get(key);
    const currentAttempts =
        entry && (!entry.lockoutUntil || entry.lockoutUntil <= now)
            ? (entry.attempts || 0) + 1
            : 1;

    if (currentAttempts >= MAX_VERIFY_ATTEMPTS) {
        verifyRateLimits.set(key, {
            attempts: currentAttempts,
            lockoutUntil: now + LOCKOUT_DURATION_MS,
        });
        return {
            locked: true,
            remainingSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000),
            attemptsRemaining: 0,
        };
    }

    verifyRateLimits.set(key, { attempts: currentAttempts });
    return {
        locked: false,
        remainingSeconds: 0,
        attemptsRemaining: MAX_VERIFY_ATTEMPTS - currentAttempts,
    };
}

function extractSessionToken(req: NextRequest): string | null {
    const headerToken = req.headers.get('x-session-token');
    if (headerToken && headerToken.trim()) {
        return headerToken.trim();
    }

    const cookieHeader = req.headers.get('cookie') || '';
    const match = cookieHeader.match(/(?:session_token|sc_session_token)=([^;]+)/);
    if (match && match[1]) {
        return decodeURIComponent(match[1].trim());
    }

    return null;
}

const ADMIN_ROLES = new Set(['admin', 'executive', 'superadmin', 'super_admin']);

export async function POST(req: NextRequest) {
    try {
        // 1. Validate active user session
        const sessionToken = extractSessionToken(req);
        if (!sessionToken) {
            return NextResponse.json(
                { success: false, error: 'Authentication required. No active session token found.' },
                { status: 401 }
            );
        }

        const { data: session, error: sessionErr } = await supabaseAdmin
            .from('sessions')
            .select('*')
            .eq('session_token', sessionToken)
            .maybeSingle();

        if (sessionErr || !session || !session.is_active) {
            return NextResponse.json(
                { success: false, error: 'Invalid or inactive session. Please log in again.' },
                { status: 401 }
            );
        }

        const expiryDate = session.expires_at_remember || session.expires_at;
        if (expiryDate && new Date(expiryDate) < new Date()) {
            await supabaseAdmin
                .from('sessions')
                .update({ is_active: false })
                .eq('id', session.id);

            return NextResponse.json(
                { success: false, error: 'Session has expired. Please log in again.' },
                { status: 401 }
            );
        }

        let currentUser: {
            id: string;
            email: string | null;
            display_name: string | null;
            role: string | null;
            status: string | null;
        } | null = null;

        if (session.user_id) {
            const { data } = await supabaseAdmin
                .from('users')
                .select('id, email, display_name, role, status')
                .eq('id', session.user_id)
                .maybeSingle();
            currentUser = data;
        } else if (session.email) {
            const { data } = await supabaseAdmin
                .from('users')
                .select('id, email, display_name, role, status')
                .ilike('email', session.email)
                .maybeSingle();
            currentUser = data;
        }

        const rateLimitKey = currentUser?.id || session.email || sessionToken;
        const rateStatus = checkRateLimit(rateLimitKey);
        if (rateStatus.locked) {
            return NextResponse.json(
                {
                    success: false,
                    error: `Too many failed Admin verification attempts. Please wait ${rateStatus.remainingSeconds} seconds before trying again.`,
                    locked: true,
                    retryAfter: rateStatus.remainingSeconds,
                },
                { status: 429 }
            );
        }

        // 2. Parse password & contractId
        const clientIp = extractClientIp(req, session.ip_address);
        const clientUserAgent = req.headers.get('user-agent') || session.user_agent || null;
        const body = await req.json().catch(() => ({}));
        const rawPassword = body?.password;
        const contractId = body?.contractId ? String(body.contractId) : 'unknown';

        if (!rawPassword || typeof rawPassword !== 'string' || !rawPassword.trim()) {
            return NextResponse.json(
                { success: false, error: 'Admin password is required to unlock the SOW PDF.' },
                { status: 400 }
            );
        }
        const trimmedPassword = rawPassword.trim();

        // 3. Load active Admin-tier users (use select('*') so optional columns like password_hash never fail PostgREST)
        const { data: usersList, error: usersErr } = await supabaseAdmin
            .from('users')
            .select('*');

        if (usersErr || !usersList) {
            console.error('[SOW Admin Verification] Failed querying users table:', usersErr);
            return NextResponse.json(
                { success: false, error: 'Unable to query Admin credentials at this time.' },
                { status: 500 }
            );
        }

        const adminCandidates = usersList.filter((u) => {
            const roleNorm = (u.role || '').toLowerCase().trim();
            const statusNorm = (u.status || '').toLowerCase().trim();
            const isActive = !statusNorm || statusNorm === 'active';
            return isActive && ADMIN_ROLES.has(roleNorm);
        });

        // Prioritize logged-in user first if they are an Admin-tier user
        const orderedCandidates = [...adminCandidates].sort((a, b) => {
            if (currentUser && a.id === currentUser.id) return -1;
            if (currentUser && b.id === currentUser.id) return 1;
            return 0;
        });

        let matchedAdmin: (typeof orderedCandidates)[number] | null = null;
        const isolatedAuthClient = createClient(supabaseUrl, anonKey, {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
            },
        });

        for (const candidate of orderedCandidates) {
            if (candidate.password_hash && candidate.password_hash === trimmedPassword) {
                matchedAdmin = candidate;
                break;
            }

            if (candidate.email) {
                try {
                    const { data: authData, error: authErr } =
                        await isolatedAuthClient.auth.signInWithPassword({
                            email: candidate.email,
                            password: trimmedPassword,
                        });
                    if (!authErr && authData?.user) {
                        matchedAdmin = candidate;
                        break;
                    }
                } catch {
                    // Continue checking remaining admin candidates
                }
            }
        }

        // 4. Failed verification
        if (!matchedAdmin) {
            const failed = recordFailedAttempt(rateLimitKey);

            if (currentUser?.id) {
                try {
                    await supabaseAdmin.from('user_activity').insert({
                        user_id: currentUser.id,
                        action: 'SOW_ADMIN_UNLOCK_FAILED',
                        module: 'Suppliers',
                        description: `Failed Admin password attempt unlocking SOW contract ${contractId} (${failed.attemptsRemaining} attempts remaining).`,
                        ip_address: clientIp,
                        user_agent: clientUserAgent,
                        created_at: new Date().toISOString(),
                    });
                } catch {
                    // Ignore non-critical audit log failure
                }
            }

            if (failed.locked) {
                return NextResponse.json(
                    {
                        success: false,
                        error: `Maximum attempts exceeded. Verification locked for ${failed.remainingSeconds} seconds.`,
                        locked: true,
                        retryAfter: failed.remainingSeconds,
                    },
                    { status: 429 }
                );
            }

            return NextResponse.json(
                {
                    success: false,
                    error: `Incorrect Admin or Executive password. (${failed.attemptsRemaining} attempt${failed.attemptsRemaining === 1 ? '' : 's'} remaining)`,
                    attemptsRemaining: failed.attemptsRemaining,
                },
                { status: 401 }
            );
        }

        // 5. Verified successfully
        verifyRateLimits.delete(rateLimitKey);

        if (currentUser?.id || matchedAdmin.id) {
            try {
                await supabaseAdmin.from('user_activity').insert({
                    user_id: currentUser?.id || matchedAdmin.id,
                    action: 'SOW_ADMIN_UNLOCK_SUCCESS',
                    module: 'Suppliers',
                    description: `Unlocked SOW PDF preview (${contractId}) via Admin authorization (${matchedAdmin.email}).`,
                    ip_address: clientIp,
                    user_agent: clientUserAgent,
                    created_at: new Date().toISOString(),
                });
            } catch {
                // Ignore non-critical audit log failure
            }
        }

        return NextResponse.json({
            success: true,
            verifiedBy: {
                id: matchedAdmin.id,
                displayName: matchedAdmin.display_name || matchedAdmin.email || 'Admin',
                email: matchedAdmin.email,
                role: matchedAdmin.role || 'Admin',
            },
        });
    } catch (err) {
        console.error('[SOW Admin Verification] Error:', err);
        return NextResponse.json(
            { success: false, error: 'Internal server error verifying Admin credentials.' },
            { status: 500 }
        );
    }
}
