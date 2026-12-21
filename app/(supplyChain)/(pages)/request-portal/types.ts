export const TOKEN_KEY = 'sc_request_portal_token';

export const NEU_CARD =
    'bg-[#ebf0f7] dark:bg-[#161826] rounded-3xl border border-white/80 dark:border-white/10 shadow-[-5px_-5px_12px_rgba(255,255,255,0.85),_5px_5px_12px_rgba(163,177,198,0.38)] dark:shadow-[-3px_-3px_8px_rgba(255,255,255,0.03),_5px_5px_14px_rgba(0,0,0,0.55)]';
export const NEU_INSET =
    'bg-[#e4eaf3] dark:bg-[#10121c] border border-slate-200/60 dark:border-white/5 shadow-[inset_2px_2px_5px_rgba(163,177,198,0.42),_inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.65),_inset_-1px_-1px_3px_rgba(255,255,255,0.04)]';
export const NEU_BTN =
    'bg-[#ebf0f7] dark:bg-[#1a1d2e] border border-white/80 dark:border-white/10 shadow-[-2px_-2px_5px_rgba(255,255,255,0.85),_2px_2px_6px_rgba(163,177,198,0.35)] dark:shadow-[-2px_-2px_5px_rgba(255,255,255,0.03),_2px_2px_6px_rgba(0,0,0,0.5)] active:scale-95 transition-all';

export const UNIT_OPTIONS = ['pcs', 'box', 'pack', 'set', 'ream', 'unit', 'roll', 'bottle', 'kg', 'liter'];

export interface RequesterProfile {
    id: string;
    email: string;
    display_name: string;
    role: string;
    department: string;
    position: string;
}

export interface InventoryItem {
    id: string;
    item_code: string;
    item_name: string;
    category: string;
    unit: string;
    current_stock: number;
    minimum_stock: number;
    status: string;
    description?: string;
}

export interface FtmBranchOption {
    id: string;
    branch_code: string;
    branch_name: string;
    branch_address: string;
    city_municipality?: string;
    barangay?: string;
    latitude?: number | null;
    longitude?: number | null;
    status?: string;
}

export interface RequestCartItem {
    key: string;
    inventory_item_id?: string;
    name: string;
    category: string;
    quantity: number;
    unit: string;
    specs: string;
    isCustom: boolean;
}

export function getAvailability(item: InventoryItem): 'in_stock' | 'low_stock' | 'out_of_stock' {
    const stock = Number(item.current_stock || 0);
    const min = Math.max(0, Number(item.minimum_stock || 0));
    if (stock <= 0) return 'out_of_stock';
    if (min > 0 && stock <= min) return 'low_stock';
    return 'in_stock';
}

export function getRequestStatusBucket(status?: string): 'pending' | 'po_created' | 'rejected' | 'completed' {
    const st = (status || 'Pending').toLowerCase();
    if (st.includes('reject') || st.includes('cancel') || st.includes('declin')) return 'rejected';
    if (st.includes('complet') || st.includes('issu') || st.includes('releas') || st.includes('fulfill') || st.includes('deliver')) return 'completed';
    if (st.includes('po') || st.includes('procure') || st.includes('order') || st.includes('approv')) return 'po_created';
    return 'pending';
}
