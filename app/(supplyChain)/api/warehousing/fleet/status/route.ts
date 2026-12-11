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
import { deductStockForRequest } from '../../../../lib/services/stockDeduction';
import {
    computePurchaseRequestStatus,
    getItemFleetStage,
    isItemInFleetDelivery,
    isItemInFleetTransit,
} from '../../../../(pages)/warehousing/server/warehouse-stock-utils';

export async function OPTIONS(req: NextRequest) {
    return handleFleetOptions(req);
}

type AllowedTargetStatus = 'On the Way' | 'Picked Up' | 'Completed' | 'Cancelled';

function normalizeTargetStatus(raw: unknown): AllowedTargetStatus | null {
    if (typeof raw !== 'string') return null;
    const low = raw.trim().toLowerCase().replace(/[_-]+/g, ' ');
    if (low === 'on the way') return 'On the Way';
    if (low === 'picked up') return 'Picked Up';
    if (low === 'completed') return 'Completed';
    if (low === 'cancelled' || low === 'canceled') return 'Cancelled';
    return null;
}

function isRejectedItem(it: any): boolean {
    return (
        String(it?.status || '').trim().toLowerCase() === 'rejected' ||
        it?.is_rejected === true
    );
}

function matchesBodyItemRef(it: any, ref: any): boolean {
    if (ref === null || ref === undefined) return false;
    if (typeof ref === 'string' || typeof ref === 'number') {
        const s = String(ref).trim().toLowerCase();
        if (!s) return false;
        return (
            String(it?.item_id ?? '').trim().toLowerCase() === s ||
            String(it?.id ?? '').trim().toLowerCase() === s ||
            String(it?.catalog_item_id ?? '').trim().toLowerCase() === s ||
            String(it?.item_code ?? '').trim().toLowerCase() === s
        );
    }
    const reqCatId =
        ref?.catalog_item_id !== undefined && ref?.catalog_item_id !== null
            ? String(ref.catalog_item_id).trim()
            : '';
    const reqItemId =
        ref?.item_id !== undefined && ref?.item_id !== null
            ? String(ref.item_id).trim()
            : ref?.id !== undefined && ref?.id !== null
              ? String(ref.id).trim()
              : '';
    const reqItemCode =
        typeof ref?.item_code === 'string' ? ref.item_code.trim().toLowerCase() : '';

    if (reqCatId && String(it?.catalog_item_id ?? '').trim() === reqCatId) return true;
    if (
        reqItemId &&
        (String(it?.id ?? '').trim() === reqItemId ||
            String(it?.item_id ?? '').trim() === reqItemId)
    ) {
        return true;
    }
    if (reqItemCode && String(it?.item_code ?? '').trim().toLowerCase() === reqItemCode) {
        return true;
    }
    return false;
}

function getMatchedItemIndices(
    items: any[],
    bodyItems: unknown,
    fleetDeliveryId: string,
    predicate: (it: any) => boolean
): number[] {
    const requestedRefs =
        Array.isArray(bodyItems) && bodyItems.length > 0 ? bodyItems : null;

    if (requestedRefs) {
        const matched: number[] = [];
        items.forEach((it, idx) => {
            if (isRejectedItem(it) || !predicate(it)) return;
            if (requestedRefs.some((ref) => matchesBodyItemRef(it, ref))) {
                matched.push(idx);
            }
        });
        return matched;
    }

    if (fleetDeliveryId) {
        const hasDeliveryScopedItems = items.some(
            (it) =>
                !isRejectedItem(it) &&
                String(it?.fleet_delivery_id || '').trim() === fleetDeliveryId
        );
        if (hasDeliveryScopedItems) {
            const matched: number[] = [];
            items.forEach((it, idx) => {
                if (
                    !isRejectedItem(it) &&
                    predicate(it) &&
                    String(it?.fleet_delivery_id || '').trim() === fleetDeliveryId
                ) {
                    matched.push(idx);
                }
            });
            return matched;
        }
    }

    const matched: number[] = [];
    items.forEach((it, idx) => {
        if (!isRejectedItem(it) && predicate(it)) {
            matched.push(idx);
        }
    });
    return matched;
}

