import { NextRequest } from 'next/server';
import {
    checkFleetRateLimit,
    fleetDb,
    fleetError,
    fleetJson,
    handleFleetOptions,
    parseRequestItems,
    verifyFleetApiAuth,
} from '../../../../lib/services/fleetAuth';
import {
    getItemAvailableStock,
    isItemInFleetDelivery,
} from '../../../../(pages)/warehousing/server/warehouse-stock-utils';

export async function OPTIONS(req: NextRequest) {
    return handleFleetOptions(req);
}

function isApprovedItem(reqStatus: string, item: any): boolean {
    const itemStatus = String(item?.status || '').trim().toLowerCase();
    if (itemStatus === 'rejected' || item?.is_rejected === true) return false;
    if (itemStatus === 'pending') return false;
    if (isItemInFleetDelivery(item)) return false;
    if (itemStatus === 'released' || itemStatus === 'delivered') return false;
    const reqStatusLower = String(reqStatus || '').trim().toLowerCase();

    return (
        item?.is_approved === true ||
        item?.is_approve === true ||
        itemStatus === 'approved' ||
        itemStatus === 'partially released' ||
        Number(item?.approved_quantity) > 0 ||
        ((reqStatusLower === 'approved' || reqStatusLower === 'partially released') &&
            itemStatus !== 'pending')
    );
}

export async function GET(req: NextRequest) {
    if (checkFleetRateLimit(req, 'fleet-approved-requests', 120, 60_000)) {
        return fleetError('Too many requests. Please slow down.', 'RATE_LIMITED', 429, req);
    }

    const auth = await verifyFleetApiAuth(req);
    if (!auth.authorized) {
        return fleetError(
            'Unauthorized: valid x-api-key or active Supply Chain session required.',
            'UNAUTHORIZED',
            401,
            req
        );
    }

    try {
        const searchParams = req.nextUrl.searchParams;
        const idFilter = searchParams.get('id')?.trim() || '';
        const qFilter = searchParams.get('q')?.trim().toLowerCase() || '';

        const [{ data: prs, error: prErr }, { data: invCatalog, error: invErr }] =
            await Promise.all([
                fleetDb
                    .from('purchase_requests')
                    .select('*')
                    .in('status', ['Approved', 'Partially Released'])
                    .order('created_at', { ascending: false }),
                fleetDb.from('inventory_items').select('*'),
            ]);

        if (prErr) {
            return fleetError(
                prErr.message || 'Failed to query purchase_requests',
                'DB_ERROR',
                500,
                req
            );
        }

        if (invErr) {
            return fleetError(
                invErr.message || 'Failed to query inventory_items',
                'DB_ERROR',
                500,
                req
            );
        }

        const catalog = Array.isArray(invCatalog) ? invCatalog : [];
        const rows = Array.isArray(prs) ? prs : [];

        const data: any[] = [];

        for (const row of rows) {
            const st = String(row.status || '').trim().toLowerCase();
            if (
                row.stock_deducted === true ||
                st === 'delivery requested' ||
                st === 'on the way' ||
                st === 'picked up'
            ) {
                continue;
            }

            if (idFilter) {
                const matchesId =
                    String(row.id) === idFilter ||
                    String(row.request_number || '').toLowerCase() === idFilter.toLowerCase();
                if (!matchesId) continue;
            }

            const rawItems = parseRequestItems(row.items);
            const issuableItems: any[] = [];

            for (const item of rawItems) {
                if (!isApprovedItem(row.status, item)) continue;

                const stockInfo = getItemAvailableStock(item, catalog);
                if (stockInfo.availableToIssue <= 0) continue;

                issuableItems.push({
                    item_id: item.id || item.item_id || null,
                    catalog_item_id:
                        stockInfo.matchedItem?.id ?? item.catalog_item_id ?? null,
                    item_code:
                        stockInfo.matchedItem?.item_code ?? item.item_code ?? null,
                    item_name:
                        stockInfo.matchedItem?.item_name ??
                        item.item_name ??
                        item.name ??
                        '',
                    unit: stockInfo.matchedItem?.unit ?? item.unit ?? 'pcs',
                    category:
                        stockInfo.matchedItem?.category ?? item.category ?? null,
                    requested_qty: Number(item.quantity || item.quantity_requested || 0),
                    issued_qty: Number(item.issued_quantity || 0),
                    remaining_qty: stockInfo.remainingDeficit,
                    in_stock: stockInfo.inStock,
                    available_to_issue: stockInfo.availableToIssue,
                });
            }

            if (issuableItems.length === 0) continue;

            if (qFilter) {
                const matchesQuery =
                    String(row.request_number || '').toLowerCase().includes(qFilter) ||
                    String(row.department || '').toLowerCase().includes(qFilter) ||
                    String(row.requested_by || '').toLowerCase().includes(qFilter) ||
                    String(row.requested_for || '').toLowerCase().includes(qFilter) ||
                    String(row.purpose || '').toLowerCase().includes(qFilter) ||
                    issuableItems.some(
                        (it) =>
                            String(it.item_name || '').toLowerCase().includes(qFilter) ||
                            String(it.item_code || '').toLowerCase().includes(qFilter)
                    );
                if (!matchesQuery) continue;
            }

            data.push({
                request_id: row.id,
                request_number: row.request_number,
                status: row.status,
                department: row.department,
                branch: row.branch || null,
                delivery_location: row.delivery_location || null,
                requested_by: row.requested_by,
                requester_contact: row.requester_contact || null,
                requested_for: row.requested_for || null,
                priority: row.priority,
                needed_by_date: row.needed_by_date || null,
                purpose: row.purpose,
                description: row.description,
                created_at: row.created_at,
                items: issuableItems,
            });
        }

        return fleetJson({ success: true, count: data.length, data }, 200, req);
    } catch (err: any) {
        return fleetError(
            err?.message || 'Internal server error',
            'INTERNAL_ERROR',
            500,
            req
        );
    }
}
