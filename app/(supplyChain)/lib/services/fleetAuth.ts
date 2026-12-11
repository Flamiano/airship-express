import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '';
const serviceRoleKey =
    process.env.SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    '';

export const fleetDb = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
    },
});

export const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRequestItems(items: any): any[] {
    if (Array.isArray(items)) return items;
    if (typeof items === 'string') {
        try {
            const parsed = JSON.parse(items || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

export function buildFleetCorsHeaders(req?: NextRequest): HeadersInit {
    const origin = req?.headers.get('origin')?.trim() || '';
    const allowedRaw = process.env.FLEET_ALLOWED_ORIGINS?.trim() || '';
    const headers: Record<string, string> = {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
        Vary: 'Origin',
    };

    if (allowedRaw) {
        const allowedList = allowedRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        if (origin && (allowedList.includes('*') || allowedList.includes(origin))) {
            headers['Access-Control-Allow-Origin'] = allowedList.includes('*') ? '*' : origin;
        }
    } else if (origin) {
        headers['Access-Control-Allow-Origin'] = '*';
    }

    return headers;
}

export function fleetJson(body: any, status = 200, req?: NextRequest) {
    return NextResponse.json(body, {
        status,
        headers: buildFleetCorsHeaders(req),
    });
}

export function fleetError(error: string, code: string, status: number, req?: NextRequest) {
    return fleetJson({ success: false, error, code }, status, req);
}

export function handleFleetOptions(req: NextRequest) {
    return new NextResponse(null, {
        status: 204,
        headers: buildFleetCorsHeaders(req),
    });
}

function constantTimeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

export function getRequestClientIp(req: NextRequest): string {
    const forwarded = req.headers.get('x-forwarded-for');
    if (forwarded) {
        const first = forwarded.split(',')[0]?.trim();
        if (first) return first;
    }
    return (
        req.headers.get('x-real-ip')?.trim() ||
        req.headers.get('cf-connecting-ip')?.trim() ||
        'unknown'
    );
}

export async function verifyFleetApiAuth(req: NextRequest): Promise<{
    authorized: boolean;
    actor: string;
    authMethod: 'api_key' | 'session' | 'none';
    userId?: string;
}> {
    const headerApiKey = req.headers.get('x-api-key')?.trim();
    const authHeader = req.headers.get('authorization')?.trim();
    const bearerKey =
        authHeader && authHeader.toLowerCase().startsWith('bearer ')
            ? authHeader.slice(7).trim()
            : '';
    const candidateKey = headerApiKey || bearerKey;
    const expectedKey = process.env.SUPPLYCHAIN_FLEET_API_KEY?.trim();

    if (expectedKey && candidateKey && constantTimeCompare(candidateKey, expectedKey)) {
        return {
            authorized: true,
            actor: 'Fleet System',
            authMethod: 'api_key',
        };
    }

    const sessionToken =
        req.cookies.get('session_token')?.value ||
        req.cookies.get('sc_session_token')?.value ||
        req.cookies.get('session_backup')?.value;

    if (sessionToken) {
        try {
            const { data: sessionRec } = await fleetDb
                .from('sessions')
                .select('id, user_id, is_active, expires_at')
                .eq('session_token', sessionToken)
                .eq('is_active', true)
                .maybeSingle();

            if (
                sessionRec &&
                (!sessionRec.expires_at || new Date(sessionRec.expires_at) > new Date())
            ) {
                return {
                    authorized: true,
                    actor: 'SupplyChain Session',
                    authMethod: 'session',
                    userId: sessionRec.user_id ? String(sessionRec.user_id) : undefined,
                };
            }
        } catch {
            // Fall through to unauthorized
        }
    }

    return {
        authorized: false,
        actor: '',
        authMethod: 'none',
    };
}

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

export function checkFleetRateLimit(
    req: NextRequest,
    bucket: string,
    limit = 60,
    windowMs = 60_000
): boolean {
    const now = Date.now();

    if (rateLimitStore.size > 1000) {
        for (const [k, v] of rateLimitStore.entries()) {
            if (v.resetAt <= now) {
                rateLimitStore.delete(k);
            }
        }
    }

    const apiKey = req.headers.get('x-api-key')?.trim();
    const keyPart = apiKey
        ? crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 12)
        : getRequestClientIp(req);
    const storeKey = `${bucket}:${keyPart}`;

    const entry = rateLimitStore.get(storeKey);
    if (!entry || entry.resetAt <= now) {
        rateLimitStore.set(storeKey, { count: 1, resetAt: now + windowMs });
        return false;
    }

    entry.count += 1;
    if (entry.count > limit) {
        return true;
    }

    return false;
}

export async function logFleetNotificationAndAudit(params: {
    actor: string;
    userId?: string;
    title: string;
    message: string;
    type?: 'info' | 'success' | 'warning';
    action: string;
    description: string;
    ipAddress?: string;
}) {
    try {
        await fleetDb.from('notifications').insert({
            creator_name: params.actor || 'Fleet System',
            creator_email: 'fleet@airship.express',
            title: params.title,
            message: params.message,
            type: params.type || 'info',
            link: '/warehousing',
            role: ['Admin', 'Superadmin', 'Warehouse Manager', 'Store Supervisor'],
            is_read: false,
        });
    } catch (notifErr) {
        console.warn('Fleet notification insert failed:', notifErr);
    }

    if (params.userId && UUID_REGEX.test(params.userId)) {
        try {
            await fleetDb.from('user_activity').insert({
                user_id: params.userId,
                action: params.action,
                module: 'Warehousing',
                description: params.description,
                ip_address: params.ipAddress || null,
                created_at: new Date().toISOString(),
            });
        } catch (auditErr) {
            console.warn('Fleet user_activity insert failed:', auditErr);
        }
    }
}
