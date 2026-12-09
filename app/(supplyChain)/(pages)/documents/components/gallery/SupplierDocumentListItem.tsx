// list view item component for supplier documents gallery
'use client';

import React, { memo, useState, useEffect, useMemo } from 'react';
import { Eye, Download, Edit, Trash2, Calendar, HardDrive } from 'lucide-react';
import { Document } from '../../types';
import {
    getCandidateDocumentUrls,
    getPreferredStorageBucket,
    isPendingStoragePath,
    resolveSignedFallbackUrl,
} from '../../utils/imageCache';
import { formatFileSize } from '../../utils/formatters';
import { AppButton } from '../../../../components/ui/AppButton';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { getFileTypeInfo } from '../../../../components/ui/EmbeddedDocViewer';

export interface SupplierDocumentListItemProps {
    doc: Document;
    onPreview: (doc: Document) => void;
    onDownload: (doc: Document, e?: React.MouseEvent) => void;
    onEdit?: (doc: Document) => void;
    onDelete?: (id: string, title: string) => void;
}

export const SupplierDocumentListItem = memo(function SupplierDocumentListItem({
    doc,
    onPreview,
    onDownload,
    onEdit,
    onDelete,
}: SupplierDocumentListItemProps) {
    const candidateUrls = useMemo(
        () =>
            getCandidateDocumentUrls({
                storage_path: doc.storage_path,
                file_url: doc.file_url,
                supplier_id: doc.supplier_id,
                supplier: doc.supplier,
            }),
        [doc.storage_path, doc.file_url, doc.supplier_id, doc.supplier]
    );
    const [urlIndex, setUrlIndex] = useState(0);
    const [signedUrl, setSignedUrl] = useState<string | null>(null);
    const [triedSigned, setTriedSigned] = useState(false);
    const [hasError, setHasError] = useState(false);

    useEffect(() => {
        setUrlIndex(0);
        setSignedUrl(null);
        setTriedSigned(false);
        setHasError(false);
    }, [doc.id, doc.storage_path, doc.file_url]);

    const activeUrl = signedUrl || candidateUrls[urlIndex] || '';
    const typeInfo = getFileTypeInfo(doc.file_type, doc.title, doc.storage_path, activeUrl || doc.file_name);

    const handleThumbError = async () => {
        if (!signedUrl && urlIndex + 1 < candidateUrls.length) {
            setUrlIndex((prev) => prev + 1);
            return;
        }
        if (!triedSigned && !isPendingStoragePath(doc.storage_path)) {
            setTriedSigned(true);
            const preferred = getPreferredStorageBucket({
                storage_path: doc.storage_path,
                supplier_id: doc.supplier_id,
                supplier: doc.supplier,
            });
            const resolved = await resolveSignedFallbackUrl(doc.storage_path, preferred);
            if (resolved) {
                setSignedUrl(resolved);
                return;
            }
        }
        setHasError(true);
    };

    const formattedDate = doc.created_at
        ? new Date(doc.created_at).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
          })
        : 'Unknown Date';

    return (
        <div
            className="group p-3 sm:p-4 rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] hover:border-pink-300/70 dark:hover:border-pink-800/70 transition-all duration-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 cursor-pointer"
            onClick={() => onPreview(doc)}
        >
            {/* thumbnail & main info */}
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                {/* thumbnail / icon */}
                <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shrink-0 flex items-center justify-center relative shadow-[inset_2px_2px_5px_rgba(166,175,195,0.32),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)]">
                    {typeInfo.isImage && activeUrl && !hasError ? (
                        <img
                            key={activeUrl}
                            src={activeUrl}
                            alt={doc.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            loading="lazy"
                            onError={handleThumbError}
                        />
                    ) : (
                        <div className={`w-full h-full flex items-center justify-center ${typeInfo.colorClasses.bg}`}>
                            <i className={`${typeInfo.icon} text-xl ${typeInfo.colorClasses.text}`} />
                        </div>
                    )}
                </div>

                {/* text details */}
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <h4
                            className="font-bold text-slate-900 dark:text-white text-sm group-hover:text-pink-600 dark:group-hover:text-pink-400 transition-colors truncate max-w-md"
                            title={doc.title}
                        >
                            {doc.title}
                        </h4>
                        <StatusBadge tone={doc.category === 'photos' ? 'purple' : 'pink'} size="xs">
                            {doc.document_type || doc.category}
                        </StatusBadge>
                        {doc.po_number && (
                            <StatusBadge tone="neutral" size="xs">
                                <span className="font-mono">PO: {doc.po_number}</span>
                            </StatusBadge>
                        )}
                        {doc.Price && (
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                {doc.Price}
                            </span>
                        )}
                        {doc.extracted?.status === 'processing' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 animate-pulse">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                                AI OCR in background...
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                        {doc.file_name && doc.file_name !== doc.title && (
                            <span className="font-mono text-[11px] truncate max-w-[200px] text-slate-400">
                                {doc.file_name}
                            </span>
                        )}
                        <span className="flex items-center gap-1 font-mono text-[11px]">
                            <HardDrive className="w-3 h-3 text-slate-400" />
                            {formatFileSize(doc.file_size || 0)}
                        </span>
                        <span className="flex items-center gap-1 text-[11px]">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            {formattedDate}
                        </span>
                        <span className="text-[11px] text-slate-400 truncate">
                            By {doc.uploaded_by || 'System'}
                        </span>
                    </div>
                </div>
            </div>

            {/* action buttons */}
            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center" onClick={(e) => e.stopPropagation()}>
                <AppButton
                    type="button"
                    variant="neutral"
                    size="sm"
                    onClick={() => onPreview(doc)}
                    title="Preview Document"
                >
                    <Eye className="w-3.5 h-3.5" />
                    <span className="text-xs hidden md:inline">Preview</span>
                </AppButton>
                <AppButton
                    type="button"
                    variant="neutral"
                    size="sm"
                    onClick={(e) => onDownload(doc, e)}
                    title="Download Document"
                >
                    <Download className="w-3.5 h-3.5" />
                </AppButton>
                {onEdit && (
                    <AppButton
                        type="button"
                        variant="neutral"
                        size="sm"
                        onClick={() => onEdit(doc)}
                        title="Edit Document"
                    >
                        <Edit className="w-3.5 h-3.5" />
                    </AppButton>
                )}
                {onDelete && (
                    <AppButton
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => onDelete(doc.id, doc.title)}
                        title="Delete Document"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </AppButton>
                )}
            </div>
        </div>
    );
});
