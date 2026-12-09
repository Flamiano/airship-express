const rateLimiter = new Map<string, { count: number; resetTime: number }>();

export function isRateLimited(key: string): boolean {
    const now = Date.now();
    const record = rateLimiter.get(key);

    if (!record || now > record.resetTime) {
        rateLimiter.set(key, { count: 1, resetTime: now + 60000 });
        return false;
    }

    if (record.count >= 20) {
        return true;
    }

    record.count++;
    rateLimiter.set(key, record);
    return false;
}

export const sanitizeSearch = (value: string): string => {
    return value
        .replace(/<[^>]*>/g, '')
        .replace(/[<>]/g, '')
        .trim();
};

export const sanitizeText = (value: string): string => {
    return value
        .replace(/<[^>]*>/g, '')
        .replace(/[<>]/g, '')
        .trim()
        .slice(0, 200);
};

export const formatDate = (date: string | null | undefined): string => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

export const formatDetailedDate = (date: string | null | undefined): string => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
};

const LOGIN_SUCCESS_ACTIONS = new Set([
    'LOGIN_SUCCESS',
    'MFA_LOGIN_SUCCESS',
    'CONCURRENT_LOGIN_APPROVED',
    'SESSION_ACTIVATED',
]);

export function isLoginSuccessAction(action?: string | null): boolean {
    if (!action) return false;
    return LOGIN_SUCCESS_ACTIONS.has(action.trim().toUpperCase());
}

const ROUTE_FRIENDLY_NAMES: Record<string, string> = {
    '/executive': 'Executive Dashboard',
    '/inventory': 'Inventory',
    '/purchase-orders': 'Purchase Orders',
    '/purchase-requests': 'Purchase Requests',
    '/warehousing': 'Warehousing',
    '/suppliers': 'Suppliers',
    '/documents': 'Documents',
    '/user-activity': 'User Activity',
    '/settings': 'Settings',
    '/forecast': 'Forecast',
    '/suppliers_page/purchase-orders': 'Supplier Portal',
    '/supplier-portal': 'Supplier Portal',
};

const ROLE_DEFAULT_ROUTES: Record<string, string> = {
    superadmin: '/executive',
    super_admin: '/executive',
    executive: '/executive',
    admin: '/inventory',
    'purchase officer': '/purchase-orders',
    purchase_officer: '/purchase-orders',
    operator: '/warehousing',
    supplier: '/suppliers_page/purchase-orders',
};

export function getFriendlyPageName(path: string): string {
    const cleanPath = path.split('?')[0].replace(/\/$/, '') || '/';
    if (ROUTE_FRIENDLY_NAMES[cleanPath]) {
        return ROUTE_FRIENDLY_NAMES[cleanPath];
    }
    const lastSegment = cleanPath.split('/').filter(Boolean).pop();
    if (!lastSegment) return 'Home';
    return lastSegment
        .split(/[-_]/g)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

export interface InitialPageInfo {
    path: string;
    label: string;
    inferred: boolean;
}

export function extractInitialPage(activity: {
    action?: string;
    description?: string;
    users?: { role?: string };
}): InitialPageInfo | null {
    const desc = activity.description || '';
    const match = desc.match(/Initial page:\s*(\/[^\s•,)]*)/i);
    if (match && match[1]) {
        const path = match[1].trim();
        return {
            path,
            label: getFriendlyPageName(path),
            inferred: false,
        };
    }

    if (!isLoginSuccessAction(activity.action)) {
        return null;
    }

    let rawRole = activity.users?.role || '';
    if (!rawRole) {
        const roleMatch = desc.match(/\brole\s+([A-Za-z_ ]+?)(?=\s*\(|$|\s*•)/i);
        if (roleMatch && roleMatch[1]) {
            rawRole = roleMatch[1].trim();
        } else {
            const prefixMatch = desc.match(/^(Superadmin|Executive|Admin|Purchase Officer|Operator|Supplier)\b/i);
            if (prefixMatch && prefixMatch[1]) {
                rawRole = prefixMatch[1].trim();
            }
        }
    }

    const normRole = rawRole.toLowerCase().trim();
    const fallbackPath =
        ROLE_DEFAULT_ROUTES[normRole] ||
        (normRole.includes('purchase')
            ? '/purchase-orders'
            : normRole.includes('supplier')
                ? '/suppliers_page/purchase-orders'
                : normRole.includes('exec') || normRole.includes('super')
                    ? '/executive'
                    : normRole.includes('oper')
                        ? '/warehousing'
                        : '/inventory');

    return {
        path: fallbackPath,
        label: getFriendlyPageName(fallbackPath),
        inferred: true,
    };
}

export function parseUserAgentSummary(ua?: string | null): string {
    if (!ua || !ua.trim()) return 'Unknown device';
    const value = ua.trim();

    let browser = 'Browser';
    if (value.includes('Edg/')) browser = 'Edge';
    else if (value.includes('OPR/') || value.includes('Opera')) browser = 'Opera';
    else if (value.includes('Chrome/') && !value.includes('Edg/')) browser = 'Chrome';
    else if (value.includes('Firefox/')) browser = 'Firefox';
    else if (value.includes('Safari/') && !value.includes('Chrome/')) browser = 'Safari';
    else if (value.toLowerCase().includes('node') || value.toLowerCase().includes('fetch')) return 'Server / Script';

    let os = 'Unknown OS';
    if (value.includes('Windows')) os = 'Windows';
    else if (value.includes('iPhone') || value.includes('iPad')) os = 'iOS';
    else if (value.includes('Android')) os = 'Android';
    else if (value.includes('Mac OS X') || value.includes('Macintosh')) os = 'macOS';
    else if (value.includes('Linux')) os = 'Linux';

    return `${browser} on ${os}`;
}
