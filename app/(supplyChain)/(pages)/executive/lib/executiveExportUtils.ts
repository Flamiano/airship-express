import Chart from "chart.js/auto";
import { ExecutiveDataPayload } from "../hooks/useExecutiveData";
import { EXECUTIVE_BRAND, loadBrandLogoDataUrl } from "./executiveBrand";

export type ExecutiveExportScope = 'all' | 'overview' | 'operations' | 'kpis' | 'forecast' | 'reports';

export interface ExecutiveExportOptions {
    scope: ExecutiveExportScope;
    format: 'pdf' | 'word' | 'excel';
    includeCharts: boolean;
    chartCanvases?: {
        inventoryCanvas?: HTMLCanvasElement | null;
        procurementCanvas?: HTMLCanvasElement | null;
        statusCanvas?: HTMLCanvasElement | null;
        forecastCanvas?: HTMLCanvasElement | null;
    };
}

/**
 * Renders an offscreen Chart.js chart directly to a crisp base64 PNG.
 * Sets a solid white background (#ffffff) so the chart displays beautifully in PDF and Word exports.
 */
function renderOffscreenChart(config: any, width = 720, height = 240): string | null {
    if (typeof window === 'undefined' || typeof document === 'undefined') return null;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);

        const chart = new Chart(ctx, {
            ...config,
            options: {
                ...config.options,
                responsive: false,
                animation: false,
            },
            plugins: [
                {
                    id: 'custom_canvas_background_color',
                    beforeDraw: (c) => {
                        const { ctx: cCtx, width: w, height: h } = c;
                        cCtx.save();
                        cCtx.fillStyle = '#ffffff';
                        cCtx.fillRect(0, 0, w, h);
                        cCtx.restore();
                    },
                },
                ...(config.plugins || []),
            ],
        });

        const dataUrl = chart.toBase64Image('image/png', 1.0);
        chart.destroy();
        return dataUrl;
    } catch (err) {
        console.error('Error rendering offscreen chart for export:', err);
        return null;
    }
}

