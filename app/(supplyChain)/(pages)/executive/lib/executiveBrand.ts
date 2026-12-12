export const EXECUTIVE_BRAND = {
    companyShortName: 'Airship Express',
    companyLegalName: 'Airship Express Logistics Corp.',
    division: 'Supply Chain & Procurement Logistics Hub',
    reportingCenter: 'Executive Reporting Center',
    address: '352 Escolta St., Binondo, Manila, 1006 Metro Manila',
    logoPath: '/images/logo-remove-bg.png',
    defaultLogoWidth: 651,
    defaultLogoHeight: 383,
} as const;

export interface BrandLogoAsset {
    dataUrl: string;
    width: number;
    height: number;
}

/**
 * Loads the Airship Express logo as a PNG base64 data URL on the client
 * so PDF, Word, and iframe print exports always render crisply even offline.
 */
export function loadBrandLogoDataUrl(): Promise<BrandLogoAsset | null> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        try {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                try {
                    const width = img.naturalWidth || EXECUTIVE_BRAND.defaultLogoWidth;
                    const height = img.naturalHeight || EXECUTIVE_BRAND.defaultLogoHeight;
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return resolve(null);
                    ctx.drawImage(img, 0, 0);
                    resolve({
                        dataUrl: canvas.toDataURL('image/png'),
                        width,
                        height,
                    });
                } catch {
                    resolve(null);
                }
            };
            img.onerror = () => resolve(null);
            img.src = EXECUTIVE_BRAND.logoPath;
        } catch {
            resolve(null);
        }
    });
}

/**
 * jsPDF built-in Helvetica cannot encode U+20B1 (₱); normalize to "PHP " for clean PDF rendering.
 */
export function sanitizePdfText(val: unknown): string {
    return String(val ?? '')
        .replace(/₱\s*/g, 'PHP ')
        .replace(/\u20B1\s*/g, 'PHP ');
}

export function escapeExportHtml(val: unknown): string {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
