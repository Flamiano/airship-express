// app/(supplyChain)/(pages)/purchase-orders/server/actions/ocr-verify.ts

'use server';

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '';
const serviceRoleKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    '';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
    },
});

export interface VerifyReceiptInput {
    po_id: string;
    fileBase64: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    userId?: string;
    userRole?: string;
    userName?: string;
    userEmail?: string;
    markAsPaid?: boolean;
}

export interface ForceInsertInput {
    verification_id: string;
    po_id: string;
    userId?: string;
    userRole?: string;
    userName?: string;
    userEmail?: string;
    reason?: string;
}

export interface UpdatePaymentStatusInput {
    po_id: string;
    paid: boolean;
    userId?: string;
    userEmail?: string;
    userName?: string;
}

export interface ExtractedReceiptJSON {
    vendor_name: string;
    total_amount: number;
    date: string;
    po_reference: string;
    items: Array<{
        name: string;
        quantity: number;
        unit_price: number;
    }>;
    text?: string | null;
    description?: string | null;
}

export interface FieldDiff {
    extracted: any;
    expected: any;
    matched: boolean;
    difference?: string;
}

export interface ComparedFields {
    vendor_match: FieldDiff;
    amount_match: FieldDiff;
    po_match: FieldDiff;
    items_count: {
        extracted: number;
        expected: number;
        matched: boolean;
    };
    all_matched: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPaymentEligibleStatus(status?: string | null): boolean {
    const normalized = (status || '').trim().toLowerCase();
    return normalized === 'issued' || normalized === 'confirmed' || normalized === 'delivered';
}

async function resolveValidUserUUID(
    userEmail?: string,
    userId?: string,
    allowFallback = false
): Promise<string | null> {
    if (userEmail) {
        const { data: uByEmail } = await supabaseAdmin
            .from('users')
            .select('id')
            .eq('email', userEmail)
            .maybeSingle();
        if (uByEmail?.id) return uByEmail.id;
    }

    if (userId && UUID_REGEX.test(userId)) {
        const { data: uById } = await supabaseAdmin
            .from('users')
            .select('id')
            .eq('id', userId)
            .maybeSingle();
        if (uById?.id) return uById.id;
    }

    if (allowFallback) {
        const { data: fallbackUser } = await supabaseAdmin
            .from('users')
            .select('id')
            .limit(1)
            .maybeSingle();
        if (fallbackUser?.id) return fallbackUser.id;
    }

    return null;
}

/**
 * Updates PO payment status (Paid / Unpaid) directly without requiring an uploaded receipt.
 * Restricted to POs whose status is Issued (including Confirmed) or Delivered.
 */
export async function updatePurchaseOrderPaymentStatusAction(input: UpdatePaymentStatusInput) {
    try {
        const { po_id, paid, userId, userEmail } = input;

        if (!po_id) {
            return { success: false, error: 'Missing purchase order ID', status: 400 };
        }

        const { data: po, error: poError } = await supabaseAdmin
            .from('purchase_orders')
            .select('id, po_number, status, paid')
            .eq('id', po_id)
            .single();

        if (poError || !po) {
            return { success: false, error: 'Purchase Order not found', status: 404 };
        }

        if (!isPaymentEligibleStatus(po.status)) {
            return {
                success: false,
                error: `Payment status can only be changed when the purchase order is Issued or Delivered (currently ${po.status || 'Pending'}).`,
                status: 400,
            };
        }

        const validUserUUID = await resolveValidUserUUID(userEmail, userId, false);
        const nextPaid = Boolean(paid);
        const now = new Date().toISOString();

        const { error: updateErr } = await supabaseAdmin
            .from('purchase_orders')
            .update({
                paid: nextPaid,
                paid_verified_at: nextPaid ? now : null,
                paid_verified_by: nextPaid ? validUserUUID : null,
                updated_at: now,
            })
            .eq('id', po.id);

        if (updateErr) {
            const { error: fallbackErr } = await supabaseAdmin
                .from('purchase_orders')
                .update({
                    paid: nextPaid,
                    updated_at: now,
                })
                .eq('id', po.id);

            if (fallbackErr) {
                return {
                    success: false,
                    error: fallbackErr.message || 'Failed to update payment status',
                    status: 500,
                };
            }
        }

        return {
            success: true,
            paid: nextPaid,
        };
    } catch (error: any) {
        console.error('Error in updatePurchaseOrderPaymentStatusAction:', error);
        return {
            success: false,
            error: error?.message || 'Failed to update payment status',
            status: 500,
        };
    }
}

/**
 * Uploads a payment receipt directly to Supabase Storage, registers it in supplier_documents,
 * and optionally marks the purchase order as Paid — without OCR scanning or verification blocking.
 */
export async function uploadReceiptAndVerifyAction(input: VerifyReceiptInput) {
    try {
        const {
            po_id,
            fileBase64,
            fileName,
            fileType,
            fileSize,
            userId,
            userRole = 'Employee',
            userName = 'System User',
            userEmail = 'system@company.com',
            markAsPaid = true,
        } = input;

        if (!po_id || !fileBase64) {
            return { success: false, error: 'Missing purchase order ID or file data', status: 400 };
        }

        const { data: po, error: poError } = await supabaseAdmin
            .from('purchase_orders')
            .select('*')
            .eq('id', po_id)
            .single();

        if (poError || !po) {
            return { success: false, error: 'Purchase Order not found', status: 404 };
        }

        if (!isPaymentEligibleStatus(po.status)) {
            return {
                success: false,
                error: `Receipts can only be uploaded when the purchase order is Issued or Delivered (currently ${po.status || 'Pending'}).`,
                status: 400,
            };
        }

        const validUserUUID = await resolveValidUserUUID(userEmail, userId, true);

        const fileExt = (fileName || 'receipt.png').split('.').pop()?.toLowerCase() || 'png';
        const isPdf = fileType === 'application/pdf' || fileType === 'application/x-pdf' || fileExt === 'pdf';
        const storagePath = `documents/${po.po_number || po_id}_${Date.now()}.${fileExt}`;

        const pureBase64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
        const fileBuffer = Buffer.from(pureBase64, 'base64');

        const { error: uploadError } = await supabaseAdmin.storage
            .from('documents')
            .upload(storagePath, fileBuffer, {
                contentType: isPdf ? 'application/pdf' : (fileType || 'image/png'),
                upsert: true,
            });

        if (uploadError) {
            return {
                success: false,
                error: uploadError.message || 'Failed to upload receipt file to storage',
                status: 500,
            };
        }

        const { data: publicUrlData } = supabaseAdmin.storage
            .from('documents')
            .getPublicUrl(storagePath);
        const uploadedFileUrl = publicUrlData?.publicUrl || storagePath;

        const sanitizedFileName = (fileName || `receipt_${po.po_number || 'po'}.${fileExt}`).slice(0, 250);
        const sanitizedTitle = `Receipt - ${po.po_number || po.supplier_name}`.slice(0, 250);
        const sanitizedType = (fileType || fileExt || 'image/png').slice(0, 48);

        const baseDocPayload = {
            title: sanitizedTitle,
            file_name: sanitizedFileName,
            file_size: Number(fileSize) || 1024,
            file_type: sanitizedType,
            file_url: uploadedFileUrl,
            storage_path: storagePath,
            category: 'documents',
            document_type: 'Official Receipt',
            supplier_id: Number(po.supplier_id) || 1,
            supplier: po.supplier_name ? String(po.supplier_name).slice(0, 190) : null,
            po_number: po.po_number ? String(po.po_number).slice(0, 48) : null,
            purchase_id: po.id,
            uploaded_by: validUserUUID || null,
            notes: 'Uploaded payment receipt',
        };

        let newDocId: string | null = null;
        const { data: insertedDoc, error: docError } = await supabaseAdmin
            .from('supplier_documents')
            .insert({
                ...baseDocPayload,
                user_id: validUserUUID || null,
                role: userRole || null,
            })
            .select('id')
            .single();

        if (!docError && insertedDoc?.id) {
            newDocId = insertedDoc.id;
        } else {
            console.warn('Primary receipt document insert fell back to minimal payload:', docError?.message);
            const { data: retryDoc, error: retryErr } = await supabaseAdmin
                .from('supplier_documents')
                .insert(baseDocPayload)
                .select('id')
                .single();

            if (retryDoc?.id) {
                newDocId = retryDoc.id;
            } else {
                console.error('Fallback receipt document insert failed:', retryErr);
            }
        }

        const shouldMarkPaid = markAsPaid !== false;
        if (shouldMarkPaid) {
            const now = new Date().toISOString();
            const { error: poUpdateErr } = await supabaseAdmin
                .from('purchase_orders')
                .update({
                    paid: true,
                    paid_verified_at: now,
                    paid_verified_by: validUserUUID,
                    updated_at: now,
                })
                .eq('id', po.id);

            if (poUpdateErr) {
                console.warn('Full PO paid update failed, falling back to minimal paid update:', poUpdateErr.message);
                await supabaseAdmin
                    .from('purchase_orders')
                    .update({ paid: true, updated_at: now })
                    .eq('id', po.id);
            }
        }

        try {
            await supabaseAdmin.from('notifications').insert({
                creator_name: userName || 'Procurement System',
                creator_email: userEmail || 'procurement@airshipexpress.com',
                title: 'Receipt Uploaded',
                message: `Receipt uploaded for PO #${po.po_number}${shouldMarkPaid ? ' and marked as Paid' : ''}.`,
                type: 'success',
                link: `/purchase-orders?po_id=${po.id}`,
                role: ['Admin', 'Executive', 'Purchase Officer'],
                is_read: false,
            });
        } catch (notifErr) {
            console.warn('Could not insert receipt upload notification:', notifErr);
        }

        return {
            success: true,
            documentId: newDocId,
            fileUrl: uploadedFileUrl,
            storagePath,
            paid: shouldMarkPaid ? true : Boolean(po.paid),
            matchResult: 'uploaded',
        };
    } catch (error: any) {
        console.error('Error in uploadReceiptAndVerifyAction:', error);
        return { success: false, error: error?.message || 'Receipt upload failed', status: 500 };
    }
}

export const uploadReceiptDirectAction = uploadReceiptAndVerifyAction;
