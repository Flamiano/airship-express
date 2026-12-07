// app/(supplyChain)/api/purchase-orders/approve-financial/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || "";
const serviceRoleKey = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY || 
                       process.env.SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY || 
                       process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY || "";

const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
    },
});

async function isAuthorizedRequest(req: NextRequest): Promise<boolean> {
    const apiKey = req.headers.get("x-api-key")?.trim();
    const expectedKey = process.env.SUPPLYCHAIN_FINANCE_API_KEY?.trim();

    if (expectedKey && apiKey && apiKey === expectedKey) {
        return true;
    }

    const sessionToken =
        req.cookies.get("session_token")?.value ||
        req.cookies.get("sc_session_token")?.value ||
        req.cookies.get("session_backup")?.value;

    if (sessionToken) {
        const { data: sessionRec } = await supabase
            .from("sessions")
            .select("id, is_active, expires_at")
            .eq("session_token", sessionToken)
            .eq("is_active", true)
            .maybeSingle();

        if (sessionRec && (!sessionRec.expires_at || new Date(sessionRec.expires_at) > new Date())) {
            return true;
        }
    }

    return false;
}

export async function POST(req: NextRequest) {
    try {
        const authorized = await isAuthorizedRequest(req);
        if (!authorized) {
            return NextResponse.json(
                { success: false, error: "Unauthorized: valid x-api-key or active Supply Chain session required." },
                { status: 401 }
            );
        }

        const body = await req.json();
        const { po_id, po_number, financial_approval = "Approved", approved_by, reason } = body;

        if (!po_id && !po_number) {
            return NextResponse.json(
                { success: false, error: "po_id or po_number is required" },
                { status: 400 }
            );
        }

        // 1. Fetch current PO details
        let query = supabase.from("purchase_orders").select("*");
        if (po_id) {
            query = query.eq("id", po_id);
        } else if (po_number) {
            query = query.eq("po_number", po_number);
        }

        const { data: po, error: fetchErr } = await query.single();
        if (fetchErr || !po) {
            return NextResponse.json(
                { success: false, error: "Purchase order not found" },
                { status: 404 }
            );
        }

        // 2. Update financial approval status (Stage 1: keeps status Pending until Stage 2 Admin Approval & Issuance)
        const now = new Date().toISOString();
        const updatePayload: Record<string, any> = {
            financial_approval,
            financial_approved_at: financial_approval === "Approved" ? now : null,
            status: financial_approval === "Rejected" ? "Rejected" : "Pending",
            updated_at: now,
        };

        if (approved_by && String(approved_by).trim()) {
            updatePayload.financial_approved_by = String(approved_by).trim();
        }

        const { error: updateErr } = await supabase
            .from("purchase_orders")
            .update(updatePayload)
            .eq("id", po.id);

        if (updateErr) {
            return NextResponse.json(
                { success: false, error: updateErr.message },
                { status: 500 }
            );
        }

        // 3. Notify Admin / Supply Chain roles in real time (non-critical: never fail approval on notification error)
        try {
            const approverLabel = approved_by || "Financial System";
            if (financial_approval === "Approved") {
                await supabase.from("notifications").insert({
                    creator_name: approverLabel,
                    creator_email: "finance@airship.express",
                    title: `PO ${po.po_number} Financially Approved`,
                    message: `Purchase Order ${po.po_number} for ${po.supplier_name || "Supplier"} (₱${Number(po.total_amount || 0).toLocaleString()}) has received financial approval from ${approverLabel} and is awaiting Administrative Approval & official issuance.`,
                    type: "info",
                    link: `/purchase-orders?poNumber=${po.po_number}&po_id=${po.id}&action=manage`,
                    role: ["Admin", "Superadmin", "Executive", "Purchase Officer", "Procurement Officer"],
                    is_read: false,
                    po_request_id: String(po.id),
                });
            } else if (financial_approval === "Rejected") {
                await supabase.from("notifications").insert({
                    creator_name: approverLabel,
                    creator_email: "finance@airship.express",
                    title: `PO ${po.po_number} Rejected by Finance`,
                    message: `Purchase Order ${po.po_number} for ${po.supplier_name || "Supplier"} was rejected during financial review by ${approverLabel}.${reason ? ` Reason: ${reason}` : ""}`,
                    type: "warning",
                    link: `/purchase-orders?poNumber=${po.po_number}&po_id=${po.id}&action=manage`,
                    role: ["Purchase Officer", "Procurement Officer", "Admin", "Superadmin"],
                    is_read: false,
                    po_request_id: String(po.id),
                });
            }
        } catch (notifErr) {
            console.warn("Could not dispatch financial approval notification:", notifErr);
        }

        return NextResponse.json({
            success: true,
            po_id: po.id,
            po_number: po.po_number,
            financial_approval,
            status: updatePayload.status,
        });
    } catch (err: any) {
        return NextResponse.json(
            { success: false, error: err?.message || "Internal server error" },
            { status: 500 }
        );
    }
}
