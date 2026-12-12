import { fleetDb, parseRequestItems } from './fleetAuth';
import { logStockMovement } from '../../(pages)/inventory/server/stock-movements';
import {
    computePurchaseRequestStatus,
    getItemFleetStage,
    isItemInFleetDelivery,
    matchInventoryItem,
} from '../../(pages)/warehousing/server/warehouse-stock-utils';

export interface DeductStockParams {
    requestId: string;
    mode: 'direct' | 'fleet';
    targetRequestStatus?: 'On the Way' | 'Picked Up';
    targetItemStatus?: 'On the Way' | 'Picked Up';
    targetItemIndices?: number[];
    performedBy: string;
    recipientName?: string;
    recipientEmployeeId?: string;
    handoverLocation?: string;
    handoverNotes?: string;
    driverName?: string;
    fleetDeliveryId?: string | null;
    issuedItemsMap?: Record<string, number>;
    overrideItems?: any[];
}

export interface DeductStockResult {
    success: boolean;
    alreadyDeducted?: boolean;
    error?: string;
    code?: string;
    status?: number;
    message?: string;
    data?: {
        id: string;
        request_number?: string;
        status: string;
        delivery_status?: string | null;
        isFullyFulfilled: boolean;
        totalDeficitRemaining: number;
        completed_at: string | null;
        dispatched_at?: string | null;
        fulfilled_at: string;
        fulfilled_by: string;
        items: any[];
        movements: any[];
    };
}

function isRejectedItem(it: any): boolean {
    return (
        String(it?.status || '').trim().toLowerCase() === 'rejected' ||
        it?.is_rejected === true
    );
}

function isItemApprovedForIssue(reqStatus: string, reqItem: any): boolean {
    if (isRejectedItem(reqItem)) return false;
    const itemStatusLower = String(reqItem?.status || '').trim().toLowerCase();
    if (itemStatusLower === 'pending') return false;
    const reqStatusLower = String(reqStatus || '').trim().toLowerCase();

    return (
        reqItem?.is_approved === true ||
        reqItem?.is_approve === true ||
        itemStatusLower === 'approved' ||
        itemStatusLower === 'partially released' ||
        itemStatusLower === 'delivery requested' ||
        Number(reqItem?.approved_quantity) > 0 ||
        reqStatusLower.includes('approved') ||
        reqStatusLower === 'partially released' ||
        reqStatusLower === 'delivery requested'
    );
}

