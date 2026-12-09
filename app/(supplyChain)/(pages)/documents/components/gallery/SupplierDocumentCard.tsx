// gallery card component for supplier documents and media with image preview, badges, and action buttons
'use client';

import React, { useState, useEffect, useMemo, memo } from 'react';
import { Eye, Download, Image as ImageIcon, RefreshCw, Calendar, Edit, Trash2, Clock } from 'lucide-react';
import { Document } from '../../types';
import {
    imageCache,
    getCandidateDocumentUrls,
    getPreferredStorageBucket,
    isPendingStoragePath,
    resolveSignedFallbackUrl,
} from '../../utils/imageCache';
import { formatFileSize } from '../../utils/formatters';
import { AppButton } from '../../../../components/ui/AppButton';
import { StatusBadge } from '../../../../components/ui/StatusBadge';
import { getFileTypeInfo } from '../../../../components/ui/EmbeddedDocViewer';

export interface SupplierDocumentCardProps {
    doc: Document;
    onPreview: (doc: Document) => void;
    onDownload: (doc: Document, e?: React.MouseEvent) => void;
    onEdit?: (doc: Document) => void;
    onDelete?: (id: string, title: string) => void;
}

export const SupplierDocumentCard = memo(function SupplierDocumentCard({
    doc,
    onPreview,
    onDownload,
    onEdit,
    onDelete,
}: SupplierDocumentCardProps) {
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
    const hasPendingAttachment = isPendingStoragePath(doc.storage_path) && candidateUrls.length === 0;

    const cached = imageCache.get(doc.id);
    const [loaded, setLoaded] = useState<boolean>(cached?.loaded ?? false);
    const [hasError, setHasError] = useState<boolean>(false);
    const [urlIndex, setUrlIndex] = useState<number>(0);
    const [signedUrl, setSignedUrl] = useState<string | null>(null);
    const [triedSigned, setTriedSigned] = useState<boolean>(false);

    useEffect(() => {
        const entry = imageCache.get(doc.id);
        setLoaded(entry?.loaded ?? false);
        setHasError(false);
        setUrlIndex(0);
        setSignedUrl(null);
        setTriedSigned(false);
    }, [doc.id, doc.storage_path, doc.file_url]);

    const activeUrl = signedUrl || candidateUrls[urlIndex] || '';
    const typeInfo = getFileTypeInfo(doc.file_type, doc.title, doc.storage_path, activeUrl || doc.file_name);

    const handleImageError = async () => {
        if (!signedUrl && urlIndex + 1 < candidateUrls.length) {
            setUrlIndex((prev) => prev + 1);
            return;
        }
        if (!triedSigned && !isPendingStoragePath(doc.storage_path)) {
            setTriedSigned(true);
            const preferredBucket = getPreferredStorageBucket({
                storage_path: doc.storage_path,
                supplier_id: doc.supplier_id,
                supplier: doc.supplier,
            });
            const resolved = await resolveSignedFallbackUrl(doc.storage_path, preferredBucket);
            if (resolved) {
                setSignedUrl(resolved);
                return;
            }
        }
        setHasError(true);
        imageCache.markError(doc.id);
    };

    const handleRetry = (e: React.MouseEvent) => {
        e.stopPropagation();
        setUrlIndex(0);
        setSignedUrl(null);
        setTriedSigned(false);
        setHasError(false);
        setLoaded(false);
        imageCache.set(doc.id, candidateUrls[0] || '');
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
            className="group p-2 sm:p-2.5 rounded-3xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[6px_6px_14px_rgba(166,175,195,0.32),-6px_-6px_14px_rgba(255,255,255,0.92)] dark:shadow-[6px_6px_14px_rgba(0,0,0,0.52),-4px_-4px_10px_rgba(255,255,255,0.025)] hover:-translate-y-1 transition-all duration-300 flex flex-col cursor-pointer"
            onClick={() => onPreview(doc)}
        >
            {/* thumbnail container */}
            <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#ebf0f7] dark:bg-[#12131b] border border-white/60 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(166,175,195,0.32),inset_-2px_-2px_5px_rgba(255,255,255,0.85)] dark:shadow-[inset_2px_2px_5px_rgba(0,0,0,0.6)]">
                {hasPendingAttachment ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 gap-2 p-4 text-center">
                        <div className="w-12 h-12 rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[3px_3px_7px_rgba(166,175,195,0.3),-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55)] flex items-center justify-center text-amber-500">
                            <Clock className="w-5 h-5" />
                        </div>
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Pending Attachment
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500">
                            File upload awaiting completion
                        </span>
                    </div>
                ) : typeInfo.isImage && activeUrl ? (
                    <>
                        {!loaded && !hasError && (
                            <div className="absolute inset-0 animate-pulse bg-slate-200/80 dark:bg-slate-800/80" />
                        )}

                        {!hasError ? (
                            <img
                                key={activeUrl}
                                src={activeUrl}
                                alt={doc.title}
                                className={`w-full h-full object-cover group-hover:scale-105 transition-all duration-300 ease-out ${
                                    loaded ? 'opacity-100' : 'opacity-0'
                                }`}
                                loading="lazy"
                                onLoad={() => {
                                    setLoaded(true);
                                    imageCache.markLoaded(doc.id);
                                }}
                                onError={handleImageError}
                            />
                        ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 gap-2 p-4 text-center">
                                <div className="w-11 h-11 rounded-2xl bg-[#f0f3f8] dark:bg-[#161722] border border-white/80 dark:border-white/[0.06] shadow-[3px_3px_7px_rgba(166,175,195,0.3),-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[3px_3px_8px_rgba(0,0,0,0.55)] flex items-center justify-center">
                                    <ImageIcon className="w-5 h-5 text-slate-400" />
                                </div>
                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Preview Unavailable</span>
                                <AppButton
                                    type="button"
                                    variant="pink"
                                    size="xs"
                                    onClick={handleRetry}
                                >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>Retry</span>
                                </AppButton>
                            </div>
                        )}
                    </>
                ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center select-none relative overflow-hidden group-hover:scale-105 transition-transform duration-300">
                        <div
                            className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-2 shadow-sm border ${typeInfo.colorClasses.bg} ${typeInfo.colorClasses.border}`}
                        >
                            <i className={`${typeInfo.icon} text-2xl ${typeInfo.colorClasses.text}`} />
                        </div>
                        <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border mb-1.5 ${typeInfo.colorClasses.bg} ${typeInfo.colorClasses.text} ${typeInfo.colorClasses.border}`}
                        >
                            {typeInfo.typeName}
                        </span>
                        <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 line-clamp-2 max-w-[85%] px-1" title={doc.title}>
                            {doc.title}
                        </p>
                    </div>
                )}

                {/* category badge top right */}
                <div className="absolute top-2.5 right-2.5">
                    <StatusBadge tone={doc.category === 'photos' ? 'purple' : 'pink'} size="xs">
                        {doc.document_type || doc.category}
                    </StatusBadge>
                </div>

                {/* file size badge top left */}
                <div className="absolute top-2.5 left-2.5">
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-black/60 backdrop-blur-md text-white border border-white/20 shadow-xs">
                        {formatFileSize(doc.file_size || 0)}
                    </span>
                </div>

                {/* PO badge bottom left */}
                {doc.po_number && (
                    <div className="absolute bottom-2.5 left-2.5 max-w-[70%]">
                        <StatusBadge tone="neutral" dot size="xs">
                            <span className="truncate font-mono">PO: {doc.po_number}</span>
                        </StatusBadge>
                    </div>
                )}

                {/* background OCR indicator */}
                {doc.extracted?.status === 'processing' && (
                    <div className="absolute bottom-2.5 right-2.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/90 text-white backdrop-blur-md shadow-xs animate-pulse">
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                            AI OCR...
                        </span>
                    </div>
                )}

                {/* hover action buttons overlay */}
                <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center gap-2 rounded-2xl">
                    <AppButton
                        type="button"
                        variant="pink"
                        size="sm"
                        className="group/btn"
                        onClick={(e) => {
                            e.stopPropagation();
                            onPreview(doc);
                        }}
                        title="Preview Document"
                    >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs">Preview</span>
                    </AppButton>
                    <AppButton
                        type="button"
                        variant="neutral"
                        size="sm"
                        onClick={(e) => {
                            e.stopPropagation();
                            onDownload(doc, e);
                        }}
                        title="Download Document"
                    >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                    </AppButton>
                    {onEdit && (
                        <AppButton
                            type="button"
                            variant="neutral"
                            size="sm"
                            onClick={(e) => {
                                e.stopPropagation();
                                onEdit(doc);
                            }}
                            title="Edit Document"
                        >
                            <Edit className="w-3.5 h-3.5 shrink-0" />
                        </AppButton>
                    )}
                    {onDelete && (
                        <AppButton
                            type="button"
                            variant="danger"
                            size="sm"
                            onClick={(e) => {
                                e.stopPropagation();
                                onDelete(doc.id, doc.title);
                            }}
                            title="Delete Document"
                        >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        </AppButton>
                    )}
                </div>
            </div>

            {/* card description & metadata */}
            <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                <div>
                    <h3
                        className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm leading-snug group-hover:text-pink-600 dark:group-hover:text-pink-400 transition-colors line-clamp-1"
                        title={doc.title}
                    >
                        {doc.title}
                    </h3>
                    {doc.file_name && doc.file_name !== doc.title && (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate mt-0.5">
                            {doc.file_name}
                        </p>
                    )}
                    {doc.Price && (
                        <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5 mt-1">
                            <span>Amount:</span>
                            <span>{doc.Price}</span>
                        </p>
                    )}
                </div>

                <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <img
                            src={`https://ui-avatars.com/api/?name=${encodeURIComponent(
                                doc.uploaded_by || 'User'
                            )}&background=random&size=48`}
                            alt={doc.uploaded_by || 'User'}
                            className="w-5 h-5 rounded-full object-cover border border-slate-200/60 dark:border-slate-700 shrink-0"
                        />
                        <p className="font-semibold text-slate-700 dark:text-slate-300 text-xs truncate leading-none">
                            {doc.uploaded_by || 'System'}
                        </p>
                    </div>

                    <div className="flex items-center text-slate-400 dark:text-slate-500 shrink-0 gap-1 text-[11px]">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>{formattedDate}</span>
                    </div>
                </div>
            </div>
        </div>
    );
});
