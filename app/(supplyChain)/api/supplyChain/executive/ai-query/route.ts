import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { generateResponse } from "../../../../ai/lib/gemini";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey =
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY;

const supabaseAdmin = createClient(supabaseUrl!, serviceRoleKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
});

export interface AIChartResult {
    id: string;
    prompt: string;
    displayMode: "chart" | "text" | "both";
    timestamp: string;
    title: string;
    summary: string;
    insights: string[];
    metrics: {
        label: string;
        value: string | number;
        change?: string;
        changeType?: "up" | "down" | "neutral";
    }[];
    chart: {
        type: "bar" | "line" | "doughnut" | "pie";
        labels: string[];
        datasets: {
            label: string;
            data: number[];
            backgroundColor: string[] | string;
            borderColor?: string;
            borderWidth?: number;
        }[];
    };
    tableData: {
        headers: string[];
        rows: (string | number)[][];
    };
    suggestedFollowUps: string[];
    isOutOfScope?: boolean;
    warningMessage?: string;
    hasData?: boolean;
    dataSource?: "ai" | "database";
}

const PALETTE = [
    "#EC4899", // Pink
    "#6366F1", // Indigo
    "#10B981", // Emerald
    "#F59E0B", // Amber
    "#8B5CF6", // Purple
    "#06B6D4", // Cyan
    "#EF4444", // Red
    "#3B82F6", // Blue
    "#14B8A6", // Teal
    "#F97316", // Orange
];

type DomainFilter =
    | "all"
    | "inventory"
    | "procurement"
    | "suppliers"
    | "documents"
    | "user-activity"
    | "trash"
    | "defects";

interface SnapshotCounts {
    inventory: number;
    purchaseOrders: number;
    purchaseRequests: number;
    activeSuppliers: number;
    archivedSuppliers: number;
    documents: number;
    documentsArchive: number;
    purchaseOrdersArchive: number;
    userActivity: number;
    stockInLogs: number;
    damageIncidents: number;
    supplierReturns: number;
    supplierQuotations: number;
    totalArchived: number;
}

interface DBSnapshot {
    inventory: any[];
    purchaseOrders: any[];
    purchaseRequests: any[];
    suppliers: any[];
    archivedSuppliers: any[];
    documents: any[];
    userActivity: any[];
    stockInLogs: any[];
    damageIncidents: any[];
    supplierReturns: any[];
    supplierQuotations: any[];
    trash: {
        documents: any[];
        purchaseOrders: any[];
        suppliers: any[];
        totalArchived: number;
    };
    counts: SnapshotCounts;
    clientSummary: any;
}

function safeNum(val: any): number {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
}

function getMinThreshold(item: any): number {
    if (item?.minimum_stock === null || item?.minimum_stock === undefined || item?.minimum_stock === "") {
        return 0;
    }
    return Math.max(0, safeNum(item.minimum_stock));
}