export async function POST(req: NextRequest) {
    if (checkFleetRateLimit(req, 'fleet-status', 60, 60_000)) {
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
    const targetStatus = normalizeTargetStatus(body?.status);
    const performedBy =
        typeof body?.performed_by === 'string' && body.performed_by.trim()
            ? body.performed_by.trim()
            : auth.actor || 'Fleet System';
    const driverName =
        typeof body?.driver_name === 'string' ? body.driver_name.trim() : '';
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';

    if (!requestId && !requestNumber && !fleetDeliveryId) {
        return fleetError(
            'One of request_id, request_number, or fleet_delivery_id is required.',
            'MISSING_IDENTIFIER',
            422,
            req
        );
    }

    if (requestId && !UUID_REGEX.test(requestId)) {
        return fleetError('request_id must be a valid UUID.', 'INVALID_UUID', 422, req);
    }

    if (!targetStatus) {
        return fleetError(
            'Invalid status. Allowed values: "On the Way", "Picked Up", "Completed", "Cancelled".',
            'INVALID_STATUS',
            422,
            req
        );
    }

    try {
        let prQuery = fleetDb.from('purchase_requests').select('*');
        if (requestId) {
            prQuery = prQuery.eq('id', requestId);
        } else if (requestNumber) {
            prQuery = prQuery.eq('request_number', requestNumber);
        } else {
            prQuery = prQuery
                .eq('fleet_delivery_id', fleetDeliveryId)
                .order('updated_at', { ascending: false })
                .limit(1);
        }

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
        const now = new Date().toISOString();

        // 1. Dispatch transitions: On the Way / Picked Up (triggers stock deduction once per item)
        if (targetStatus === 'On the Way' || targetStatus === 'Picked Up') {
            const toDispatchIndices = getMatchedItemIndices(
                existingItems,
                body?.items,
                fleetDeliveryId,
                (it) =>
                    getItemFleetStage(it) === 'delivery_requested' &&
                    it?.fleet_stock_deducted !== true
            );

            const alreadyInTransitIndices = getMatchedItemIndices(
                existingItems,
                body?.items,
                fleetDeliveryId,
                (it) => isItemInFleetTransit(it) || it?.fleet_stock_deducted === true
            );

            const isLegacyInTransit =
                (currentStatusLower === 'on the way' || currentStatusLower === 'picked up') &&
                pr.stock_deducted === true;

            if (
                toDispatchIndices.length === 0 &&
                (alreadyInTransitIndices.length > 0 || isLegacyInTransit)
            ) {
                const targetSet = new Set(alreadyInTransitIndices);
                const updatedItems = existingItems.map((it: any, idx: number) => {
                    if (isRejectedItem(it)) return { ...it };
                    const shouldUpdate =
                        targetSet.size > 0
                            ? targetSet.has(idx)
                            : isLegacyInTransit &&
                              (isItemInFleetTransit(it) ||
                                  it?.is_released === true ||
                                  it?.is_issued === true);

                    if (!shouldUpdate) return { ...it };

                    return {
                        ...it,
                        status: targetStatus,
                        is_released: false,
                        is_issued: false,
                        fleet_stock_deducted: true,
                        driver_name: driverName || it.driver_name || null,
                        handover_notes: notes || it.handover_notes || null,
                    };
                });

                const nextRequestStatus = computePurchaseRequestStatus(
                    updatedItems,
                    pr.status
                );
                const noteLine = `[Fleet ${targetStatus} by ${performedBy}${driverName ? ` (Driver: ${driverName})` : ''}${notes ? `: ${notes}` : ''}]`;
                const combinedNotes = pr.admin_notes
                    ? `${pr.admin_notes}\n${noteLine}`
                    : noteLine;

                const { error: transitErr } = await fleetDb
                    .from('purchase_requests')
                    .update({
                        status: nextRequestStatus,
                        items: updatedItems,
                        admin_notes: combinedNotes,
                        updated_at: now,
                    })
                    .eq('id', pr.id);

                if (transitErr) {
                    return fleetError(
                        transitErr.message || 'Failed to update Fleet transit status.',
                        'DB_ERROR',
                        500,
                        req
                    );
                }

                return fleetJson(
                    {
                        success: true,
                        already_deducted: true,
                        data: {
                            request_id: pr.id,
                            request_number: pr.request_number,
                            status: nextRequestStatus,
                            delivery_status: targetStatus,
                            stock_deducted: Boolean(pr.stock_deducted),
                            stock_deducted_at: pr.stock_deducted_at,
                            dispatched_at: pr.dispatched_at,
                            items: updatedItems,
                        },
                    },
                    200,
                    req
                );
            }

            if (toDispatchIndices.length === 0 && currentStatusLower !== 'delivery requested') {
                return fleetError(
                    `Cannot transition to "${targetStatus}". No items are in "Delivery Requested" status.`,
                    'INVALID_STATUS_TRANSITION',
                    409,
                    req
                );
            }

            const deductRes = await deductStockForRequest({
                requestId: pr.id,
                mode: 'fleet',
                targetItemStatus: targetStatus,
                targetRequestStatus: targetStatus,
                targetItemIndices:
                    toDispatchIndices.length > 0 ? toDispatchIndices : undefined,
                performedBy,
                driverName: driverName || undefined,
                handoverNotes: notes || undefined,
                fleetDeliveryId: fleetDeliveryId || pr.fleet_delivery_id || null,
            });

            if (!deductRes.success) {
                return fleetError(
                    deductRes.error || 'Stock deduction failed.',
                    deductRes.code || 'DEDUCTION_FAILED',
                    deductRes.status || 500,
                    req
                );
            }

            await logFleetNotificationAndAudit({
                actor: performedBy,
                userId: auth.userId,
                title: `Fleet ${targetStatus}: ${pr.request_number}`,
                message: `${performedBy}${driverName ? ` (Driver: ${driverName})` : ''} marked ${pr.request_number} as ${targetStatus}. Warehouse stock deducted and Stock Out movement recorded.`,
                type: 'info',
                action: 'FLEET_DISPATCHED',
                description: `Fleet marked ${pr.request_number} as ${targetStatus}; stock deducted`,
                ipAddress: getRequestClientIp(req),
            });

            return fleetJson(
                {
                    success: true,
                    already_deducted: Boolean(deductRes.alreadyDeducted),
                    data: deductRes.data,
                },
                200,
                req
            );
        }

        // 2. Completion transition: Completed (status update only; zero stock change)
        if (targetStatus === 'Completed') {
            if (
                currentStatusLower === 'completed' &&
                !existingItems.some((it: any) => isItemInFleetDelivery(it))
            ) {
                return fleetJson(
                    {
                        success: true,
                        already_completed: true,
                        stock_changed: false,
                        data: {
                            request_id: pr.id,
                            request_number: pr.request_number,
                            status: pr.status,
                            delivery_status: 'Completed',
                            completed_at: pr.completed_at,
                        },
                    },
                    200,
                    req
                );
            }

            const inTransitIndices = getMatchedItemIndices(
                existingItems,
                body?.items,
                fleetDeliveryId,
                (it) => isItemInFleetTransit(it)
            );

            const isLegacyInTransit =
                currentStatusLower === 'on the way' || currentStatusLower === 'picked up';

            if (inTransitIndices.length === 0 && !isLegacyInTransit) {
                return fleetError(
                    'Cannot mark as "Completed". No items are currently "On the Way" or "Picked Up".',
                    'INVALID_STATUS_TRANSITION',
                    409,
                    req
                );
            }

            const transitSet = new Set(inTransitIndices);
            const updatedItems = existingItems.map((it: any, idx: number) => {
                if (isRejectedItem(it)) return { ...it };
                const shouldComplete =
                    transitSet.size > 0
                        ? transitSet.has(idx)
                        : isLegacyInTransit &&
                          (isItemInFleetTransit(it) ||
                              it?.is_released === true ||
                              it?.is_issued === true);

                if (!shouldComplete) return { ...it };

                const copy = { ...it };
                delete copy.fleet_dispatched_qty;
                delete copy.fleet_qty;

                const reqQty = Number(copy.quantity || copy.quantity_requested || 0);
                const issuedQty = Number(copy.issued_quantity) || 0;
                const deficitQty =
                    copy.deficit_quantity !== undefined
                        ? Number(copy.deficit_quantity)
                        : Math.max(0, reqQty - issuedQty);

                return {
                    ...copy,
                    status: deficitQty === 0 ? 'Released' : 'Partially Released',
                    is_released: true,
                    is_issued: true,
                    released_by: performedBy,
                    released_at: now,
                    delivered_at: now,
                    fleet_completed_at: now,
                    driver_name: driverName || copy.driver_name || null,
                    handover_notes: notes || copy.handover_notes || null,
                };
            });

            const activeItems = updatedItems.filter((it: any) => !isRejectedItem(it));
            const totalDeficitRemaining = activeItems.reduce((acc: number, it: any) => {
                const reqQ = Number(it.quantity || it.quantity_requested || 0);
                const isQ = Number(it.issued_quantity) || 0;
                const defQ =
                    it.deficit_quantity !== undefined
                        ? Number(it.deficit_quantity)
                        : Math.max(0, reqQ - isQ);
                return acc + defQ;
            }, 0);

            const finalStatus = computePurchaseRequestStatus(updatedItems, pr.status);
            const isFullyDelivered = finalStatus === 'Completed';
            const hasOtherFleetItems = updatedItems.some((it: any) =>
                isItemInFleetDelivery(it)
            );

            const noteLine = `[Fleet Delivery Completed by ${performedBy}${driverName ? ` (Driver: ${driverName})` : ''}${notes ? `: ${notes}` : ''}${!isFullyDelivered ? ` — ${totalDeficitRemaining} unit(s) deficit remaining` : ''}]`;
            const combinedNotes = pr.admin_notes ? `${pr.admin_notes}\n${noteLine}` : noteLine;

            const completionPayload: Record<string, any> = isFullyDelivered
                ? {
                      status: 'Completed',
                      completed_at: now,
                      items: updatedItems,
                      admin_notes: combinedNotes,
                      updated_at: now,
                  }
                : {
                      status: finalStatus,
                      completed_at: null,
                      items: updatedItems,
                      admin_notes: combinedNotes,
                      updated_at: now,
                      ...(!hasOtherFleetItems
                          ? {
                                stock_deducted: false,
                                stock_deducted_at: null,
                                fulfillment_mode: 'direct',
                                fleet_delivery_id: null,
                                delivery_requested_at: null,
                                dispatched_at: null,
                            }
                          : {}),
                  };

            const { error: compErr } = await fleetDb
                .from('purchase_requests')
                .update(completionPayload)
                .eq('id', pr.id);

            if (compErr) {
                return fleetError(
                    compErr.message || 'Failed to complete delivery.',
                    'DB_ERROR',
                    500,
                    req
                );
            }

            await logFleetNotificationAndAudit({
                actor: performedBy,
                userId: auth.userId,
                title: `Fleet Delivery ${finalStatus}: ${pr.request_number}`,
                message: isFullyDelivered
                    ? `Fleet delivery for ${pr.request_number} was marked Completed by ${performedBy}.`
                    : `Fleet delivery for ${pr.request_number} completed partially (${totalDeficitRemaining} unit(s) remaining in deficit).`,
                type: 'success',
                action: 'FLEET_DELIVERY_COMPLETED',
                description: `Fleet delivery for ${pr.request_number} ended as ${finalStatus}`,
                ipAddress: getRequestClientIp(req),
            });

            return fleetJson(
                {
                    success: true,
                    stock_changed: false,
                    data: {
                        request_id: pr.id,
                        request_number: pr.request_number,
                        status: finalStatus,
                        delivery_status: 'Completed',
                        total_deficit_remaining: totalDeficitRemaining,
                        completed_at: isFullyDelivered ? now : null,
                        items: updatedItems,
                    },
                },
                200,
                req
            );
        }

        // 3. Cancellation transition: allowed only before dispatch / deduction
        const matchedTransitOrDeducted = getMatchedItemIndices(
            existingItems,
            body?.items,
            fleetDeliveryId,
            (it) => isItemInFleetTransit(it) || it?.fleet_stock_deducted === true
        );

        if (
            matchedTransitOrDeducted.length > 0 ||
            ((currentStatusLower === 'on the way' || currentStatusLower === 'picked up') &&
                pr.stock_deducted === true)
        ) {
            return fleetError(
                'Cannot cancel delivery after stock has already been deducted/dispatched.',
                'CANNOT_CANCEL_AFTER_DISPATCH',
                409,
                req
            );
        }

        const cancellableIndices = getMatchedItemIndices(
            existingItems,
            body?.items,
            fleetDeliveryId,
            (it) => getItemFleetStage(it) === 'delivery_requested'
        );

        const isLegacyDeliveryRequested = currentStatusLower === 'delivery requested';

        if (cancellableIndices.length === 0 && !isLegacyDeliveryRequested) {
            return fleetError(
                'Cannot cancel Fleet delivery. No items are currently in "Delivery Requested" status.',
                'INVALID_STATUS_TRANSITION',
                409,
                req
            );
        }

        const cancelSet = new Set(cancellableIndices);
        const cleanedItems = existingItems.map((it: any, idx: number) => {
            if (isRejectedItem(it)) return { ...it };
            const shouldCancel =
                cancelSet.size > 0
                    ? cancelSet.has(idx)
                    : isLegacyDeliveryRequested;

            if (!shouldCancel) return { ...it };

            const copy = { ...it };
            delete copy.fleet_qty;
            delete copy.fleet_delivery_id;
            delete copy.delivery_requested_at;
            delete copy.fleet_stock_deducted;

            const prevIssued = Number(copy.issued_quantity) || 0;
            return {
                ...copy,
                status: prevIssued > 0 ? 'Partially Released' : 'Approved',
                is_released: prevIssued > 0,
                is_issued: prevIssued > 0,
            };
        });

        const revertedStatus = computePurchaseRequestStatus(cleanedItems, pr.status);
        const hasRemainingFleetItems = cleanedItems.some((it: any) =>
            isItemInFleetDelivery(it)
        );
        const noteLine = `[Fleet Delivery Cancelled by ${performedBy}${notes ? `: ${notes}` : ''}]`;
        const combinedNotes = pr.admin_notes ? `${pr.admin_notes}\n${noteLine}` : noteLine;

        const { error: cancelErr } = await fleetDb
            .from('purchase_requests')
            .update({
                status: revertedStatus,
                ...(!hasRemainingFleetItems
                    ? {
                          fulfillment_mode: 'direct',
                          fleet_delivery_id: null,
                          delivery_requested_at: null,
                      }
                    : {}),
                items: cleanedItems,
                admin_notes: combinedNotes,
                updated_at: now,
            })
            .eq('id', pr.id);

        if (cancelErr) {
            return fleetError(
                cancelErr.message || 'Failed to cancel Fleet delivery.',
                'DB_ERROR',
                500,
                req
            );
        }

        await logFleetNotificationAndAudit({
            actor: performedBy,
            userId: auth.userId,
            title: `Fleet Delivery Cancelled: ${pr.request_number}`,
            message: `Fleet delivery request for ${pr.request_number} was cancelled by ${performedBy}. Requisition reverted to ${revertedStatus} with no stock deducted.`,
            type: 'warning',
            action: 'FLEET_DELIVERY_CANCELLED',
            description: `Cancelled Fleet delivery for ${pr.request_number}; reverted to ${revertedStatus}`,
            ipAddress: getRequestClientIp(req),
        });

        return fleetJson(
            {
                success: true,
                stock_changed: false,
                data: {
                    request_id: pr.id,
                    request_number: pr.request_number,
                    status: revertedStatus,
                    fulfillment_mode: hasRemainingFleetItems ? 'fleet' : 'direct',
                    items: cleanedItems,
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
