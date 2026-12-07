// app/(supplyChain)/api/purchase-orders/pending-financial/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || "";
const serviceRoleKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY ||
    "";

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

function parseJsonObject(raw: any): Record<string, any> | null {
    if (!raw) return null;
    if (typeof raw === "object" && !Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
        } catch {
            return null;
        }
    }
    return null;
}

function extractPaymentMethodFromText(text?: string | null): string | null {
    const clean = (text || "").trim();
    if (!clean) return null;

    // 1. Explicit "Payment Method: ..." line from structured notes
    const explicitMatch = clean.match(/Payment\s*Method:\s*([^\n|]+)/i);
    if (explicitMatch?.[1]?.trim()) {
        return explicitMatch[1].trim();
    }

    // 2. Recognized payment method phrases
    const methodPatterns: Array<{ pattern: RegExp; label: string }> = [
        { pattern: /\bBank\s*Transfer\b/i, label: "Bank Transfer" },
        { pattern: /\bCompany\s*Check\b/i, label: "Company Check" },
        { pattern: /\bElectronic\s*Fund\s*Transfer(?:\s*\(EFT\))?|\bEFT\b/i, label: "Electronic Fund Transfer (EFT)" },
        { pattern: /\bCash\s*on\s*Delivery(?:\s*\(COD\))?|\bCOD\b/i, label: "Cash on Delivery (COD)" },
        { pattern: /\bGCash(?:\s*\/\s*E-Wallet)?|\bE-Wallet\b/i, label: "GCash / E-Wallet" },
        { pattern: /\bLetter\s*of\s*Credit(?:\s*\(LC\))?/i, label: "Letter of Credit (LC)" },
    ];

    for (const item of methodPatterns) {
        if (item.pattern.test(clean)) {
            return item.label;
        }
    }

    return null;
}

function extractPaymentTermsFromNotes(text?: string | null): string | null {
    const clean = (text || "").trim();
    if (!clean) return null;
    const m = clean.match(/(?:^|\n|\|\s*)Payment(?:\s*Terms)?[=:]\s*([^\n|\]]+)/i);
    return m?.[1]?.trim() || null;
}

function resolvePaymentInfo(
    po: any,
    contract: any | null,
    quote: any | null,
    supplier: any | null
) {
    const contractTerms = parseJsonObject(contract?.contract_terms);

    let paymentMethod: string | null = null;
    let paymentMethodSource: "contract" | "quotation" | "supplier" | null = null;

    // Priority 1: Active Contract & SOW
    const contractMethod = extractPaymentMethodFromText(contractTerms?.payment_terms);
    if (contractMethod) {
        paymentMethod = contractMethod;
        paymentMethodSource = "contract";
    }

    // Priority 2: Winning Bid / Quotation
    if (!paymentMethod && quote) {
        const quoteMethod =
            (quote.payment_method && String(quote.payment_method).trim()) ||
            extractPaymentMethodFromText(quote.notes) ||
            extractPaymentMethodFromText(quote.payment_terms);
        if (quoteMethod) {
            paymentMethod = quoteMethod;
            paymentMethodSource = "quotation";
        }
    }

    // Priority 3: Supplier Profile
    if (!paymentMethod && supplier) {
        const supplierMethod =
            (supplier.payment_method && String(supplier.payment_method).trim()) ||
            extractPaymentMethodFromText(supplier.notes) ||
            extractPaymentMethodFromText(supplier.payment_terms);
        if (supplierMethod) {
            paymentMethod = supplierMethod;
            paymentMethodSource = "supplier";
        }
    }

    const resolvedPaymentTerms =
        (po.payment_terms && String(po.payment_terms).trim()) ||
        (contractTerms?.payment_terms && String(contractTerms.payment_terms).trim()) ||
        (quote?.payment_terms && String(quote.payment_terms).trim()) ||
        extractPaymentTermsFromNotes(quote?.notes) ||
        (supplier?.payment_terms && String(supplier.payment_terms).trim()) ||
        extractPaymentTermsFromNotes(supplier?.notes) ||
        null;

    return {
        payment_method: paymentMethod,
        payment_method_source: paymentMethodSource,
        payment_terms: resolvedPaymentTerms,
        contract_id: contract?.id || null,
        contract_number: contract?.contract_number || null,
        contract_payment_terms:
            contractTerms?.payment_terms && String(contractTerms.payment_terms).trim()
                ? String(contractTerms.payment_terms).trim()
                : null,
        quotation_bid_id: po.suppliers_qoutation_bid ?? quote?.id ?? null,
        supplier_bank_details: supplier
            ? {
                  bank_name: supplier.bank_name || null,
                  bank_account_name: supplier.bank_account_name || null,
                  bank_account_number: supplier.bank_account_number || null,
                  tin: supplier.tin || supplier.tax_id || null,
                  tax_type: supplier.tax_type || null,
              }
            : null,
    };
}