function parseJsonItems(raw: any): any[] {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

function getPREstimatedAmount(pr: any): number {
    if (pr?.amount !== undefined && pr?.amount !== null && !isNaN(Number(pr.amount))) {
        return safeNum(pr.amount);
    }
    const items = parseJsonItems(pr?.items);
    return items.reduce((sum: number, it: any) => {
        const qty = safeNum(it?.quantity ?? it?.qty ?? 0);
        const price = safeNum(it?.unit_price ?? it?.price ?? it?.estimated_price ?? 0);
        const line = safeNum(it?.total ?? it?.amount ?? qty * price);
        return sum + line;
    }, 0);
}

function formatDateShort(raw: any): string {
    if (!raw) return "—";
    const d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw).slice(0, 10);
    return d.toISOString().slice(0, 10);
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const {
            prompt,
            displayMode = "both",
            domain = "all",
            clientSummary,
        }: {
            prompt: string;
            displayMode?: "chart" | "text" | "both";
            domain?: DomainFilter;
            clientSummary?: any;
        } = body;

        if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
            return NextResponse.json({ error: "A query prompt is required." }, { status: 400 });
        }

        // 1. Fetch live database records from real supply-chain schema tables
        const [
            inventoryRes,
            poRes,
            prRes,
            suppliersRes,
            docsRes,
            activityRes,
            docsArchiveRes,
            poArchiveRes,
            stockInRes,
            damagesRes,
            returnsRes,
            quotesRes,
        ] = await Promise.all([
            supabaseAdmin
                .from("inventory_items")
                .select(
                    "id, item_code, item_name, category, current_stock, minimum_stock, status, purchase_price, supplier, created_at",
                    { count: "exact" }
                )
                .limit(1000),
            supabaseAdmin
                .from("purchase_orders")
                .select(
                    "id, po_number, supplier_name, total_amount, subtotal, discount, tax_amount, shipping_fee, status, paid, admin_approval, financial_approval, fully_received, delivery_date, created_at",
                    { count: "exact" }
                )
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("purchase_requests")
                .select("*", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("suppliers")
                .select("id, name, category, location, is_active, is_archived, created_at", { count: "exact" })
                .order("name", { ascending: true })
                .limit(1000),
            supabaseAdmin
                .from("supplier_documents")
                .select("*", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("user_activity")
                .select("id, user_id, action, module, description, ip_address, created_at", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("documents_archive")
                .select("*", { count: "exact" })
                .order("deleted_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("purchase_orders_archive")
                .select("*", { count: "exact" })
                .limit(1000),
            supabaseAdmin
                .from("stock_in_logs")
                .select("*", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("warehouse_damage_incidents")
                .select("*", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("supplier_return_requests")
                .select("*", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
            supabaseAdmin
                .from("supplier_quotations")
                .select("*", { count: "exact" })
                .order("created_at", { ascending: false })
                .limit(1000),
        ]);

        const inventoryRows = inventoryRes.data || [];
        const poRows = poRes.data || [];
        const prRows = prRes.data || [];
        const allSuppliersRows = suppliersRes.data || [];
        const activeSuppliersRows = allSuppliersRows.filter((s: any) => s.is_archived !== true);
        const archivedSuppliersRows = allSuppliersRows.filter((s: any) => s.is_archived === true);
        const docsRows = docsRes.data || [];
        const activityRows = activityRes.data || [];
        const docsArchiveRows = docsArchiveRes.data || [];
        const poArchiveRows = poArchiveRes.data || [];
        const stockInRows = stockInRes.data || [];
        const damagesRows = damagesRes.data || [];
        const returnsRows = returnsRes.data || [];
        const quotesRows = quotesRes.data || [];

        const docsArchiveCount = docsArchiveRes.count ?? docsArchiveRows.length;
        const poArchiveCount = poArchiveRes.count ?? poArchiveRows.length;
        const archivedSuppliersCount = archivedSuppliersRows.length;

        const dbSnapshot: DBSnapshot = {
            inventory: inventoryRows,
            purchaseOrders: poRows,
            purchaseRequests: prRows,
            suppliers: activeSuppliersRows,
            archivedSuppliers: archivedSuppliersRows,
            documents: docsRows,
            userActivity: activityRows,
            stockInLogs: stockInRows,
            damageIncidents: damagesRows,
            supplierReturns: returnsRows,
            supplierQuotations: quotesRows,
            trash: {
                documents: docsArchiveRows,
                purchaseOrders: poArchiveRows,
                suppliers: archivedSuppliersRows,
                totalArchived: docsArchiveCount + poArchiveCount + archivedSuppliersCount,
            },
            counts: {
                inventory: inventoryRes.count ?? inventoryRows.length,
                purchaseOrders: poRes.count ?? poRows.length,
                purchaseRequests: prRes.count ?? prRows.length,
                activeSuppliers: activeSuppliersRows.length,
                archivedSuppliers: archivedSuppliersCount,
                documents: docsRes.count ?? docsRows.length,
                documentsArchive: docsArchiveCount,
                purchaseOrdersArchive: poArchiveCount,
                userActivity: activityRes.count ?? activityRows.length,
                stockInLogs: stockInRes.count ?? stockInRows.length,
                damageIncidents: damagesRes.count ?? damagesRows.length,
                supplierReturns: returnsRes.count ?? returnsRows.length,
                supplierQuotations: quotesRes.count ?? quotesRows.length,
                totalArchived: docsArchiveCount + poArchiveCount + archivedSuppliersCount,
            },
            clientSummary: clientSummary || null,
        };

        // 2. Compute exact live aggregations before prompting Gemini
        const inventoryCatBreakdown: Record<string, number> = {};
        const inventoryStockByCat: Record<string, number> = {};
        let totalStockUnits = 0;
        let totalInventoryValuation = 0;
        let lowStockCount = 0;
        let outOfStockCount = 0;
        dbSnapshot.inventory.forEach((i: any) => {
            const cat = (i.category || "Uncategorized").trim();
            const stock = safeNum(i.current_stock);
            const min = getMinThreshold(i);
            const price = safeNum(i.purchase_price);
            inventoryCatBreakdown[cat] = (inventoryCatBreakdown[cat] || 0) + 1;
            inventoryStockByCat[cat] = (inventoryStockByCat[cat] || 0) + stock;
            totalStockUnits += stock;
            totalInventoryValuation += stock * price;
            if (stock <= 0) {
                outOfStockCount++;
            } else if (min > 0 && stock <= min) {
                lowStockCount++;
            }
        });

        const poStatusCounts: Record<string, number> = {};
        const poSpendBySupplier: Record<string, number> = {};
        const poFinancialApprovalCounts: Record<string, number> = {};
        const poAdminApprovalCounts: Record<string, number> = {};
        let totalPOSpend = 0;
        let paidPOCount = 0;
        dbSnapshot.purchaseOrders.forEach((po: any) => {
            const status = (po.status || "Pending").trim();
            const amount = safeNum(po.total_amount);
            const sup = (po.supplier_name || "Unknown Supplier").trim();
            const fin = (po.financial_approval || "Pending").trim();
            const adm = (po.admin_approval || "Pending").trim();
            poStatusCounts[status] = (poStatusCounts[status] || 0) + 1;
            poSpendBySupplier[sup] = (poSpendBySupplier[sup] || 0) + amount;
            poFinancialApprovalCounts[fin] = (poFinancialApprovalCounts[fin] || 0) + 1;
            poAdminApprovalCounts[adm] = (poAdminApprovalCounts[adm] || 0) + 1;
            totalPOSpend += amount;
            if (po.paid === true) paidPOCount++;
        });

        const prStatusCounts: Record<string, number> = {};
        const prDeptCounts: Record<string, number> = {};
        const prPriorityCounts: Record<string, number> = {};
        dbSnapshot.purchaseRequests.forEach((pr: any) => {
            const st = (pr.status || "Pending").trim();
            const dept = (pr.department || "General").trim();
            const prio = (pr.priority || "Normal").trim();
            prStatusCounts[st] = (prStatusCounts[st] || 0) + 1;
            prDeptCounts[dept] = (prDeptCounts[dept] || 0) + 1;
            prPriorityCounts[prio] = (prPriorityCounts[prio] || 0) + 1;
        });

        const supplierCatCounts: Record<string, number> = {};
        const supplierLocCounts: Record<string, number> = {};
        dbSnapshot.suppliers.forEach((s: any) => {
            const cat = (s.category || "Uncategorized").trim();
            const loc = (s.location || "Unspecified").trim();
            supplierCatCounts[cat] = (supplierCatCounts[cat] || 0) + 1;
            supplierLocCounts[loc] = (supplierLocCounts[loc] || 0) + 1;
        });

        const docTypeCounts: Record<string, number> = {};
        const docCategoryCounts: Record<string, number> = {};
        const docSupplierCounts: Record<string, number> = {};
        dbSnapshot.documents.forEach((d: any) => {
            const dt = (d.extracted?.document_type || d.document_type || "Document").trim();
            const c = (d.extracted?.category || d.category || "documents").trim();
            const s = (d.supplier || d.extracted?.vendor_name || "Unassigned").trim();
            docTypeCounts[dt] = (docTypeCounts[dt] || 0) + 1;
            docCategoryCounts[c] = (docCategoryCounts[c] || 0) + 1;
            docSupplierCounts[s] = (docSupplierCounts[s] || 0) + 1;
        });

        const activityActionCounts: Record<string, number> = {};
        const activityModuleCounts: Record<string, number> = {};
        dbSnapshot.userActivity.forEach((act: any) => {
            const a = (act.action || "System Event").trim();
            const m = (act.module || "General").trim();
            activityActionCounts[a] = (activityActionCounts[a] || 0) + 1;
            activityModuleCounts[m] = (activityModuleCounts[m] || 0) + 1;
        });

        const damageSeverityCounts: Record<string, number> = {};
        const damageStatusCounts: Record<string, number> = {};
        let totalDefectiveUnits = 0;
        dbSnapshot.damageIncidents.forEach((inc: any) => {
            const sev = (inc.severity || "Unspecified").trim();
            const st = (inc.status || "Reported").trim();
            damageSeverityCounts[sev] = (damageSeverityCounts[sev] || 0) + 1;
            damageStatusCounts[st] = (damageStatusCounts[st] || 0) + 1;
            totalDefectiveUnits += safeNum(inc.quantity);
        });

        const returnStatusCounts: Record<string, number> = {};
        dbSnapshot.supplierReturns.forEach((ret: any) => {
            const st = (ret.status || "Pending").trim();
            returnStatusCounts[st] = (returnStatusCounts[st] || 0) + 1;
        });

        const quoteStatusCounts: Record<string, number> = {};
        dbSnapshot.supplierQuotations.forEach((qItem: any) => {
            const st = (qItem.status || "Pending").trim();
            quoteStatusCounts[st] = (quoteStatusCounts[st] || 0) + 1;
        });

        const totalStockInUnits = dbSnapshot.stockInLogs.reduce(
            (acc: number, row: any) => acc + safeNum(row.quantity_added ?? row.quantity ?? 0),
            0
        );

        // 2.5 Immediate Out-of-Scope check
        const initialScopeCheck = isOutOfScopeQuery(prompt, dbSnapshot);
        if (initialScopeCheck.isOutOfScope) {
            const outOfScopeResult = generateDeterministicAnalysis(prompt, displayMode, domain, dbSnapshot);
            return NextResponse.json({
                success: true,
                result: outOfScopeResult,
            });
        }

        // 3. Formulate strictly grounded Prompt for Gemini
        const systemPrompt = `You are the Lead Executive Supply Chain Analyst for Airship Express.
An executive is querying the database:
Prompt: "${prompt}"
Display Preference: "${displayMode}" (chart = emphasize chart visualization, text = emphasize executive narrative analysis, both = detailed chart AND in-depth narrative).
Selected Domain Filter: "${domain}"

EXACT LIVE DATABASE SNAPSHOT (queried directly from Supabase public schema):
- Inventory Items (${dbSnapshot.counts.inventory} SKUs, ${totalStockUnits} total usable stock units, valuation ₱${totalInventoryValuation.toLocaleString()}, ${outOfStockCount} out-of-stock, ${lowStockCount} low-stock):
  SKU Count by Category: ${JSON.stringify(inventoryCatBreakdown)}
  Stock Units by Category: ${JSON.stringify(inventoryStockByCat)}
  Records: ${JSON.stringify(
      dbSnapshot.inventory.slice(0, 120).map((i: any) => ({
          item_code: i.item_code,
          item_name: i.item_name,
          category: i.category,
          current_stock: safeNum(i.current_stock),
          minimum_stock: getMinThreshold(i),
          purchase_price: safeNum(i.purchase_price),
          supplier: i.supplier,
          status: i.status,
      }))
  )}

- Purchase Orders (${dbSnapshot.counts.purchaseOrders} orders, Total Spend: ₱${totalPOSpend.toLocaleString()}, Paid POs: ${paidPOCount}):
  PO Status Counts: ${JSON.stringify(poStatusCounts)}
  Spend by Supplier: ${JSON.stringify(poSpendBySupplier)}
  Financial Approval Breakdown: ${JSON.stringify(poFinancialApprovalCounts)}
  Admin Approval Breakdown: ${JSON.stringify(poAdminApprovalCounts)}
  Records: ${JSON.stringify(
      dbSnapshot.purchaseOrders.slice(0, 80).map((po: any) => ({
          po_number: po.po_number,
          supplier_name: po.supplier_name,
          total_amount: safeNum(po.total_amount),
          status: po.status,
          paid: Boolean(po.paid),
          financial_approval: po.financial_approval,
          admin_approval: po.admin_approval,
          fully_received: Boolean(po.fully_received),
          created_at: formatDateShort(po.created_at),
      }))
  )}

- Purchase Requests (${dbSnapshot.counts.purchaseRequests} requisitions in public.purchase_requests):
  Status Counts: ${JSON.stringify(prStatusCounts)}
  Department Counts: ${JSON.stringify(prDeptCounts)}
  Priority Counts: ${JSON.stringify(prPriorityCounts)}
  Records: ${JSON.stringify(
      dbSnapshot.purchaseRequests.slice(0, 80).map((pr: any) => ({
          request_number: pr.request_number,
          department: pr.department,
          requested_by: pr.requested_by,
          priority: pr.priority,
          status: pr.status,
          estimated_amount: getPREstimatedAmount(pr),
          created_at: formatDateShort(pr.created_at),
      }))
  )}

- Suppliers (${dbSnapshot.counts.activeSuppliers} active suppliers, ${dbSnapshot.counts.archivedSuppliers} archived suppliers):
  Categories (Active): ${JSON.stringify(supplierCatCounts)}
  Locations (Active): ${JSON.stringify(supplierLocCounts)}
  Active Vendors: ${JSON.stringify(
      dbSnapshot.suppliers.slice(0, 100).map((s: any) => ({
          name: s.name,
          category: s.category,
          location: s.location,
          is_active: s.is_active !== false,
      }))
  )}

- Active Documents (${dbSnapshot.counts.documents} records in public.supplier_documents):
  Document Types: ${JSON.stringify(docTypeCounts)}
  Categories: ${JSON.stringify(docCategoryCounts)}
  By Supplier: ${JSON.stringify(docSupplierCounts)}
  Records: ${JSON.stringify(
      dbSnapshot.documents.slice(0, 80).map((d: any) => ({
          title: d.title || d.file_name,
          file_name: d.file_name,
          document_type: d.extracted?.document_type || d.document_type,
          supplier: d.supplier || d.extracted?.vendor_name || null,
          po_number: d.po_number || d.extracted?.po_number || null,
          created_at: formatDateShort(d.created_at),
      }))
  )}

- Warehouse Damage Incidents & Supplier Returns:
  Damage Incidents Count: ${dbSnapshot.counts.damageIncidents} (${totalDefectiveUnits} defective units)
  Severity Counts: ${JSON.stringify(damageSeverityCounts)}
  Incident Status Counts: ${JSON.stringify(damageStatusCounts)}
  Supplier Return Requests Count: ${dbSnapshot.counts.supplierReturns}
  Return Status Counts: ${JSON.stringify(returnStatusCounts)}
  Incidents Sample: ${JSON.stringify(
      dbSnapshot.damageIncidents.slice(0, 40).map((inc: any) => ({
          incident_number: inc.incident_number,
          item_name: inc.item_name,
          quantity: safeNum(inc.quantity),
          severity: inc.severity,
          status: inc.status,
          supplier_name: inc.supplier_name,
          po_number: inc.po_number,
      }))
  )}

- Supplier Quotations (${dbSnapshot.counts.supplierQuotations} bids):
  Status Counts: ${JSON.stringify(quoteStatusCounts)}

- Stock-In Logs (${dbSnapshot.counts.stockInLogs} logs, ${totalStockInUnits} total units logged)

- User Activity Logs (${dbSnapshot.counts.userActivity} logs in public.user_activity):
  Action Counts: ${JSON.stringify(activityActionCounts)}
  Module Counts: ${JSON.stringify(activityModuleCounts)}

- Trash & Archives (${dbSnapshot.counts.totalArchived} total archived records: ${dbSnapshot.counts.documentsArchive} archived documents, ${dbSnapshot.counts.purchaseOrdersArchive} archived POs, ${dbSnapshot.counts.archivedSuppliers} archived suppliers)

CRITICAL ZERO-FALLBACK & STRICT ACCURACY RULES:
1. NEVER invent, estimate, or use dummy/sample numbers, fake labels, or fictional table rows.
2. EVERY number, metric, chart value, and table row MUST come strictly from the live database snapshot above.
3. If the queried domain/filter has 0 matching records in the database, you MUST return:
   - "hasData": false
   - "chart": { "type": "bar", "labels": [], "datasets": [] }
   - "tableData": { "headers": [...], "rows": [] }
   - "summary" honestly stating that 0 matching records currently exist in the database.
4. Stay strictly within the domain requested (unless the user explicitly asks for a cross-table / multi-table comparison).
5. Return ONLY valid raw JSON (no markdown fences):
{
  "title": "Clear executive title",
  "hasData": true,
  "isOutOfScope": false,
  "warningMessage": "",
  "summary": "Concise executive narrative citing exact numbers from the database snapshot.",
  "insights": ["Key finding 1 with exact numbers", "Key finding 2"],
  "metrics": [
    { "label": "Metric Name", "value": "Exact Value", "change": "Exact context", "changeType": "up" | "down" | "neutral" }
  ],
  "chart": {
    "type": "bar" | "line" | "doughnut" | "pie",
    "labels": [],
    "datasets": [
      { "label": "Series Name", "data": [], "backgroundColor": ["#EC4899"], "borderColor": "#EC4899" }
    ]
  },
  "tableData": {
    "headers": [],
    "rows": []
  },
  "suggestedFollowUps": ["Relevant follow-up 1", "Relevant follow-up 2"]
}`;

        let aiResult: AIChartResult | null = null;

        try {
            const geminiResponse = await generateResponse(systemPrompt);
            if (geminiResponse.success && geminiResponse.content) {
                let cleaned = geminiResponse.content.trim();
                if (cleaned.startsWith("```json")) {
                    cleaned = cleaned.replace(/^```json\s*/, "").replace(/\s*```$/, "");
                } else if (cleaned.startsWith("```")) {
                    cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "");
                }

                const parsed = JSON.parse(cleaned);
                if (parsed && parsed.title && parsed.chart) {
                    const labels = Array.isArray(parsed.chart.labels)
                        ? parsed.chart.labels.map((l: any) => String(l))
                        : [];
                    const datasets = Array.isArray(parsed.chart.datasets)
                        ? parsed.chart.datasets
                              .filter((ds: any) => Array.isArray(ds?.data) && ds.data.length > 0)
                              .map((ds: any) => ({
                                  label: String(ds.label || "Metric"),
                                  data: ds.data.map((v: any) => safeNum(v)),
                                  backgroundColor:
                                      ds.backgroundColor || (parsed.chart.type === "line" ? "#EC4899" : PALETTE),
                                  borderColor:
                                      ds.borderColor || (parsed.chart.type === "line" ? "#EC4899" : undefined),
                                  borderWidth: ds.borderWidth || (parsed.chart.type === "line" ? 2 : 1),
                              }))
                        : [];

                    const tableHeaders = Array.isArray(parsed.tableData?.headers)
                        ? parsed.tableData.headers.map((h: any) => String(h))
                        : [];
                    const tableRows = Array.isArray(parsed.tableData?.rows) ? parsed.tableData.rows : [];
                    const hasChartPoints = labels.length > 0 && datasets.some((d: any) => d.data.length > 0);
                    const computedHasData =
                        parsed.hasData !== undefined
                            ? Boolean(parsed.hasData)
                            : hasChartPoints || tableRows.length > 0;

                    aiResult = {
                        id: `ai-query-${Date.now()}`,
                        prompt,
                        displayMode,
                        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                        title: String(parsed.title),
                        isOutOfScope: Boolean(parsed.isOutOfScope),
                        warningMessage: parsed.warningMessage || undefined,
                        hasData: computedHasData,
                        dataSource: "ai",
                        summary: String(
                            parsed.summary ||
                                (computedHasData
                                    ? "Executive analysis synthesized from current live database records."
                                    : "No matching records were found in the live database.")
                        ),
                        insights: Array.isArray(parsed.insights) ? parsed.insights.map(String) : [],
                        metrics: Array.isArray(parsed.metrics) ? parsed.metrics : [],
                        chart: {
                            type: parsed.chart.type || "bar",
                            labels: computedHasData ? labels : [],
                            datasets: computedHasData ? datasets : [],
                        },
                        tableData: {
                            headers: tableHeaders,
                            rows: tableRows,
                        },
                        suggestedFollowUps: Array.isArray(parsed.suggestedFollowUps)
                            ? parsed.suggestedFollowUps.map(String)
                            : [
                                  "Show inventory low-stock alerts",
                                  "Compare purchase orders by status and supplier",
                              ],
                    };
                }
            }
        } catch (geminiError) {
            console.warn(
                "Gemini query analysis failed or unavailable, using live deterministic database analysis:",
                geminiError
            );
        }

        // 4. Deterministic live database analysis (zero dummy data) when AI is unavailable or unconfigured
        if (!aiResult) {
            aiResult = generateDeterministicAnalysis(prompt, displayMode, domain, dbSnapshot);
        }

        return NextResponse.json({
            success: true,
            result: aiResult,
        });
    } catch (error) {
        console.error("Error in AI Executive Query API:", error);
        return NextResponse.json(
            {
                error: "Failed to generate AI chart and summary",
                details: error instanceof Error ? error.message : "Unknown error",
            },
            { status: 500 }
        );
    }
}

/**
 * Checks if a user prompt is outside the operational scope of the Airship Express database
 * or references an unknown/non-existent database table.
 */
function isOutOfScopeQuery(prompt: string, db: DBSnapshot): { isOutOfScope: boolean; reason: string } {
    const q = prompt.toLowerCase().trim();
    if (!q) return { isOutOfScope: false, reason: "" };

    const forbiddenTopics = [
        "weather",
        "rain",
        "temperature",
        "climate",
        "forecast for tomorrow",
        "recipe",
        "cook",
        "bake",
        "pizza",
        "burger",
        "food recipe",
        "movie",
        "actor",
        "actress",
        "song",
        "music",
        "album",
        "singer",
        "sport",
        "football",
        "basketball",
        "nba",
        "fifa",
        "cricket",
        "super bowl",
        "president",
        "election",
        "politics",
        "senator",
        "congress",
        "horoscope",
        "zodiac",
        "astrology",
        "crypto",
        "bitcoin",
        "ethereum",
        "btc",
        "eth",
        "doge",
        "binance",
        "joke",
        "riddle",
        "poem",
        "story",
        "game",
        "gaming",
        "playstation",
        "xbox",
        "hotel booking",
        "flight ticket",
        "airline ticket",
        "vacation",
    ];

    for (const topic of forbiddenTopics) {
        if (q.includes(topic)) {
            return {
                isOutOfScope: true,
                reason: `The query asks about "${topic}", which is not part of the Airship Express supply chain database.`,
            };
        }
    }

    const KNOWN_TABLE_ALIASES = new Set([
        "appeals",
        "appeal",
        "blocked_devices",
        "documents",
        "document",
        "compliance",
        "contracts",
        "contract",
        "sop",
        "sops",
        "certification",
        "license",
        "files",
        "file",
        "documents_archive",
        "supplier_documents",
        "inventory_items",
        "inventory",
        "stock",
        "stocks",
        "item",
        "items",
        "sku",
        "skus",
        "warehouse",
        "storage",
        "low_stock",
        "stock_in_logs",
        "stock_in",
        "warehouse_damage_incidents",
        "damage_incidents",
        "damage",
        "damages",
        "defects",
        "defect",
        "defective",
        "incident",
        "incidents",
        "supplier_return_requests",
        "supplier_returns",
        "return_requests",
        "returns",
        "rma",
        "supplier_quotations",
        "quotations",
        "quotation",
        "quotes",
        "quote",
        "bids",
        "bid",
        "notifications",
        "notification",
        "alerts",
        "alert",
        "purchase_order_items",
        "purchase_orders",
        "purchase_order",
        "po",
        "pos",
        "orders",
        "order",
        "purchase_orders_archive",
        "purchase_requests",
        "purchase_request",
        "pr",
        "prs",
        "procurement",
        "sessions",
        "session",
        "suppliers",
        "supplier",
        "vendors",
        "vendor",
        "user_activity",
        "activity",
        "activities",
        "activity_logs",
        "audit_logs",
        "security_logs",
        "logs",
        "log",
        "users",
        "user",
        "document_verifications",
        "trash",
        "archive",
        "archives",
    ]);

    const AVAILABLE_TABLES_MSG =
        "Available schema tables: inventory_items, stock_in_logs, warehouse_damage_incidents, supplier_return_requests, purchase_orders, purchase_requests, supplier_quotations, suppliers, supplier_documents, user_activity, and archives.";

    const isDbOverviewQuery =
        q.includes("all table") ||
        q.includes("all the table") ||
        q.includes("database table") ||
        q.includes("databse table") ||
        q.includes("tables in") ||
        q.includes("cross examination") ||
        q.includes("cross-examination") ||
        q.includes("schema") ||
        q.includes("all data") ||
        q.includes("entire database") ||
        q.includes("whole database") ||
        q.includes("every table") ||
        q.includes("list tables") ||
        q.includes("show tables");

    if (isDbOverviewQuery) {
        return { isOutOfScope: false, reason: "" };
    }

    const validDomainKeywords = [
        "inventory",
        "stock",
        "stocks",
        "sku",
        "warehouse",
        "item",
        "items",
        "storage",
        "bin",
        "reorder",
        "packaging",
        "box",
        "material",
        "unit",
        "threshold",
        "reserve",
        "low stock",
        "out of stock",
        "low-stock",
        "out-of-stock",
        "deficit",
        "procurement",
        "purchase",
        "po",
        "supplier",
        "suppliers",
        "vendor",
        "vendors",
        "spend",
        "budget",
        "cost",
        "approval",
        "commitment",
        "price",
        "financial",
        "request",
        "requests",
        "pr",
        "quotation",
        "quotations",
        "quote",
        "quotes",
        "user",
        "activity",
        "log",
        "logs",
        "audit",
        "event",
        "security",
        "login",
        "action",
        "session",
        "role",
        "document",
        "documents",
        "compliance",
        "contract",
        "agreement",
        "file",
        "files",
        "certification",
        "license",
        "legal",
        "sop",
        "trash",
        "archive",
        "deleted",
        "restore",
        "purge",
        "damage",
        "damages",
        "defective",
        "defect",
        "incident",
        "return",
        "returns",
        "rma",
        "replacement",
        "kpi",
        "rate",
        "performance",
        "sla",
        "overview",
        "metric",
        "summary",
        "executive",
        "trend",
        "analytics",
    ];

    if (validDomainKeywords.some((k) => q.includes(k))) {
        return { isOutOfScope: false, reason: "" };
    }

    if (db.suppliers?.some((s: any) => s.name && q.includes(s.name.toLowerCase()))) {
        return { isOutOfScope: false, reason: "" };
    }
    if (db.inventory?.some((i: any) => i.item_name && q.includes(i.item_name.toLowerCase()))) {
        return { isOutOfScope: false, reason: "" };
    }

    for (const alias of KNOWN_TABLE_ALIASES) {
        const aliasRegex = new RegExp(`\\b${alias}\\b`, "i");
        if (aliasRegex.test(q)) {
            return { isOutOfScope: false, reason: "" };
        }
    }

    const UNKNOWN_OR_UNMODELED_TABLES = [
        "employee",
        "employees",
        "staff",
        "hr",
        "salaries",
        "salary",
        "payroll",
        "compensation",
        "benefits",
        "patient",
        "patients",
        "hospital",
        "hospitals",
        "doctor",
        "doctors",
        "nurse",
        "nurses",
        "prescriptions",
        "clinical",
        "medical",
        "vehicle",
        "vehicles",
        "fleet",
        "car",
        "cars",
        "truck",
        "trucks",
        "driver",
        "drivers",
        "flight",
        "flights",
        "airplane",
        "airplanes",
        "hotel",
        "hotels",
        "booking",
        "bookings",
        "bank",
        "banks",
        "bank_accounts",
        "banking",
        "credit_card",
        "credit_cards",
        "wallet",
        "wallets",
        "payment_gateway",
        "campaign",
        "campaigns",
        "marketing",
        "advertisement",
        "advertisements",
        "student",
        "students",
        "school",
        "schools",
        "course",
        "courses",
        "teacher",
        "teachers",
        "subscriber",
        "subscribers",
        "subscription",
        "subscriptions",
    ];

    for (const ext of UNKNOWN_OR_UNMODELED_TABLES) {
        const regex = new RegExp(`\\b${ext}\\b`, "i");
        if (regex.test(q)) {
            return {
                isOutOfScope: true,
                reason: `The table/entity "${ext}" is not part of the Airship Express supply chain schema. ${AVAILABLE_TABLES_MSG}`,
            };
        }
    }

    return {
        isOutOfScope: true,
        reason: `The query "${prompt}" does not reference any known table or operational record in the Airship Express database. ${AVAILABLE_TABLES_MSG}`,
    };
}

function generateDeterministicAnalysis(
    prompt: string,
    displayMode: "chart" | "text" | "both",
    domain: DomainFilter,
    db: DBSnapshot
): AIChartResult {
    const q = prompt.toLowerCase();
    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    // 0. OUT OF SCOPE / SCHEMA CHECK
    const scopeCheck = isOutOfScopeQuery(prompt, db);
    if (scopeCheck.isOutOfScope) {
        const { inventory, userActivity, activeSuppliers, purchaseOrders, documents } = db.counts;
        const domainRows: [string, number, string, string][] = [
            ["Inventory SKUs", inventory, inventory > 0 ? "Active" : "No Data", "Show stock levels and low-stock alerts"],
            ["User Activity Logs", userActivity, userActivity > 0 ? "Active" : "No Data", "Analyze recent user activity logs"],
            ["Compliance Documents", documents, documents > 0 ? "Active" : "No Data", "Audit compliance documents by type"],
            ["Purchase Orders", purchaseOrders, purchaseOrders > 0 ? "Active" : "No Data", "Compare purchase orders by status and supplier"],
            ["Suppliers", activeSuppliers, activeSuppliers > 0 ? "Active" : "No Data", "Analyze approved suppliers by category"],
        ];

        const hasAnyRecords = inventory + userActivity + activeSuppliers + purchaseOrders + documents > 0;

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Out of Scope: Unknown Table or Domain",
            isOutOfScope: true,
            hasData: hasAnyRecords,
            dataSource: "database",
            warningMessage: scopeCheck.reason,
            summary: `The prompt "${prompt}" references an entity outside the Airship Express supply chain database schema. Select one of the available live database modules below to inspect real records.`,
            insights: [
                "No matching tables or columns exist for the requested term.",
                "Available live tables: inventory_items, suppliers, purchase_orders, purchase_requests, supplier_documents, warehouse_damage_incidents, supplier_return_requests, user_activity, and archives.",
            ],
            metrics: [
                { label: "Query Status", value: "Out of Scope", change: "Unmatched", changeType: "down" },
                { label: "Inventory SKUs", value: inventory, change: "Live DB", changeType: "neutral" },
                { label: "Purchase Orders", value: purchaseOrders, change: "Live DB", changeType: "neutral" },
            ],
            chart: hasAnyRecords
                ? {
                      type: "bar",
                      labels: ["Inventory SKUs", "Activity Logs", "Suppliers", "Purchase Orders", "Documents"],
                      datasets: [
                          {
                              label: "Live Database Records",
                              data: [inventory, userActivity, activeSuppliers, purchaseOrders, documents],
                              backgroundColor: ["#EC4899", "#8B5CF6", "#10B981", "#6366F1", "#06B6D4"],
                          },
                      ],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Supported Domain", "Live Records", "Status", "Example Query"],
                rows: domainRows,
            },
            suggestedFollowUps: [
                "Show inventory stock unit distribution and low stock items across categories.",
                "Analyze recent user activity logs and system security events.",
                "Audit all active and archived compliance documents by type and supplier.",
                "Compare purchase orders by status, supplier, and total amount.",
            ],
        };
    }

    // 1. MULTI-TABLE CROSS-DOMAIN SYNTHESIS
    const isMultiTableQuery =
        q.includes("different table") ||
        q.includes("multiple table") ||
        q.includes("across table") ||
        q.includes("cross table") ||
        q.includes("cross-table") ||
        q.includes("all table") ||
        q.includes("all the table") ||
        q.includes("database table") ||
        q.includes("tables in") ||
        q.includes("cross examination") ||
        q.includes("cross-examination") ||
        q.includes("compare table") ||
        q.includes("table comparison") ||
        q.includes("combine table") ||
        q.includes("in 1 chart") ||
        q.includes("in one chart") ||
        q.includes("schema") ||
        q.includes("all data") ||
        q.includes("entire database") ||
        q.includes("whole database") ||
        q.includes("every table") ||
        (q.includes("compare") && (q.includes("inventory") || q.includes("documents")) && q.includes("suppliers"));

    if (isMultiTableQuery) {
        const c = db.counts;
        const tableRows: [string, number, string, string, string][] = [
            ["inventory_items", c.inventory, "Warehouse SKUs", "Stock & Thresholds", c.inventory > 0 ? "Active" : "No Data"],
            ["suppliers", c.activeSuppliers, "Active Vendors", "Sourcing & Contracts", c.activeSuppliers > 0 ? "Active" : "No Data"],
            ["purchase_orders", c.purchaseOrders, "Purchase Orders", "Spend & Fulfillment", c.purchaseOrders > 0 ? "Active" : "No Data"],
            ["purchase_requests", c.purchaseRequests, "Requisitions", "Internal Requests", c.purchaseRequests > 0 ? "Active" : "No Data"],
            ["supplier_documents", c.documents, "Compliance Files", "Receipts & Contracts", c.documents > 0 ? "Active" : "No Data"],
            ["warehouse_damage_incidents", c.damageIncidents, "Damage Incidents", "Quality Control", c.damageIncidents > 0 ? "Active" : "No Data"],
            ["user_activity", c.userActivity, "Activity Logs", "Audit Trail", c.userActivity > 0 ? "Active" : "No Data"],
            ["archives (trash + suppliers)", c.totalArchived, "Archived Records", "Soft-Deleted Bin", c.totalArchived > 0 ? "Staged" : "Empty"],
        ];

        const recordCounts = tableRows.map((r) => r[1]);
        const totalRecords = recordCounts.reduce((a, b) => a + b, 0);
        const hasData = totalRecords > 0;

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Multi-Table Live Database Synthesis",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live cross-table scan across ${tableRows.length} Supabase supply chain tables shows ${totalRecords.toLocaleString()} total records: ${c.inventory} inventory SKUs, ${c.activeSuppliers} active suppliers, ${c.purchaseOrders} purchase orders, ${c.purchaseRequests} purchase requests, ${c.documents} compliance documents, ${c.damageIncidents} damage incidents, ${c.userActivity} activity logs, and ${c.totalArchived} archived items.`
                : "No records currently exist across the queried supply chain database tables.",
            insights: hasData
                ? [
                      `Inventory (${c.inventory} SKUs) and Suppliers (${c.activeSuppliers} active) support ${c.purchaseOrders} purchase orders and ${c.purchaseRequests} requisitions.`,
                      `${c.documents} active supplier compliance documents and ${c.totalArchived} archived records are currently tracked.`,
                  ]
                : ["All inspected database tables currently contain 0 records."],
            metrics: [
                { label: "Tables Scanned", value: `${tableRows.length} Tables`, change: "Live DB", changeType: "neutral" },
                { label: "Total Live Records", value: totalRecords.toLocaleString(), change: hasData ? "Synced" : "Empty", changeType: hasData ? "up" : "neutral" },
                { label: "Populated Tables", value: `${tableRows.filter((r) => r[1] > 0).length} / ${tableRows.length}`, change: "Live count", changeType: "neutral" },
            ],
            chart: hasData
                ? {
                      type: "bar",
                      labels: tableRows.map((r) => r[0]),
                      datasets: [
                          {
                              label: "Live Row Count",
                              data: recordCounts,
                              backgroundColor: ["#EC4899", "#6366F1", "#10B981", "#F59E0B", "#06B6D4", "#EF4444", "#8B5CF6", "#64748B"],
                          },
                      ],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Database Table", "Live Rows", "Entity", "Domain", "State"],
                rows: tableRows,
            },
            suggestedFollowUps: [
                "Show inventory stock unit distribution and low stock items across categories.",
                "Compare purchase orders by status, supplier, and total amount.",
            ],
        };
    }

    // 2. DEFECTS, DAMAGES & SUPPLIER RETURNS
    if (
        domain === "defects" ||
        q.includes("defect") ||
        q.includes("damage") ||
        q.includes("incident") ||
        q.includes("return") ||
        q.includes("rma") ||
        q.includes("replacement")
    ) {
        const incidents = db.damageIncidents;
        const returns = db.supplierReturns;
        const totalIncidents = db.counts.damageIncidents;
        const totalReturns = db.counts.supplierReturns;
        const totalDefectiveUnits = incidents.reduce((sum, i) => sum + safeNum(i.quantity), 0);

        const statusCounts: Record<string, number> = {};
        incidents.forEach((inc) => {
            const st = (inc.status || "Reported").trim();
            statusCounts[st] = (statusCounts[st] || 0) + 1;
        });

        const labels = Object.keys(statusCounts);
        const dataVals = Object.values(statusCounts);
        const hasData = totalIncidents > 0 || totalReturns > 0;

        const rows = incidents.map((inc) => [
            inc.incident_number || inc.id?.slice(0, 8) || "—",
            inc.item_name || inc.item_code || "Unspecified Item",
            inc.supplier_name || "Unassigned",
            safeNum(inc.quantity),
            inc.severity || "Unspecified",
            inc.status || "Reported",
            formatDateShort(inc.reported_at || inc.created_at),
        ]);

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Defective Items, Damage Incidents & Returns Audit",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live database scan found ${totalIncidents} warehouse damage incident(s) affecting ${totalDefectiveUnits.toLocaleString()} unit(s), alongside ${totalReturns} supplier return request(s).`
                : "No warehouse damage incidents or supplier return requests are currently recorded in the database.",
            insights: hasData
                ? [
                      `${totalIncidents} incident report(s) totaling ${totalDefectiveUnits.toLocaleString()} defective unit(s).`,
                      `${totalReturns} supplier return/replacement request(s) logged.`,
                  ]
                : ["Zero damage incidents and zero supplier return requests recorded."],
            metrics: [
                { label: "Damage Incidents", value: totalIncidents, change: "Live DB", changeType: totalIncidents > 0 ? "down" : "neutral" },
                { label: "Defective Units", value: totalDefectiveUnits.toLocaleString(), change: "Reported qty", changeType: totalDefectiveUnits > 0 ? "down" : "neutral" },
                { label: "Supplier Returns", value: totalReturns, change: "RMA requests", changeType: "neutral" },
            ],
            chart:
                labels.length > 0
                    ? {
                          type: "doughnut",
                          labels,
                          datasets: [{ label: "Incidents by Status", data: dataVals, backgroundColor: PALETTE.slice(0, labels.length) }],
                      }
                    : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Incident #", "Item", "Supplier", "Defective Qty", "Severity", "Status", "Reported Date"],
                rows,
            },
            suggestedFollowUps: [
                "Compare purchase orders by status, supplier, and total amount.",
                "Analyze approved suppliers by business category and location.",
            ],
        };
    }

    // 3. USER ACTIVITY & SECURITY LOGS
    if (
        domain === "user-activity" ||
        q.includes("activity") ||
        q.includes("user") ||
        q.includes("log") ||
        q.includes("audit") ||
        q.includes("security") ||
        q.includes("session")
    ) {
        const actionCounts: Record<string, number> = {};
        db.userActivity.forEach((act: any) => {
            const a = (act.action || act.module || "System Event").trim();
            actionCounts[a] = (actionCounts[a] || 0) + 1;
        });

        const sortedEntries = Object.entries(actionCounts).sort((a, b) => b[1] - a[1]);
        const labels = sortedEntries.map(([k]) => k);
        const dataVals = sortedEntries.map(([, v]) => v);
        const totalLogs = db.counts.userActivity;
        const hasData = totalLogs > 0;

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "User Activity & Security Event Audit",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live audit of public.user_activity found ${totalLogs.toLocaleString()} recorded event(s) across ${labels.length} distinct action type(s). Most frequent operation: "${labels[0]}" (${dataVals[0]} event(s)).`
                : "No user activity logs currently exist in public.user_activity.",
            insights: hasData
                ? [
                      `Total recorded events: ${totalLogs.toLocaleString()}.`,
                      `Top action: ${labels[0]} (${dataVals[0]} occurrence(s)).`,
                  ]
                : ["0 activity log records found in public.user_activity."],
            metrics: [
                { label: "Total Audit Events", value: totalLogs.toLocaleString(), change: "Live DB", changeType: hasData ? "up" : "neutral" },
                { label: "Distinct Actions", value: labels.length, change: hasData ? "Recorded" : "Empty", changeType: "neutral" },
                { label: "Latest Event", value: hasData ? formatDateShort(db.userActivity[0]?.created_at) : "None", change: "Timestamp", changeType: "neutral" },
            ],
            chart: hasData
                ? {
                      type: "bar",
                      labels,
                      datasets: [{ label: "Recorded Operations", data: dataVals, backgroundColor: "#8B5CF6" }],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Action Type", "Events Logged", "Share %"],
                rows: labels.map((t, i) => [t, dataVals[i], `${totalLogs > 0 ? Math.round((dataVals[i] / totalLogs) * 100) : 0}%`]),
            },
            suggestedFollowUps: [
                "Audit all active and archived compliance documents by type and supplier.",
                "Show inventory stock unit distribution and low stock items across categories.",
            ],
        };
    }

    // 4. DOCUMENTS & COMPLIANCE
    if (
        domain === "documents" ||
        q.includes("document") ||
        q.includes("doc") ||
        q.includes("compliance") ||
        q.includes("certificate") ||
        q.includes("file") ||
        q.includes("policy") ||
        q.includes("receipt") ||
        q.includes("contract")
    ) {
        const activeDocs = db.documents;
        const archivedDocs = db.trash.documents;
        const totalActive = db.counts.documents;
        const totalArchived = db.counts.documentsArchive;
        const totalAll = totalActive + totalArchived;

        const classificationCounts: Record<string, number> = {};
        activeDocs.forEach((d: any) => {
            const dt = (d.extracted?.document_type || d.document_type || "Uncategorized").trim();
            classificationCounts[dt] = (classificationCounts[dt] || 0) + 1;
        });

        const labels = Object.keys(classificationCounts);
        const dataVals = Object.values(classificationCounts);
        const hasData = totalAll > 0;

        const tableRows: (string | number)[][] = [
            ...activeDocs.map((d: any) => [
                d.title || d.file_name || "Untitled Document",
                d.file_name || "—",
                d.extracted?.document_type || d.document_type || "—",
                d.supplier || d.extracted?.vendor_name || "Unassigned",
                d.po_number || "—",
                "Active",
            ]),
            ...archivedDocs.map((d: any) => [
                d.title || d.file_name || "Archived Document",
                d.file_name || "—",
                d.extracted?.document_type || d.document_type || "—",
                d.supplier || d.extracted?.vendor_name || "Unassigned",
                d.po_number || "—",
                "Archived",
            ]),
        ];

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Compliance & Supplier Documents Repository Audit",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live scan of public.supplier_documents and public.documents_archive found ${totalActive} active document(s) and ${totalArchived} archived record(s) (${totalAll} total).`
                : "No compliance or supplier documents currently exist in public.supplier_documents or public.documents_archive.",
            insights: hasData
                ? [
                      `${totalActive} active document(s) in supplier_documents across ${labels.length} classification(s).`,
                      `${totalArchived} archived document(s) in documents_archive.`,
                  ]
                : ["0 active and 0 archived documents found."],
            metrics: [
                { label: "Active Documents", value: totalActive, change: "Live DB", changeType: totalActive > 0 ? "up" : "neutral" },
                { label: "Archived Files", value: totalArchived, change: totalArchived > 0 ? "In Archive" : "None", changeType: "neutral" },
                { label: "Document Types", value: labels.length, change: "Tracked", changeType: "neutral" },
            ],
            chart:
                labels.length > 0
                    ? {
                          type: "doughnut",
                          labels,
                          datasets: [{ label: "Active Documents", data: dataVals, backgroundColor: PALETTE.slice(0, labels.length) }],
                      }
                    : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Document Title", "File Name", "Type", "Supplier", "PO #", "Status"],
                rows: tableRows,
            },
            suggestedFollowUps: [
                "Analyze approved suppliers by business category and location.",
                "Check trash and archived records across all modules.",
            ],
        };
    }

    // 5. TRASH & ARCHIVES
    if (domain === "trash" || q.includes("trash") || q.includes("archive") || q.includes("deleted") || q.includes("restore") || q.includes("purge")) {
        const breakdown = [
            { label: "Documents Archive", count: db.counts.documentsArchive },
            { label: "Purchase Orders Archive", count: db.counts.purchaseOrdersArchive },
            { label: "Archived Suppliers", count: db.counts.archivedSuppliers },
        ];
        const totalArchived = db.counts.totalArchived;
        const hasData = totalArchived > 0;
        const nonZero = breakdown.filter((b) => b.count > 0);

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Archives & Trash Repository Inspection",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live archive check found ${totalArchived} archived record(s): ${db.counts.documentsArchive} in documents_archive, ${db.counts.purchaseOrdersArchive} in purchase_orders_archive, and ${db.counts.archivedSuppliers} archived supplier(s).`
                : "All archive repositories are currently empty (0 archived documents, 0 archived purchase orders, and 0 archived suppliers).",
            insights: hasData
                ? breakdown.map((b) => `${b.label}: ${b.count} record(s).`)
                : ["Zero archived records across documents_archive, purchase_orders_archive, and suppliers."],
            metrics: [
                { label: "Total Archived", value: totalArchived, change: totalArchived === 0 ? "Empty" : "Staged", changeType: "neutral" },
                { label: "Archived Docs", value: db.counts.documentsArchive, change: "documents_archive", changeType: "neutral" },
                { label: "Archived Suppliers", value: db.counts.archivedSuppliers, change: "is_archived = true", changeType: "neutral" },
            ],
            chart: hasData
                ? {
                      type: "bar",
                      labels: nonZero.map((b) => b.label),
                      datasets: [{ label: "Archived Count", data: nonZero.map((b) => b.count), backgroundColor: "#EC4899" }],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Archival Repository", "Archived Records", "State"],
                rows: breakdown.map((b) => [b.label, b.count, b.count > 0 ? "Staged in Archive" : "Empty"]),
            },
            suggestedFollowUps: [
                "Show inventory stock unit distribution and low stock items across categories.",
                "Audit all active and archived compliance documents by type and supplier.",
            ],
        };
    }

    // 6. LOW-STOCK & OUT-OF-STOCK INVENTORY
    const isLowOrOutOfStockQuery =
        q.includes("low stock") ||
        q.includes("out of stock") ||
        q.includes("out of stocks") ||
        q.includes("low-stock") ||
        q.includes("out-of-stock") ||
        q.includes("deficit") ||
        q.includes("reorder") ||
        (q.includes("stock") && (q.includes("low") || q.includes("zero") || q.includes("empty") || q.includes("critical") || q.includes("depleted")));

    if (isLowOrOutOfStockQuery) {
        const inventory = db.inventory;
        const deficitItems = inventory.filter((i: any) => {
            const stock = safeNum(i.current_stock);
            const min = getMinThreshold(i);
            return stock <= 0 || (min > 0 && stock <= min);
        });

        const outOfStockItems = deficitItems.filter((i: any) => safeNum(i.current_stock) <= 0);
        const lowStockItems = deficitItems.filter((i: any) => safeNum(i.current_stock) > 0);
        const healthyCount = Math.max(0, inventory.length - deficitItems.length);
        const hasDeficits = deficitItems.length > 0;

        const labels = deficitItems.map((i: any) => i.item_name || i.item_code || "Item");
        const currentVals = deficitItems.map((i: any) => safeNum(i.current_stock));
        const minVals = deficitItems.map((i: any) => getMinThreshold(i));

        const rows = deficitItems.map((i: any) => {
            const stock = safeNum(i.current_stock);
            const min = getMinThreshold(i);
            return [
                i.item_name || "—",
                i.item_code || "—",
                i.category || "Uncategorized",
                stock,
                min,
                stock <= 0 ? "OUT OF STOCK" : "LOW STOCK",
            ];
        });

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Low-Stock & Out-of-Stock Inventory Alerts",
            hasData: hasDeficits,
            dataSource: "database",
            summary:
                inventory.length === 0
                    ? "No inventory items exist in public.inventory_items."
                    : hasDeficits
                      ? `Live scan of ${inventory.length} SKU(s) detected ${deficitItems.length} item(s) at or below minimum stock thresholds (${outOfStockItems.length} out of stock, ${lowStockItems.length} low stock).`
                      : `All ${inventory.length} catalogued SKU(s) in public.inventory_items are currently above their minimum safety thresholds (0 low-stock or out-of-stock alerts).`,
            insights:
                inventory.length === 0
                    ? ["0 inventory SKUs found in public.inventory_items."]
                    : hasDeficits
                      ? [
                            `${outOfStockItems.length} SKU(s) have 0 usable stock balance.`,
                            `${lowStockItems.length} SKU(s) are at or below minimum safety stock.`,
                        ]
                      : [`100% of ${inventory.length} tracked SKUs have healthy stock levels.`],
            metrics: [
                { label: "Out of Stock", value: `${outOfStockItems.length} SKUs`, change: outOfStockItems.length > 0 ? "Critical" : "Clear", changeType: outOfStockItems.length > 0 ? "down" : "up" },
                { label: "Low Stock Alert", value: `${lowStockItems.length} SKUs`, change: lowStockItems.length > 0 ? "Reorder" : "Clear", changeType: lowStockItems.length > 0 ? "down" : "up" },
                { label: "Healthy SKUs", value: `${healthyCount} SKUs`, change: `of ${inventory.length}`, changeType: "neutral" },
            ],
            chart: hasDeficits
                ? {
                      type: "bar",
                      labels,
                      datasets: [
                          { label: "Current Stock", data: currentVals, backgroundColor: "#EC4899" },
                          { label: "Minimum Threshold", data: minVals, backgroundColor: "#6366F1" },
                      ],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Item Name", "SKU / Code", "Category", "Current Stock", "Min Threshold", "Status"],
                rows,
            },
            suggestedFollowUps: [
                "Show inventory stock unit distribution and low stock items across categories.",
                "Compare purchase orders by status, supplier, and total amount.",
            ],
        };
    }

    // 7. INVENTORY & STOCK LEVEL FOCUS
    if (domain === "inventory" || q.includes("inventory") || q.includes("stock") || q.includes("sku") || q.includes("warehouse") || q.includes("item")) {
        const catStock: Record<string, number> = {};
        const catSkuCount: Record<string, number> = {};
        let lowStockCount = 0;
        let outOfStockCount = 0;
        let totalUnits = 0;
        let totalValuation = 0;

        db.inventory.forEach((i: any) => {
            const cat = (i.category || "Uncategorized").trim();
            const stock = safeNum(i.current_stock);
            const min = getMinThreshold(i);
            const price = safeNum(i.purchase_price);
            catStock[cat] = (catStock[cat] || 0) + stock;
            catSkuCount[cat] = (catSkuCount[cat] || 0) + 1;
            totalUnits += stock;
            totalValuation += stock * price;
            if (stock <= 0) outOfStockCount++;
            else if (min > 0 && stock <= min) lowStockCount++;
        });

        const labels = Object.keys(catStock);
        const dataVals = Object.values(catStock);
        const totalSkus = db.counts.inventory;
        const hasData = totalSkus > 0;

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Inventory Stock & Category Distribution",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live audit of ${totalSkus} catalogued SKU(s) in public.inventory_items shows ${totalUnits.toLocaleString()} usable units valued at ₱${totalValuation.toLocaleString()}. Alerts: ${outOfStockCount} out-of-stock and ${lowStockCount} low-stock item(s).`
                : "No inventory items are currently catalogued in public.inventory_items.",
            insights: hasData
                ? [
                      `${totalSkus} SKU(s) across ${labels.length} category(ies).`,
                      `${outOfStockCount + lowStockCount} SKU(s) require restocking (${outOfStockCount} out-of-stock, ${lowStockCount} low-stock).`,
                  ]
                : ["0 inventory records found in public.inventory_items."],
            metrics: [
                { label: "Total SKUs", value: totalSkus, change: "Live DB", changeType: "neutral" },
                { label: "Total Stock Units", value: totalUnits.toLocaleString(), change: `₱${totalValuation.toLocaleString()}`, changeType: hasData ? "up" : "neutral" },
                { label: "Stock Alerts", value: outOfStockCount + lowStockCount, change: outOfStockCount + lowStockCount > 0 ? "Action needed" : "Healthy", changeType: outOfStockCount + lowStockCount > 0 ? "down" : "up" },
            ],
            chart: hasData
                ? {
                      type: "bar",
                      labels,
                      datasets: [{ label: "Available Stock Units", data: dataVals, backgroundColor: "#EC4899" }],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Category", "SKUs", "Stock Balance"],
                rows: labels.map((c, idx) => [c, catSkuCount[c] || 0, dataVals[idx]]),
            },
            suggestedFollowUps: [
                "Show low-stock and out-of-stock inventory alerts",
                "Compare purchase orders by status, supplier, and total amount.",
            ],
        };
    }

    // 8. PROCUREMENT: PURCHASE ORDERS VS PURCHASE REQUESTS
    if (
        domain === "procurement" ||
        q.includes("procurement") ||
        q.includes("purchase") ||
        q.includes("requisition") ||
        q.includes("spend") ||
        q.includes("quotation") ||
        q.includes("quote") ||
        /\bpo\b|\bpos\b|\bpr\b|\bprs\b/.test(q)
    ) {
        const isPRFocus =
            (q.includes("purchase request") || q.includes("requisition") || /\bpr\b|\bprs\b/.test(q)) &&
            !q.includes("purchase order") &&
            !/\bpo\b|\bpos\b/.test(q);

        if (isPRFocus) {
            const prs = db.purchaseRequests;
            const statusCounts: Record<string, number> = {};
            prs.forEach((pr: any) => {
                const st = (pr.status || "Pending").trim();
                statusCounts[st] = (statusCounts[st] || 0) + 1;
            });
            const labels = Object.keys(statusCounts);
            const dataVals = Object.values(statusCounts);
            const hasData = db.counts.purchaseRequests > 0;
            const totalEst = prs.reduce((s, p) => s + getPREstimatedAmount(p), 0);

            return {
                id: `ai-query-${Date.now()}`,
                prompt,
                displayMode,
                timestamp: nowTime,
                title: "Purchase Requests Status & Requisition Audit",
                hasData,
                dataSource: "database",
                summary: hasData
                    ? `Live scan of public.purchase_requests found ${db.counts.purchaseRequests} requisition(s) across ${labels.length} status group(s), alongside ${db.counts.purchaseOrders} issued/tracked purchase order(s).`
                    : "No purchase requests currently exist in public.purchase_requests.",
                insights: hasData
                    ? [
                          `Total requisitions: ${db.counts.purchaseRequests}.`,
                          `Pending requisitions: ${statusCounts["Pending"] || 0}.`,
                      ]
                    : ["0 records found in public.purchase_requests."],
                metrics: [
                    { label: "Total Requisitions", value: db.counts.purchaseRequests, change: "Live DB", changeType: "neutral" },
                    { label: "Pending Requests", value: statusCounts["Pending"] || 0, change: "Awaiting action", changeType: (statusCounts["Pending"] || 0) > 0 ? "down" : "up" },
                    { label: "Estimated Value", value: `₱${totalEst.toLocaleString()}`, change: `${db.counts.purchaseOrders} POs`, changeType: "neutral" },
                ],
                chart: hasData
                    ? {
                          type: "bar",
                          labels,
                          datasets: [{ label: "Purchase Requests", data: dataVals, backgroundColor: PALETTE.slice(0, labels.length) }],
                      }
                    : { type: "bar", labels: [], datasets: [] },
                tableData: {
                    headers: ["Request #", "Department", "Requested By", "Priority", "Status", "Date"],
                    rows: prs.map((p: any) => [
                        p.request_number || p.id?.slice(0, 12) || "—",
                        p.department || "—",
                        p.requested_by || "—",
                        p.priority || "Normal",
                        p.status || "Pending",
                        formatDateShort(p.created_at),
                    ]),
                },
                suggestedFollowUps: [
                    "Compare purchase orders by status, supplier, and total amount.",
                    "Analyze approved suppliers by business category and location.",
                ],
            };
        }

        // Default Procurement -> Purchase Orders Spend & Status Breakdown
        const pos = db.purchaseOrders;
        const totalPOs = db.counts.purchaseOrders;
        const totalSpend = pos.reduce((sum, p) => sum + safeNum(p.total_amount), 0);
        const statusCounts: Record<string, number> = {};
        const statusSpend: Record<string, number> = {};
        pos.forEach((po: any) => {
            const st = (po.status || "Pending").trim();
            statusCounts[st] = (statusCounts[st] || 0) + 1;
            statusSpend[st] = (statusSpend[st] || 0) + safeNum(po.total_amount);
        });

        const labels = Object.keys(statusCounts);
        const countVals = Object.values(statusCounts);
        const spendVals = labels.map((st) => statusSpend[st] || 0);
        const hasData = totalPOs > 0;

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Purchase Orders Spend & Status Analysis",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live audit of public.purchase_orders found ${totalPOs} purchase order(s) totaling ₱${totalSpend.toLocaleString()} across ${labels.length} status category(ies).`
                : "No purchase orders currently exist in public.purchase_orders.",
            insights: hasData
                ? [
                      `${totalPOs} total purchase order(s) with ₱${totalSpend.toLocaleString()} cumulative value.`,
                      `Related requisitions in public.purchase_requests: ${db.counts.purchaseRequests}.`,
                  ]
                : ["0 purchase orders recorded in public.purchase_orders."],
            metrics: [
                { label: "Total Purchase Orders", value: totalPOs, change: "Live DB", changeType: "neutral" },
                { label: "Cumulative PO Spend", value: `₱${totalSpend.toLocaleString()}`, change: "Actual total_amount", changeType: hasData ? "up" : "neutral" },
                { label: "Purchase Requests", value: db.counts.purchaseRequests, change: "Requisitions", changeType: "neutral" },
            ],
            chart: hasData
                ? {
                      type: "bar",
                      labels,
                      datasets: [
                          { label: "PO Count", data: countVals, backgroundColor: "#6366F1" },
                          { label: "Total Amount (₱)", data: spendVals, backgroundColor: "#EC4899" },
                      ],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["PO #", "Supplier", "Amount (₱)", "Status", "Financial", "Admin", "Date"],
                rows: pos.map((po: any) => [
                    po.po_number || po.id?.slice(0, 10) || "—",
                    po.supplier_name || "—",
                    `₱${safeNum(po.total_amount).toLocaleString()}`,
                    po.status || "Pending",
                    po.financial_approval || "Pending",
                    po.admin_approval || "Pending",
                    formatDateShort(po.created_at),
                ]),
            },
            suggestedFollowUps: [
                "Show purchase requests by status and department",
                "Analyze approved suppliers by business category and location.",
            ],
        };
    }

    // 9. SUPPLIERS & VENDORS
    if (domain === "suppliers" || q.includes("supplier") || q.includes("vendor") || q.includes("partner")) {
        const suppliers = db.suppliers;
        const catCounts: Record<string, number> = {};
        suppliers.forEach((s: any) => {
            const cat = (s.category || "Uncategorized").trim();
            catCounts[cat] = (catCounts[cat] || 0) + 1;
        });

        const labels = Object.keys(catCounts);
        const dataVals = Object.values(catCounts);
        const totalSuppliers = db.counts.activeSuppliers;
        const hasData = totalSuppliers > 0;

        return {
            id: `ai-query-${Date.now()}`,
            prompt,
            displayMode,
            timestamp: nowTime,
            title: "Active Suppliers & Category Breakdown",
            hasData,
            dataSource: "database",
            summary: hasData
                ? `Live scan of public.suppliers found ${totalSuppliers} non-archived supplier(s) across ${labels.length} category(ies)${db.counts.archivedSuppliers > 0 ? ` (plus ${db.counts.archivedSuppliers} archived)` : ""}.`
                : "No active suppliers currently exist in public.suppliers.",
            insights: hasData
                ? [
                      `${totalSuppliers} active supplier partner(s) registered.`,
                      `Spanning ${labels.length} business category(ies).`,
                  ]
                : ["0 active suppliers found in public.suppliers."],
            metrics: [
                { label: "Active Suppliers", value: totalSuppliers, change: "Live DB", changeType: hasData ? "up" : "neutral" },
                { label: "Categories", value: labels.length, change: "Distinct", changeType: "neutral" },
                { label: "Archived Suppliers", value: db.counts.archivedSuppliers, change: "is_archived", changeType: "neutral" },
            ],
            chart: hasData
                ? {
                      type: "pie",
                      labels,
                      datasets: [{ label: "Suppliers Count", data: dataVals, backgroundColor: PALETTE.slice(0, labels.length) }],
                  }
                : { type: "bar", labels: [], datasets: [] },
            tableData: {
                headers: ["Supplier Name", "Category", "Location", "Status"],
                rows: suppliers.map((s: any) => [
                    s.name || "—",
                    s.category || "Uncategorized",
                    s.location || "—",
                    s.is_active === false ? "Inactive" : "Active",
                ]),
            },
            suggestedFollowUps: [
                "Audit all active and archived compliance documents by type and supplier.",
                "Compare purchase orders by status, supplier, and total amount.",
            ],
        };
    }

    // 10. DEFAULT LIVE EXECUTIVE OVERVIEW (ZERO FALLBACK NUMBERS)
    const c = db.counts;
    const overviewItems = [
        { label: "User Activity Logs", count: c.userActivity, status: c.userActivity > 0 ? "Active" : "Empty" },
        { label: "Active Suppliers", count: c.activeSuppliers, status: c.activeSuppliers > 0 ? "Active" : "Empty" },
        { label: "Inventory SKUs", count: c.inventory, status: c.inventory > 0 ? "Active" : "Empty" },
        { label: "Purchase Orders", count: c.purchaseOrders, status: c.purchaseOrders > 0 ? "Active" : "Empty" },
        { label: "Compliance Documents", count: c.documents, status: c.documents > 0 ? "Active" : "Empty" },
    ];
    const totalOverviewCount = overviewItems.reduce((sum, x) => sum + x.count, 0);
    const hasData = totalOverviewCount > 0;

    return {
        id: `ai-query-${Date.now()}`,
        prompt,
        displayMode,
        timestamp: nowTime,
        title: "Supply Chain Live Database Asset Overview",
        hasData,
        dataSource: "database",
        summary: hasData
            ? `Live overview of Airship Express database records: ${c.inventory} inventory SKUs, ${c.activeSuppliers} active suppliers, ${c.purchaseOrders} purchase orders, ${c.documents} compliance documents, and ${c.userActivity} activity logs.`
            : "No operational records currently exist across the inspected supply chain database tables.",
        insights: hasData
            ? overviewItems.map((o) => `${o.label}: ${o.count.toLocaleString()} live record(s).`)
            : ["All inspected database tables currently hold 0 records."],
        metrics: [
            { label: "Inventory SKUs", value: c.inventory, change: "Live DB", changeType: "neutral" },
            { label: "Active Suppliers", value: c.activeSuppliers, change: "Live DB", changeType: "neutral" },
            { label: "Purchase Orders", value: c.purchaseOrders, change: "Live DB", changeType: "neutral" },
        ],
        chart: hasData
            ? {
                  type: "bar",
                  labels: overviewItems.map((o) => o.label),
                  datasets: [
                      {
                          label: "Live Database Records",
                          data: overviewItems.map((o) => o.count),
                          backgroundColor: ["#8B5CF6", "#6366F1", "#EC4899", "#10B981", "#06B6D4"],
                      },
                  ],
              }
            : { type: "bar", labels: [], datasets: [] },
        tableData: {
            headers: ["Domain Asset", "Live Records", "State"],
            rows: overviewItems.map((o) => [o.label, o.count, o.status]),
        },
        suggestedFollowUps: [
            "Show inventory stock unit distribution and low stock items across categories.",
            "Compare purchase orders by status, supplier, and total amount.",
            "Analyze approved suppliers by business category and location.",
        ],
    };
}
