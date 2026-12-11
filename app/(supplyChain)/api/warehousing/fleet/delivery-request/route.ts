import { NextRequest } from 'next/server';
import {
    checkFleetRateLimit,
    fleetDb,
    fleetError,
    fleetJson,
    getRequestClientIp,
    handleFleetOptions,
    logFleetNotificationAndAudit,
    parseRequestItems,
    UUID_REGEX,
    verifyFleetApiAuth,
} from '../../../../lib/services/fleetAuth';
import {
    computePurchaseRequestStatus,
    getItemAvailableStock,
    getItemFleetStage,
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

export async function POST(req: NextRequest) {
    if (checkFleetRateLimit(req, 'fleet-delivery-request', 60, 60_000)) {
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

    let body: any;
    try {
        body = await req.json();
    } catch {
        return fleetError('Invalid JSON request body.', 'INVALID_JSON', 400, req);
    }

    const requestId =
        typeof body?.request_id === 'string' ? body.request_id.trim() : '';
    const requestNumber =
        typeof body?.request_number === 'string' ? body.request_number.trim() : '';
    const fleetDeliveryId =
        typeof body?.fleet_delivery_id === 'string'
            ? body.fleet_delivery_id.trim()
            : body?.fleet_delivery_id !== undefined && body?.fleet_delivery_id !== null
              ? String(body.fleet_delivery_id).trim()
              : '';
    const performedBy =
        typeof body?.performed_by === 'string' && body.performed_by.trim()
            ? body.performed_by.trim()
            : auth.actor || 'Fleet System';

    if (!requestId && !requestNumber) {
        return fleetError(
            'Either request_id or request_number is required.',
            'MISSING_IDENTIFIER',
            422,
            req
        );
    }

    if (requestId && !UUID_REGEX.test(requestId)) {
        return fleetError('request_id must be a valid UUID.', 'INVALID_UUID', 422, req);
    }

    if (!fleetDeliveryId) {
        return fleetError(
            'fleet_delivery_id is required.',
            'MISSING_FLEET_DELIVERY_ID',
            422,
            req
        );
    }

    try {
        let prQuery = fleetDb.from('purchase_requests').select('*');
        prQuery = requestId
            ? prQuery.eq('id', requestId)
            : prQuery.eq('request_number', requestNumber);

        const { data: pr, error: fetchErr } = await prQuery.maybeSingle();

        if (fetchErr) {
            return fleetError(
                fetchErr.message || 'Failed to look up purchase request.',
                'DB_ERROR',
                500,
                req
            );
        }

        if (!pr) {
            return fleetError('Purchase request not found.', 'REQUEST_NOT_FOUND', 404, req);
        }

        if (!Object.prototype.hasOwnProperty.call(pr, 'stock_deducted')) {
            return fleetError(
                'Database schema is missing Fleet delivery columns on purchase_requests.',
                'SCHEMA_NOT_MIGRATED',
                500,
                req
            );
        }

        const currentStatusLower = String(pr.status || '').trim().toLowerCase();
        const existingItems = parseRequestItems(pr.items);

        // Idempotent retry if the exact same fleet_delivery_id already requested items on this PR
        const hasSameDeliveryRequested =
            existingItems.some(
                (it: any) =>
                    getItemFleetStage(it) === 'delivery_requested' &&
                    String(it.fleet_delivery_id || pr.fleet_delivery_id || '') ===
                        fleetDeliveryId
            ) ||
            (currentStatusLower === 'delivery requested' &&
                String(pr.fleet_delivery_id || '') === fleetDeliveryId);

        if (hasSameDeliveryRequested) {
            return fleetJson(
                {
                    success: true,
                    already_requested: true,
                    data: {
                        request_id: pr.id,
                        request_number: pr.request_number,
                        status: computePurchaseRequestStatus(existingItems, pr.status),
                        delivery_status: 'Delivery Requested',
                        fulfillment_mode: pr.fulfillment_mode || 'fleet',
                        fleet_delivery_id: pr.fleet_delivery_id,
                        delivery_requested_at: pr.delivery_requested_at,
                        stock_deducted: Boolean(pr.stock_deducted),
                        requested_items: existingItems
                            .filter((it: any) => Number(it.fleet_qty) > 0)
                            .map((it: any) => ({
                                catalog_item_id: it.catalog_item_id ?? null,
                                item_code: it.item_code ?? null,
                                item_name: it.item_name ?? it.name ?? '',
                                fleet_qty: Number(it.fleet_qty),
                                status: it.status || 'Delivery Requested',
                            })),
                    },
                },
                200,
                req
            );
        }

        if (
            (currentStatusLower !== 'approved' &&
                currentStatusLower !== 'partially released') ||
            pr.stock_deducted === true
        ) {
            return fleetError(
                `Cannot request delivery while request status is "${pr.status}"${pr.stock_deducted ? ' (stock already deducted)' : ''}.`,
                'INVALID_STATUS_TRANSITION',
                409,
                req
            );
        }

        const { data: invCatalog, error: invErr } = await fleetDb
            .from('inventory_items')
            .select('*');

        if (invErr) {
            return fleetError(
                invErr.message || 'Failed to load inventory catalog.',
                'DB_ERROR',
                500,
                req
            );
        }

        const catalog = Array.isArray(invCatalog) ? invCatalog : [];
        const rawItems = parseRequestItems(pr.items);
        const requestedOverrides: any[] | null =
            Array.isArray(body?.items) && body.items.length > 0 ? body.items : null;

        // Precompute stock availability for every item in the PR
        const enriched = rawItems.map((it: any) => {
            const approved = isApprovedItem(pr.status, it);
            const stockInfo = approved
                ? getItemAvailableStock(it, catalog)
                : { matchedItem: null, inStock: 0, availableToIssue: 0, remainingDeficit: 0 };
            return {
                item: it,
                approved,
                stockInfo,
                fleetQty: 0,
            };
        });

        if (requestedOverrides) {
            const matchedIndices = new Set<number>();

            for (const reqLine of requestedOverrides) {
                const qty = Number(reqLine?.quantity);
                if (!Number.isInteger(qty) || qty <= 0) {
                    return fleetError(
                        'Each item quantity must be a positive integer.',
                        'INVALID_ITEM_QUANTITY',
                        422,
                        req
                    );
                }

                const reqCatalogId =
                    reqLine?.catalog_item_id !== undefined && reqLine?.catalog_item_id !== null
                        ? String(reqLine.catalog_item_id).trim()
                        : '';
                const reqItemId =
                    reqLine?.item_id !== undefined && reqLine?.item_id !== null
                        ? String(reqLine.item_id).trim()
                        : '';
                const reqItemCode =
                    typeof reqLine?.item_code === 'string'
                        ? reqLine.item_code.trim().toLowerCase()
                        : '';

                if (!reqCatalogId && !reqItemId && !reqItemCode) {
                    return fleetError(
                        'Each item override must specify catalog_item_id, item_id, or item_code.',
                        'INVALID_ITEM_IDENTIFIER',
                        422,
                        req
                    );
                }

                const targetIdx = enriched.findIndex((entry, idx) => {
                    if (matchedIndices.has(idx) || !entry.approved) return false;
                    const it = entry.item;
                    const matched = entry.stockInfo.matchedItem;
                    if (
                        reqCatalogId &&
                        (String(matched?.id ?? '') === reqCatalogId ||
                            String(it.catalog_item_id ?? '') === reqCatalogId)
                    ) {
                        return true;
                    }
                    if (
                        reqItemId &&
                        (String(it.id ?? '') === reqItemId ||
                            String(it.item_id ?? '') === reqItemId)
                    ) {
                        return true;
                    }
                    if (
                        reqItemCode &&
                        ((matched?.item_code &&
                            String(matched.item_code).trim().toLowerCase() === reqItemCode) ||
                            (it.item_code &&
                                String(it.item_code).trim().toLowerCase() === reqItemCode))
                    ) {
                        return true;
                    }
                    return false;
                });

                if (targetIdx === -1) {
                    return fleetError(
                        `Requested item (${reqCatalogId || reqItemId || reqItemCode}) was not found among approved items in this request.`,
                        'ITEM_NOT_IN_REQUEST',
                        422,
                        req
                    );
                }

                const targetEntry = enriched[targetIdx];
                if (qty > targetEntry.stockInfo.availableToIssue) {
                    const label =
                        targetEntry.stockInfo.matchedItem?.item_name ||
                        targetEntry.item.item_name ||
                        targetEntry.item.name ||
                        'Item';
                    return fleetError(
                        `Insufficient available stock for "${label}": requested ${qty}, available to issue ${targetEntry.stockInfo.availableToIssue}.`,
                        'INSUFFICIENT_STOCK',
                        422,
                        req
                    );
                }

                matchedIndices.add(targetIdx);
                targetEntry.fleetQty = qty;
            }
        } else {
            for (const entry of enriched) {
                if (entry.approved && entry.stockInfo.availableToIssue > 0) {
                    entry.fleetQty = entry.stockInfo.availableToIssue;
                }
            }
        }

        const totalRequestedUnits = enriched.reduce((sum, e) => sum + e.fleetQty, 0);
        if (totalRequestedUnits <= 0) {
            if (rawItems.some((it: any) => isItemInFleetDelivery(it))) {
                return fleetError(
                    'Fleet delivery is already active for the approved items in this request.',
                    'INVALID_STATUS_TRANSITION',
                    409,
                    req
                );
            }
            return fleetError(
                'No approved items in this request have available stock to dispatch.',
                'INSUFFICIENT_STOCK',
                422,
                req
            );
        }

        const now = new Date().toISOString();
        const updatedItems = enriched.map((entry) => {
            if (entry.fleetQty > 0) {
                return {
                    ...entry.item,
                    status: 'Delivery Requested',
                    catalog_item_id:
                        entry.stockInfo.matchedItem?.id ?? entry.item.catalog_item_id ?? null,
                    fleet_qty: entry.fleetQty,
                    fleet_delivery_id: fleetDeliveryId,
                    delivery_requested_at: now,
                    fleet_stock_deducted: false,
                };
            }
            return { ...entry.item };
        });

        const nextRequestStatus = computePurchaseRequestStatus(updatedItems, pr.status);

        const detailsText =
            body?.delivery_details && typeof body.delivery_details === 'object'
                ? ` | Details: ${JSON.stringify(body.delivery_details).slice(0, 500)}`
                : typeof body?.delivery_details === 'string' && body.delivery_details.trim()
                  ? ` | Details: ${body.delivery_details.trim().slice(0, 500)}`
                  : '';

        const noteLine = `[Fleet Delivery Requested | Ref: ${fleetDeliveryId} | By: ${performedBy}${detailsText}]`;
        const combinedNotes = pr.admin_notes ? `${pr.admin_notes}\n${noteLine}` : noteLine;

        const { error: updateErr } = await fleetDb
            .from('purchase_requests')
            .update({
                status: nextRequestStatus,
                fulfillment_mode: 'fleet',
                fleet_delivery_id: fleetDeliveryId,
                delivery_requested_at: now,
                items: updatedItems,
                admin_notes: combinedNotes,
                updated_at: now,
            })
            .eq('id', pr.id);

        if (updateErr) {
            return fleetError(
                updateErr.message || 'Failed to update purchase request.',
                'DB_ERROR',
                500,
                req
            );
        }

        const summaryItems = enriched
            .filter((e) => e.fleetQty > 0)
            .map((e) => ({
                item_id: e.item.id || e.item.item_id || null,
                catalog_item_id:
                    e.stockInfo.matchedItem?.id ?? e.item.catalog_item_id ?? null,
                item_code:
                    e.stockInfo.matchedItem?.item_code ?? e.item.item_code ?? null,
                item_name:
                    e.stockInfo.matchedItem?.item_name ??
                    e.item.item_name ??
                    e.item.name ??
                    '',
                unit: e.stockInfo.matchedItem?.unit ?? e.item.unit ?? 'pcs',
                fleet_qty: e.fleetQty,
                status: 'Delivery Requested',
            }));

        await logFleetNotificationAndAudit({
            actor: performedBy,
            userId: auth.userId,
            title: `Fleet Delivery Requested: ${pr.request_number}`,
            message: `${performedBy} requested Fleet delivery (${fleetDeliveryId}) for ${pr.request_number} (${summaryItems.length} line item(s), ${totalRequestedUnits} unit(s)). Stock will be deducted once Fleet marks On the Way / Picked Up.`,
            type: 'info',
            action: 'FLEET_DELIVERY_REQUESTED',
            description: `Requested Fleet delivery ${fleetDeliveryId} for ${pr.request_number}`,
            ipAddress: getRequestClientIp(req),
        });

        return fleetJson(
            {
                success: true,
                data: {
                    request_id: pr.id,
                    request_number: pr.request_number,
                    status: nextRequestStatus,
                    delivery_status: 'Delivery Requested',
                    fulfillment_mode: 'fleet',
                    fleet_delivery_id: fleetDeliveryId,
                    delivery_requested_at: now,
                    stock_deducted: false,
                    requested_items: summaryItems,
                },
            },
            200,
            req
        );
    } catch (err: any) {
        return fleetError(
            err?.message || 'Internal server error',
            'INTERNAL_ERROR',
            500,
            req
        );
    }
}