export async function GET(req: NextRequest) {
    try {
        const authorized = await isAuthorizedRequest(req);
        if (!authorized) {
            return NextResponse.json(
                { success: false, error: "Unauthorized: valid x-api-key or active Supply Chain session required." },
                { status: 401 }
            );
        }

        const poNumber = req.nextUrl.searchParams.get("po_number")?.trim();
        let query = supabase
            .from("purchase_orders")
            .select(
                "id, po_number, request_id, supplier_id, supplier_name, suppliers_qoutation_bid, category, items, subtotal, discount, shipping_fee, tax_rate, tax_amount, total_amount, payment_terms, delivery_date, delivery_location, terms_and_conditions, notes, status, financial_approval, admin_approval, created_by, created_at, updated_at"
            )
            .or("financial_approval.eq.Pending,financial_approval.is.null")
            .neq("status", "Cancelled")
            .neq("status", "Rejected")
            .order("created_at", { ascending: false });

        if (poNumber) {
            query = query.eq("po_number", poNumber);
        }

        const { data, error } = await query;

        if (error) {
            return NextResponse.json(
                { success: false, error: error.message },
                { status: 500 }
            );
        }

        const rawPOs = data || [];
        const supplierIds = Array.from(
            new Set(rawPOs.map((po: any) => po.supplier_id).filter((id: any) => id !== null && id !== undefined))
        );
        const quotationIds = Array.from(
            new Set(rawPOs.map((po: any) => po.suppliers_qoutation_bid).filter((id: any) => id !== null && id !== undefined))
        );

        const [contractsRes, quotesRes, suppliersRes] = await Promise.all([
            supplierIds.length > 0
                ? supabase
                      .from("supplier_contracts")
                      .select("*")
                      .in("supplier_id", supplierIds)
                      .order("created_at", { ascending: false })
                : Promise.resolve({ data: [] as any[], error: null }),
            quotationIds.length > 0
                ? supabase
                      .from("supplier_quotations")
                      .select("*")
                      .in("id", quotationIds)
                : supplierIds.length > 0
                  ? supabase
                        .from("supplier_quotations")
                        .select("*")
                        .in("supplier_id", supplierIds)
                        .order("created_at", { ascending: false })
                  : Promise.resolve({ data: [] as any[], error: null }),
            supplierIds.length > 0
                ? supabase
                      .from("suppliers")
                      .select("*")
                      .in("id", supplierIds)
                : Promise.resolve({ data: [] as any[], error: null }),
        ]);

        const latestContractBySupplier = new Map<string, any>();
        for (const c of contractsRes.data || []) {
            const key = String(c.supplier_id);
            if (!latestContractBySupplier.has(key)) {
                latestContractBySupplier.set(key, c);
            }
        }

        const quoteById = new Map<string, any>();
        const latestQuoteBySupplier = new Map<string, any>();
        for (const q of quotesRes.data || []) {
            quoteById.set(String(q.id), q);
            if (q.supplier_id !== null && q.supplier_id !== undefined) {
                const skey = String(q.supplier_id);
                if (!latestQuoteBySupplier.has(skey)) {
                    latestQuoteBySupplier.set(skey, q);
                }
            }
        }

        const supplierById = new Map<string, any>();
        for (const s of suppliersRes.data || []) {
            supplierById.set(String(s.id), s);
        }

        const enrichedPOs = rawPOs.map((po: any) => {
            const supKey = po.supplier_id !== null && po.supplier_id !== undefined ? String(po.supplier_id) : "";
            const bidKey = po.suppliers_qoutation_bid !== null && po.suppliers_qoutation_bid !== undefined ? String(po.suppliers_qoutation_bid) : "";

            const contract = supKey ? latestContractBySupplier.get(supKey) || null : null;
            const quote = (bidKey ? quoteById.get(bidKey) : null) || (supKey ? latestQuoteBySupplier.get(supKey) || null : null);
            const supplier = supKey ? supplierById.get(supKey) || null : null;

            const paymentInfo = resolvePaymentInfo(po, contract, quote, supplier);

            return {
                ...po,
                ...paymentInfo,
            };
        });

        return NextResponse.json({
            success: true,
            count: enrichedPOs.length,
            purchase_orders: enrichedPOs,
        });
    } catch (err: any) {
        return NextResponse.json(
            { success: false, error: err?.message || "Internal server error" },
            { status: 500 }
        );
    }
}
