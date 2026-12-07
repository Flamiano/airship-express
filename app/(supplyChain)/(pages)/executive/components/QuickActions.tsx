"use client";

import { useState } from "react";
import Link from "next/link";
import ExecutiveInfoModal, { ExecutiveModalContentType } from "./modals/ExecutiveInfoModal";
import { NEU_SURFACE, NEU_WELL, NEU_BTN, NEU_ICON_WELL } from "../lib/executiveNeuStyles";

interface QuickActionsProps {
    onSelectTab?: (tab: string) => void;
}

export default function QuickActions({ onSelectTab }: QuickActionsProps) {
    const [infoModalContent, setInfoModalContent] = useState<ExecutiveModalContentType | null>(null);

    const showDocInfoModal = () => {
        setInfoModalContent({
            type: "info",
            data: {
                title: "Document Archival & Compliance Oversight",
                subtitle: "Executive Governance & Record Keeping",
                icon: "fa-file-shield",
                description:
                    "Executive role accounts maintain view-only governance and compliance access over contract attachments, supplier BIR certificates, and shipping manifests. Creation and direct file uploads are executed by procurement officers and warehouse dock supervisors in accordance with operational segregation-of-duties protocols.",
                details: [
                    { label: "Executive Permission Scope", value: "Audit & Read-Only Archival", tone: "blue" },
                    { label: "Document Types Monitored", value: "Supplier Accreditations & Receipts", tone: "emerald" },
                    { label: "Audit Trail Status", value: "Active & Realtime Verified", tone: "emerald" }
                ],
                note: "To review full document breakdowns and report exports, navigate to the Reports tab in the executive dashboard."
            }
        });
    };

    return (
        <>
            <div className={`${NEU_SURFACE} p-5 flex flex-col justify-between transition-all`}>
                <div>
                    <div className="flex items-center pb-3.5 border-b border-slate-200/60 dark:border-white/[0.06] mb-4">
                        <div className={`w-9 h-9 ${NEU_ICON_WELL} text-pink-500 mr-3 text-xs`}>
                            <i className="fas fa-bolt" />
                        </div>
                        <span className="font-bold text-sm text-slate-900 dark:text-white">Quick Actions</span>
                    </div>

                    <div className={`p-3.5 ${NEU_WELL} rounded-2xl`}>
                        <div className="grid grid-cols-2 gap-2.5">
                            <Link
                                href="?tab=operations"
                                onClick={() => onSelectTab?.("operations")}
                                className={`${NEU_BTN} px-3.5 py-3 text-xs font-bold`}
                                title="View warehouse storage & operations"
                            >
                                <i className="fas fa-boxes-stacked text-pink-500 text-xs" />
                                <span>Operations</span>
                            </Link>

                            <Link
                                href="?tab=issued-pos"
                                onClick={() => onSelectTab?.("issued-pos")}
                                className={`${NEU_BTN} px-3.5 py-3 text-xs font-bold`}
                                title="Inspect issued purchase orders"
                            >
                                <i className="fas fa-file-invoice text-pink-500 text-xs" />
                                <span>Issued POs</span>
                            </Link>

                            <button
                                type="button"
                                onClick={showDocInfoModal}
                                className={`${NEU_BTN} px-3.5 py-3 text-xs font-bold`}
                                title="View document compliance info"
                            >
                                <i className="fas fa-file-shield text-pink-500 text-xs" />
                                <span>Doc Archive</span>
                            </button>

                            <Link
                                href="?tab=forecast"
                                onClick={() => onSelectTab?.("forecast")}
                                className={`${NEU_BTN} px-3.5 py-3 text-xs font-bold`}
                                title="View predictive demand & forecast models"
                            >
                                <i className="fas fa-chart-line text-pink-500 text-xs" />
                                <span>Forecast</span>
                            </Link>
                        </div>
                    </div>
                </div>
            </div>

            <ExecutiveInfoModal
                isOpen={!!infoModalContent}
                onClose={() => setInfoModalContent(null)}
                content={infoModalContent}
            />
        </>
    );
}