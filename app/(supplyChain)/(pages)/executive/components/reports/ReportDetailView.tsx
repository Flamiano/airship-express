'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
    ArrowLeft,
    Download,
    Printer,
    RefreshCw,
    Search,
    ShieldCheck,
    Calendar,
    ChevronLeft,
    ChevronRight,
    FileText,
    Receipt,
    X,
    ChevronDown,
    Eye,
    FileSpreadsheet,
    Copy,
    Check,
    Package,
    Filter,
} from 'lucide-react';
import Portal from '../../../../components/client/Portal';
import { DigitalReceiptModal } from '../../../../components/modals/DigitalReceiptModal';
import { toast } from 'sonner';
import {
    NEU_SURFACE,
    NEU_SUBCARD,
    NEU_WELL,
    NEU_INPUT,
    NEU_BTN,
    NEU_BTN_PRIMARY,
    NEU_ICON_WELL,
    NEU_MODAL_SHELL,
} from '../../lib/executiveNeuStyles';
import {
    EXECUTIVE_BRAND,
    loadBrandLogoDataUrl,
    sanitizePdfText,
    escapeExportHtml,
} from '../../lib/executiveBrand';

interface ReportDetailViewProps {
    reportData: any;
    pendingTitle?: string;
    pendingPeriodLabel?: string;
    onBack: () => void;
    onRefresh: () => void;
    isLoading: boolean;
    isRealtimeActive?: boolean;
}

