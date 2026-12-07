import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'crypto';
import { sendOTPEmail } from '../../../lib/email/sendOTP';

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

function generateOTP(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

function hashOTP(otp: string): string {
    return createHash('sha256').update(otp).digest('hex');
}

function maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return email;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

async function issueAndSendOtp(userId: string | null, email: string, displayName: string) {
    const cleanEmail = email.trim().toLowerCase();
    const isValidUuid = (str?: string | null) =>
        !!str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());
    const validUserId = isValidUuid(userId) ? userId : null;

    let countQuery = supabaseAdmin
        .from('otp_codes')
        .select('*', { count: 'exact', head: true })
        .gte('created_at', new Date(Date.now() - 5 * 60 * 1000).toISOString());

    if (validUserId && cleanEmail) {
        countQuery = countQuery.or(`user_id.eq.${validUserId},email.eq.${cleanEmail}`);
    } else if (validUserId) {
        countQuery = countQuery.eq('user_id', validUserId);
    } else {
        countQuery = countQuery.eq('email', cleanEmail);
    }

    const { count } = await countQuery;
    if (count && count >= 3) {
        return {
            ok: false as const,
            status: 429,
            message: 'Too many OTP requests. Please wait 5 minutes.',
        };
    }

    const otp = generateOTP();
    const hashedOTP = hashOTP(otp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    const [insertResult, emailResult] = await Promise.all([
        supabaseAdmin.from('otp_codes').insert({
            user_id: validUserId,
            code_hash: hashedOTP,
            expires_at: expiresAt.toISOString(),
            attempts: 0,
            email: cleanEmail,
            employee_name: displayName || 'Employee',
        }),
        sendOTPEmail({
            to: cleanEmail,
            otp,
            userName: displayName || 'Employee',
        }),
    ]);

    if (insertResult.error) {
        return {
            ok: false as const,
            status: 500,
            message: 'Failed to generate OTP: ' + insertResult.error.message,
        };
    }

    if (!emailResult.success) {
        return {
            ok: false as const,
            status: 500,
            message: emailResult.error || 'Failed to send OTP email. Please try again.',
        };
    }

    return {
        ok: true as const,
        expiresAt: expiresAt.toISOString(),
        maskedEmail: maskEmail(cleanEmail),
    };
}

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
        const body = await request.json();
        const action = body.action || 'login';
        const cleanEmail = (body.email || '').trim().toLowerCase();

        if (action === 'resend-otp') {
            if (!cleanEmail) {
                return NextResponse.json({ message: 'Email is required.' }, { status: 400 });
            }

            const { data: userRec } = await supabaseAdmin
                .from('users')
                .select('id, email, display_name, role, department, position, status, can_request_items')
                .ilike('email', cleanEmail)
                .limit(1)
                .maybeSingle();

            if (!userRec || (userRec.status || '').toLowerCase() !== 'active' || !userRec.can_request_items) {
                return NextResponse.json({ message: 'Unauthorized requester account.' }, { status: 403 });
            }

            const otpRes = await issueAndSendOtp(userRec.id, cleanEmail, userRec.display_name || cleanEmail);
            if (!otpRes.ok) {
                return NextResponse.json({ message: otpRes.message }, { status: otpRes.status });
            }

            return NextResponse.json({
                success: true,
                message: 'Security code resent to your email.',
                expiresAt: otpRes.expiresAt,
                maskedEmail: otpRes.maskedEmail,
            });
        }

        if (action === 'verify-otp') {
            const otp = String(body.otp || '').trim();
            const userId = body.userId ? String(body.userId) : null;

            if (!cleanEmail) {
                return NextResponse.json({ message: 'Email is required.' }, { status: 400 });
            }
            if (!/^\d{6}$/.test(otp)) {
                return NextResponse.json({ message: 'OTP must be a 6-digit code.' }, { status: 400 });
            }

            const hashedInputOTP = hashOTP(otp);

            let otpQuery = supabaseAdmin
                .from('otp_codes')
                .select('*')
                .is('used_at', null)
                .gte('expires_at', new Date().toISOString())
                .order('created_at', { ascending: false })
                .limit(1);

            if (cleanEmail && userId) {
                otpQuery = otpQuery.or(`user_id.eq.${userId},email.ilike.${cleanEmail}`);
            } else {
                otpQuery = otpQuery.ilike('email', cleanEmail);
            }

            const { data: otpRecords, error: otpError } = await otpQuery;

            if (otpError || !otpRecords || otpRecords.length === 0) {
                const { data: matchingUsed } = await supabaseAdmin
                    .from('otp_codes')
                    .select('id')
                    .eq('code_hash', hashedInputOTP)
                    .ilike('email', cleanEmail)
                    .not('used_at', 'is', null)
                    .order('created_at', { ascending: false })
                    .limit(1);

                if (matchingUsed && matchingUsed.length > 0) {
                    return NextResponse.json(
                        { message: 'This security code has already been used. Please request a new code.' },
                        { status: 400 }
                    );
                }

                return NextResponse.json(
                    { message: 'Invalid or expired security code. Please click Resend Code.' },
                    { status: 400 }
                );
            }

            const otpRecord = otpRecords[0];
            if ((otpRecord.attempts || 0) >= 5) {
                return NextResponse.json(
                    { message: 'Too many failed attempts. Please request a new verification code.' },
                    { status: 400 }
                );
            }

            if (otpRecord.code_hash !== hashedInputOTP) {
                const nextAttempts = (otpRecord.attempts || 0) + 1;
                await supabaseAdmin
                    .from('otp_codes')
                    .update({ attempts: nextAttempts })
                    .eq('id', otpRecord.id);

                const remaining = 5 - nextAttempts;
                return NextResponse.json(
                    { message: `Invalid security code. (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)` },
                    { status: 400 }
                );
            }

            await supabaseAdmin
                .from('otp_codes')
                .update({ used_at: new Date().toISOString() })
                .eq('id', otpRecord.id);

            const authCheck = await getAuthorizedRequester(userId || otpRecord.user_id || '', cleanEmail);
            if (!authCheck.ok) {
                return NextResponse.json({ message: authCheck.message }, { status: authCheck.status });
            }

            // Mint a fresh Supabase session token for the verified user
            const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
                type: 'magiclink',
                email: cleanEmail,
            });

            if (linkErr || !linkData?.properties?.hashed_token) {
                return NextResponse.json(
                    { message: linkErr?.message || 'Failed to establish verified session.' },
                    { status: 500 }
                );
            }

            const { data: verifySessionData, error: verifySessionErr } = await supabaseAuth.auth.verifyOtp({
                token_hash: linkData.properties.hashed_token,
                type: 'magiclink',
            });

            if (verifySessionErr || !verifySessionData?.session?.access_token) {
                return NextResponse.json(
                    { message: verifySessionErr?.message || 'Failed to create portal session.' },
                    { status: 500 }
                );
            }

            return NextResponse.json({
                success: true,
                verified: true,
                access_token: verifySessionData.session.access_token,
                user: authCheck.user,
            });
        }

        // Default action: 'login' (verify email & password, then send 6-digit OTP)
        const password = body.password;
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

        const otpRes = await issueAndSendOtp(
            authCheck.user.id || signInData.user.id,
            cleanEmail,
            authCheck.user.display_name || cleanEmail
        );
        if (!otpRes.ok) {
            return NextResponse.json({ message: otpRes.message }, { status: otpRes.status });
        }

        return NextResponse.json({
            success: true,
            requireOtp: true,
            userId: authCheck.user.id || signInData.user.id,
            email: cleanEmail,
            maskedEmail: otpRes.maskedEmail,
            role: authCheck.user.role || 'Employee',
            displayName: authCheck.user.display_name || cleanEmail,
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