export async function deductStockForRequest(
    params: DeductStockParams
): Promise<DeductStockResult> {
    const client = fleetDb;

    // 1. Load purchase_requests row (with direct-mode legacy fallback to inventory_requests)
    let sourceTable: 'purchase_requests' | 'inventory_requests' = 'purchase_requests';
    let { data: pr, error: fetchErr } = await client
        .from('purchase_requests')
        .select('*')
        .eq('id', params.requestId)
        .maybeSingle();

    if (!fetchErr && !pr && params.mode === 'direct') {
        const legacyRes = await client
            .from('inventory_requests')
            .select('*')
            .eq('id', params.requestId)
            .maybeSingle();
        if (!legacyRes.error && legacyRes.data) {
            pr = legacyRes.data;
            sourceTable = 'inventory_requests';
        }
    }

    if (fetchErr) {
        return {
            success: false,
            error: fetchErr.message || 'Failed to load purchase request',
            code: 'DB_ERROR',
            status: 500,
        };
    }

    if (!pr) {
        return {
            success: false,
            error: 'Purchase request not found',
            code: 'REQUEST_NOT_FOUND',
            status: 404,
        };
    }

    // 2. Guard cross-flow conflict
    const currentStatusLower = String(pr.status || '').trim().toLowerCase();
    const existingParsedItems = parseRequestItems(pr.items);
    if (params.mode === 'direct') {
        const isLegacyFleetStatus =
            currentStatusLower === 'delivery requested' ||
            currentStatusLower === 'on the way' ||
            currentStatusLower === 'picked up';

        const activeUnfulfilledItems = existingParsedItems.filter((it: any) => {
            if (isRejectedItem(it)) return false;
            const reqQ = Number(it?.quantity || it?.quantity_requested || 0);
            const isQ = Number(it?.issued_quantity) || 0;
            const defQ =
                it?.deficit_quantity !== undefined
                    ? Number(it.deficit_quantity)
                    : Math.max(0, reqQ - isQ);
            const st = String(it?.status || '').trim().toLowerCase();
            const isDone =
                !isItemInFleetDelivery(it) &&
                defQ === 0 &&
                (it?.is_released === true || it?.is_issued === true || st === 'released' || st === 'delivered');
            return !isDone;
        });

        const allRemainingAreFleet =
            activeUnfulfilledItems.length > 0 &&
            activeUnfulfilledItems.every((it: any) => isItemInFleetDelivery(it));

        const requestedFleetItemViaDirect = Boolean(
            params.issuedItemsMap &&
                existingParsedItems.some((it: any, idx: number) => {
                    if (!isItemInFleetDelivery(it)) return false;
                    const key = it.id || `item-${idx}`;
                    const val =
                        params.issuedItemsMap![key] ??
                        params.issuedItemsMap![`item-${idx}`] ??
                        params.issuedItemsMap![String(it.id)];
                    return Number(val) > 0;
                })
        );

        if (isLegacyFleetStatus || allRemainingAreFleet || requestedFleetItemViaDirect) {
            return {
                success: false,
                error: 'Cannot directly issue while Fleet delivery is active for this request.',
                code: 'FLEET_DELIVERY_ACTIVE',
                status: 409,
            };
        }
    }

    const now = new Date().toISOString();
    const hasFleetColumns =
        sourceTable === 'purchase_requests' &&
        Object.prototype.hasOwnProperty.call(pr, 'stock_deducted');

    if (params.mode === 'fleet' && !hasFleetColumns) {
        return {
            success: false,
            error: 'Database schema is missing stock_deducted column. Run the purchase_requests Fleet migration SQL first.',
            code: 'SCHEMA_NOT_MIGRATED',
            status: 500,
        };
    }

    // 3. Atomic idempotency claim
    let claimedByUs = false;
    if (hasFleetColumns) {
        const { data: claimedRow, error: claimErr } = await client
            .from('purchase_requests')
            .update({
                stock_deducted: true,
                stock_deducted_at: now,
            })
            .eq('id', params.requestId)
            .eq('stock_deducted', false)
            .select('*')
            .maybeSingle();

        if (claimErr) {
            return {
                success: false,
                error: claimErr.message || 'Failed to claim stock deduction lock',
                code: 'CLAIM_FAILED',
                status: 500,
            };
        }

        if (!claimedRow) {
            const { data: latestPr } = await client
                .from('purchase_requests')
                .select('*')
                .eq('id', params.requestId)
                .maybeSingle();

            if (latestPr && latestPr.stock_deducted === true) {
                const parsedItems = parseRequestItems(latestPr.items);
                const activeNonRejected = parsedItems.filter((it: any) => !isRejectedItem(it));
                const totalDeficitRemaining = activeNonRejected.reduce(
                    (acc: number, it: any) => acc + (Number(it.deficit_quantity) || 0),
                    0
                );
                return {
                    success: true,
                    alreadyDeducted: true,
                    message: 'Stock already deducted for this request.',
                    data: {
                        id: latestPr.id,
                        request_number: latestPr.request_number,
                        status: latestPr.status,
                        isFullyFulfilled: totalDeficitRemaining === 0,
                        totalDeficitRemaining,
                        completed_at: latestPr.completed_at || null,
                        dispatched_at: latestPr.dispatched_at || null,
                        fulfilled_at: latestPr.stock_deducted_at || now,
                        fulfilled_by: params.performedBy,
                        items: parsedItems,
                        movements: [],
                    },
                };
            }

            return {
                success: false,
                error: 'Could not acquire stock deduction lock due to a concurrent update.',
                code: 'CONCURRENT_MODIFICATION',
                status: 409,
            };
        }

        claimedByUs = true;
    }

    try {
        // 5. Fetch inventory_items catalog
        const { data: invCatalog, error: catalogErr } = await client
            .from('inventory_items')
            .select('*');

        if (catalogErr) {
            throw new Error(`Error fetching inventory_items catalog: ${catalogErr.message}`);
        }

        const catalog = Array.isArray(invCatalog) ? [...invCatalog] : [];
        const itemsList =
            params.mode === 'direct' && Array.isArray(params.overrideItems)
                ? params.overrideItems
                : parseRequestItems(pr.items);

        const hasIssuedItemsMap = Boolean(
            params.mode === 'direct' &&
                params.issuedItemsMap &&
                typeof params.issuedItemsMap === 'object'
        );

        const fleetTargetItemStatus: 'On the Way' | 'Picked Up' =
            params.targetItemStatus || params.targetRequestStatus || 'On the Way';
        const hasPerItemDeliveryRequested = itemsList.some(
            (it: any) => getItemFleetStage(it) === 'delivery_requested'
        );

        const recordedMovements: any[] = [];
        const resolvedPerIndex = new Map<
            number,
            { qtyIssued: number; matchedInv: any | null }
        >();

        // 6. Deduct stock and log Stock Out movements
        for (let i = 0; i < itemsList.length; i++) {
            const reqItem = itemsList[i];
            const key = reqItem.id || `item-${i}`;
            const isApproved = isItemApprovedForIssue(pr.status, reqItem);

            let qtyToIssue = 0;
            if (params.mode === 'fleet') {
                const isTargetForFleet = Array.isArray(params.targetItemIndices)
                    ? params.targetItemIndices.includes(i)
                    : hasPerItemDeliveryRequested
                      ? getItemFleetStage(reqItem) === 'delivery_requested' &&
                        (!params.fleetDeliveryId ||
                            !reqItem.fleet_delivery_id ||
                            String(reqItem.fleet_delivery_id) === String(params.fleetDeliveryId))
                      : isApproved;

                if (!isApproved || !isTargetForFleet || reqItem.fleet_stock_deducted === true) {
                    qtyToIssue = 0;
                } else if (reqItem.fleet_qty !== undefined && reqItem.fleet_qty !== null) {
                    qtyToIssue = Math.max(0, Number(reqItem.fleet_qty) || 0);
                } else {
                    const matched = matchInventoryItem(reqItem, catalog);
                    const inStock = Number(matched?.current_stock) || 0;
                    const reqQty = Number(reqItem.quantity || reqItem.quantity_requested) || 1;
                    const prevIssued = Number(reqItem.issued_quantity) || 0;
                    const remainingDeficit =
                        reqItem.deficit_quantity !== undefined
                            ? Number(reqItem.deficit_quantity)
                            : Math.max(0, reqQty - prevIssued);
                    const targetQty = remainingDeficit > 0 ? remainingDeficit : reqQty;
                    qtyToIssue = matched ? Math.max(0, Math.min(inStock, targetQty)) : 0;
                }
            } else if (isItemInFleetDelivery(reqItem)) {
                qtyToIssue = 0;
            } else if (hasIssuedItemsMap) {
                const mapVal =
                    params.issuedItemsMap![key] ??
                    params.issuedItemsMap![`item-${i}`] ??
                    params.issuedItemsMap![String(reqItem.id)];
                qtyToIssue = mapVal !== undefined ? Number(mapVal) || 0 : 0;
                if (!isApproved) qtyToIssue = 0;
            } else {
                qtyToIssue =
                    Number(reqItem.issued_quantity) ||
                    Number(reqItem.available_quantity) ||
                    Number(reqItem.approved_quantity) ||
                    Number(reqItem.quantity || reqItem.quantity_requested) ||
                    0;
            }

            if (qtyToIssue <= 0) {
                resolvedPerIndex.set(i, { qtyIssued: 0, matchedInv: null });
                continue;
            }

            const matchedInv = matchInventoryItem(reqItem, catalog);
            if (!matchedInv) {
                resolvedPerIndex.set(i, {
                    qtyIssued: params.mode === 'direct' ? qtyToIssue : 0,
                    matchedInv: null,
                });
                continue;
            }

            const curStock = Number(matchedInv.current_stock) || 0;
            const actualDeducted =
                params.mode === 'fleet' ? Math.min(curStock, qtyToIssue) : qtyToIssue;
            const newStock = Math.max(0, curStock - qtyToIssue);
            const minStock = Math.max(0, Number(matchedInv.minimum_stock) || 0);
            const newStatus =
                newStock <= 0
                    ? 'out-of-stock'
                    : minStock > 0 && newStock <= minStock
                      ? 'low-stock'
                      : 'available';

            // Keep in-memory catalog up-to-date in case two line items reference the same SKU
            matchedInv.current_stock = newStock;
            matchedInv.status = newStatus;

            const { error: updateErr } = await client
                .from('inventory_items')
                .update({
                    current_stock: newStock,
                    status: newStatus,
                    updated_at: now,
                })
                .eq('id', matchedInv.id);

            if (updateErr) {
                throw new Error(
                    `Failed to update stock for item ${matchedInv.id} (${matchedInv.item_name}): ${updateErr.message}`
                );
            }

            const recipientLabel =
                params.recipientName || pr.requested_for || pr.requested_by || 'Department';
            const movementQty = params.mode === 'fleet' ? actualDeducted : qtyToIssue;

            if (movementQty > 0) {
                const fleetRef = params.fleetDeliveryId || pr.fleet_delivery_id || null;
                const reasonText =
                    params.mode === 'fleet'
                        ? `Dispatched via Fleet${fleetRef ? ` (${fleetRef})` : ''} to ${pr.department || 'Department'}${params.driverName ? ` — Driver: ${params.driverName}` : ''}`
                        : `Issued to ${pr.department || 'Department'} (Recipient: ${recipientLabel})`;

                const notesText =
                    params.mode === 'fleet'
                        ? params.handoverNotes || 'Fleet delivery dispatched'
                        : params.handoverNotes || `Requisition fulfilled by ${params.performedBy}`;

                const movementMeta =
                    params.mode === 'fleet'
                        ? {
                              request_id: pr.id,
                              request_number: pr.request_number,
                              fleet_delivery_id: fleetRef,
                              driver_name: params.driverName || null,
                              item_id: String(matchedInv.id),
                              catalog_item_id: String(matchedInv.id),
                              requisition_item_id: reqItem.id || reqItem.item_id || key,
                              action: 'FLEET_DISPATCH',
                          }
                        : {
                              request_id: pr.id,
                              request_number: pr.request_number,
                              item_id: String(matchedInv.id),
                              catalog_item_id: String(matchedInv.id),
                              requisition_item_id: reqItem.id || reqItem.item_id || key,
                              recipient_name: params.recipientName,
                              recipient_id: params.recipientEmployeeId,
                              action: 'DEPARTMENT_ISSUE_FULFILLMENT',
                          };

                const moveRes = await logStockMovement({
                    item_id: String(matchedInv.id),
                    item_code: matchedInv.item_code || `ITM-${matchedInv.id}`,
                    item_name: matchedInv.item_name,
                    movement_type: 'Stock Out',
                    quantity: movementQty,
                    previous_stock: curStock,
                    new_stock: newStock,
                    reference_number: pr.request_number || `REQ-${pr.id}`,
                    reason: reasonText,
                    notes: notesText,
                    department: pr.department || 'Warehouse',
                    performed_by: params.performedBy,
                    metadata: movementMeta,
                });

                recordedMovements.push({
                    id: moveRes.id || null,
                    item_id: matchedInv.id,
                    item_code: matchedInv.item_code || `ITM-${matchedInv.id}`,
                    item_name: matchedInv.item_name,
                    quantity: movementQty,
                    previous_stock: curStock,
                    new_stock: newStock,
                });
            }

            resolvedPerIndex.set(i, {
                qtyIssued: movementQty,
                matchedInv,
            });
        }

        // 7. Build updated items JSON array
        const recipientLabel =
            params.recipientName || pr.requested_for || pr.requested_by || null;
        const recipientEmpLabel =
            params.recipientEmployeeId || pr.requester_contact || null;

        const updatedItems = itemsList.map((it: any, idx: number) => {
            const cleanItem = { ...it };

            if (isRejectedItem(cleanItem)) {
                return {
                    ...cleanItem,
                    status: 'Rejected',
                    is_rejected: true,
                    is_released: false,
                    is_issued: false,
                    issued_quantity: 0,
                    deficit_quantity: 0,
                    remaining_quantity: 0,
                };
            }

            const reqQty = Number(cleanItem.quantity || cleanItem.quantity_requested || 0);
            const prevIssued = Number(cleanItem.issued_quantity) || 0;
            const resolved = resolvedPerIndex.get(idx);

            if (params.mode === 'fleet') {
                const newlyIssued = resolved?.qtyIssued || 0;
                if (newlyIssued <= 0) {
                    return { ...cleanItem };
                }

                delete cleanItem.fleet_qty;
                const totalIssued = Math.min(reqQty, prevIssued + newlyIssued);
                const deficitQty = Math.max(0, reqQty - totalIssued);

                return {
                    ...cleanItem,
                    catalog_item_id:
                        resolved?.matchedInv?.id ?? cleanItem.catalog_item_id ?? null,
                    status: fleetTargetItemStatus,
                    is_released: false,
                    is_issued: false,
                    fleet_stock_deducted: true,
                    fleet_dispatched_qty:
                        (Number(cleanItem.fleet_dispatched_qty) || 0) + newlyIssued,
                    fleet_delivery_id:
                        params.fleetDeliveryId ||
                        cleanItem.fleet_delivery_id ||
                        pr.fleet_delivery_id ||
                        null,
                    dispatched_at: now,
                    dispatched_by: params.performedBy,
                    driver_name: params.driverName || cleanItem.driver_name || null,
                    issued_quantity: totalIssued,
                    deficit_quantity: deficitQty,
                    remaining_quantity: deficitQty,
                    approved_quantity:
                        cleanItem.approved_quantity !== undefined
                            ? cleanItem.approved_quantity
                            : totalIssued,
                    exported_quantity: totalIssued,
                    released_by: cleanItem.released_by || null,
                    released_at: cleanItem.released_at || null,
                    recipient_name: recipientLabel,
                    recipient_employee_id: recipientEmpLabel,
                    handover_notes:
                        params.handoverNotes || cleanItem.handover_notes || null,
                };
            }

            if (isItemInFleetDelivery(cleanItem)) {
                return { ...cleanItem };
            }

            let newlyIssued = 0;
            if (hasIssuedItemsMap) {
                const key = cleanItem.id || `item-${idx}`;
                const mapVal =
                    params.issuedItemsMap![key] ??
                    params.issuedItemsMap![`item-${idx}`] ??
                    params.issuedItemsMap![String(cleanItem.id)];
                newlyIssued = mapVal !== undefined ? Number(mapVal) || 0 : 0;
            } else {
                newlyIssued =
                    Number(cleanItem.available_quantity) ||
                    Number(cleanItem.approved_quantity) ||
                    reqQty;
            }

            const totalIssued = Math.min(reqQty, prevIssued + Math.max(0, newlyIssued));
            const deficitQty = Math.max(0, reqQty - totalIssued);
            const isItemFullyIssued = totalIssued >= reqQty && reqQty > 0;
            const prevItemStatus =
                cleanItem.status ||
                (cleanItem.is_approved || cleanItem.is_approve ? 'Approved' : 'Pending');
            const itemFinalStatus = isItemFullyIssued
                ? 'Released'
                : totalIssued > 0
                  ? 'Partially Released'
                  : prevItemStatus;

            return {
                ...cleanItem,
                catalog_item_id:
                    resolved?.matchedInv?.id ?? cleanItem.catalog_item_id ?? null,
                is_released: totalIssued > 0,
                is_issued: totalIssued > 0,
                status: itemFinalStatus,
                issued_quantity: totalIssued,
                deficit_quantity: deficitQty,
                remaining_quantity: deficitQty,
                approved_quantity:
                    cleanItem.approved_quantity !== undefined
                        ? cleanItem.approved_quantity
                        : totalIssued,
                exported_quantity: totalIssued,
                released_by: totalIssued > 0 ? params.performedBy : cleanItem.released_by || null,
                released_at: totalIssued > 0 ? now : cleanItem.released_at || null,
                recipient_name:
                    totalIssued > 0 ? recipientLabel : cleanItem.recipient_name || null,
                recipient_employee_id:
                    totalIssued > 0
                        ? recipientEmpLabel
                        : cleanItem.recipient_employee_id || null,
                handover_notes:
                    totalIssued > 0
                        ? params.handoverNotes || cleanItem.handover_notes || null
                        : cleanItem.handover_notes || null,
            };
        });

        const activeNonRejectedItems = updatedItems.filter(
            (it: any) => !isRejectedItem(it)
        );
        const totalDeficitRemaining = activeNonRejectedItems.reduce(
            (acc: number, it: any) => acc + (Number(it.deficit_quantity) || 0),
            0
        );
        const persistedStatus = computePurchaseRequestStatus(updatedItems, pr.status);
        const isFullyFulfilled = persistedStatus === 'Completed';

        // 8. Persist purchase_requests
        let completedAt: string | null = null;
        let dispatchedAt: string | null = pr.dispatched_at || null;
        let deliveryStatus: string | null = null;

        if (params.mode === 'fleet') {
            deliveryStatus = fleetTargetItemStatus;
            dispatchedAt = now;
            const hasOtherUndeductedItems = activeNonRejectedItems.some((it: any) => {
                if (isItemInFleetDelivery(it)) {
                    return (
                        getItemFleetStage(it) === 'delivery_requested' &&
                        it.fleet_stock_deducted !== true
                    );
                }
                const reqQ = Number(it.quantity || it.quantity_requested || 0);
                const isQ = Number(it.issued_quantity) || 0;
                const defQ =
                    it.deficit_quantity !== undefined
                        ? Number(it.deficit_quantity)
                        : Math.max(0, reqQ - isQ);
                return defQ > 0;
            });

            const noteLine = `[Fleet ${fleetTargetItemStatus} by ${params.performedBy}${params.driverName ? ` (Driver: ${params.driverName})` : ''}${params.handoverNotes ? `: ${params.handoverNotes}` : ''}]`;
            const combinedNotes = pr.admin_notes
                ? `${pr.admin_notes}\n${noteLine}`
                : noteLine;

            const { error: prErr } = await client
                .from('purchase_requests')
                .update({
                    status: persistedStatus,
                    fulfillment_mode: 'fleet',
                    dispatched_at: dispatchedAt,
                    stock_deducted: !hasOtherUndeductedItems,
                    stock_deducted_at: now,
                    items: updatedItems,
                    admin_notes: combinedNotes,
                    updated_at: now,
                })
                .eq('id', params.requestId);

            if (prErr) {
                throw new Error(
                    `Error updating purchase_requests on Fleet dispatch: ${prErr.message}`
                );
            }
        } else {
            completedAt = isFullyFulfilled ? now : null;
            const releaseNotes = params.handoverNotes
                ? `[Released by ${params.performedBy} to ${params.recipientName || recipientLabel}]: ${params.handoverNotes}`
                : `Released by ${params.performedBy} to ${params.recipientName || recipientLabel}`;

            const directUpdatePayload: Record<string, any> = {
                status: persistedStatus,
                completed_at: completedAt,
                items: updatedItems,
                admin_notes: releaseNotes,
                updated_at: now,
            };

            if (hasFleetColumns) {
                directUpdatePayload.fulfillment_mode = updatedItems.some(isItemInFleetDelivery)
                    ? 'fleet'
                    : 'direct';
                // Release lock when partially released so remaining deficit or Fleet items can proceed
                directUpdatePayload.stock_deducted = isFullyFulfilled;
                if (!isFullyFulfilled) {
                    directUpdatePayload.stock_deducted_at = null;
                }
            }

            if (sourceTable === 'purchase_requests') {
                const { error: prErr } = await client
                    .from('purchase_requests')
                    .update(directUpdatePayload)
                    .eq('id', params.requestId);

                if (prErr) {
                    throw new Error(
                        `Error updating purchase_requests on direct issuance: ${prErr.message}`
                    );
                }
            }

            // Keep best-effort inventory_requests sync for Direct Issue
            try {
                await client
                    .from('inventory_requests')
                    .update({
                        status: isFullyFulfilled ? 'received' : 'partially received',
                        items: updatedItems,
                        admin_notes: releaseNotes,
                        updated_at: now,
                    })
                    .eq('id', params.requestId);
            } catch (irErr) {
                console.warn('inventory_requests update skipped:', irErr);
            }
        }

        return {
            success: true,
            alreadyDeducted: false,
            message:
                params.mode === 'fleet'
                    ? `Fleet items marked ${fleetTargetItemStatus} and warehouse stock deducted.`
                    : isFullyFulfilled
                      ? 'Supplies successfully issued and requisition fully fulfilled!'
                      : `Supplies issued! ${totalDeficitRemaining} units remaining in deficit.`,
            data: {
                id: pr.id,
                request_number: pr.request_number,
                status: persistedStatus,
                delivery_status: deliveryStatus,
                isFullyFulfilled,
                totalDeficitRemaining,
                completed_at: completedAt,
                dispatched_at: dispatchedAt,
                fulfilled_at: now,
                fulfilled_by: params.performedBy,
                items: updatedItems,
                movements: recordedMovements,
            },
        };
    } catch (err: any) {
        if (claimedByUs && hasFleetColumns) {
            try {
                await client
                    .from('purchase_requests')
                    .update({
                        stock_deducted: false,
                        stock_deducted_at: null,
                    })
                    .eq('id', params.requestId);
            } catch (rollbackErr) {
                console.error('Failed to rollback stock_deducted lock:', rollbackErr);
            }
        }
        return {
            success: false,
            error: err?.message || 'Failed to deduct stock for request',
            code: 'DEDUCTION_FAILED',
            status: 500,
        };
    }
}