export const ReportDetailView: React.FC<ReportDetailViewProps> = ({
    reportData,
    pendingTitle,
    pendingPeriodLabel,
    onBack,
    onRefresh,
    isLoading,
    isRealtimeActive = false,
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [selectedMonthKey, setSelectedMonthKey] = useState('ALL');
    const [currentPage, setCurrentPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(15);
    const [sortField, setSortField] = useState<string>('');
    const [sortAsc, setSortAsc] = useState<boolean>(true);

    // Export dropdown state
    const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
    const exportMenuRef = useRef<HTMLDivElement>(null);

    // Digital receipt modal state (for PO Financial and Purchase Orders)
    const [selectedReceiptPo, setSelectedReceiptPo] = useState<any>(null);

    // Record inspector modal state (to view any row details)
    const [inspectingRecord, setInspectingRecord] = useState<any>(null);
    const [copiedRecordKey, setCopiedRecordKey] = useState<string | null>(null);

    const {
        title,
        summary,
        periodLabel,
        kpis = [],
        records = [],
        monthlyBreakdown = [],
        metadata = {},
    } = reportData || {};

    const category = metadata.category || '';

    // Reset sub-filters & page only when switching report category or period
    useEffect(() => {
        setSelectedMonthKey('ALL');
        setStatusFilter('ALL');
        setSearchTerm('');
        setCurrentPage(1);
    }, [category, periodLabel]);

    // Derive unique status options for quick filtering
    const availableStatuses = useMemo(() => {
        const set = new Set<string>();
        for (const r of records) {
            const candidate =
                category === 'po-financial'
                    ? r.payment_status || r.status
                    : category === 'stock-movements'
                    ? r.movement_type || r.status
                    : r.status || r.payment_status || r.financial_approval;
            const trimmed = String(candidate || '').trim();
            if (trimmed) set.add(trimmed);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [records, category]);

    // Close export dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
                setIsExportMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Close modal on Escape key press
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (selectedReceiptPo) {
                    setSelectedReceiptPo(null);
                } else if (inspectingRecord) {
                    setInspectingRecord(null);
                } else {
                    onBack();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedReceiptPo, inspectingRecord, onBack]);

    // Filter records
    const filteredRecords = useMemo(() => {
        let list = [...records];

        if (selectedMonthKey !== 'ALL') {
            list = list.filter((r) => r.monthly_key === selectedMonthKey);
        }

        if (statusFilter !== 'ALL') {
            const target = statusFilter.trim().toLowerCase();
            list = list.filter((r) => {
                const candidates = [
                    r.status,
                    r.payment_status,
                    r.financial_approval,
                    r.movement_type,
                ];
                return candidates.some(
                    (c) => String(c || '').trim().toLowerCase() === target
                );
            });
        }

        if (searchTerm.trim()) {
            const term = searchTerm.toLowerCase().trim();
            list = list.filter((r) => {
                return Object.values(r).some((val) =>
                    String(val || '').toLowerCase().includes(term)
                );
            });
        }

        if (sortField) {
            list.sort((a, b) => {
                const valA = a[sortField];
                const valB = b[sortField];
                if (typeof valA === 'number' && typeof valB === 'number') {
                    return sortAsc ? valA - valB : valB - valA;
                }
                const strA = String(valA || '').toLowerCase();
                const strB = String(valB || '').toLowerCase();
                return sortAsc ? strA.localeCompare(strB) : strB.localeCompare(strA);
            });
        }

        return list;
    }, [records, selectedMonthKey, searchTerm, statusFilter, sortField, sortAsc]);

    // Pagination
    const totalPages = Math.ceil(filteredRecords.length / rowsPerPage) || 1;
    const safeCurrentPage = Math.min(currentPage, totalPages);

    const paginatedRecords = useMemo(() => {
        const start = (safeCurrentPage - 1) * rowsPerPage;
        return filteredRecords.slice(start, start + rowsPerPage);
    }, [filteredRecords, safeCurrentPage, rowsPerPage]);

    // Handle column sorting toggle
    const handleSort = (field: string) => {
        if (sortField === field) {
            setSortAsc(!sortAsc);
        } else {
            setSortField(field);
            setSortAsc(true);
        }
    };

    const getReportDocMeta = () => {
        const cleanCat = (category || 'report').replace(/[^a-zA-Z0-9_-]/g, '_');
        const fileSuffix =
            metadata.fileSuffix ||
            `${metadata.year || '2026'}_${String(metadata.month || '01').padStart(2, '0')}`;
        const docRef = `AE-RPT-${cleanCat.toUpperCase()}-${fileSuffix}`;
        return { cleanCat, fileSuffix, docRef };
    };

    const csvCell = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    // 1. Export as CSV
    const handleExportCSV = () => {
        setIsExportMenuOpen(false);
        if (!records.length) {
            toast.error('No records available to export');
            return;
        }

        const { cleanCat, fileSuffix, docRef } = getReportDocMeta();
        const cols = getCategoryColumns(category);
        const csvRows: string[] = [
            csvCell(EXECUTIVE_BRAND.companyLegalName.toUpperCase()),
            [csvCell('Division'), csvCell(EXECUTIVE_BRAND.division)].join(','),
            [csvCell('Headquarters'), csvCell(EXECUTIVE_BRAND.address)].join(','),
            [csvCell('Classification'), csvCell('CONFIDENTIAL EXECUTIVE REPORT')].join(','),
            [csvCell('Report Title'), csvCell(title || 'Executive Confidential Report')].join(','),
            [csvCell('Document Ref'), csvCell(docRef)].join(','),
            [csvCell('Reporting Period'), csvCell(periodLabel || '')].join(','),
            [csvCell('Authorized Executive'), csvCell(metadata.authorizedExecutive || 'Executive')].join(','),
            [csvCell('Generated At'), csvCell(metadata.generatedAt || new Date().toISOString())].join(','),
            [csvCell('Exported Records'), csvCell(filteredRecords.length)].join(','),
        ];

        if (kpis.length > 0) {
            csvRows.push('');
            csvRows.push(csvCell('EXECUTIVE KPI SUMMARY'));
            csvRows.push([csvCell('Metric'), csvCell('Value'), csvCell('Note')].join(','));
            for (const kpi of kpis as Array<{ label?: string; value?: unknown; note?: string }>) {
                csvRows.push([csvCell(kpi.label || ''), csvCell(kpi.value ?? ''), csvCell(kpi.note || '')].join(','));
            }
        }

        csvRows.push('');
        csvRows.push(cols.map((c) => csvCell(c.label.toUpperCase())).join(','));

        for (const row of filteredRecords) {
            const values = cols.map((c) => csvCell(c.value(row)));
            csvRows.push(values.join(','));
        }

        const blob = new Blob(['\ufeff' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${cleanCat}_report_${fileSuffix}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast.success('CSV report downloaded successfully');
    };

    // 2. Export as PDF
    const handleExportPDF = async () => {
        setIsExportMenuOpen(false);
        if (!records.length) {
            toast.error('No records available to export');
            return;
        }

        const toastId = toast.loading('Generating executive PDF report...');
        try {
            const [{ default: jsPDF }, autotableModule, logo] = await Promise.all([
                import('jspdf'),
                import('jspdf-autotable'),
                loadBrandLogoDataUrl(),
            ]);
            const autoTable = autotableModule.autoTable || (autotableModule.default as any)?.autoTable || autotableModule.default;

            const { cleanCat, fileSuffix, docRef } = getReportDocMeta();
            const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
            const pageWidth = doc.internal.pageSize.getWidth();
            const pageHeight = doc.internal.pageSize.getHeight();
            const margin = 36;
            let cursorY = 24;

            // Top corporate accent stripe
            doc.setFillColor(219, 39, 119);
            doc.rect(0, 0, pageWidth, 4, 'F');

            // Official Corporate Letterhead (Left)
            let brandStartX = margin;
            if (logo) {
                try {
                    const logoH = 32;
                    const logoW = Math.round(logoH * (logo.width / logo.height));
                    doc.addImage(logo.dataUrl, 'PNG', margin, cursorY + 2, logoW, logoH);
                    brandStartX = margin + logoW + 12;
                } catch (e) {
                    console.warn('Could not render logo in PDF:', e);
                }
            }

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(17);
            doc.setTextColor(15, 23, 42);
            doc.text('Airship', brandStartX, cursorY + 13);
            const airshipWidth = doc.getTextWidth('Airship');
            doc.setTextColor(219, 39, 119);
            doc.text('Express', brandStartX + airshipWidth + 3, cursorY + 13);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(51, 65, 85);
            doc.text(`${EXECUTIVE_BRAND.companyLegalName} · ${EXECUTIVE_BRAND.division}`, brandStartX, cursorY + 24);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(EXECUTIVE_BRAND.address, brandStartX, cursorY + 34);

            // Classification & Reference Block (Right)
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.setTextColor(219, 39, 119);
            doc.text('CONFIDENTIAL EXECUTIVE AUDIT', pageWidth - margin, cursorY + 11, { align: 'right' });

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(15, 23, 42);
            doc.text(`Doc Ref: ${docRef}`, pageWidth - margin, cursorY + 21, { align: 'right' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(`Authorized: ${sanitizePdfText(metadata.authorizedExecutive || 'Executive')}`, pageWidth - margin, cursorY + 30, { align: 'right' });

            doc.setFontSize(7);
            doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - margin, cursorY + 39, { align: 'right' });

            cursorY += 46;

            // Pink Letterhead Divider
            doc.setDrawColor(219, 39, 119);
            doc.setLineWidth(1.2);
            doc.line(margin, cursorY, pageWidth - margin, cursorY);
            cursorY += 14;

            // Report Title & Reporting Window
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(13);
            doc.setTextColor(15, 23, 42);
            doc.text(sanitizePdfText(title || 'Confidential Executive Report'), margin, cursorY);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(100, 116, 139);
            doc.text(
                `Reporting Period: ${sanitizePdfText(periodLabel || 'Monthly')} · Total Records Exported: ${filteredRecords.length}`,
                margin,
                cursorY + 13
            );
            cursorY += 22;

            // Summary Box
            if (summary) {
                const cleanSummary = sanitizePdfText(summary);
                doc.setFillColor(248, 250, 252);
                doc.setDrawColor(226, 232, 240);
                const sumLines = doc.splitTextToSize(cleanSummary, pageWidth - margin * 2 - 20);
                const sumH = Math.min(42, sumLines.length * 10 + 12);
                doc.roundedRect(margin, cursorY, pageWidth - margin * 2, sumH, 4, 4, 'FD');
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.5);
                doc.setTextColor(71, 85, 105);
                doc.text(sumLines.slice(0, 3), margin + 10, cursorY + 12);
                cursorY += sumH + 10;
            }

            // KPI Scorecard Strip
            const visibleKpis = (kpis as Array<{ label?: string; value?: unknown; note?: string; status?: string }>).slice(0, 6);
            if (visibleKpis.length > 0) {
                const gap = 8;
                const cardW = (pageWidth - margin * 2 - gap * (visibleKpis.length - 1)) / visibleKpis.length;
                const cardH = 42;

                visibleKpis.forEach((kpi, idx) => {
                    const x = margin + idx * (cardW + gap);
                    doc.setFillColor(248, 250, 252);
                    doc.setDrawColor(226, 232, 240);
                    doc.setLineWidth(0.6);
                    doc.roundedRect(x, cursorY, cardW, cardH, 4, 4, 'FD');

                    // Left pink accent bar
                    doc.setFillColor(219, 39, 119);
                    doc.rect(x, cursorY + 4, 2.5, cardH - 8, 'F');

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(6.5);
                    doc.setTextColor(100, 116, 139);
                    const lbl = doc.splitTextToSize(sanitizePdfText(kpi.label || '').toUpperCase(), cardW - 14)[0] || '';
                    doc.text(lbl, x + 8, cursorY + 12);

                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(9.5);
                    if (kpi.status === 'danger') doc.setTextColor(225, 29, 72);
                    else if (kpi.status === 'warning') doc.setTextColor(217, 119, 6);
                    else if (kpi.status === 'good') doc.setTextColor(5, 150, 105);
                    else doc.setTextColor(15, 23, 42);
                    const valText = doc.splitTextToSize(sanitizePdfText(kpi.value ?? '—'), cardW - 14)[0] || '—';
                    doc.text(valText, x + 8, cursorY + 25);

                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(6.5);
                    doc.setTextColor(100, 116, 139);
                    const noteText = doc.splitTextToSize(sanitizePdfText(kpi.note || 'Monthly figure'), cardW - 14)[0] || '';
                    doc.text(noteText, x + 8, cursorY + 35);
                });

                cursorY += cardH + 12;
            }

            // Table Data
            const cols = getCategoryColumns(category);
            const head = [cols.map((c) => sanitizePdfText(c.label))];
            const body = filteredRecords.map((r) => cols.map((c) => sanitizePdfText(c.value(r))));

            autoTable(doc, {
                startY: cursorY,
                head,
                body,
                margin: { left: margin, right: margin, bottom: 34 },
                theme: 'grid',
                headStyles: {
                    fillColor: [219, 39, 119],
                    textColor: [255, 255, 255],
                    font: 'helvetica',
                    fontStyle: 'bold',
                    fontSize: 7.5,
                    cellPadding: 4,
                },
                styles: {
                    font: 'helvetica',
                    fontSize: 7,
                    cellPadding: 4,
                    textColor: [30, 41, 59],
                    lineColor: [226, 232, 240],
                    lineWidth: 0.5,
                    overflow: 'linebreak',
                },
                alternateRowStyles: {
                    fillColor: [248, 250, 252],
                },
            });

            // Branded Pagination Footer on Every Page
            const pageCount = doc.getNumberOfPages();
            for (let p = 1; p <= pageCount; p++) {
                doc.setPage(p);
                doc.setDrawColor(226, 232, 240);
                doc.setLineWidth(0.6);
                doc.line(margin, pageHeight - 26, pageWidth - margin, pageHeight - 26);

                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.5);
                doc.setTextColor(148, 163, 184);
                doc.text(
                    `${EXECUTIVE_BRAND.companyLegalName} · ${EXECUTIVE_BRAND.address} · Confidential Executive Report`,
                    margin,
                    pageHeight - 14
                );
                doc.text(`Ref: ${docRef} · Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 14, { align: 'right' });
            }

            doc.save(`${cleanCat}_report_${fileSuffix}.pdf`);
            toast.success('Executive PDF report downloaded successfully', { id: toastId });
        } catch (err: any) {
            console.error('PDF export error:', err);
            toast.error('Failed to export PDF: ' + (err?.message || 'Error generating PDF'), { id: toastId });
        }
    };

    // 3. Export as Word (.doc)
    const handleExportWord = async () => {
        setIsExportMenuOpen(false);
        if (!records.length) {
            toast.error('No records available to export');
            return;
        }

        const toastId = toast.loading('Generating Word document...');
        try {
            const logo = await loadBrandLogoDataUrl();
            const origin = typeof window !== 'undefined' ? window.location.origin : '';
            const logoSrc = logo?.dataUrl || (origin ? `${origin}${EXECUTIVE_BRAND.logoPath}` : EXECUTIVE_BRAND.logoPath);
            const imgH = 38;
            const imgW = Math.round(
                imgH *
                    ((logo?.width || EXECUTIVE_BRAND.defaultLogoWidth) /
                        (logo?.height || EXECUTIVE_BRAND.defaultLogoHeight))
            );

            const { cleanCat, fileSuffix, docRef } = getReportDocMeta();
            const cols = getCategoryColumns(category);

            const kpiRowsHtml = (kpis as Array<{ label?: string; value?: unknown; note?: string }>).length > 0
                ? `<table class="kpi-table">
                    <thead>
                        <tr>
                            <th>Executive Metric</th>
                            <th>Reported Value</th>
                            <th>Context / Notes</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(kpis as Array<{ label?: string; value?: unknown; note?: string }>)
                            .map(
                                (k) => `<tr>
                                    <td><strong>${escapeExportHtml(k.label || '')}</strong></td>
                                    <td style="color: #db2777; font-weight: bold;">${escapeExportHtml(k.value ?? '—')}</td>
                                    <td>${escapeExportHtml(k.note || 'Monthly figure')}</td>
                                </tr>`
                            )
                            .join('')}
                    </tbody>
                </table>`
                : '';

            const tableHeaderHtml = cols
                .map(
                    (c) =>
                        `<th style="background-color: #db2777; color: #ffffff; padding: 7px 8px; border: 1px solid #cbd5e1; font-size: 8.5pt; text-align: left;">${escapeExportHtml(c.label)}</th>`
                )
                .join('');

            const tableRowsHtml = filteredRecords
                .map((row, idx) => {
                    const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
                    const cells = cols
                        .map((c) => {
                            const val = c.value(row);
                            return `<td style="padding: 6px 8px; border: 1px solid #e2e8f0; font-size: 8pt; color: #1e293b;">${escapeExportHtml(val)}</td>`;
                        })
                        .join('');
                    return `<tr style="background-color: ${bg};">${cells}</tr>`;
                })
                .join('');

            const wordHtml = `
                <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
                <head>
                    <meta charset="utf-8">
                    <title>${escapeExportHtml(EXECUTIVE_BRAND.companyShortName)} - ${escapeExportHtml(title || 'Executive Report')}</title>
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
                        body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; margin: 24px; color: #0f172a; }
                        h1 { color: #0f172a; font-size: 15pt; margin: 12px 0 3px 0; }
                        .letterhead { width: 100%; border-collapse: collapse; border-bottom: 2pt solid #db2777; margin-bottom: 12px; }
                        .letterhead td { border: none; padding: 0 0 10px 0; vertical-align: middle; }
                        .period-line { color: #475569; font-size: 9pt; margin-bottom: 12px; }
                        .badge { color: #db2777; font-weight: bold; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.4px; }
                        .summary-box { background-color: #f8fafc; border: 1px solid #e2e8f0; padding: 10px; font-size: 8.5pt; color: #334155; margin-bottom: 14px; }
                        table.data-table, table.kpi-table { border-collapse: collapse; width: 100%; margin-top: 8px; margin-bottom: 14px; }
                        table.kpi-table th { background-color: #f1f5f9; color: #0f172a; padding: 6px 8px; border: 1px solid #cbd5e1; font-size: 8.5pt; text-align: left; }
                        table.kpi-table td { padding: 5px 8px; border: 1px solid #e2e8f0; font-size: 8.5pt; color: #334155; }
                        .footer { margin-top: 22px; font-size: 8pt; color: #64748b; border-top: 1px solid #cbd5e1; padding-top: 8px; }
                    </style>
                </head>
                <body>
                    <table class="letterhead">
                        <tr>
                            <td style="width: ${imgW + 14}px;">
                                <img src="${logoSrc}" width="${imgW}" height="${imgH}" alt="Airship Express Logo" />
                            </td>
                            <td>
                                <div style="font-size: 16pt; font-weight: bold; color: #0f172a; line-height: 1.1;">AIRSHIP <span style="color: #db2777;">EXPRESS</span></div>
                                <div style="font-size: 9.5pt; font-weight: bold; color: #1e293b; margin-top: 2px;">${escapeExportHtml(EXECUTIVE_BRAND.companyLegalName)}</div>
                                <div style="font-size: 8.5pt; color: #475569;">${escapeExportHtml(EXECUTIVE_BRAND.division)}</div>
                                <div style="font-size: 8pt; color: #64748b;">${escapeExportHtml(EXECUTIVE_BRAND.address)}</div>
                            </td>
                            <td style="text-align: right;">
                                <div class="badge">CONFIDENTIAL EXECUTIVE REPORT</div>
                                <div style="font-size: 8.5pt; color: #0f172a; font-weight: bold; margin-top: 2px;">Doc Ref: ${escapeExportHtml(docRef)}</div>
                                <div style="font-size: 8pt; color: #475569;">Authorized: ${escapeExportHtml(metadata.authorizedExecutive || 'Executive')}</div>
                                <div style="font-size: 7.5pt; color: #64748b;">Generated: ${escapeExportHtml(new Date().toLocaleString())}</div>
                            </td>
                        </tr>
                    </table>

                    <h1>${escapeExportHtml(title || 'Confidential Executive Report')}</h1>
                    <div class="period-line">
                        <strong>Reporting Period:</strong> ${escapeExportHtml(periodLabel || 'Monthly')} | <strong>Records Exported:</strong> ${filteredRecords.length}
                    </div>
                    ${summary ? `<div class="summary-box">${escapeExportHtml(summary)}</div>` : ''}
                    ${kpiRowsHtml}
                    <table class="data-table">
                        <thead><tr>${tableHeaderHtml}</tr></thead>
                        <tbody>${tableRowsHtml}</tbody>
                    </table>
                    <div class="footer">
                        <strong>${escapeExportHtml(EXECUTIVE_BRAND.companyLegalName)}</strong> · ${escapeExportHtml(EXECUTIVE_BRAND.address)}<br/>
                        Generated by ${escapeExportHtml(EXECUTIVE_BRAND.reportingCenter)} · Valid for authorized internal review only.
                    </div>
                </body>
                </html>
            `;

            const blob = new Blob(['\ufeff', wordHtml], { type: 'application/msword' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${cleanCat}_report_${fileSuffix}.doc`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            toast.success('Word report document downloaded successfully', { id: toastId });
        } catch (err: any) {
            toast.error('Failed to export Word: ' + (err?.message || 'Error generating document'), { id: toastId });
        }
    };

    // 4. Print Branded Report via Isolated Iframe
    const handlePrint = async () => {
        if (!records.length) {
            window.print();
            return;
        }

        const logo = await loadBrandLogoDataUrl();
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const logoSrc = logo?.dataUrl || (origin ? `${origin}${EXECUTIVE_BRAND.logoPath}` : EXECUTIVE_BRAND.logoPath);
        const { docRef } = getReportDocMeta();
        const cols = getCategoryColumns(category);

        const kpiCardsHtml = (kpis as Array<{ label?: string; value?: unknown; note?: string; status?: string }>).length > 0
            ? `<div class="kpi-grid">
                ${(kpis as Array<{ label?: string; value?: unknown; note?: string; status?: string }>)
                    .slice(0, 6)
                    .map((k) => {
                        const valCls = k.status === 'danger' ? 'danger' : k.status === 'warning' ? 'warning' : k.status === 'good' ? 'good' : '';
                        return `<div class="kpi-card">
                            <div class="kpi-label">${escapeExportHtml(k.label || '')}</div>
                            <div class="kpi-value ${valCls}">${escapeExportHtml(k.value ?? '—')}</div>
                            <div class="kpi-note">${escapeExportHtml(k.note || 'Monthly figure')}</div>
                        </div>`;
                    })
                    .join('')}
            </div>`
            : '';

        const headerCells = cols.map((c) => `<th>${escapeExportHtml(c.label)}</th>`).join('');
        const bodyRows = filteredRecords
            .map(
                (row) =>
                    `<tr>${cols.map((c) => `<td>${escapeExportHtml(c.value(row))}</td>`).join('')}</tr>`
            )
            .join('');

        const printHtml = `<!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="utf-8" />
                <title>${escapeExportHtml(EXECUTIVE_BRAND.companyShortName)} - ${escapeExportHtml(title || 'Executive Report')}</title>
                <style>
                    @page { size: A4 landscape; margin: 10mm 12mm; }
                    * { box-sizing: border-box; }
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; background: #ffffff; margin: 0; font-size: 9.5px; line-height: 1.4; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    .letterhead { display: flex; justify-content: space-between; align-items: center; border-top: 3px solid #db2777; border-bottom: 1.5px solid #db2777; padding: 10px 0; margin-bottom: 12px; gap: 16px; }
                    .brand-wrap { display: flex; align-items: center; gap: 12px; }
                    .logo-box { height: 38px; display: flex; align-items: center; }
                    .logo-box img { height: 36px; width: auto; object-fit: contain; }
                    .brand-name { font-size: 16px; font-weight: 800; color: #0f172a; letter-spacing: -0.02em; }
                    .brand-name span { color: #db2777; }
                    .company-legal { font-size: 9px; font-weight: 700; color: #334155; }
                    .company-addr { font-size: 8px; color: #64748b; }
                    .doc-meta { text-align: right; font-size: 8px; color: #64748b; }
                    .doc-badge { font-size: 9px; font-weight: 800; color: #db2777; text-transform: uppercase; letter-spacing: 0.05em; }
                    .doc-ref { font-size: 8.5px; font-weight: 700; color: #0f172a; font-family: monospace; }
                    h1 { font-size: 14px; font-weight: 800; color: #0f172a; margin: 0 0 2px 0; }
                    .period-bar { font-size: 8.5px; color: #475569; margin-bottom: 10px; }
                    .summary-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; font-size: 8.5px; color: #334155; margin-bottom: 10px; }
                    .kpi-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 12px; page-break-inside: avoid; }
                    .kpi-card { background: #f8fafc; border: 1px solid #e2e8f0; border-left: 3px solid #db2777; border-radius: 6px; padding: 6px 8px; }
                    .kpi-label { font-size: 7px; font-weight: 700; text-transform: uppercase; color: #64748b; }
                    .kpi-value { font-size: 11px; font-weight: 800; color: #0f172a; margin: 2px 0; }
                    .kpi-value.danger { color: #e11d48; }
                    .kpi-value.warning { color: #d97706; }
                    .kpi-value.good { color: #059669; }
                    .kpi-note { font-size: 7px; color: #64748b; }
                    table { width: 100%; border-collapse: collapse; font-size: 8px; }
                    th { background: #db2777; color: #ffffff; text-align: left; padding: 5px 6px; border: 1px solid #cbd5e1; font-weight: 700; }
                    td { padding: 4.5px 6px; border: 1px solid #e2e8f0; color: #1e293b; vertical-align: top; }
                    tr:nth-child(even) td { background: #f8fafc; }
                    .footer { margin-top: 14px; padding-top: 6px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 7.5px; color: #64748b; }
                </style>
            </head>
            <body>
                <div class="letterhead">
                    <div class="brand-wrap">
                        <div class="logo-box"><img src="${logoSrc}" alt="Airship Express Logo" /></div>
                        <div>
                            <div class="brand-name">Airship <span>Express</span></div>
                            <div class="company-legal">${escapeExportHtml(EXECUTIVE_BRAND.companyLegalName)} · ${escapeExportHtml(EXECUTIVE_BRAND.division)}</div>
                            <div class="company-addr">${escapeExportHtml(EXECUTIVE_BRAND.address)}</div>
                        </div>
                    </div>
                    <div class="doc-meta">
                        <div class="doc-badge">CONFIDENTIAL EXECUTIVE AUDIT</div>
                        <div class="doc-ref">Ref: ${escapeExportHtml(docRef)}</div>
                        <div>Authorized: ${escapeExportHtml(metadata.authorizedExecutive || 'Executive')}</div>
                        <div>Generated: ${escapeExportHtml(new Date().toLocaleString())}</div>
                    </div>
                </div>
                <h1>${escapeExportHtml(title || 'Confidential Executive Report')}</h1>
                <div class="period-bar"><strong>Reporting Period:</strong> ${escapeExportHtml(periodLabel || 'Monthly')} · <strong>Records:</strong> ${filteredRecords.length}</div>
                ${summary ? `<div class="summary-box">${escapeExportHtml(summary)}</div>` : ''}
                ${kpiCardsHtml}
                <table>
                    <thead><tr>${headerCells}</tr></thead>
                    <tbody>${bodyRows}</tbody>
                </table>
                <div class="footer">
                    <span>${escapeExportHtml(EXECUTIVE_BRAND.companyLegalName)} · ${escapeExportHtml(EXECUTIVE_BRAND.address)}</span>
                    <span>Ref: ${escapeExportHtml(docRef)} · Valid for authorized internal review only</span>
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
        doc.write(printHtml);
        doc.close();

        let hasPrinted = false;
        const triggerPrint = () => {
            if (hasPrinted) return;
            hasPrinted = true;
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (err) {
                console.error('Print iframe error:', err);
                window.print();
            } finally {
                setTimeout(() => {
                    if (document.body.contains(iframe)) document.body.removeChild(iframe);
                }, 1500);
            }
        };

        const imgs = Array.from(doc.images);
        if (imgs.length === 0) {
            setTimeout(triggerPrint, 150);
        } else {
            Promise.all(
                imgs.map((img) =>
                    img.complete && img.naturalWidth > 0
                        ? Promise.resolve()
                        : new Promise((resolve) => {
                              img.onload = resolve;
                              img.onerror = resolve;
                          })
                )
            ).then(() => setTimeout(triggerPrint, 200));
            setTimeout(triggerPrint, 1200);
        }
    };

    return (
        <Portal>
            <div
                className="fixed inset-0 bg-slate-950/65 dark:bg-black/80 backdrop-blur-md flex items-center justify-center z-[9999] p-2.5 sm:p-5 overflow-y-auto animate-in fade-in duration-200"
                onClick={onBack}
                data-lenis-prevent
                role="dialog"
                aria-modal="true"
                aria-label={title || pendingTitle || 'Confidential Executive Report'}
            >
                {/* Modal Container */}
                <div
                    className={`${NEU_MODAL_SHELL} max-w-7xl w-full my-auto flex flex-col max-h-[94vh] animate-in zoom-in-95 duration-200`}
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Sticky Modal Header */}
                    <div className="px-4 sm:px-6 py-4 border-b border-slate-200/60 dark:border-white/[0.06] bg-[#f0f3f8] dark:bg-[#161722] flex flex-wrap items-center justify-between gap-3 shrink-0">
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                onClick={onBack}
                                className={`${NEU_BTN} px-3.5 py-2 text-xs font-bold`}
                                title="Close modal and return to Report Center"
                            >
                                <ArrowLeft className="w-3.5 h-3.5" />
                                <span>Overview</span>
                            </button>

                            <div className="hidden sm:block h-5 w-px bg-slate-200/80 dark:bg-white/[0.08]" />

                            <div className="flex items-center gap-2.5">
                                <span className={`${NEU_WELL} inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold text-pink-600 dark:text-pink-300`}>
                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                                    Executive Verified
                                </span>
                                <span className="hidden md:inline-block text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                    Authorized: {metadata.authorizedExecutive || 'Executive'}
                                </span>
                            </div>
                        </div>

                        {/* Top Action Buttons (Live pill, Refresh, Print, Export Dropdown, Close) */}
                        <div className="flex items-center gap-2">
                            {isRealtimeActive && (
                                <span
                                    className={`${NEU_WELL} inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold text-emerald-600 dark:text-emerald-400`}
                                    title="Realtime report sync active"
                                >
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                    <span className="hidden sm:inline">Live</span>
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={onRefresh}
                                disabled={isLoading}
                                className={`${NEU_BTN} px-3 py-2 text-xs font-semibold`}
                                title="Refresh report data"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-pink-500' : ''}`} />
                                <span className="hidden sm:inline">Refresh</span>
                            </button>

                            <button
                                type="button"
                                onClick={handlePrint}
                                disabled={isLoading}
                                className={`${NEU_BTN} px-3 py-2 text-xs font-semibold`}
                                title="Print report"
                            >
                                <Printer className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Print</span>
                            </button>

                            {/* Export Dropdown Menu (PDF, Word, CSV) */}
                            <div className="relative" ref={exportMenuRef}>
                                <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={() => setIsExportMenuOpen(!isExportMenuOpen)}
                                    className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                                    title="Export report in PDF, Word, or CSV"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Export</span>
                                    <ChevronDown className={`w-3 h-3 transition-transform ${isExportMenuOpen ? 'rotate-180' : ''}`} />
                                </button>

                                {isExportMenuOpen && (
                                    <div className={`${NEU_MODAL_SHELL} absolute right-0 mt-2.5 w-56 p-2 z-[999999] space-y-1 animate-in fade-in zoom-in-95 duration-150`}>
                                        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                            Choose Export Format
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleExportPDF}
                                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#ebf0f7] dark:hover:bg-[#12131b] hover:text-pink-600 dark:hover:text-pink-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                                        >
                                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-rose-500`}>
                                                <FileText className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <div className="font-bold">PDF Document</div>
                                                <span className="text-[10px] text-slate-400 font-normal">.pdf formatted file</span>
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleExportWord}
                                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#ebf0f7] dark:hover:bg-[#12131b] hover:text-pink-600 dark:hover:text-pink-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                                        >
                                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-blue-500`}>
                                                <FileText className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <div className="font-bold">Word Document</div>
                                                <span className="text-[10px] text-slate-400 font-normal">.doc Microsoft Word file</span>
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleExportCSV}
                                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#ebf0f7] dark:hover:bg-[#12131b] hover:text-pink-600 dark:hover:text-pink-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                                        >
                                            <div className={`${NEU_ICON_WELL} w-8 h-8 text-emerald-500`}>
                                                <FileSpreadsheet className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <div className="font-bold">CSV Spreadsheet</div>
                                                <span className="text-[10px] text-slate-400 font-normal">.csv data table</span>
                                            </div>
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Close Button */}
                            <button
                                type="button"
                                onClick={onBack}
                                className={`${NEU_BTN} w-9 h-9 text-slate-500 dark:text-slate-300`}
                                aria-label="Close modal"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Modal Scrollable Body */}
                    <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 custom-scrollbar overscroll-contain">
                        {isLoading ? (
                            <div className="space-y-5 animate-pulse" aria-label="Loading confidential report details">
                                {/* Header Card Skeleton */}
                                <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                        <div className="flex items-start gap-3.5">
                                            <div className={`${NEU_ICON_WELL} w-11 h-11 text-pink-500/60`}>
                                                <FileText className="w-5 h-5" />
                                            </div>
                                            <div className="space-y-2">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                                                        {pendingTitle || 'Loading Confidential Report...'}
                                                    </h1>
                                                    <span className="h-5 w-28 rounded-full bg-rose-500/15 dark:bg-rose-500/20" />
                                                </div>
                                                <div className="flex items-center gap-2 text-xs text-slate-400">
                                                    <Calendar className="w-3.5 h-3.5 text-pink-500/60" />
                                                    <span>{pendingPeriodLabel || 'Fetching reporting window...'}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className={`${NEU_WELL} h-8 w-44 rounded-xl`} />
                                    </div>
                                    <div className={`${NEU_WELL} px-4 py-3 rounded-2xl space-y-1.5`}>
                                        <div className="h-3 w-full rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                        <div className="h-3 w-2/3 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                    </div>
                                </div>

                                {/* Monthly Pills Skeleton */}
                                <div className="flex items-center gap-2 flex-wrap">
                                    <div className={`${NEU_WELL} h-8 w-36 rounded-xl`} />
                                    <div className={`${NEU_WELL} h-8 w-24 rounded-xl`} />
                                    <div className={`${NEU_WELL} h-8 w-24 rounded-xl`} />
                                    <div className={`${NEU_WELL} h-8 w-24 rounded-xl`} />
                                </div>

                                {/* 6-Card KPI Skeleton Grid */}
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
                                    {Array.from({ length: 6 }).map((_, idx) => (
                                        <div
                                            key={idx}
                                            className={`${NEU_SUBCARD} p-4 space-y-2.5`}
                                        >
                                            <div className="h-2.5 w-20 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                            <div className="h-6 w-24 rounded-lg bg-slate-200/90 dark:bg-slate-800/90" />
                                            <div className="h-2.5 w-28 rounded bg-slate-200/60 dark:bg-slate-800/60" />
                                        </div>
                                    ))}
                                </div>

                                {/* Table Toolbar & 8-Row Skeleton */}
                                <div className={`${NEU_SURFACE} overflow-hidden`}>
                                    <div className="p-4 sm:p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div className={`${NEU_WELL} h-9 w-full max-w-sm rounded-xl`} />
                                        <div className="flex items-center gap-2.5">
                                            <div className={`${NEU_WELL} h-7 w-28 rounded-xl`} />
                                            <div className={`${NEU_WELL} h-9 w-24 rounded-xl`} />
                                        </div>
                                    </div>
                                    <div className="divide-y divide-slate-200/60 dark:divide-white/[0.05] p-4 space-y-3">
                                        {Array.from({ length: 8 }).map((_, rIdx) => (
                                            <div key={rIdx} className="grid grid-cols-5 gap-4 py-2 items-center">
                                                <div className="h-3.5 w-24 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                                <div className="h-3.5 w-32 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                                                <div className="h-3.5 w-20 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                                                <div className="h-5 w-16 rounded-full bg-slate-200/80 dark:bg-slate-800/80" />
                                                <div className="h-3.5 w-20 rounded bg-slate-200/80 dark:bg-slate-800/80 ml-auto" />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        ) : (
                        <>
                        {/* Report Header Information */}
                        <div className={`${NEU_SURFACE} p-5 space-y-3.5`}>
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                <div className="flex items-start gap-3.5 min-w-0">
                                    <div className={`${NEU_ICON_WELL} w-11 h-11 text-pink-500`}>
                                        <FileText className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                                                {title}
                                            </h1>
                                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-300/40 dark:border-rose-500/30 uppercase tracking-wider">
                                                Highly Confidential
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 mt-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                                            <Calendar className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                                            <span>
                                                Reporting Window:{' '}
                                                <strong className="text-slate-700 dark:text-slate-200">{periodLabel}</strong>
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className={`${NEU_WELL} px-3 py-1.5 rounded-xl text-[11px] font-mono text-slate-500 dark:text-slate-400 self-start md:self-center shrink-0`}>
                                    Audit Timestamp:{' '}
                                    {metadata.generatedAt
                                        ? new Date(metadata.generatedAt).toLocaleString()
                                        : 'Live Database Cutoff'}
                                </div>
                            </div>

                            {summary && (
                                <div className={`${NEU_WELL} px-4 py-3 rounded-2xl text-xs text-slate-600 dark:text-slate-300 leading-relaxed`}>
                                    {summary}
                                </div>
                            )}
                        </div>

                        {/* Monthly Breakdown Sub-Filter Strip (Multi-Month Range) */}
                        {monthlyBreakdown.length > 1 && (
                            <div className={`${NEU_SUBCARD} p-4 space-y-2.5`}>
                                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                                    <span>Monthly Breakdown in Filtered Range</span>
                                    <span className="font-mono">{monthlyBreakdown.length} Months</span>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedMonthKey('ALL');
                                            setCurrentPage(1);
                                        }}
                                        className={
                                            selectedMonthKey === 'ALL'
                                                ? `${NEU_BTN_PRIMARY} px-3 py-1.5 text-xs font-bold`
                                                : `${NEU_WELL} px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 cursor-pointer transition-all`
                                        }
                                    >
                                        All Months in Range ({records.length})
                                    </button>
                                    {monthlyBreakdown.map((m: any) => {
                                        const isActive = selectedMonthKey === m.key;
                                        return (
                                            <button
                                                key={m.key}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMonthKey(isActive ? 'ALL' : m.key);
                                                    setCurrentPage(1);
                                                }}
                                                className={
                                                    isActive
                                                        ? `${NEU_BTN_PRIMARY} px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5`
                                                        : `${NEU_WELL} px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-pink-600 dark:hover:text-pink-400 cursor-pointer transition-all inline-flex items-center gap-1.5`
                                                }
                                            >
                                                <span>{m.label} ({m.recordCount})</span>
                                                {typeof m.totalAmount === 'number' && (
                                                    <span className={`font-mono text-[10px] ${isActive ? 'text-pink-100' : 'text-slate-500 dark:text-slate-400'}`}>
                                                        · ₱{m.totalAmount.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* KPI Cards Grid */}
                        {kpis.length > 0 && (
                            <div
                                className={`grid grid-cols-2 md:grid-cols-3 ${
                                    kpis.length >= 5
                                        ? 'lg:grid-cols-6'
                                        : kpis.length === 4
                                        ? 'lg:grid-cols-4'
                                        : 'lg:grid-cols-3'
                                } gap-3.5`}
                            >
                                {kpis.map((kpi: any, idx: number) => {
                                    const isWarning = kpi.status === 'warning';
                                    const isDanger = kpi.status === 'danger';
                                    const isGood = kpi.status === 'good';

                                    return (
                                        <div
                                            key={idx}
                                            className={`${NEU_SUBCARD} p-4 flex flex-col justify-between gap-2`}
                                        >
                                            <div className="flex items-center justify-between gap-1.5">
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 truncate">
                                                    {kpi.label}
                                                </span>
                                                <span
                                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                                        isDanger
                                                            ? 'bg-rose-500'
                                                            : isWarning
                                                            ? 'bg-amber-500'
                                                            : isGood
                                                            ? 'bg-emerald-500'
                                                            : 'bg-pink-500/50'
                                                    }`}
                                                />
                                            </div>
                                            <div>
                                                <span
                                                    className={`text-lg font-black tracking-tight tabular-nums ${
                                                        isDanger
                                                            ? 'text-rose-600 dark:text-rose-400'
                                                            : isWarning
                                                            ? 'text-amber-600 dark:text-amber-400'
                                                            : isGood
                                                            ? 'text-emerald-600 dark:text-emerald-400'
                                                            : 'text-slate-900 dark:text-white'
                                                    }`}
                                                >
                                                    {kpi.value}
                                                </span>
                                            </div>
                                            <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                {kpi.note || 'Monthly figure'}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {/* Detailed Table Section */}
                        <div className={`${NEU_SURFACE} overflow-hidden`}>
                            {/* Table Control Bar */}
                            <div className="p-4 sm:p-5 border-b border-slate-200/60 dark:border-white/[0.06] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
                                    <div className="relative flex-1 max-w-sm">
                                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                                        <input
                                            type="text"
                                            value={searchTerm}
                                            onChange={(e) => {
                                                setSearchTerm(e.target.value);
                                                setCurrentPage(1);
                                            }}
                                            placeholder="Search records, SKU, supplier, PO..."
                                            className={`${NEU_INPUT} w-full pl-9 pr-8 py-2 text-xs`}
                                        />
                                        {searchTerm && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSearchTerm('');
                                                    setCurrentPage(1);
                                                }}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-pink-500 cursor-pointer p-0.5"
                                                aria-label="Clear search"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                    </div>

                                    {availableStatuses.length > 1 && (
                                        <div className="relative">
                                            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                                            <select
                                                value={statusFilter}
                                                onChange={(e) => {
                                                    setStatusFilter(e.target.value);
                                                    setCurrentPage(1);
                                                }}
                                                className={`${NEU_INPUT} pl-8 pr-3 py-2 text-xs font-semibold cursor-pointer`}
                                                aria-label="Filter by status"
                                            >
                                                <option value="ALL" className="dark:bg-[#161722]">All Statuses</option>
                                                {availableStatuses.map((st) => (
                                                    <option key={st} value={st} className="dark:bg-[#161722]">
                                                        {st}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-center gap-2.5 self-start lg:self-auto">
                                    <span className={`${NEU_WELL} px-3 py-1.5 rounded-xl text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums`}>
                                        {filteredRecords.length} {filteredRecords.length === 1 ? 'record' : 'records'}
                                    </span>
                                    <select
                                        value={rowsPerPage}
                                        onChange={(e) => {
                                            setRowsPerPage(Number(e.target.value));
                                            setCurrentPage(1);
                                        }}
                                        className={`${NEU_INPUT} px-3 py-2 text-xs font-semibold cursor-pointer`}
                                        aria-label="Rows per page"
                                    >
                                        <option value={10} className="dark:bg-[#161722]">10 / page</option>
                                        <option value={15} className="dark:bg-[#161722]">15 / page</option>
                                        <option value={25} className="dark:bg-[#161722]">25 / page</option>
                                        <option value={50} className="dark:bg-[#161722]">50 / page</option>
                                    </select>
                                </div>
                            </div>

                            {/* Table Rendering */}
                            <div className="overflow-x-auto">
                                {paginatedRecords.length === 0 ? (
                                    <div className="py-14 px-4 text-center text-slate-400 dark:text-slate-500 space-y-3">
                                        <div className={`${NEU_ICON_WELL} w-12 h-12 mx-auto text-slate-400`}>
                                            <FileText className="w-5 h-5" />
                                        </div>
                                        <div>
                                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                                No records found for the selected reporting period
                                            </p>
                                            <p className="text-[11px] mt-0.5">
                                                Try searching with a different keyword or expanding your month and year range.
                                            </p>
                                        </div>
                                        {(searchTerm || statusFilter !== 'ALL' || selectedMonthKey !== 'ALL') && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSearchTerm('');
                                                    setStatusFilter('ALL');
                                                    setSelectedMonthKey('ALL');
                                                    setCurrentPage(1);
                                                }}
                                                className={`${NEU_BTN} px-3.5 py-1.5 text-xs font-bold text-pink-600 dark:text-pink-400`}
                                            >
                                                Reset Table Filters
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    <table className="w-full text-left text-xs">
                                        <thead className="bg-[#ebf0f7]/90 dark:bg-[#12131b]/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-white/[0.06]">
                                            <tr>
                                                {renderTableHeaders(category, handleSort, sortField, sortAsc)}
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.05] font-medium text-slate-700 dark:text-slate-200">
                                            {paginatedRecords.map((row: any, i: number) => (
                                                <tr
                                                    key={row.id || i}
                                                    onClick={() => setInspectingRecord(row)}
                                                    className="hover:bg-white/60 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                                                    title="Click to inspect full record details"
                                                >
                                                    {renderTableRowCells(
                                                        category,
                                                        row,
                                                        (poRow) => setSelectedReceiptPo(poRow),
                                                        (rec) => setInspectingRecord(rec)
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>

                            {/* Table Pagination Bar */}
                            {totalPages > 1 && (
                                <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                    <div className={`${NEU_WELL} px-3 py-1 rounded-xl font-mono font-bold text-[11px] text-slate-700 dark:text-slate-200`}>
                                        Page {safeCurrentPage} of {totalPages}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setCurrentPage(Math.max(1, safeCurrentPage - 1))}
                                            disabled={safeCurrentPage === 1}
                                            className={`${NEU_BTN} w-8 h-8`}
                                            aria-label="Previous page"
                                        >
                                            <ChevronLeft className="w-4 h-4" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setCurrentPage(Math.min(totalPages, safeCurrentPage + 1))}
                                            disabled={safeCurrentPage === totalPages}
                                            className={`${NEU_BTN} w-8 h-8`}
                                            aria-label="Next page"
                                        >
                                            <ChevronRight className="w-4 h-4" />
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        </>
                        )}
                    </div>

                    {/* Sticky Modal Footer */}
                    <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200/60 dark:border-white/[0.06] bg-[#f0f3f8] dark:bg-[#161722] flex items-center justify-between gap-3 shrink-0">
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
                            <span>Press</span>
                            <kbd className={`${NEU_WELL} px-2 py-0.5 rounded-lg font-mono text-[10px] font-bold text-slate-700 dark:text-slate-200`}>Esc</kbd>
                            <span>to close</span>
                            <span className="hidden sm:inline text-slate-400 dark:text-slate-500">· Click any row to inspect full record</span>
                        </span>
                        <button
                            type="button"
                            onClick={onBack}
                            className={`${NEU_BTN} px-5 py-2 text-xs font-bold`}
                        >
                            Close Report
                        </button>
                    </div>
                </div>
            </div>

            {/* Official Digital Receipt Modal (For PO Financial / Purchase Orders) */}
            {selectedReceiptPo && (
                <DigitalReceiptModal
                    isOpen={!!selectedReceiptPo}
                    onClose={() => setSelectedReceiptPo(null)}
                    order={selectedReceiptPo}
                    purchaseOrder={selectedReceiptPo}
                />
            )}

            {/* Record Inspector Modal (To view details of any selected table row) */}
            {inspectingRecord && (() => {
                const recordObj = inspectingRecord as Record<string, unknown>;
                const headline = getRecordHeadline(recordObj, category);
                const attributes = getInspectorAttributes(recordObj);
                const lineItems = Array.isArray(recordObj.items) ? (recordObj.items as Array<Record<string, unknown>>) : [];
                const activeCopyKey = `${String(recordObj.id ?? '')}::${headline.referenceCode}`;
                const isCopied = copiedRecordKey === activeCopyKey;
                const notesText = recordObj.notes && String(recordObj.notes).trim() !== '' && recordObj.notes !== '—'
                    ? String(recordObj.notes)
                    : null;
                const termsText = recordObj.terms_and_conditions && String(recordObj.terms_and_conditions).trim() !== ''
                    ? String(recordObj.terms_and_conditions)
                    : null;

                return (
                    <Portal>
                        <div
                            className="fixed inset-0 bg-slate-950/65 dark:bg-black/80 backdrop-blur-md flex items-center justify-center z-[100000] p-3 sm:p-5 animate-in fade-in duration-150"
                            onClick={() => setInspectingRecord(null)}
                            data-lenis-prevent
                            role="dialog"
                            aria-modal="true"
                            aria-label="Record Audit Inspector"
                        >
                            <div
                                className={`${NEU_MODAL_SHELL} relative max-w-2xl w-full flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-200`}
                                onClick={(e) => e.stopPropagation()}
                            >
                                {/* Sticky Header */}
                                <div className="px-5 sm:px-6 py-4 border-b border-slate-200/60 dark:border-white/[0.06] bg-[#f0f3f8] dark:bg-[#161722] flex items-center justify-between gap-3 shrink-0">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className={`${NEU_ICON_WELL} w-10 h-10 text-pink-500`}>
                                            <FileText className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                                Record Audit Inspector
                                            </h3>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                {title || 'Confidential Report'}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setInspectingRecord(null)}
                                        className={`${NEU_BTN} w-9 h-9 text-slate-500 dark:text-slate-300 shrink-0`}
                                        aria-label="Close inspector"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Scrollable Body */}
                                <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4 custom-scrollbar overscroll-contain">
                                    {/* Hero Summary Card */}
                                    <div className={`${NEU_SUBCARD} p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5`}>
                                        <div className="min-w-0 space-y-1">
                                            <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                                                {headline.primaryTitle}
                                            </h4>
                                            {headline.referenceCode && (
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                                        {headline.referenceCode}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(headline.referenceCode);
                                                            setCopiedRecordKey(activeCopyKey);
                                                            toast.success('Reference copied to clipboard');
                                                            setTimeout(() => {
                                                                setCopiedRecordKey((prev) => (prev === activeCopyKey ? null : prev));
                                                            }, 2000);
                                                        }}
                                                        className="inline-flex items-center gap-1 text-[10px] font-bold text-pink-600 dark:text-pink-400 hover:underline cursor-pointer"
                                                    >
                                                        {isCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-2.5 flex-wrap sm:justify-end shrink-0">
                                            {headline.statusLabel && (
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${getInspectorBadgeClass(headline.statusLabel)}`}>
                                                    {headline.statusLabel}
                                                </span>
                                            )}
                                            {headline.metricValue && (
                                                <div className={`${NEU_WELL} px-3.5 py-2 rounded-2xl text-left sm:text-right`}>
                                                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                                                        {headline.metricLabel}
                                                    </span>
                                                    <span className="text-sm font-black font-mono text-pink-600 dark:text-pink-400 tabular-nums">
                                                        {headline.metricValue}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Structured Audit Fields Grid */}
                                    {attributes.length > 0 && (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                            {attributes.map((attr) => (
                                                <div key={attr.key} className={`${NEU_WELL} p-3.5 rounded-2xl space-y-1`}>
                                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                                                        {attr.label}
                                                    </span>
                                                    {attr.kind === 'status' || attr.kind === 'boolean' ? (
                                                        <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${getInspectorBadgeClass(attr.formattedValue)}`}>
                                                            {attr.formattedValue}
                                                        </span>
                                                    ) : attr.kind === 'currency' ? (
                                                        <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums block">
                                                            {attr.formattedValue}
                                                        </span>
                                                    ) : attr.kind === 'mono' ? (
                                                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 break-all block">
                                                            {attr.formattedValue}
                                                        </span>
                                                    ) : (
                                                        <span className="font-semibold text-slate-800 dark:text-slate-200 break-words block">
                                                            {attr.formattedValue}
                                                        </span>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* Order Line Items */}
                                    {lineItems.length > 0 && (
                                        <div className={`${NEU_SUBCARD} p-4 space-y-2.5`}>
                                            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                <Package className="w-3.5 h-3.5 text-pink-500" />
                                                <span>Order Line Items ({lineItems.length})</span>
                                            </div>
                                            <div className="space-y-2">
                                                {lineItems.map((it, idx: number) => {
                                                    const itemName = String(it.item_name || it.name || it.description || `Item #${idx + 1}`);
                                                    const qty = Number(it.quantity ?? it.qty ?? 1);
                                                    const unit = it.unit ? ` ${String(it.unit)}` : '';
                                                    const sku = it.item_code || it.sku ? String(it.item_code || it.sku) : '';
                                                    const lineTotal = it.total_price ?? it.subtotal ?? (typeof it.unit_price === 'number' ? it.unit_price * (qty || 1) : null);

                                                    return (
                                                        <div
                                                            key={String(it.id ?? idx)}
                                                            className={`${NEU_WELL} px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-xs`}
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                                                    {itemName}
                                                                </p>
                                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                                                    Qty: {qty}{unit}{sku ? ` · ${sku}` : ''}
                                                                </p>
                                                            </div>
                                                            {lineTotal !== null && lineTotal !== undefined && !Number.isNaN(Number(lineTotal)) && (
                                                                <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0 tabular-nums">
                                                                    ₱{Number(lineTotal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    {/* Notes */}
                                    {notesText && (
                                        <div className={`${NEU_WELL} p-4 rounded-2xl space-y-1 text-xs`}>
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-pink-600 dark:text-pink-400 block">
                                                Audit / Transaction Notes
                                            </span>
                                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                                {notesText}
                                            </p>
                                        </div>
                                    )}

                                    {/* Terms & Conditions */}
                                    {termsText && (
                                        <div className={`${NEU_WELL} p-4 rounded-2xl space-y-1 text-xs`}>
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
                                                Terms &amp; Conditions
                                            </span>
                                            <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                                {termsText}
                                            </p>
                                        </div>
                                    )}
                                </div>

                                {/* Sticky Footer */}
                                <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200/60 dark:border-white/[0.06] bg-[#f0f3f8] dark:bg-[#161722] flex items-center justify-between gap-3 shrink-0">
                                    {inspectingRecord.po_number ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const rec = inspectingRecord;
                                                setInspectingRecord(null);
                                                setSelectedReceiptPo(rec);
                                            }}
                                            className={`${NEU_BTN_PRIMARY} px-4 py-2 text-xs font-bold`}
                                        >
                                            <Receipt className="w-3.5 h-3.5" />
                                            <span>View Digital Receipt</span>
                                        </button>
                                    ) : (
                                        <span className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                                            <span>Press</span>
                                            <kbd className={`${NEU_WELL} px-2 py-0.5 rounded-lg font-mono text-[10px] font-bold text-slate-700 dark:text-slate-200`}>Esc</kbd>
                                            <span>to close</span>
                                        </span>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => setInspectingRecord(null)}
                                        className={`${NEU_BTN} px-4 py-2 text-xs font-bold`}
                                    >
                                        Close Inspector
                                    </button>
                                </div>
                            </div>
                        </div>
                    </Portal>
                );
            })()}
        </Portal>
    );
};

// Helper: Column Specifications for Export
function getCategoryColumns(category: string) {
    const formatCurrency = (val: number) =>
        `PHP ${(Number(val) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    switch (category) {
        case 'inventory':
            return [
                { label: 'SKU', value: (r: any) => r.sku || '—' },
                { label: 'Item Name', value: (r: any) => r.name || '—' },
                { label: 'Category', value: (r: any) => r.category || '—' },
                { label: 'Stock Level', value: (r: any) => String(r.stock_level ?? 0) },
                { label: 'Min Level', value: (r: any) => String(r.minimum_level ?? 0) },
                { label: 'Unit Price', value: (r: any) => formatCurrency(r.unit_price) },
                { label: 'Valuation', value: (r: any) => formatCurrency(r.valuation) },
                { label: 'Damaged', value: (r: any) => String(r.damaged_quarantine ?? 0) },
                { label: 'Status', value: (r: any) => r.status || '—' },
            ];
        case 'stock-movements':
            return [
                { label: 'Date', value: (r: any) => (r.date ? new Date(r.date).toLocaleDateString() : '—') },
                { label: 'Item Name', value: (r: any) => r.item_name || '—' },
                { label: 'SKU', value: (r: any) => r.sku || '—' },
                { label: 'Movement', value: (r: any) => r.movement_type || '—' },
                { label: 'Quantity', value: (r: any) => String(r.quantity ?? 0) },
                { label: 'Ref Type', value: (r: any) => r.reference_type || '—' },
                { label: 'Ref ID', value: (r: any) => r.reference_id || '—' },
                { label: 'Notes', value: (r: any) => r.notes || '—' },
            ];
        case 'defectives-replacements':
            return [
                { label: 'Type', value: (r: any) => r.type || '—' },
                { label: 'Code', value: (r: any) => r.incident_code || '—' },
                { label: 'Date', value: (r: any) => (r.date ? new Date(r.date).toLocaleDateString() : '—') },
                { label: 'Item / Reason', value: (r: any) => `${r.item_name || ''} - ${r.reason || ''}` },
                { label: 'Supplier', value: (r: any) => r.supplier_name || '—' },
                { label: 'Quantity', value: (r: any) => `${r.quantity ?? 0} units` },
                { label: 'Severity', value: (r: any) => r.severity || '—' },
                { label: 'Status', value: (r: any) => r.status || '—' },
            ];
        case 'procurement':
            return [
                { label: 'PR Number', value: (r: any) => r.pr_number || '—' },
                { label: 'Date', value: (r: any) => (r.request_date ? new Date(r.request_date).toLocaleDateString() : '—') },
                { label: 'Department', value: (r: any) => r.department || '—' },
                { label: 'Priority', value: (r: any) => r.priority || '—' },
                { label: 'Requested By', value: (r: any) => r.requested_by || '—' },
                { label: 'Estimated Total', value: (r: any) => formatCurrency(r.estimated_total) },
                { label: 'Status', value: (r: any) => r.status || '—' },
            ];
        case 'suppliers':
            return [
                { label: 'Supplier', value: (r: any) => r.company_name || '—' },
                { label: 'Category', value: (r: any) => r.category || '—' },
                { label: 'Monthly POs', value: (r: any) => String(r.monthly_po_count ?? 0) },
                { label: 'Monthly Spend', value: (r: any) => formatCurrency(r.monthly_spend) },
                { label: 'Defect Incidents', value: (r: any) => String(r.defect_incidents ?? 0) },
                { label: 'Damaged Units', value: (r: any) => String(r.damaged_units ?? 0) },
                { label: 'Contact', value: (r: any) => r.contact_person || '—' },
                { label: 'Status', value: (r: any) => r.status || '—' },
            ];
        case 'purchase-orders':
            return [
                { label: 'PO Number', value: (r: any) => r.po_number || '—' },
                { label: 'Date', value: (r: any) => (r.order_date ? new Date(r.order_date).toLocaleDateString() : '—') },
                { label: 'Supplier', value: (r: any) => r.supplier_name || '—' },
                { label: 'Total Amount', value: (r: any) => formatCurrency(r.total_amount) },
                { label: 'Delivery Date', value: (r: any) => (r.delivery_date ? new Date(r.delivery_date).toLocaleDateString() : '—') },
                { label: 'Approval', value: (r: any) => r.financial_approval || '—' },
                { label: 'Fulfillment', value: (r: any) => r.status || '—' },
                { label: 'Settlement', value: (r: any) => (r.paid ? 'Settled (Paid)' : 'Unsettled') },
            ];
        case 'po-financial':
            return [
                { label: 'PO Number', value: (r: any) => r.po_number || '—' },
                { label: 'Date', value: (r: any) => (r.order_date ? new Date(r.order_date).toLocaleDateString() : '—') },
                { label: 'Supplier', value: (r: any) => r.supplier_name || '—' },
                { label: 'Subtotal', value: (r: any) => formatCurrency(r.subtotal) },
                { label: 'Discount', value: (r: any) => (r.discount_amount > 0 ? `-${formatCurrency(r.discount_amount)}` : 'PHP 0.00') },
                { label: 'VAT', value: (r: any) => formatCurrency(r.tax_amount) },
                { label: 'Freight', value: (r: any) => formatCurrency(r.shipping_amount) },
                { label: 'Grand Total', value: (r: any) => formatCurrency(r.total_amount) },
                { label: 'Approval', value: (r: any) => r.financial_approval || '—' },
                { label: 'Payment Status', value: (r: any) => r.payment_status || '—' },
            ];
        case 'confidential-sc':
        default:
            return [
                { label: 'ID', value: (r: any) => r.id || '—' },
                { label: 'Category', value: (r: any) => r.category || '—' },
                { label: 'Date', value: (r: any) => (r.date ? new Date(r.date).toLocaleDateString() : '—') },
                { label: 'Entity', value: (r: any) => r.entity || '—' },
                { label: 'Impact', value: (r: any) => r.impact || '—' },
                { label: 'Details', value: (r: any) => r.details || '—' },
                { label: 'Status', value: (r: any) => r.status || '—' },
            ];
    }
}

// Helper: Table Headers per Category
function renderTableHeaders(
    category: string,
    onSort: (field: string) => void,
    sortField: string,
    sortAsc: boolean
) {
    const th = (label: string, field?: string) => (
        <th
            className={`py-3 px-3.5 whitespace-nowrap ${field ? 'cursor-pointer hover:text-slate-900 dark:hover:text-white' : ''}`}
            onClick={() => field && onSort(field)}
        >
            <div className="flex items-center gap-1">
                <span>{label}</span>
                {field && sortField === field && (
                    <span className="text-pink-500">{sortAsc ? '▲' : '▼'}</span>
                )}
            </div>
        </th>
    );

    switch (category) {
        case 'inventory':
            return (
                <>
                    {th('SKU', 'sku')}
                    {th('Item Name', 'name')}
                    {th('Category', 'category')}
                    {th('Usable Stock', 'stock_level')}
                    {th('Min Threshold', 'minimum_level')}
                    {th('Unit Price (₱)', 'unit_price')}
                    {th('Valuation (₱)', 'valuation')}
                    {th('Quarantine / Defective', 'damaged_quarantine')}
                    {th('Stock Status', 'status')}
                    {th('Action')}
                </>
            );
        case 'stock-movements':
            return (
                <>
                    {th('Date / Time', 'date')}
                    {th('Item Name', 'item_name')}
                    {th('Movement Type', 'movement_type')}
                    {th('Quantity', 'quantity')}
                    {th('Reference Type', 'reference_type')}
                    {th('Reference ID', 'reference_id')}
                    {th('Notes / Justification')}
                    {th('Action')}
                </>
            );
        case 'defectives-replacements':
            return (
                <>
                    {th('Record Type', 'type')}
                    {th('Code / Ref', 'incident_code')}
                    {th('Date', 'date')}
                    {th('Item / Reason', 'item_name')}
                    {th('Supplier', 'supplier_name')}
                    {th('Quantity', 'quantity')}
                    {th('Severity / Receiving', 'severity')}
                    {th('Resolution Status', 'status')}
                    {th('Action')}
                </>
            );
        case 'procurement':
            return (
                <>
                    {th('PR Number', 'pr_number')}
                    {th('Date', 'request_date')}
                    {th('Department', 'department')}
                    {th('Priority', 'priority')}
                    {th('Requested By', 'requested_by')}
                    {th('Estimated Total (₱)', 'estimated_total')}
                    {th('Status', 'status')}
                    {th('Action')}
                </>
            );
        case 'suppliers':
            return (
                <>
                    {th('Supplier / Company', 'company_name')}
                    {th('Category', 'category')}
                    {th('Monthly POs', 'monthly_po_count')}
                    {th('Monthly Spend (₱)', 'monthly_spend')}
                    {th('Defect Incidents', 'defect_incidents')}
                    {th('Damaged Units', 'damaged_units')}
                    {th('Contact Lead', 'contact_person')}
                    {th('Status', 'status')}
                    {th('Action')}
                </>
            );
        case 'purchase-orders':
            return (
                <>
                    {th('PO Number', 'po_number')}
                    {th('Order Date', 'order_date')}
                    {th('Supplier', 'supplier_name')}
                    {th('Total Amount (₱)', 'total_amount')}
                    {th('Expected Delivery', 'delivery_date')}
                    {th('Financial Approval', 'financial_approval')}
                    {th('Fulfillment Status', 'status')}
                    {th('Settlement', 'paid')}
                    {th('Actions')}
                </>
            );
        case 'po-financial':
            return (
                <>
                    {th('PO Number', 'po_number')}
                    {th('Order Date', 'order_date')}
                    {th('Supplier', 'supplier_name')}
                    {th('Subtotal (₱)', 'subtotal')}
                    {th('Discount (₱)', 'discount_amount')}
                    {th('VAT / Tax (₱)', 'tax_amount')}
                    {th('Freight (₱)', 'shipping_amount')}
                    {th('Gross Commitment (₱)', 'total_amount')}
                    {th('Financial Approval', 'financial_approval')}
                    {th('Settlement Status', 'payment_status')}
                    {th('Actions')}
                </>
            );
        case 'confidential-sc':
        default:
            return (
                <>
                    {th('Identifier', 'id')}
                    {th('Audit Category', 'category')}
                    {th('Event Date', 'date')}
                    {th('Entity Involved', 'entity')}
                    {th('Operational Impact', 'impact')}
                    {th('Audit Details', 'details')}
                    {th('Governance Status', 'status')}
                    {th('Action')}
                </>
            );
    }
}

// Helper: Table Row Cells per Category
function renderTableRowCells(
    category: string,
    row: any,
    onViewReceipt: (row: any) => void,
    onViewRecord: (row: any) => void
) {
    const td = (content: React.ReactNode, extraClass?: string) => (
        <td className={`py-3 px-3.5 whitespace-nowrap ${extraClass || ''}`}>
            {content}
        </td>
    );

    const formatCurrency = (val: number) =>
        `₱${(Number(val) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const inspectButton = (
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation();
                onViewRecord(row);
            }}
            className={`${NEU_BTN} px-3 py-1.5 text-[11px] font-bold`}
            title="Inspect full record details"
        >
            <Eye className="w-3.5 h-3.5" />
            <span>Inspect</span>
        </button>
    );

    const receiptActions = (titleText: string) => (
        <div className="inline-flex items-center gap-2">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onViewRecord(row);
                }}
                className={`${NEU_BTN} px-2.5 py-1.5 text-[11px] font-bold`}
                title="Inspect full record details"
            >
                <Eye className="w-3.5 h-3.5" />
                <span>Inspect</span>
            </button>
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onViewReceipt(row);
                }}
                className={`${NEU_BTN_PRIMARY} px-3 py-1.5 text-[11px] font-bold`}
                title={titleText}
            >
                <Receipt className="w-3.5 h-3.5" />
                <span>Receipt</span>
            </button>
        </div>
    );

    switch (category) {
        case 'inventory': {
            const isLow = row.status === 'Low Stock';
            const isOut = row.status === 'Out of Stock';
            return (
                <>
                    {td(<span className="font-mono text-[11px] text-slate-500">{row.sku}</span>)}
                    {td(<span className="font-semibold text-slate-900 dark:text-white">{row.name}</span>)}
                    {td(row.category)}
                    {td(row.stock_level.toLocaleString(), 'font-semibold')}
                    {td(row.minimum_level.toLocaleString())}
                    {td(formatCurrency(row.unit_price))}
                    {td(formatCurrency(row.valuation), 'font-bold text-slate-900 dark:text-white')}
                    {td(
                        row.damaged_quarantine > 0 ? (
                            <span className="text-rose-600 font-bold">{row.damaged_quarantine}</span>
                        ) : (
                            '0'
                        )
                    )}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                isOut
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : isLow
                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                        >
                            {row.status}
                        </span>
                    )}
                    {td(inspectButton)}
                </>
            );
        }

        case 'stock-movements': {
            const type = (row.movement_type || '').toLowerCase();
            const isIn = type.includes('in') || type.includes('receive');
            const isOut = type.includes('out') || type.includes('issue');
            return (
                <>
                    {td(row.date ? new Date(row.date).toLocaleDateString() : '—', 'font-mono text-[11px]')}
                    {td(
                        <div>
                            <p className="font-semibold text-slate-900 dark:text-white">{row.item_name}</p>
                            <p className="text-[10px] text-slate-400 font-mono">{row.sku}</p>
                        </div>
                    )}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                isIn
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : isOut
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                    : 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300'
                            }`}
                        >
                            {row.movement_type}
                        </span>
                    )}
                    {td(
                        <span className={`font-bold ${isIn ? 'text-emerald-600' : isOut ? 'text-blue-600' : 'text-purple-600'}`}>
                            {row.quantity > 0 ? `+${row.quantity}` : row.quantity}
                        </span>
                    )}
                    {td(row.reference_type)}
                    {td(<span className="font-mono text-[11px]">{row.reference_id}</span>)}
                    {td(<span className="max-w-xs truncate block text-slate-500" title={row.notes}>{row.notes}</span>)}
                    {td(inspectButton)}
                </>
            );
        }

        case 'defectives-replacements': {
            return (
                <>
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.type === 'Damage Incident'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                            }`}
                        >
                            {row.type}
                        </span>
                    )}
                    {td(<span className="font-mono text-[11px]">{row.incident_code}</span>)}
                    {td(row.date ? new Date(row.date).toLocaleDateString() : '—', 'font-mono text-[11px]')}
                    {td(
                        <div>
                            <p className="font-semibold text-slate-900 dark:text-white">{row.item_name}</p>
                            <p className="text-[10px] text-slate-400">{row.reason}</p>
                        </div>
                    )}
                    {td(row.supplier_name)}
                    {td(<span className="font-bold text-rose-600">{row.quantity} units</span>)}
                    {td(row.severity)}
                    {td(
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {row.status}
                        </span>
                    )}
                    {td(inspectButton)}
                </>
            );
        }

        case 'procurement': {
            return (
                <>
                    {td(<span className="font-mono font-bold text-pink-600 dark:text-pink-400">{row.pr_number}</span>)}
                    {td(row.request_date ? new Date(row.request_date).toLocaleDateString() : '—', 'font-mono text-[11px]')}
                    {td(row.department)}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.priority === 'Urgent'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                        >
                            {row.priority}
                        </span>
                    )}
                    {td(row.requested_by)}
                    {td(formatCurrency(row.estimated_total), 'font-bold')}
                    {td(
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                            {row.status}
                        </span>
                    )}
                    {td(inspectButton)}
                </>
            );
        }

        case 'suppliers': {
            return (
                <>
                    {td(<span className="font-bold text-slate-900 dark:text-white">{row.company_name}</span>)}
                    {td(row.category)}
                    {td(<span className="font-bold">{row.monthly_po_count}</span>)}
                    {td(formatCurrency(row.monthly_spend), 'font-bold')}
                    {td(
                        row.defect_incidents > 0 ? (
                            <span className="text-amber-600 font-bold">{row.defect_incidents} incidents</span>
                        ) : (
                            '0'
                        )
                    )}
                    {td(row.damaged_units > 0 ? `${row.damaged_units} units` : '0')}
                    {td(row.contact_person)}
                    {td(
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {row.status}
                        </span>
                    )}
                    {td(inspectButton)}
                </>
            );
        }

        case 'purchase-orders': {
            return (
                <>
                    {td(<span className="font-mono font-bold text-pink-600 dark:text-pink-400">{row.po_number}</span>)}
                    {td(row.order_date ? new Date(row.order_date).toLocaleDateString() : '—', 'font-mono text-[11px]')}
                    {td(row.supplier_name)}
                    {td(formatCurrency(row.total_amount), 'font-bold text-slate-900 dark:text-white')}
                    {td(row.delivery_date ? new Date(row.delivery_date).toLocaleDateString() : '—')}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.financial_approval === 'Approved'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                        >
                            {row.financial_approval}
                        </span>
                    )}
                    {td(
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {row.status}
                        </span>
                    )}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.paid
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                        >
                            {row.paid ? 'Settled (Paid)' : 'Unsettled'}
                        </span>
                    )}
                    {td(receiptActions('View official digital receipt'))}
                </>
            );
        }

        case 'po-financial': {
            return (
                <>
                    {td(<span className="font-mono font-bold text-pink-600 dark:text-pink-400">{row.po_number}</span>)}
                    {td(row.order_date ? new Date(row.order_date).toLocaleDateString() : '—', 'font-mono text-[11px]')}
                    {td(row.supplier_name)}
                    {td(formatCurrency(row.subtotal))}
                    {td(
                        row.discount_amount > 0 ? (
                            <span className="text-emerald-600 font-semibold">-{formatCurrency(row.discount_amount)}</span>
                        ) : (
                            '₱0.00'
                        )
                    )}
                    {td(formatCurrency(row.tax_amount))}
                    {td(formatCurrency(row.shipping_amount))}
                    {td(formatCurrency(row.total_amount), 'font-bold text-slate-900 dark:text-white')}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.financial_approval === 'Approved'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                        >
                            {row.financial_approval}
                        </span>
                    )}
                    {td(
                        <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.paid
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                        >
                            {row.payment_status}
                        </span>
                    )}
                    {td(receiptActions('View official digital procurement receipt'))}
                </>
            );
        }

        case 'confidential-sc':
        default: {
            return (
                <>
                    {td(<span className="font-mono font-bold text-slate-500">{row.id}</span>)}
                    {td(
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                            {row.category}
                        </span>
                    )}
                    {td(row.date ? new Date(row.date).toLocaleDateString() : '—', 'font-mono text-[11px]')}
                    {td(<span className="font-semibold text-slate-900 dark:text-white">{row.entity}</span>)}
                    {td(<span className="font-bold text-pink-600 dark:text-pink-400">{row.impact}</span>)}
                    {td(<span className="max-w-xs truncate block text-slate-500" title={row.details}>{row.details}</span>)}
                    {td(
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            {row.status}
                        </span>
                    )}
                    {td(inspectButton)}
                </>
            );
        }
    }
}

function getInspectorBadgeClass(val: string) {
    const s = String(val || '').toLowerCase();
    if (
        s.includes('healthy') ||
        s.includes('approved') ||
        s.includes('paid') && !s.includes('unpaid') ||
        s.includes('settled') ||
        s.includes('active') && !s.includes('inactive') ||
        s.includes('resolved') ||
        s.includes('completed') ||
        s.includes('received') ||
        s.includes('fulfilled') ||
        s.includes('audited') ||
        s === 'yes'
    ) {
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-300/40 dark:border-emerald-500/30';
    }
    if (
        s.includes('out of stock') ||
        s.includes('unpaid') ||
        s.includes('unsettled') ||
        s.includes('rejected') ||
        s.includes('cancelled') ||
        s.includes('critical') ||
        s.includes('danger') ||
        s.includes('flagged') ||
        s.includes('urgent') ||
        s.includes('damage')
    ) {
        return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-300/40 dark:border-rose-500/30';
    }
    if (
        s.includes('low') ||
        s.includes('pending') ||
        s.includes('warning') ||
        s.includes('partially') ||
        s.includes('medium') ||
        s.includes('high') ||
        s.includes('under review') ||
        s.includes('adjust') ||
        s.includes('return')
    ) {
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300/40 dark:border-amber-500/30';
    }
    if (
        s.includes('in') ||
        s.includes('out') ||
        s.includes('issued') ||
        s.includes('logged') ||
        s.includes('sourcing') ||
        s.includes('rfq')
    ) {
        return 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-300/40 dark:border-blue-500/30';
    }
    return 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-300/40 dark:border-white/[0.08]';
}

function getRecordHeadline(record: Record<string, unknown>, category: string) {
    const formatPhp = (val: unknown) =>
        `₱${(Number(val) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    switch (category) {
        case 'inventory':
            return {
                primaryTitle: String(record.name || 'Inventory Item'),
                referenceCode: String(record.sku || record.id || ''),
                statusLabel: String(record.status || ''),
                metricLabel: 'Valuation',
                metricValue: formatPhp(record.valuation),
            };
        case 'stock-movements': {
            const qty = Number(record.quantity) || 0;
            return {
                primaryTitle: String(record.item_name || 'Stock Movement'),
                referenceCode: String(record.reference_id && record.reference_id !== '—' ? record.reference_id : (record.sku || record.id || '')),
                statusLabel: String(record.movement_type || ''),
                metricLabel: 'Quantity',
                metricValue: `${qty > 0 ? `+${qty}` : qty} units`,
            };
        }
        case 'defectives-replacements':
            return {
                primaryTitle: String(record.item_name || record.type || 'Quality Record'),
                referenceCode: String(record.incident_code || record.id || ''),
                statusLabel: String(record.status || ''),
                metricLabel: 'Affected Units',
                metricValue: `${Number(record.quantity) || 0} units`,
            };
        case 'procurement':
            return {
                primaryTitle: `${String(record.department || 'Operations')} Requisition`,
                referenceCode: String(record.pr_number || record.id || ''),
                statusLabel: String(record.status || ''),
                metricLabel: 'Estimated Total',
                metricValue: formatPhp(record.estimated_total),
            };
        case 'suppliers':
            return {
                primaryTitle: String(record.company_name || 'Supplier Record'),
                referenceCode: String(record.category || record.id || ''),
                statusLabel: String(record.status || ''),
                metricLabel: 'Period Spend',
                metricValue: formatPhp(record.monthly_spend),
            };
        case 'purchase-orders':
            return {
                primaryTitle: String(record.supplier_name || 'Purchase Order'),
                referenceCode: String(record.po_number || record.id || ''),
                statusLabel: String(record.status || ''),
                metricLabel: 'Order Total',
                metricValue: formatPhp(record.total_amount),
            };
        case 'po-financial':
            return {
                primaryTitle: String(record.supplier_name || 'Financial Commitment'),
                referenceCode: String(record.po_number || record.id || ''),
                statusLabel: String(record.payment_status || record.status || ''),
                metricLabel: 'Gross Commitment',
                metricValue: formatPhp(record.total_amount),
            };
        case 'confidential-sc':
        default:
            return {
                primaryTitle: String(record.entity || record.type || 'Governance Event'),
                referenceCode: String(record.id || ''),
                statusLabel: String(record.status || ''),
                metricLabel: 'Impact',
                metricValue: record.impact ? String(record.impact) : '',
            };
    }
}

const INSPECTOR_HIDDEN_KEYS = new Set([
    'monthly_key',
    'items',
    'notes',
    'terms_and_conditions',
]);

const INSPECTOR_INTERNAL_ID_KEYS = new Set([
    'supplier_id',
    'created_by',
    'updated_by',
    'pr_id',
    'bidding_id',
    'purchase_order_id',
    'updated_at',
]);

const INSPECTOR_CURRENCY_KEYS = new Set([
    'unit_price',
    'valuation',
    'estimated_total',
    'monthly_spend',
    'total_amount',
    'subtotal',
    'discount_amount',
    'discount',
    'tax_amount',
    'shipping_amount',
    'shipping_fee',
]);

const INSPECTOR_DATE_KEYS = new Set([
    'date',
    'request_date',
    'order_date',
    'delivery_date',
    'created_at',
    'financial_approved_at',
]);

const INSPECTOR_STATUS_KEYS = new Set([
    'status',
    'movement_type',
    'priority',
    'severity',
    'financial_approval',
    'admin_approval',
    'payment_status',
]);

const INSPECTOR_MONO_KEYS = new Set([
    'id',
    'sku',
    'reference_id',
    'incident_code',
    'pr_number',
    'po_number',
    'tax_rate',
]);

const INSPECTOR_LABEL_MAP: Record<string, string> = {
    id: 'Record ID',
    sku: 'SKU / Item Code',
    name: 'Item Name',
    item_name: 'Item Name',
    stock_level: 'Usable Stock',
    minimum_level: 'Min Threshold',
    unit_price: 'Unit Price',
    valuation: 'Total Valuation',
    damaged_quarantine: 'Quarantined / Defective',
    movement_type: 'Movement Type',
    reference_type: 'Department / Source',
    reference_id: 'Reference Number',
    incident_code: 'Incident / Claim Code',
    supplier_name: 'Supplier Name',
    pr_number: 'PR Number',
    request_date: 'Request Date',
    estimated_total: 'Estimated Total',
    requested_by: 'Requested By',
    company_name: 'Company Name',
    contact_person: 'Contact Person',
    monthly_po_count: 'Period PO Count',
    monthly_spend: 'Period Spend',
    defect_incidents: 'Defect Incidents',
    damaged_units: 'Damaged Units',
    po_number: 'PO Number',
    order_date: 'Order Date',
    delivery_date: 'Delivery Date',
    delivery_location: 'Delivery Location',
    financial_approval: 'Financial Approval',
    financial_approved_at: 'Financial Approved At',
    admin_approval: 'Admin Approval',
    payment_status: 'Settlement Status',
    payment_terms: 'Payment Terms',
    payment_method: 'Payment Method',
    discount_amount: 'Discount Amount',
    tax_amount: 'VAT / Tax',
    tax_rate: 'Tax Rate',
    shipping_amount: 'Freight / Shipping',
    total_amount: 'Grand Total',
    paid: 'Paid Status',
};

function getInspectorAttributes(record: Record<string, unknown>) {
    const results: Array<{
        key: string;
        label: string;
        rawValue: unknown;
        formattedValue: string;
        kind: 'currency' | 'date' | 'status' | 'boolean' | 'mono' | 'text';
    }> = [];

    for (const [key, val] of Object.entries(record)) {
        if (INSPECTOR_HIDDEN_KEYS.has(key)) continue;
        if (typeof val === 'object' && val !== null) continue;

        if (key === 'discount' && record.discount_amount !== undefined) continue;
        if (key === 'shipping_fee' && record.shipping_amount !== undefined) continue;
        if (key === 'created_at' && record.order_date !== undefined) continue;

        const isEmpty = val === null || val === undefined || String(val).trim() === '';
        if (INSPECTOR_INTERNAL_ID_KEYS.has(key) && isEmpty) continue;

        const label =
            INSPECTOR_LABEL_MAP[key] ||
            key
                .replace(/_/g, ' ')
                .replace(/\b\w/g, (ch) => ch.toUpperCase());

        if (typeof val === 'boolean') {
            results.push({
                key,
                label,
                rawValue: val,
                formattedValue: key === 'paid' ? (val ? 'Settled (Paid)' : 'Unsettled') : (val ? 'Yes' : 'No'),
                kind: 'boolean',
            });
            continue;
        }

        if (INSPECTOR_CURRENCY_KEYS.has(key)) {
            const num = Number(val);
            results.push({
                key,
                label,
                rawValue: val,
                formattedValue: Number.isFinite(num)
                    ? `₱${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : '—',
                kind: 'currency',
            });
            continue;
        }

        if (INSPECTOR_DATE_KEYS.has(key)) {
            const str = String(val || '').trim();
            const isLikelyDateString = str.length >= 8 && /[-T/:]/.test(str) && !Number.isNaN(Date.parse(str));
            results.push({
                key,
                label,
                rawValue: val,
                formattedValue: isLikelyDateString
                    ? new Date(str).toLocaleString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          ...(str.includes('T') || str.includes(':') ? { hour: '2-digit', minute: '2-digit' } : {}),
                      })
                    : str || '—',
                kind: 'date',
            });
            continue;
        }

        if (INSPECTOR_STATUS_KEYS.has(key)) {
            results.push({
                key,
                label,
                rawValue: val,
                formattedValue: String(val || '—'),
                kind: 'status',
            });
            continue;
        }

        if (INSPECTOR_MONO_KEYS.has(key)) {
            results.push({
                key,
                label,
                rawValue: val,
                formattedValue: isEmpty ? '—' : String(val),
                kind: 'mono',
            });
            continue;
        }

        results.push({
            key,
            label,
            rawValue: val,
            formattedValue: isEmpty
                ? '—'
                : typeof val === 'number'
                ? val.toLocaleString('en-US')
                : String(val),
            kind: 'text',
        });
    }

    return results;
}
