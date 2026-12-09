// cached supabase storage urls and image loading states for documents gallery
import { supabase } from '../../../lib/services/client/supabase';

export interface ImageCacheEntry {
    url: string;
    loading: boolean;
    loaded: boolean;
    timestamp: number;
    retries: number;
}

class LRUImageCache {
    private cache = new Map<string, ImageCacheEntry>();
    private readonly maxSize: number = 500;
    private readonly cacheDuration: number = 60 * 60 * 1000;
    private readonly maxRetries: number = 3;

    get(id: string): ImageCacheEntry | null {
        const entry = this.cache.get(id);
        if (!entry) return null;
        if (Date.now() - entry.timestamp > this.cacheDuration) {
            this.cache.delete(id);
            return null;
        }
        this.cache.delete(id);
        this.cache.set(id, entry);
        return entry;
    }

    set(id: string, url: string): void {
        if (this.cache.size >= this.maxSize) {
            const firstKey = this.cache.keys().next().value;
            if (firstKey) this.cache.delete(firstKey);
        }
        this.cache.set(id, {
            url,
            loading: false,
            loaded: false,
            timestamp: Date.now(),
            retries: 0,
        });
    }

    markLoading(id: string): void {
        const entry = this.cache.get(id);
        if (entry) {
            entry.loading = true;
            this.cache.set(id, entry);
        }
    }

    markLoaded(id: string): void {
        const entry = this.cache.get(id);
        if (entry) {
            entry.loading = false;
            entry.loaded = true;
            entry.timestamp = Date.now();
            this.cache.set(id, entry);
        }
    }

    markError(id: string): void {
        const entry = this.cache.get(id);
        if (entry) {
            entry.loading = false;
            entry.loaded = false;
            entry.retries += 1;
            this.cache.set(id, entry);
        }
    }

    canRetry(id: string): boolean {
        const entry = this.cache.get(id);
        if (!entry) return true;
        return entry.retries < this.maxRetries;
    }

    clear(): void {
        this.cache.clear();
    }
}

export const imageCache = new LRUImageCache();

const storageUrlCache = new Map<string, string>();

const isValidHttpOrBlobUrl = (url?: string | null): url is string => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    return /^(https?:\/\/|data:|blob:)/i.test(trimmed);
};

export const isPendingStoragePath = (path?: string | null): boolean => {
    if (!path || typeof path !== 'string') return true;
    const trimmed = path.trim().toLowerCase();
    return !trimmed || trimmed === 'pending' || trimmed.startsWith('pending/') || trimmed.startsWith('pending_');
};

export const getPreferredStorageBucket = (doc?: {
    storage_path?: string | null;
    supplier_id?: any;
    supplier?: any;
}): 'supplier_documents' | 'documents' => {
    const path = (doc?.storage_path || '').trim();
    if (path.startsWith('suppliers/') || Boolean(doc?.supplier_id) || Boolean(doc?.supplier)) {
        return 'supplier_documents';
    }
    return 'documents';
};

export const getCandidateDocumentUrls = (doc: {
    storage_path?: string | null;
    file_url?: string | null;
    supplier_id?: any;
    supplier?: any;
}): string[] => {
    const candidates: string[] = [];
    const seen = new Set<string>();

    const pushUrl = (u?: string | null) => {
        if (!u || typeof u !== 'string') return;
        const trimmed = u.trim();
        if (!trimmed || seen.has(trimmed)) return;
        seen.add(trimmed);
        candidates.push(trimmed);
    };

    if (isValidHttpOrBlobUrl(doc.file_url)) {
        pushUrl(doc.file_url);
    }

    const storagePath = (doc.storage_path || '').trim();
    if (!isPendingStoragePath(storagePath)) {
        const preferred = getPreferredStorageBucket(doc);
        const alternate: 'supplier_documents' | 'documents' =
            preferred === 'supplier_documents' ? 'documents' : 'supplier_documents';

        for (const bucket of [preferred, alternate]) {
            const cacheKey = `${bucket}::${storagePath}`;
            let pub = storageUrlCache.get(cacheKey);
            if (!pub) {
                const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
                pub = data?.publicUrl || '';
                if (pub) storageUrlCache.set(cacheKey, pub);
            }
            pushUrl(pub);
        }
    }

    return candidates;
};

export const resolveSignedFallbackUrl = async (
    storagePath?: string | null,
    preferredBucket: 'supplier_documents' | 'documents' = 'documents'
): Promise<string | null> => {
    const cleanPath = (storagePath || '').trim();
    if (isPendingStoragePath(cleanPath)) return null;

    const alternate: 'supplier_documents' | 'documents' =
        preferredBucket === 'supplier_documents' ? 'documents' : 'supplier_documents';

    for (const bucket of [preferredBucket, alternate]) {
        try {
            const { data, error } = await supabase.storage
                .from(bucket)
                .createSignedUrl(cleanPath, 3600);
            if (!error && data?.signedUrl) {
                return data.signedUrl;
            }
        } catch {
            // Try next bucket
        }
    }
    return null;
};

export const getCachedPublicUrl = (
    path?: string | null,
    fallbackUrl?: string | null,
    opts?: { supplier_id?: any; supplier?: any }
): string => {
    const candidates = getCandidateDocumentUrls({
        storage_path: path,
        file_url: fallbackUrl,
        supplier_id: opts?.supplier_id,
        supplier: opts?.supplier,
    });
    return candidates[0] || '';
};
