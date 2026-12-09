// app/(supplyChain)/lib/utils/clientIp.ts

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_REGEX = /^[0-9a-fA-F:]+$/;

/**
 * Validates that a string is a valid IPv4 or IPv6 address safe for PostgreSQL `inet`.
 */
export function isValidInetIp(value?: string | null): boolean {
    if (!value || typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed || trimmed.toLowerCase() === 'unknown') return false;

    const ipv4Match = trimmed.match(IPV4_REGEX);
    if (ipv4Match) {
        return ipv4Match.slice(1).every((octet) => {
            const num = Number(octet);
            return num >= 0 && num <= 255;
        });
    }

    if (trimmed.includes(':') && IPV6_REGEX.test(trimmed)) {
        return trimmed.length >= 2 && trimmed.length <= 45;
    }

    return false;
}

/**
 * Normalizes a raw IP header/string (handles comma-separated lists, `::ffff:` prefix, and IPv4 ports).
 * Returns null if not a valid `inet` IP address.
 */
export function normalizeIp(raw?: string | null): string | null {
    if (!raw || typeof raw !== 'string') return null;

    let candidate = raw.split(',')[0].trim();
    if (!candidate) return null;

    // Strip IPv4-mapped IPv6 prefix
    if (candidate.toLowerCase().startsWith('::ffff:')) {
        candidate = candidate.slice(7);
    }

    // Strip port from IPv4:port (e.g. 127.0.0.1:54321)
    if (candidate.includes('.') && candidate.includes(':')) {
        const lastColon = candidate.lastIndexOf(':');
        const hostPart = candidate.slice(0, lastColon);
        const portPart = candidate.slice(lastColon + 1);
        if (/^\d+$/.test(portPart)) {
            candidate = hostPart;
        }
    }

    // Strip brackets around IPv6 (e.g. [::1])
    if (candidate.startsWith('[') && candidate.includes(']')) {
        candidate = candidate.slice(1, candidate.indexOf(']'));
    }

    return isValidInetIp(candidate) ? candidate : null;
}

/**
 * Extracts a PostgreSQL `inet`-safe client IP from a Next/Fetch Request.
 * Falls back to `fallbackIp` and localhost `127.0.0.1` in local dev, or null.
 */
export function extractClientIp(req: Request, fallbackIp?: string | null): string | null {
    const headerCandidates = [
        req.headers.get('x-forwarded-for'),
        req.headers.get('cf-connecting-ip'),
        req.headers.get('x-real-ip'),
        req.headers.get('x-client-ip'),
        req.headers.get('true-client-ip'),
    ];

    for (const rawHeader of headerCandidates) {
        const normalized = normalizeIp(rawHeader);
        if (normalized) return normalized;
    }

    const fallback = normalizeIp(fallbackIp);
    if (fallback) return fallback;

    const host = (req.headers.get('host') || '').toLowerCase();
    if (
        host.startsWith('localhost') ||
        host.startsWith('127.0.0.1') ||
        host.startsWith('[::1]')
    ) {
        return '127.0.0.1';
    }

    return null;
}