function escapeHtml(val: unknown): string {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatNum(val: any): string {
    const n = Number(val);
    if (isNaN(n)) return escapeHtml(val || '0');
    return n.toLocaleString('en-US');
}

function formatCurrency(val: any): string {
    const n = Number(val);
    if (isNaN(n)) return '₱0';
    return `₱${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function formatDateLabel(raw: any): string {
    if (!raw) return '—';
    const d = new Date(raw);
    if (isNaN(d.getTime())) return escapeHtml(raw);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

interface CategoryStatRow {
    category: string;
    skuCount: number;
    totalUnits: number;
    totalValue: number;
}

interface StockAlertRow {
    item_code: string;
    item_name: string;
    category: string;
    storage_location: string;
    current_stock: number;
    minimum_stock: number;
    unit: string;
    purchase_price: number;
    valuation: number;
    stockStatus: 'Out of Stock' | 'Low Stock' | 'Available';
}

function getStockStatus(currentStock: number, minimumStock: number): 'Out of Stock' | 'Low Stock' | 'Available' {
    if (currentStock <= 0) return 'Out of Stock';
    if (minimumStock > 0 && currentStock <= minimumStock) return 'Low Stock';
    return 'Available';
}

function computeSupplyChainSummary(data: ExecutiveDataPayload) {
    const inventory = Array.isArray(data.inventory) ? data.inventory : [];
    const purchaseOrders = Array.isArray(data.purchaseOrders) ? data.purchaseOrders : [];
    const procurement = Array.isArray(data.procurement) ? data.procurement : [];
    const suppliers = Array.isArray(data.suppliers) ? data.suppliers : [];
    const documents = Array.isArray(data.documents) ? data.documents : [];

    let totalUnits = 0;
    let totalValuation = 0;
    let healthySkus = 0;
    const outOfStockItems: StockAlertRow[] = [];
    const lowStockItems: StockAlertRow[] = [];
    const normalizedInventory: StockAlertRow[] = [];
    const categoryMap = new Map<string, CategoryStatRow>();

    for (const item of inventory) {
        const cur = Number(item.current_stock) || 0;
        const min = Math.max(0, Number(item.minimum_stock) || 0);
        const price = Math.max(0, Number(item.purchase_price) || 0);
        const valuation = Math.max(0, cur) * price;
        const cat = String(item.category || 'Uncategorized').trim() || 'Uncategorized';
        const stockStatus = getStockStatus(cur, min);

        totalUnits += Math.max(0, cur);
        totalValuation += valuation;

        const row: StockAlertRow = {
            item_code: String(item.item_code || `ITM-${item.id || ''}`),
            item_name: String(item.item_name || 'Unnamed Item'),
            category: cat,
            storage_location: String(item.storage_location || 'Central Warehouse'),
            current_stock: cur,
            minimum_stock: min,
            unit: String(item.unit || 'pcs'),
            purchase_price: price,
            valuation,
            stockStatus,
        };
        normalizedInventory.push(row);

        if (stockStatus === 'Out of Stock') {
            outOfStockItems.push(row);
        } else if (stockStatus === 'Low Stock') {
            lowStockItems.push(row);
        } else {
            healthySkus++;
        }

        const existingCat = categoryMap.get(cat) || {
            category: cat,
            skuCount: 0,
            totalUnits: 0,
            totalValue: 0,
        };
        existingCat.skuCount += 1;
        existingCat.totalUnits += Math.max(0, cur);
        existingCat.totalValue += valuation;
        categoryMap.set(cat, existingCat);
    }

    const categoryStats = Array.from(categoryMap.values()).sort((a, b) => b.totalUnits - a.totalUnits);
    const alertWatchlist = [...outOfStockItems, ...lowStockItems].sort(
        (a, b) => a.current_stock - b.current_stock
    );
    const replenishmentExposureValue = alertWatchlist.reduce((sum, it) => {
        const deficit =
            it.minimum_stock > 0
                ? Math.max(1, it.minimum_stock - it.current_stock)
                : it.current_stock <= 0
                  ? 1
                  : 0;
        return sum + deficit * it.purchase_price;
    }, 0);

    const poStatusList = Object.entries(data.poStatusBreakdown || {}).sort((a, b) => b[1] - a[1]);
    const prStatusList = Object.entries(data.procurementStatusBreakdown || {}).sort((a, b) => b[1] - a[1]);
    const supplierCategoryList = Object.entries(data.supplierCategoryBreakdown || {}).sort((a, b) => b[1] - a[1]);

    const issuedPOs = data.issuedPOsAnalytics || {
        issuedOrdersCount: 0,
        totalApprovedValue: 0,
        distinctItemsOrderedCount: 0,
        awaitingDeliveryCount: 0,
        partiallyReceivedCount: 0,
        fullyReceivedCount: 0,
        inconsistentApprovalCount: 0,
        monthlyTrend: [],
        issuedOrdersList: [],
    };

    const defectives = data.defectiveItemsAnalytics || {
        totalDefectiveUnits: 0,
        affectedItemsCount: 0,
        affectedDeliveriesCount: 0,
        awaitingReviewUnits: 0,
        quarantinedUnits: 0,
        approvedForReturnUnits: 0,
        actuallyReturnedUnits: 0,
        categoriesBreakdown: {},
        topSuppliers: [],
        unresolvedCases: [],
        completedCases: [],
    };

    const replacements = data.replacementAnalytics || {
        totalReplacementsReceived: 0,
        replacementDeliveriesCount: 0,
        awaitingFulfillmentCount: 0,
        awaitingInspectionUnits: 0,
        acceptedAfterInspectionUnits: 0,
        rejectedDuringInspectionUnits: 0,
        replacementCases: [],
    };

    const mtdSpend = Number(data.procurementSummary?.mtdSpend ?? data.pageKpis?.mtdSpend ?? 0);
    const nonZeroMonths = (issuedPOs.monthlyTrend || []).filter((m) => Number(m.value) > 0);
    const projectedNextMonthSpend =
        nonZeroMonths.length > 0
            ? nonZeroMonths.reduce((sum, m) => sum + Number(m.value || 0), 0) / nonZeroMonths.length
            : mtdSpend * 1.15;

    const totalSkus = inventory.length || Number(data.pageKpis?.inventorySkus || 0);
    const activeSuppliers =
        suppliers.length > 0
            ? suppliers.filter((s: any) => s.is_active !== false).length
            : Number(data.pageKpis?.activeSuppliers || 0);
    const totalSuppliers = suppliers.length || Number(data.pageKpis?.totalSuppliers || 0);
    const openPOs = Number(data.pageKpis?.openPOs ?? data.procurementSummary?.openPOs ?? 0);
    const pendingPRs = Number(data.procurementSummary?.pendingApprovals ?? 0);

    return {
        totalSkus,
        totalUnits: totalUnits || Number(data.pageKpis?.totalStockUnits || 0),
        totalValuation,
        healthySkus,
        outOfStockItems,
        lowStockItems,
        alertWatchlist,
        replenishmentExposureValue,
        normalizedInventory,
        categoryStats,
        purchaseOrders,
        procurement,
        suppliers,
        documentsCount: documents.length,
        poStatusList,
        prStatusList,
        supplierCategoryList,
        issuedPOs,
        defectives,
        replacements,
        totalPOs: purchaseOrders.length,
        openPOs,
        totalPRs: procurement.length,
        pendingPRs,
        activeSuppliers,
        totalSuppliers,
        mtdSpend,
        projectedNextMonthSpend,
    };
}

export async function exportExecutiveReport(
    data: ExecutiveDataPayload,
    options: ExecutiveExportOptions
): Promise<void> {
    const { format, includeCharts, scope } = options;
    const summary = computeSupplyChainSummary(data);

    const images: Record<string, string | null> = {
        poSpendTrend: null,
        inventoryCategory: null,
        pipelineStatus: null,
    };

    if (includeCharts) {
        const monthlyTrend = summary.issuedPOs.monthlyTrend || [];
        const hasMonthlyData = monthlyTrend.some((m) => Number(m.value) > 0 || Number(m.count) > 0);

        // 1. Monthly Issued PO Spend & Order Volume (or PO Status Breakdown fallback)
        images.poSpendTrend = hasMonthlyData
            ? renderOffscreenChart({
                  type: 'bar',
                  data: {
                      labels: monthlyTrend.map((m) => m.month),
                      datasets: [
                          {
                              label: 'Approved PO Value (₱)',
                              data: monthlyTrend.map((m) => Number(m.value) || 0),
                              backgroundColor: 'rgba(219, 39, 119, 0.85)',
                              borderColor: '#db2777',
                              borderWidth: 1,
                              borderRadius: 6,
                          },
                      ],
                  },
                  options: {
                      plugins: {
                          legend: {
                              position: 'top',
                              labels: { boxWidth: 12, font: { weight: 'bold', size: 10 }, color: '#1e293b' },
                          },
                          title: {
                              display: true,
                              text: 'Monthly Issued Purchase Order Spend Trajectory (₱)',
                              font: { size: 12, weight: 'bold' },
                              color: '#0f172a',
                          },
                      },
                      scales: {
                          x: { grid: { display: false }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                          y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                      },
                  },
              })
            : renderOffscreenChart({
                  type: 'bar',
                  data: {
                      labels:
                          summary.poStatusList.length > 0
                              ? summary.poStatusList.map(([st]) => st)
                              : ['No Purchase Orders'],
                      datasets: [
                          {
                              label: 'Purchase Orders',
                              data:
                                  summary.poStatusList.length > 0
                                      ? summary.poStatusList.map(([, cnt]) => cnt)
                                      : [0],
                              backgroundColor: ['#4f46e5', '#db2777', '#10b981', '#f59e0b', '#06b6d4'],
                              borderRadius: 6,
                          },
                      ],
                  },
                  options: {
                      plugins: {
                          legend: { display: false },
                          title: {
                              display: true,
                              text: 'Purchase Order Pipeline Breakdown',
                              font: { size: 12, weight: 'bold' },
                              color: '#0f172a',
                          },
                      },
                      scales: {
                          x: { grid: { display: false }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                          y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                      },
                  },
              });

        // 2. Inventory Stock Units by Category
        const topCategories = summary.categoryStats.slice(0, 8);
        images.inventoryCategory = renderOffscreenChart({
            type: 'bar',
            data: {
                labels: topCategories.length > 0 ? topCategories.map((c) => c.category) : ['No Categories'],
                datasets: [
                    {
                        label: 'Stock Units',
                        data: topCategories.length > 0 ? topCategories.map((c) => c.totalUnits) : [0],
                        backgroundColor: ['#4f46e5', '#db2777', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#14b8a6'],
                        borderRadius: 6,
                    },
                ],
            },
            options: {
                plugins: {
                    legend: { display: false },
                    title: {
                        display: true,
                        text: 'Warehouse Stock Units by Inventory Category',
                        font: { size: 12, weight: 'bold' },
                        color: '#0f172a',
                    },
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                    y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                },
            },
        });

        // 3. Purchase Order & Requisition Pipeline Distribution
        const combinedLabels = [
            ...summary.poStatusList.map(([st]) => `PO: ${st}`),
            ...summary.prStatusList.map(([st]) => `PR: ${st}`),
        ];
        const combinedValues = [
            ...summary.poStatusList.map(([, cnt]) => cnt),
            ...summary.prStatusList.map(([, cnt]) => cnt),
        ];
        const combinedColors = [
            ...summary.poStatusList.map(() => '#4f46e5'),
            ...summary.prStatusList.map(() => '#db2777'),
        ];

        images.pipelineStatus = renderOffscreenChart({
            type: 'bar',
            data: {
                labels: combinedLabels.length > 0 ? combinedLabels : ['No Pipeline Records'],
                datasets: [
                    {
                        label: 'Record Count',
                        data: combinedValues.length > 0 ? combinedValues : [0],
                        backgroundColor: combinedColors.length > 0 ? combinedColors : ['#94a3b8'],
                        borderRadius: 6,
                    },
                ],
            },
            options: {
                plugins: {
                    legend: { display: false },
                    title: {
                        display: true,
                        text: 'Purchase Order (Blue) & Purchase Request (Pink) Status Distribution',
                        font: { size: 12, weight: 'bold' },
                        color: '#0f172a',
                    },
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#475569', font: { weight: 'bold', size: 8.5 } } },
                    y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { color: '#475569', font: { weight: 'bold', size: 9 } } },
                },
            },
        });
    }

    const logoAsset = await loadBrandLogoDataUrl();

    switch (format) {
        case 'pdf':
            exportExecutivePdf(data, summary, scope, includeCharts, images, logoAsset?.dataUrl || null);
            break;
        case 'word':
            exportExecutiveWord(data, summary, scope, includeCharts, images, logoAsset?.dataUrl || null);
            break;
        case 'excel':
            exportExecutiveExcel(data, summary, scope);
            break;
    }
}

const SCOPE_TITLES: Record<ExecutiveExportScope, string> = {
    all: 'Comprehensive Supply Chain Master Briefing (All Tabs)',
    overview: 'Executive Overview & Procurement Summary Report',
    operations: 'Warehouse Operations, Inventory & Quality Control Report',
    kpis: 'Key Performance Indicators (KPI) Scorecard',
    forecast: 'Inventory Valuation & Procurement Spend Outlook',
    reports: 'Audit Ledger: Purchase Orders, Requisitions, Inventory & Suppliers',
};

function getBadgeClass(status: string): string {
    const low = status.toLowerCase();
    if (
        low.includes('approved') ||
        low.includes('completed') ||
        low.includes('delivered') ||
        low.includes('received') ||
        low.includes('available') ||
        low.includes('active')
    ) {
        return 'badge-emerald';
    }
    if (low.includes('reject') || low.includes('cancel') || low.includes('out of stock')) {
        return 'badge-rose';
    }
    if (low.includes('low stock') || low.includes('pending') || low.includes('partial')) {
        return 'badge-amber';
    }
    return 'badge-pink';
}

/**
 * PDF EXPORT (High-Fidelity in-page print overlay, NO blank tab redirect)
 */
function exportExecutivePdf(
    data: ExecutiveDataPayload,
    summary: ReturnType<typeof computeSupplyChainSummary>,
    scope: ExecutiveExportScope,
    includeCharts: boolean,
    images: Record<string, string | null>,
    logoDataUrl: string | null
) {
    const reportDate = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });
    const reportTime = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
    });
    const docRef = `AE-EXEC-${scope.toUpperCase()}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const logoSrc = logoDataUrl || (origin ? `${origin}${EXECUTIVE_BRAND.logoPath}` : EXECUTIVE_BRAND.logoPath);

    const showAll = scope === 'all';
    const showOverview = showAll || scope === 'overview';
    const showOperations = showAll || scope === 'operations';
    const showKpis = showAll || scope === 'kpis';
    const showForecast = showAll || scope === 'forecast';
    const showReports = showAll || scope === 'reports';

    const poLedgerRows =
        summary.purchaseOrders.length > 0
            ? summary.purchaseOrders.slice(0, 20).map((po: any) => ({
                  poNumber: po.po_number || `PO-${String(po.id || '').slice(0, 8)}`,
                  supplier: po.supplier_name || 'Approved Supplier',
                  approval: `${po.admin_approval || 'Pending'} / ${po.financial_approval || 'Pending'}`,
                  amount: formatCurrency(po.total_amount || 0),
                  status: po.status || 'Pending',
                  date: formatDateLabel(po.created_at),
              }))
            : (data.recentTransactions || []).slice(0, 20).map((tx) => ({
                  poNumber: tx.id,
                  supplier: tx.supplier || 'Vendor',
                  approval: tx.department || 'General',
                  amount: tx.amount || '₱0',
                  status: tx.status || 'Pending',
                  date: tx.date || '—',
              }));

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Airship Express - ${escapeHtml(SCOPE_TITLES[scope])}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 12mm 12mm 12mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 10px;
      line-height: 1.4;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .header {
      border-bottom: 2px solid #db2777;
      padding-bottom: 10px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .brand-title {
      font-size: 17px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.02em;
    }
    .brand-subtitle {
      font-size: 10px;
      color: #e11d48;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-top: 1px;
    }
    .meta-box {
      text-align: right;
      font-size: 8.5px;
      color: #64748b;
    }
    .grid-4 {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 12px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      margin-bottom: 12px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      border-radius: 8px;
      padding: 8px 10px;
    }
    .kpi-label {
      font-size: 7.5px;
      font-weight: 700;
      text-transform: uppercase;
      color: #64748b;
      margin-bottom: 2px;
    }
    .kpi-val {
      font-size: 13.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .kpi-val.pink { color: #db2777; }
    .kpi-val.emerald { color: #059669; }
    .kpi-val.amber { color: #d97706; }
    .kpi-sub {
      font-size: 7.5px;
      color: #64748b;
      margin-top: 2px;
    }
    .section-title {
      font-size: 11px;
      font-weight: 800;
      color: #0f172a;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 3px;
      margin-top: 14px;
      margin-bottom: 8px;
      display: flex;
      justify-content: space-between;
      page-break-after: avoid;
    }
    .table-custom {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.5px;
      margin-bottom: 12px;
    }
    .table-custom th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 700;
      text-transform: uppercase;
      font-size: 7.5px;
      padding: 5px 6px;
      border: 1px solid #cbd5e1;
      text-align: left;
    }
    .table-custom td {
      padding: 4px 6px;
      border: 1px solid #e2e8f0;
      color: #334155;
      vertical-align: top;
    }
    .table-custom tr:nth-child(even) {
      background: #f8fafc;
    }
    .chart-container {
      margin: 8px 0 12px 0;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 6px;
      background: #ffffff;
      page-break-inside: avoid;
      text-align: center;
    }
    .chart-img {
      width: 100%;
      max-height: 195px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .caption {
      font-size: 8px;
      color: #64748b;
      margin-top: 3px;
      font-weight: 600;
    }
    .badge {
      display: inline-block;
      padding: 1.5px 5px;
      border-radius: 4px;
      font-size: 7px;
      font-weight: 700;
      text-transform: uppercase;
      white-space: nowrap;
    }
    .badge-pink { background: #fdf2f8; color: #db2777; border: 1px solid #fbcfe8; }
    .badge-emerald { background: #ecfdf5; color: #059669; border: 1px solid #a7f3d0; }
    .badge-amber { background: #fffbeb; color: #d97706; border: 1px solid #fde68a; }
    .badge-rose { background: #fff1f2; color: #e11d48; border: 1px solid #fecdd3; }
    .healthy-banner {
      border: 1px solid #a7f3d0;
      background: #ecfdf5;
      color: #065f46;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 8.5px;
      font-weight: 600;
      margin-bottom: 12px;
    }
    .footer {
      border-top: 1px solid #e2e8f0;
      padding-top: 6px;
      font-size: 8px;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
      margin-top: 14px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div style="display: flex; align-items: center; gap: 10px;">
      <div style="width: 54px; height: 36px; border-radius: 8px; background: #ffffff; padding: 3px; border: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
        <img src="${logoSrc}" alt="Airship Express Logo" style="width: 100%; height: 100%; object-fit: contain;" />
      </div>
      <div>
        <div class="brand-title">AIRSHIP <span style="color: #db2777;">EXPRESS</span> SUPPLY CHAIN</div>
        <div style="font-size: 8.5px; font-weight: 700; color: #334155;">${escapeHtml(EXECUTIVE_BRAND.companyLegalName)} · ${escapeHtml(EXECUTIVE_BRAND.division)}</div>
        <div style="font-size: 7.5px; color: #64748b;">${escapeHtml(EXECUTIVE_BRAND.address)}</div>
        <div class="brand-subtitle">${escapeHtml(SCOPE_TITLES[scope])}</div>
      </div>
    </div>
    <div class="meta-box">
      <div style="color: #db2777; font-weight: 800; text-transform: uppercase;">Confidential Executive Briefing</div>
      <div><strong>Ref:</strong> ${escapeHtml(docRef)}</div>
      <div><strong>Generated:</strong> ${reportDate}, ${reportTime}</div>
      <div><strong>Status:</strong> Live Supply Chain Sync · ${includeCharts ? 'Visual Charts & Tables' : 'Text & Tables Only'}</div>
    </div>
  </div>

  ${(showOverview || showKpis) ? `
  <div class="grid-4">
    <div class="kpi-card">
      <div class="kpi-label">Warehouse Total Stock</div>
      <div class="kpi-val pink">${formatNum(summary.totalUnits)} Units</div>
      <div class="kpi-sub">Valuation: ${formatCurrency(summary.totalValuation)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Catalogued Inventory SKUs</div>
      <div class="kpi-val">${formatNum(summary.totalSkus)}</div>
      <div class="kpi-sub">${summary.outOfStockItems.length} out · ${summary.lowStockItems.length} low · ${summary.healthySkus} healthy</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Active Purchase Orders</div>
      <div class="kpi-val">${formatNum(summary.openPOs)} / ${formatNum(summary.totalPOs)}</div>
      <div class="kpi-sub">${formatCurrency(summary.mtdSpend)} MTD committed spend</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Approved Suppliers &amp; Docs</div>
      <div class="kpi-val emerald">${formatNum(summary.activeSuppliers)} / ${formatNum(summary.totalSuppliers)}</div>
      <div class="kpi-sub">${formatNum(summary.documentsCount)} compliance docs archived</div>
    </div>
  </div>` : ''}

  ${showOverview ? `
  <div class="section-title">
    <span>WAREHOUSING, PROCUREMENT &amp; QUALITY OVERVIEW</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">${formatNum(summary.totalPRs)} Requisitions · ${formatNum(summary.totalPOs)} POs</span>
  </div>
  <div class="grid-4">
    <div class="kpi-card">
      <div class="kpi-label">Pending Inbound POs</div>
      <div class="kpi-val">${formatNum(data.operationsSummary?.pendingInboundOrders ?? summary.openPOs)}</div>
      <div class="kpi-sub">${formatNum(summary.issuedPOs.awaitingDeliveryCount)} issued awaiting delivery</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Pending Purchase Requests</div>
      <div class="kpi-val amber">${formatNum(summary.pendingPRs)}</div>
      <div class="kpi-sub">Out of ${formatNum(summary.totalPRs)} total PRs</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Issued POs Approved Value</div>
      <div class="kpi-val emerald">${formatCurrency(summary.issuedPOs.totalApprovedValue)}</div>
      <div class="kpi-sub">${formatNum(summary.issuedPOs.issuedOrdersCount)} issued · ${formatNum(summary.issuedPOs.fullyReceivedCount)} received</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">QC &amp; Defective Units</div>
      <div class="kpi-val">${formatNum(summary.defectives.totalDefectiveUnits)}</div>
      <div class="kpi-sub">${formatNum(summary.defectives.quarantinedUnits)} quarantined · ${formatNum(summary.replacements.totalReplacementsReceived)} replaced</div>
    </div>
  </div>

  ${includeCharts && images.poSpendTrend ? `
  <div class="chart-container">
    <img class="chart-img" src="${images.poSpendTrend}" alt="Purchase Order Spend Chart" />
    <div class="caption">Figure: Purchase Order Spend &amp; Pipeline Activity</div>
  </div>` : ''}

  <div class="grid-2">
    <div>
      <div style="font-weight: 700; font-size: 9px; margin-bottom: 4px; color: #1e293b;">Purchase Order Status Breakdown</div>
      <table class="table-custom">
        <thead>
          <tr>
            <th>PO Status</th>
            <th style="text-align: right;">Orders</th>
          </tr>
        </thead>
        <tbody>
          ${summary.poStatusList.length > 0 ? summary.poStatusList.map(([st, cnt]) => `
            <tr>
              <td><span class="badge ${getBadgeClass(st)}">${escapeHtml(st)}</span></td>
              <td style="text-align: right;">${formatNum(cnt)}</td>
            </tr>
          `).join('') : '<tr><td colspan="2" style="color:#64748b;">No purchase orders recorded.</td></tr>'}
        </tbody>
      </table>
    </div>
    <div>
      <div style="font-weight: 700; font-size: 9px; margin-bottom: 4px; color: #1e293b;">Purchase Request Status Breakdown</div>
      <table class="table-custom">
        <thead>
          <tr>
            <th>Request Status</th>
            <th style="text-align: right;">Requests</th>
          </tr>
        </thead>
        <tbody>
          ${summary.prStatusList.length > 0 ? summary.prStatusList.map(([st, cnt]) => `
            <tr>
              <td><span class="badge ${getBadgeClass(st)}">${escapeHtml(st)}</span></td>
              <td style="text-align: right;">${formatNum(cnt)}</td>
            </tr>
          `).join('') : '<tr><td colspan="2" style="color:#64748b;">No purchase requests recorded.</td></tr>'}
        </tbody>
      </table>
    </div>
  </div>
  ` : ''}

  ${showOperations ? `
  <div class="section-title">
    <span>WAREHOUSE INVENTORY, STOCK ALERTS &amp; QUALITY CONTROL</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">${summary.categoryStats.length} Categories · ${formatCurrency(summary.totalValuation)} Total Value</span>
  </div>

  ${includeCharts && images.inventoryCategory ? `
  <div class="chart-container">
    <img class="chart-img" src="${images.inventoryCategory}" alt="Inventory Category Stock Units Chart" />
    <div class="caption">Figure: Warehouse Stock Units by Inventory Category</div>
  </div>` : ''}

  <div class="grid-2">
    <div>
      <div style="font-weight: 700; font-size: 9px; margin-bottom: 4px; color: #1e293b;">Inventory Category Breakdown</div>
      <table class="table-custom">
        <thead>
          <tr>
            <th>Category</th>
            <th style="text-align: right;">SKUs</th>
            <th style="text-align: right;">Units</th>
            <th style="text-align: right;">Valuation</th>
          </tr>
        </thead>
        <tbody>
          ${summary.categoryStats.length > 0 ? summary.categoryStats.map((c) => `
            <tr>
              <td><strong>${escapeHtml(c.category)}</strong></td>
              <td style="text-align: right;">${formatNum(c.skuCount)}</td>
              <td style="text-align: right;">${formatNum(c.totalUnits)}</td>
              <td style="text-align: right;">${formatCurrency(c.totalValue)}</td>
            </tr>
          `).join('') : '<tr><td colspan="4" style="color:#64748b;">No inventory categories found.</td></tr>'}
        </tbody>
      </table>
    </div>
    <div>
      <div style="font-weight: 700; font-size: 9px; margin-bottom: 4px; color: #1e293b;">Quality Control &amp; Supplier Returns Summary</div>
      <table class="table-custom">
        <thead>
          <tr>
            <th>Quality Metric</th>
            <th style="text-align: right;">Count / Units</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Total Defective Units Reported</td><td style="text-align: right;"><strong>${formatNum(summary.defectives.totalDefectiveUnits)}</strong></td></tr>
          <tr><td>Currently Quarantined Units</td><td style="text-align: right;">${formatNum(summary.defectives.quarantinedUnits)}</td></tr>
          <tr><td>Awaiting Review / Return</td><td style="text-align: right;">${formatNum(summary.defectives.awaitingReviewUnits)}</td></tr>
          <tr><td>Returned to Suppliers</td><td style="text-align: right;">${formatNum(summary.defectives.actuallyReturnedUnits)}</td></tr>
          <tr><td>Replacements Received / Accepted</td><td style="text-align: right;">${formatNum(summary.replacements.totalReplacementsReceived)} / ${formatNum(summary.replacements.acceptedAfterInspectionUnits)}</td></tr>
          <tr><td>Awaiting Replacement Fulfillment</td><td style="text-align: right;">${formatNum(summary.replacements.awaitingFulfillmentCount)}</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <div style="font-weight: 700; font-size: 9px; margin-bottom: 4px; color: #1e293b;">Low-Stock &amp; Out-of-Stock Replenishment Watchlist</div>
  ${summary.alertWatchlist.length === 0 ? `
    <div class="healthy-banner">All ${formatNum(summary.totalSkus)} catalogued SKUs are currently above their configured minimum stock thresholds (0 out-of-stock or low-stock alerts).</div>
  ` : `
    <table class="table-custom">
      <thead>
        <tr>
          <th>SKU</th>
          <th>Item Name</th>
          <th>Category</th>
          <th>Zone</th>
          <th style="text-align: right;">Stock</th>
          <th style="text-align: right;">Min Stock</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${summary.alertWatchlist.slice(0, 20).map((it) => `
          <tr>
            <td><code>${escapeHtml(it.item_code)}</code></td>
            <td><strong>${escapeHtml(it.item_name)}</strong></td>
            <td>${escapeHtml(it.category)}</td>
            <td>${escapeHtml(it.storage_location)}</td>
            <td style="text-align: right;">${formatNum(it.current_stock)} ${escapeHtml(it.unit)}</td>
            <td style="text-align: right;">${formatNum(it.minimum_stock)} ${escapeHtml(it.unit)}</td>
            <td><span class="badge ${getBadgeClass(it.stockStatus)}">${it.stockStatus}</span></td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `}
  ` : ''}

  ${showKpis ? `
  <div class="section-title">
    <span>KEY PERFORMANCE INDICATORS (KPI DEEP DIVE)</span>
  </div>
  <table class="table-custom">
    <thead>
      <tr>
        <th style="width: 24%;">KPI Metric</th>
        <th style="width: 18%;">Current Value</th>
        <th style="width: 18%;">Period Context</th>
        <th style="width: 40%;">Strategic Description</th>
      </tr>
    </thead>
    <tbody>
      ${(data.kpis || []).map(k => `
        <tr>
          <td><strong>${escapeHtml(k.label)}</strong></td>
          <td style="font-weight: 700;">${escapeHtml(k.value)}</td>
          <td>${escapeHtml(k.change || 'Stable')}</td>
          <td style="color: #64748b;">${escapeHtml(k.description)}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>

  <div class="section-title">
    <span>STRATEGIC EXECUTIVE TAKEAWAYS</span>
  </div>
  <table class="table-custom">
    <thead>
      <tr>
        <th style="width: 25%;">Domain</th>
        <th style="width: 45%;">Key Intelligence Observation</th>
        <th style="width: 30%;">Recommended Action</th>
      </tr>
    </thead>
    <tbody>
      ${(data.insights || []).map(i => `
        <tr>
          <td><strong>${escapeHtml(i.title)}</strong></td>
          <td>${escapeHtml(i.description)}</td>
          <td style="color: #db2777; font-weight: 600;">${escapeHtml(i.actionText || 'Maintain continuous monitoring')}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>
  ` : ''}

  ${showForecast ? `
  <div class="section-title">
    <span>PROCUREMENT SPEND &amp; INVENTORY REPLENISHMENT OUTLOOK</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">Supply Chain Financial Forecast</span>
  </div>

  ${includeCharts && images.pipelineStatus ? `
  <div class="chart-container">
    <img class="chart-img" src="${images.pipelineStatus}" alt="PO and Requisition Pipeline Chart" />
    <div class="caption">Figure: Purchase Order &amp; Purchase Request Pipeline Breakdown</div>
  </div>` : ''}

  <div class="grid-4">
    <div class="kpi-card">
      <div class="kpi-label">Total Inventory Valuation</div>
      <div class="kpi-val pink">${formatCurrency(summary.totalValuation)}</div>
      <div class="kpi-sub">${formatNum(summary.totalUnits)} usable units in storage</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">MTD PO Committed Spend</div>
      <div class="kpi-val">${formatCurrency(summary.mtdSpend)}</div>
      <div class="kpi-sub">${formatNum(summary.openPOs)} active POs open</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Projected Next-Month Outlay</div>
      <div class="kpi-val emerald">${formatCurrency(summary.projectedNextMonthSpend)}</div>
      <div class="kpi-sub">Based on issued PO trend</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Replenishment Exposure</div>
      <div class="kpi-val amber">${formatCurrency(summary.replenishmentExposureValue)}</div>
      <div class="kpi-sub">${summary.alertWatchlist.length} low/out-of-stock SKUs</div>
    </div>
  </div>

  ${(summary.issuedPOs.monthlyTrend || []).length > 0 ? `
  <table class="table-custom">
    <thead>
      <tr>
        <th>Month</th>
        <th style="text-align: right;">Issued Purchase Orders</th>
        <th style="text-align: right;">Approved Spend Value</th>
      </tr>
    </thead>
    <tbody>
      ${summary.issuedPOs.monthlyTrend.map((m) => `
        <tr>
          <td><strong>${escapeHtml(m.month)}</strong></td>
          <td style="text-align: right;">${formatNum(m.count)}</td>
          <td style="text-align: right;">${formatCurrency(m.value)}</td>
        </tr>
      `).join('')}
    </tbody>
  </table>` : ''}
  ` : ''}

  ${showReports ? `
  <div class="section-title">
    <span>AUDIT LEDGER: PURCHASE ORDERS</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">Top ${poLedgerRows.length} Records</span>
  </div>
  <table class="table-custom">
    <thead>
      <tr>
        <th>PO Number</th>
        <th>Supplier / Vendor</th>
        <th>Admin / Financial Approval</th>
        <th style="text-align: right;">Total Amount</th>
        <th>Status</th>
        <th>Date</th>
      </tr>
    </thead>
    <tbody>
      ${poLedgerRows.length > 0 ? poLedgerRows.map((po) => `
        <tr>
          <td><code>${escapeHtml(po.poNumber)}</code></td>
          <td><strong>${escapeHtml(po.supplier)}</strong></td>
          <td>${escapeHtml(po.approval)}</td>
          <td style="text-align: right;">${escapeHtml(po.amount)}</td>
          <td><span class="badge ${getBadgeClass(po.status)}">${escapeHtml(po.status)}</span></td>
          <td>${escapeHtml(po.date)}</td>
        </tr>
      `).join('') : '<tr><td colspan="6" style="color:#64748b;">No purchase orders available.</td></tr>'}
    </tbody>
  </table>

  <div class="section-title">
    <span>PURCHASE REQUISITIONS LEDGER</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">Top ${Math.min(20, summary.procurement.length)} of ${summary.totalPRs} Requisitions</span>
  </div>
  <table class="table-custom">
    <thead>
      <tr>
        <th>PR Number</th>
        <th>Department</th>
        <th>Requested By</th>
        <th>Priority</th>
        <th style="text-align: right;">Items</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${summary.procurement.length > 0 ? summary.procurement.slice(0, 20).map((pr: any) => {
          const itemsArr = Array.isArray(pr.items) ? pr.items : [];
          return `
            <tr>
              <td><code>${escapeHtml(pr.request_number || String(pr.id || '').slice(0, 8))}</code></td>
              <td>${escapeHtml(pr.department || 'General')}</td>
              <td>${escapeHtml(pr.requested_by || 'Staff')}</td>
              <td>${escapeHtml(pr.priority || 'Normal')}</td>
              <td style="text-align: right;">${formatNum(itemsArr.length)}</td>
              <td><span class="badge ${getBadgeClass(pr.status || 'Pending')}">${escapeHtml(pr.status || 'Pending')}</span></td>
            </tr>
          `;
      }).join('') : '<tr><td colspan="6" style="color:#64748b;">No purchase requisitions available.</td></tr>'}
    </tbody>
  </table>

  <div class="section-title">
    <span>INVENTORY CATALOG AUDIT</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">Top ${Math.min(25, summary.normalizedInventory.length)} of ${summary.totalSkus} SKUs</span>
  </div>
  <table class="table-custom">
    <thead>
      <tr>
        <th>SKU</th>
        <th>Item Name</th>
        <th>Category</th>
        <th>Zone</th>
        <th style="text-align: right;">Stock</th>
        <th style="text-align: right;">Min</th>
        <th>Status</th>
        <th style="text-align: right;">Value</th>
      </tr>
    </thead>
    <tbody>
      ${summary.normalizedInventory.length > 0 ? summary.normalizedInventory.slice(0, 25).map((it) => `
        <tr>
          <td><code>${escapeHtml(it.item_code)}</code></td>
          <td><strong>${escapeHtml(it.item_name)}</strong></td>
          <td>${escapeHtml(it.category)}</td>
          <td>${escapeHtml(it.storage_location)}</td>
          <td style="text-align: right;">${formatNum(it.current_stock)} ${escapeHtml(it.unit)}</td>
          <td style="text-align: right;">${formatNum(it.minimum_stock)}</td>
          <td><span class="badge ${getBadgeClass(it.stockStatus)}">${it.stockStatus}</span></td>
          <td style="text-align: right;">${formatCurrency(it.valuation)}</td>
        </tr>
      `).join('') : '<tr><td colspan="8" style="color:#64748b;">No inventory SKUs found.</td></tr>'}
    </tbody>
  </table>

  <div class="section-title">
    <span>APPROVED SUPPLIER DIRECTORY</span>
    <span style="font-size: 8px; font-weight: normal; color: #64748b;">${summary.activeSuppliers} Active of ${summary.totalSuppliers} Suppliers</span>
  </div>
  <table class="table-custom">
    <thead>
      <tr>
        <th>Supplier Name</th>
        <th>Category</th>
        <th>Contact / Email</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${summary.suppliers.length > 0 ? summary.suppliers.slice(0, 20).map((s: any) => {
          const supStatus = s.is_active === false || String(s.status || '').toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
          return `
            <tr>
              <td><strong>${escapeHtml(s.name || s.company_name || 'Supplier')}</strong></td>
              <td>${escapeHtml(s.category || 'General')}</td>
              <td>${escapeHtml(s.email || s.contact_person || s.phone || '—')}</td>
              <td><span class="badge ${getBadgeClass(supStatus)}">${supStatus}</span></td>
            </tr>
          `;
      }).join('') : '<tr><td colspan="4" style="color:#64748b;">No suppliers registered.</td></tr>'}
    </tbody>
  </table>
  ` : ''}

  <div class="footer">
    <div>CONFIDENTIAL · ${escapeHtml(EXECUTIVE_BRAND.companyLegalName)} · ${escapeHtml(EXECUTIVE_BRAND.address)}</div>
    <div>Ref: ${escapeHtml(docRef)} · Scope: ${escapeHtml(SCOPE_TITLES[scope])}</div>
  </div>
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        window.print();
        return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    let hasPrinted = false;
    const triggerPrint = () => {
        if (hasPrinted) return;
        hasPrinted = true;
        try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
        } catch (e) {
            console.error('Print iframe error:', e);
        } finally {
            setTimeout(() => {
                if (document.body.contains(iframe)) {
                    document.body.removeChild(iframe);
                }
            }, 1500);
        }
    };

    const imgElements = Array.from(doc.images);
    if (imgElements.length === 0) {
        setTimeout(triggerPrint, 150);
    } else {
        const promises = imgElements.map((img) => {
            if (img.complete && img.naturalWidth > 0) return Promise.resolve();
            return new Promise((resolve) => {
                img.onload = resolve;
                img.onerror = resolve;
            });
        });
        Promise.all(promises).then(() => {
            setTimeout(triggerPrint, 250);
        });
        setTimeout(triggerPrint, 1500);
    }
}

/**
 * WORD (.doc) EXPORT
 */
function exportExecutiveWord(
    data: ExecutiveDataPayload,
    summary: ReturnType<typeof computeSupplyChainSummary>,
    scope: ExecutiveExportScope,
    includeCharts: boolean,
    images: Record<string, string | null>,
    logoDataUrl: string | null
) {
    const reportDate = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });
    const reportTime = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
    });
    const docRef = `AE-EXEC-${scope.toUpperCase()}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const logoSrc = logoDataUrl || (origin ? `${origin}${EXECUTIVE_BRAND.logoPath}` : EXECUTIVE_BRAND.logoPath);

    const showAll = scope === 'all';
    const showOverview = showAll || scope === 'overview';
    const showOperations = showAll || scope === 'operations';
    const showKpis = showAll || scope === 'kpis';
    const showForecast = showAll || scope === 'forecast';
    const showReports = showAll || scope === 'reports';

    const htmlContent = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
  <meta charset="utf-8">
  <title>Airship Express - ${escapeHtml(SCOPE_TITLES[scope])}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    body { font-family: Arial, sans-serif; font-size: 10pt; line-height: 1.4; color: #0f172a; }
    h1 { font-size: 16pt; color: #0f172a; margin-bottom: 2pt; }
    .subtitle { font-size: 10pt; color: #e11d48; font-weight: bold; text-transform: uppercase; margin-bottom: 10pt; }
    .meta { font-size: 8.5pt; color: #64748b; margin-bottom: 14pt; }
    h2 { font-size: 12pt; color: #0f172a; border-bottom: 1.5pt solid #cbd5e1; padding-bottom: 3pt; margin-top: 14pt; margin-bottom: 6pt; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12pt; font-size: 9pt; }
    th { background-color: #f1f5f9; border: 1pt solid #cbd5e1; padding: 5pt 6pt; text-align: left; font-weight: bold; }
    td { border: 1pt solid #cbd5e1; padding: 4.5pt 6pt; vertical-align: top; }
    .chart-box { text-align: center; margin: 10pt 0 14pt 0; }
    .chart-box img { width: 520pt; max-width: 100%; height: auto; }
    .caption { font-size: 8.5pt; color: #64748b; margin-top: 3pt; font-style: italic; }
  </style>
</head>
<body>
  <table style="width: 100%; border: none; border-bottom: 2pt solid #db2777; margin-bottom: 10pt;">
    <tr>
      <td style="width: 66pt; border: none; vertical-align: middle; padding: 0 0 8pt 0;">
        <img src="${logoSrc}" alt="Airship Express Logo" width="56" height="33" />
      </td>
      <td style="border: none; vertical-align: middle; padding: 0 0 8pt 8pt;">
        <h1 style="margin: 0; font-size: 16pt; color: #0f172a;">AIRSHIP <span style="color: #db2777;">EXPRESS</span></h1>
        <div style="font-size: 9pt; font-weight: bold; color: #1e293b;">${escapeHtml(EXECUTIVE_BRAND.companyLegalName)}</div>
        <div style="font-size: 8pt; color: #475569;">${escapeHtml(EXECUTIVE_BRAND.division)} · ${escapeHtml(EXECUTIVE_BRAND.address)}</div>
        <div class="subtitle" style="margin: 2pt 0 0 0;">${escapeHtml(SCOPE_TITLES[scope])}</div>
      </td>
      <td style="border: none; vertical-align: middle; text-align: right; padding: 0 0 8pt 0;">
        <div style="font-size: 8.5pt; font-weight: bold; color: #db2777; text-transform: uppercase;">CONFIDENTIAL EXECUTIVE BRIEFING</div>
        <div style="font-size: 8.5pt; font-weight: bold; color: #0f172a;">Ref: ${escapeHtml(docRef)}</div>
        <div style="font-size: 8pt; color: #64748b;">${reportDate}, ${reportTime}</div>
      </td>
    </tr>
  </table>

  <div class="meta">
    <strong>Company:</strong> ${escapeHtml(EXECUTIVE_BRAND.companyLegalName)} | <strong>Live Dataset:</strong> Verified Production Supabase | <strong>Scope:</strong> ${escapeHtml(SCOPE_TITLES[scope])}
  </div>

  ${(showOverview || showKpis) ? `
  <h2>Executive Supply Chain Scorecard</h2>
  <table>
    <tr>
      <th>Warehouse Total Stock</th>
      <th>Inventory Valuation</th>
      <th>Catalogued SKUs</th>
      <th>Active Purchase Orders</th>
      <th>MTD Committed Spend</th>
      <th>Approved Suppliers</th>
    </tr>
    <tr>
      <td><strong>${formatNum(summary.totalUnits)} Units</strong></td>
      <td><strong style="color: #db2777;">${formatCurrency(summary.totalValuation)}</strong></td>
      <td><strong>${formatNum(summary.totalSkus)}</strong> (${summary.outOfStockItems.length} Out / ${summary.lowStockItems.length} Low)</td>
      <td><strong>${formatNum(summary.openPOs)} / ${formatNum(summary.totalPOs)}</strong></td>
      <td style="color: #059669; font-weight: bold;">${formatCurrency(summary.mtdSpend)}</td>
      <td style="color: #059669; font-weight: bold;">${formatNum(summary.activeSuppliers)} / ${formatNum(summary.totalSuppliers)}</td>
    </tr>
  </table>` : ''}

  ${showOverview ? `
  <h2>Purchase Order &amp; Requisition Pipeline</h2>
  <table>
    <tr>
      <th>Purchase Order Status</th>
      <th style="text-align: right;">PO Count</th>
      <th>Purchase Request Status</th>
      <th style="text-align: right;">PR Count</th>
    </tr>
    ${Array.from({ length: Math.max(summary.poStatusList.length, summary.prStatusList.length, 1) }).map((_, idx) => {
        const poRow = summary.poStatusList[idx];
        const prRow = summary.prStatusList[idx];
        return `
          <tr>
            <td>${poRow ? escapeHtml(poRow[0]) : '—'}</td>
            <td style="text-align: right;">${poRow ? formatNum(poRow[1]) : '—'}</td>
            <td>${prRow ? escapeHtml(prRow[0]) : '—'}</td>
            <td style="text-align: right;">${prRow ? formatNum(prRow[1]) : '—'}</td>
          </tr>
        `;
    }).join('')}
  </table>
  ${includeCharts && images.poSpendTrend ? `
  <div class="chart-box">
    <img src="${images.poSpendTrend}" alt="Purchase Order Spend Chart" />
    <div class="caption">Figure: Purchase Order Spend &amp; Pipeline Activity</div>
  </div>` : ''}` : ''}

  ${showOperations ? `
  <h2>Inventory Category Stock &amp; Valuation Breakdown</h2>
  <table>
    <tr>
      <th>Inventory Category</th>
      <th style="text-align: right;">SKUs</th>
      <th style="text-align: right;">Total Units</th>
      <th style="text-align: right;">Valuation</th>
    </tr>
    ${summary.categoryStats.map((c) => `
      <tr>
        <td><strong>${escapeHtml(c.category)}</strong></td>
        <td style="text-align: right;">${formatNum(c.skuCount)}</td>
        <td style="text-align: right;">${formatNum(c.totalUnits)}</td>
        <td style="text-align: right;">${formatCurrency(c.totalValue)}</td>
      </tr>
    `).join('')}
  </table>
  ${includeCharts && images.inventoryCategory ? `
  <div class="chart-box">
    <img src="${images.inventoryCategory}" alt="Inventory Category Distribution Chart" />
    <div class="caption">Figure: Warehouse Stock Units by Inventory Category</div>
  </div>` : ''}

  <h2>Low-Stock &amp; Out-of-Stock Watchlist</h2>
  ${summary.alertWatchlist.length === 0 ? `
    <p style="color: #059669; font-weight: bold;">All ${formatNum(summary.totalSkus)} catalogued SKUs are above configured minimum stock thresholds.</p>
  ` : `
    <table>
      <tr>
        <th>SKU</th>
        <th>Item Name</th>
        <th>Category</th>
        <th>Zone</th>
        <th style="text-align: right;">Stock</th>
        <th style="text-align: right;">Min</th>
        <th>Status</th>
      </tr>
      ${summary.alertWatchlist.map((it) => `
        <tr>
          <td><code>${escapeHtml(it.item_code)}</code></td>
          <td><strong>${escapeHtml(it.item_name)}</strong></td>
          <td>${escapeHtml(it.category)}</td>
          <td>${escapeHtml(it.storage_location)}</td>
          <td style="text-align: right;">${formatNum(it.current_stock)} ${escapeHtml(it.unit)}</td>
          <td style="text-align: right;">${formatNum(it.minimum_stock)} ${escapeHtml(it.unit)}</td>
          <td>${it.stockStatus}</td>
        </tr>
      `).join('')}
    </table>
  `}

  <h2>Quality Control &amp; Supplier Replacements</h2>
  <table>
    <tr>
      <th>Total Defective Units</th>
      <th>Quarantined Units</th>
      <th>Returned to Suppliers</th>
      <th>Replacements Received</th>
      <th>Accepted After Inspection</th>
      <th>Awaiting Fulfillment</th>
    </tr>
    <tr>
      <td>${formatNum(summary.defectives.totalDefectiveUnits)}</td>
      <td>${formatNum(summary.defectives.quarantinedUnits)}</td>
      <td>${formatNum(summary.defectives.actuallyReturnedUnits)}</td>
      <td>${formatNum(summary.replacements.totalReplacementsReceived)}</td>
      <td>${formatNum(summary.replacements.acceptedAfterInspectionUnits)}</td>
      <td>${formatNum(summary.replacements.awaitingFulfillmentCount)}</td>
    </tr>
  </table>` : ''}

  ${showKpis ? `
  <h2>KPI Directory &amp; Strategic Takeaways</h2>
  <table>
    <tr>
      <th>KPI Metric</th>
      <th>Current Value</th>
      <th>Context</th>
      <th>Description</th>
    </tr>
    ${(data.kpis || []).map(k => `
      <tr>
        <td><strong>${escapeHtml(k.label)}</strong></td>
        <td><strong>${escapeHtml(k.value)}</strong></td>
        <td>${escapeHtml(k.change || 'Stable')}</td>
        <td>${escapeHtml(k.description)}</td>
      </tr>
    `).join('')}
  </table>
  <table>
    <tr>
      <th>Domain</th>
      <th>Insight Description</th>
      <th>Actionable Recommendation</th>
    </tr>
    ${(data.insights || []).map(i => `
      <tr>
        <td><strong>${escapeHtml(i.title)}</strong></td>
        <td>${escapeHtml(i.description)}</td>
        <td style="color: #db2777;">${escapeHtml(i.actionText || 'Continue routine audit')}</td>
      </tr>
    `).join('')}
  </table>` : ''}

  ${showForecast ? `
  <h2>Procurement Spend &amp; Replenishment Outlook</h2>
  <table>
    <tr>
      <th>Total Inventory Valuation</th>
      <th>MTD Committed Spend</th>
      <th>Projected Next-Month Outlay</th>
      <th>Active Replenishment Exposure</th>
    </tr>
    <tr>
      <td><strong>${formatCurrency(summary.totalValuation)}</strong></td>
      <td><strong>${formatCurrency(summary.mtdSpend)}</strong></td>
      <td style="color: #059669; font-weight: bold;">${formatCurrency(summary.projectedNextMonthSpend)}</td>
      <td style="color: #d97706; font-weight: bold;">${formatCurrency(summary.replenishmentExposureValue)}</td>
    </tr>
  </table>
  ${(summary.issuedPOs.monthlyTrend || []).length > 0 ? `
  <table>
    <tr>
      <th>Month</th>
      <th style="text-align: right;">Orders Issued</th>
      <th style="text-align: right;">Approved Spend Value</th>
    </tr>
    ${summary.issuedPOs.monthlyTrend.map((m) => `
      <tr>
        <td><strong>${escapeHtml(m.month)}</strong></td>
        <td style="text-align: right;">${formatNum(m.count)}</td>
        <td style="text-align: right;">${formatCurrency(m.value)}</td>
      </tr>
    `).join('')}
  </table>` : ''}` : ''}

  ${showReports ? `
  <h2>Purchase Orders Ledger</h2>
  <table>
    <tr>
      <th>PO Number</th>
      <th>Supplier / Vendor</th>
      <th>Approval Status</th>
      <th style="text-align: right;">Amount</th>
      <th>Status</th>
      <th>Date</th>
    </tr>
    ${summary.purchaseOrders.slice(0, 25).map((po: any) => `
      <tr>
        <td><code>${escapeHtml(po.po_number || String(po.id || '').slice(0, 8))}</code></td>
        <td><strong>${escapeHtml(po.supplier_name || 'Approved Supplier')}</strong></td>
        <td>${escapeHtml(`${po.admin_approval || 'Pending'} / ${po.financial_approval || 'Pending'}`)}</td>
        <td style="text-align: right;">${formatCurrency(po.total_amount || 0)}</td>
        <td>${escapeHtml(po.status || 'Pending')}</td>
        <td>${formatDateLabel(po.created_at)}</td>
      </tr>
    `).join('')}
  </table>

  <h2>Purchase Requisitions Ledger</h2>
  <table>
    <tr>
      <th>PR Number</th>
      <th>Department</th>
      <th>Requested By</th>
      <th>Priority</th>
      <th style="text-align: right;">Items</th>
      <th>Status</th>
    </tr>
    ${summary.procurement.slice(0, 25).map((pr: any) => `
      <tr>
        <td><code>${escapeHtml(pr.request_number || String(pr.id || '').slice(0, 8))}</code></td>
        <td>${escapeHtml(pr.department || 'General')}</td>
        <td>${escapeHtml(pr.requested_by || 'Staff')}</td>
        <td>${escapeHtml(pr.priority || 'Normal')}</td>
        <td style="text-align: right;">${Array.isArray(pr.items) ? pr.items.length : 0}</td>
        <td>${escapeHtml(pr.status || 'Pending')}</td>
      </tr>
    `).join('')}
  </table>

  <h2>Inventory Catalog Audit (Top 30 SKUs)</h2>
  <table>
    <tr>
      <th>SKU</th>
      <th>Item Name</th>
      <th>Category</th>
      <th>Zone</th>
      <th style="text-align: right;">Stock</th>
      <th style="text-align: right;">Min</th>
      <th>Status</th>
      <th style="text-align: right;">Value</th>
    </tr>
    ${summary.normalizedInventory.slice(0, 30).map((it) => `
      <tr>
        <td><code>${escapeHtml(it.item_code)}</code></td>
        <td><strong>${escapeHtml(it.item_name)}</strong></td>
        <td>${escapeHtml(it.category)}</td>
        <td>${escapeHtml(it.storage_location)}</td>
        <td style="text-align: right;">${formatNum(it.current_stock)} ${escapeHtml(it.unit)}</td>
        <td style="text-align: right;">${formatNum(it.minimum_stock)}</td>
        <td>${it.stockStatus}</td>
        <td style="text-align: right;">${formatCurrency(it.valuation)}</td>
      </tr>
    `).join('')}
  </table>` : ''}

  <p style="font-size: 8pt; color: #64748b; margin-top: 20pt; border-top: 1pt solid #cbd5e1; padding-top: 6pt;">
    <strong>${escapeHtml(EXECUTIVE_BRAND.companyLegalName)}</strong> · ${escapeHtml(EXECUTIVE_BRAND.address)}<br/>
    ${escapeHtml(EXECUTIVE_BRAND.reportingCenter)} · Ref: ${escapeHtml(docRef)} · Generated on ${reportDate}
  </p>
</body>
</html>`;

    const blob = new Blob(['\ufeff' + htmlContent], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `airship-executive-${scope}-${new Date().toISOString().slice(0, 10)}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * EXCEL (.xls) EXPORT
 */
function exportExecutiveExcel(
    data: ExecutiveDataPayload,
    summary: ReturnType<typeof computeSupplyChainSummary>,
    scope: ExecutiveExportScope
) {
    const reportDate = new Date().toISOString().slice(0, 10);

    const showAll = scope === 'all';
    const showOverview = showAll || scope === 'overview';
    const showOperations = showAll || scope === 'operations';
    const showKpis = showAll || scope === 'kpis';
    const showForecast = showAll || scope === 'forecast';
    const showReports = showAll || scope === 'reports';

    const excelHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <style>
    .title { font-size: 14pt; font-weight: bold; color: #0f172a; }
    .subtitle { font-size: 10pt; font-weight: bold; color: #e11d48; }
    .header-cell { background-color: #f1f5f9; font-weight: bold; border: 0.5pt solid #cbd5e1; color: #1e293b; }
    .section-cell { background-color: #e2e8f0; font-weight: bold; color: #0f172a; font-size: 11pt; }
    .data-cell { border: 0.5pt solid #e2e8f0; }
    .pink-cell { color: #db2777; font-weight: bold; }
    .green-cell { color: #059669; font-weight: bold; }
  </style>
</head>
<body>
  <table>
    <tr>
      <td colspan="8" class="title">${escapeHtml(EXECUTIVE_BRAND.companyLegalName.toUpperCase())}</td>
    </tr>
    <tr>
      <td colspan="8" style="font-size: 9pt; color: #334155;">Division: ${escapeHtml(EXECUTIVE_BRAND.division)} | Headquarters: ${escapeHtml(EXECUTIVE_BRAND.address)}</td>
    </tr>
    <tr>
      <td colspan="8" class="subtitle">Report: ${escapeHtml(SCOPE_TITLES[scope])} | Classification: Confidential Executive Briefing | Generated on ${reportDate}</td>
    </tr>
    <tr><td></td></tr>

    ${(showOverview || showKpis) ? `
    <tr>
      <td colspan="8" class="section-cell">1. EXECUTIVE SUPPLY CHAIN KPI SCORECARD</td>
    </tr>
    <tr>
      <td class="header-cell">Warehouse Total Stock</td>
      <td class="header-cell">Inventory Valuation</td>
      <td class="header-cell">Catalogued SKUs</td>
      <td class="header-cell">Out / Low Stock Alerts</td>
      <td class="header-cell">Active POs / Total POs</td>
      <td class="header-cell">MTD Committed Spend</td>
      <td class="header-cell">Pending Requisitions</td>
      <td class="header-cell">Active Suppliers</td>
    </tr>
    <tr>
      <td class="data-cell pink-cell">${summary.totalUnits}</td>
      <td class="data-cell pink-cell">${formatCurrency(summary.totalValuation)}</td>
      <td class="data-cell">${summary.totalSkus}</td>
      <td class="data-cell">${summary.outOfStockItems.length} Out / ${summary.lowStockItems.length} Low</td>
      <td class="data-cell">${summary.openPOs} / ${summary.totalPOs}</td>
      <td class="data-cell green-cell">${formatCurrency(summary.mtdSpend)}</td>
      <td class="data-cell">${summary.pendingPRs} / ${summary.totalPRs}</td>
      <td class="data-cell green-cell">${summary.activeSuppliers} / ${summary.totalSuppliers}</td>
    </tr>
    <tr><td></td></tr>` : ''}

    ${showOperations ? `
    <tr>
      <td colspan="8" class="section-cell">2. INVENTORY CATEGORY &amp; PIPELINE STATUS BREAKDOWN</td>
    </tr>
    <tr>
      <th class="header-cell" colspan="2">Inventory Category</th>
      <th class="header-cell" colspan="2">SKU Count</th>
      <th class="header-cell" colspan="2">Stock Units</th>
      <th class="header-cell" colspan="2">Valuation</th>
    </tr>
    ${summary.categoryStats.map((c) => `
      <tr>
        <td class="data-cell" colspan="2"><strong>${escapeHtml(c.category)}</strong></td>
        <td class="data-cell" colspan="2" style="text-align: right;">${c.skuCount}</td>
        <td class="data-cell" colspan="2" style="text-align: right;">${c.totalUnits}</td>
        <td class="data-cell" colspan="2" style="text-align: right;">${formatCurrency(c.totalValue)}</td>
      </tr>
    `).join('')}
    <tr><td></td></tr>
    <tr>
      <th class="header-cell" colspan="2">Purchase Order Status</th>
      <th class="header-cell" colspan="2">PO Count</th>
      <th class="header-cell" colspan="2">Purchase Request Status</th>
      <th class="header-cell" colspan="2">PR Count</th>
    </tr>
    ${Array.from({ length: Math.max(summary.poStatusList.length, summary.prStatusList.length, 1) }).map((_, idx) => {
        const poRow = summary.poStatusList[idx];
        const prRow = summary.prStatusList[idx];
        return `
          <tr>
            <td class="data-cell" colspan="2">${poRow ? escapeHtml(poRow[0]) : '—'}</td>
            <td class="data-cell" colspan="2" style="text-align: right;">${poRow ? poRow[1] : '—'}</td>
            <td class="data-cell" colspan="2">${prRow ? escapeHtml(prRow[0]) : '—'}</td>
            <td class="data-cell" colspan="2" style="text-align: right;">${prRow ? prRow[1] : '—'}</td>
          </tr>
        `;
    }).join('')}
    <tr><td></td></tr>
    <tr>
      <td colspan="8" class="section-cell">3. LOW-STOCK &amp; OUT-OF-STOCK WATCHLIST (${summary.alertWatchlist.length})</td>
    </tr>
    <tr>
      <th class="header-cell">SKU</th>
      <th class="header-cell" colspan="2">Item Name</th>
      <th class="header-cell">Category</th>
      <th class="header-cell">Zone</th>
      <th class="header-cell">Current Stock</th>
      <th class="header-cell">Min Stock</th>
      <th class="header-cell">Status</th>
    </tr>
    ${summary.alertWatchlist.length > 0 ? summary.alertWatchlist.map((it) => `
      <tr>
        <td class="data-cell">${escapeHtml(it.item_code)}</td>
        <td class="data-cell" colspan="2"><strong>${escapeHtml(it.item_name)}</strong></td>
        <td class="data-cell">${escapeHtml(it.category)}</td>
        <td class="data-cell">${escapeHtml(it.storage_location)}</td>
        <td class="data-cell" style="text-align: right;">${it.current_stock} ${escapeHtml(it.unit)}</td>
        <td class="data-cell" style="text-align: right;">${it.minimum_stock}</td>
        <td class="data-cell">${it.stockStatus}</td>
      </tr>
    `).join('') : `<tr><td class="data-cell" colspan="8">All SKUs are above minimum stock thresholds.</td></tr>`}
    <tr><td></td></tr>` : ''}

    ${showKpis ? `
    <tr>
      <td colspan="8" class="section-cell">4. COMPLETE KPI DIRECTORY &amp; STRATEGIC TAKEAWAYS</td>
    </tr>
    <tr>
      <th class="header-cell" colspan="2">Metric Label</th>
      <th class="header-cell" colspan="2">Metric Value</th>
      <th class="header-cell" colspan="4">Strategic Context</th>
    </tr>
    ${(data.kpis || []).map(k => `
      <tr>
        <td class="data-cell" colspan="2"><strong>${escapeHtml(k.label)}</strong></td>
        <td class="data-cell" colspan="2"><strong>${escapeHtml(k.value)}</strong></td>
        <td class="data-cell" colspan="4">${escapeHtml(k.description)}</td>
      </tr>
    `).join('')}
    <tr><td></td></tr>` : ''}

    ${showForecast ? `
    <tr>
      <td colspan="8" class="section-cell">5. PROCUREMENT SPEND &amp; REPLENISHMENT OUTLOOK</td>
    </tr>
    <tr>
      <th class="header-cell" colspan="2">Total Inventory Valuation</th>
      <th class="header-cell" colspan="2">MTD PO Committed Spend</th>
      <th class="header-cell" colspan="2">Projected Next-Month Outlay</th>
      <th class="header-cell" colspan="2">Replenishment Exposure</th>
    </tr>
    <tr>
      <td class="data-cell" colspan="2">${formatCurrency(summary.totalValuation)}</td>
      <td class="data-cell" colspan="2">${formatCurrency(summary.mtdSpend)}</td>
      <td class="data-cell" colspan="2">${formatCurrency(summary.projectedNextMonthSpend)}</td>
      <td class="data-cell" colspan="2">${formatCurrency(summary.replenishmentExposureValue)}</td>
    </tr>
    ${(summary.issuedPOs.monthlyTrend || []).length > 0 ? `
    <tr>
      <th class="header-cell" colspan="3">Month</th>
      <th class="header-cell" colspan="2">Orders Issued</th>
      <th class="header-cell" colspan="3">Approved Spend Value</th>
    </tr>
    ${summary.issuedPOs.monthlyTrend.map((m) => `
      <tr>
        <td class="data-cell" colspan="3">${escapeHtml(m.month)}</td>
        <td class="data-cell" colspan="2" style="text-align: right;">${m.count}</td>
        <td class="data-cell" colspan="3" style="text-align: right;">${formatCurrency(m.value)}</td>
      </tr>
    `).join('')}` : ''}
    <tr><td></td></tr>` : ''}

    ${showReports ? `
    <tr>
      <td colspan="8" class="section-cell">6. PURCHASE ORDERS AUDIT LEDGER</td>
    </tr>
    <tr>
      <th class="header-cell">PO Number</th>
      <th class="header-cell" colspan="2">Supplier / Vendor</th>
      <th class="header-cell" colspan="2">Admin / Financial Approval</th>
      <th class="header-cell">Total Amount</th>
      <th class="header-cell">Status</th>
      <th class="header-cell">Created Date</th>
    </tr>
    ${summary.purchaseOrders.slice(0, 50).map((po: any) => `
      <tr>
        <td class="data-cell">${escapeHtml(po.po_number || String(po.id || '').slice(0, 8))}</td>
        <td class="data-cell" colspan="2"><strong>${escapeHtml(po.supplier_name || 'Approved Supplier')}</strong></td>
        <td class="data-cell" colspan="2">${escapeHtml(`${po.admin_approval || 'Pending'} / ${po.financial_approval || 'Pending'}`)}</td>
        <td class="data-cell" style="text-align: right;">${formatCurrency(po.total_amount || 0)}</td>
        <td class="data-cell">${escapeHtml(po.status || 'Pending')}</td>
        <td class="data-cell">${formatDateLabel(po.created_at)}</td>
      </tr>
    `).join('')}
    <tr><td></td></tr>
    <tr>
      <td colspan="8" class="section-cell">7. PURCHASE REQUISITIONS LEDGER</td>
    </tr>
    <tr>
      <th class="header-cell">PR Number</th>
      <th class="header-cell">Department</th>
      <th class="header-cell" colspan="2">Requested By</th>
      <th class="header-cell">Priority</th>
      <th class="header-cell">Line Items</th>
      <th class="header-cell">Status</th>
      <th class="header-cell">Created Date</th>
    </tr>
    ${summary.procurement.slice(0, 50).map((pr: any) => `
      <tr>
        <td class="data-cell">${escapeHtml(pr.request_number || String(pr.id || '').slice(0, 8))}</td>
        <td class="data-cell">${escapeHtml(pr.department || 'General')}</td>
        <td class="data-cell" colspan="2">${escapeHtml(pr.requested_by || 'Staff')}</td>
        <td class="data-cell">${escapeHtml(pr.priority || 'Normal')}</td>
        <td class="data-cell" style="text-align: right;">${Array.isArray(pr.items) ? pr.items.length : 0}</td>
        <td class="data-cell">${escapeHtml(pr.status || 'Pending')}</td>
        <td class="data-cell">${formatDateLabel(pr.created_at)}</td>
      </tr>
    `).join('')}
    <tr><td></td></tr>
    <tr>
      <td colspan="8" class="section-cell">8. FULL INVENTORY CATALOG AUDIT</td>
    </tr>
    <tr>
      <th class="header-cell">SKU</th>
      <th class="header-cell">Item Name</th>
      <th class="header-cell">Category</th>
      <th class="header-cell">Zone</th>
      <th class="header-cell">Current Stock</th>
      <th class="header-cell">Min Stock</th>
      <th class="header-cell">Status</th>
      <th class="header-cell">Valuation</th>
    </tr>
    ${summary.normalizedInventory.map((it) => `
      <tr>
        <td class="data-cell">${escapeHtml(it.item_code)}</td>
        <td class="data-cell"><strong>${escapeHtml(it.item_name)}</strong></td>
        <td class="data-cell">${escapeHtml(it.category)}</td>
        <td class="data-cell">${escapeHtml(it.storage_location)}</td>
        <td class="data-cell" style="text-align: right;">${it.current_stock} ${escapeHtml(it.unit)}</td>
        <td class="data-cell" style="text-align: right;">${it.minimum_stock}</td>
        <td class="data-cell">${it.stockStatus}</td>
        <td class="data-cell" style="text-align: right;">${formatCurrency(it.valuation)}</td>
      </tr>
    `).join('')}
    ` : ''}
  </table>
</body>
</html>`;

    const blob = new Blob(['\ufeff' + excelHtml], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `airship-executive-${scope}-${reportDate}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
