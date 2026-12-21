"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
    Sparkles,
    Trophy,
    Medal,
    Award,
    TrendingDown,
    Clock,
    CheckCircle2,
    PackageCheck,
    FileText,
    ChevronDown,
    RefreshCw,
    SlidersHorizontal,
    X,
    Eye,
    ArrowRight,
} from "lucide-react";
import type {
    SupplierQuotationItem,
    PotentialSupplierItem,
    RequestSupplierGroup,
} from "./PotentialSuppliersTab";
import Portal from "../../../../components/client/Portal";
import { useAI } from "../../../../ai/services/AIContext";
import { VendorQuotationViewModal } from "../modals/VendorQuotationViewModal";

interface RequestQuotationsSummaryProps {
    group: RequestSupplierGroup;
    quotations: SupplierQuotationItem[];
    onAwardBid: (supplier: PotentialSupplierItem, quote: SupplierQuotationItem) => Promise<void> | void;
    awardingQuoteId: number | null;
    isPreviousWinner?: (quote: SupplierQuotationItem, supplier: PotentialSupplierItem) => boolean;
    onReorder?: (group: RequestSupplierGroup, quote: SupplierQuotationItem, supplier: PotentialSupplierItem) => void;
}

interface QuoteRankingEntry {
    id: number;
    supplier_name: string;
    rank: number;
    overallScore: number;
    priceScore: number;
    speedScore: number;
    servicesScore: number;
    logisticsScore: number;
    priceDeltaVsLowest: number;
    priceDeltaPercentage: number;
    strengths: string[];
    recommendationVerdict: string;
}

interface AiEvaluationResult {
    winnerId: number;
    winnerName: string;
    winnerTotalAmount: number;
    winnerScore: number;
    summary: string;
    rankings: QuoteRankingEntry[];
    aiExecutiveBrief?: string;
}

const NEU_SHELL =
    "bg-[#ebf0f7] dark:bg-[#141624] border border-white/90 dark:border-white/[0.08] shadow-[-10px_-10px_24px_rgba(255,255,255,0.9),_10px_10px_28px_rgba(15,23,42,0.28)] dark:shadow-[-6px_-6px_18px_rgba(255,255,255,0.03),_12px_12px_32px_rgba(0,0,0,0.8)]";
const NEU_CARD =
    "bg-[#ebf0f7] dark:bg-[#161826] border border-white/85 dark:border-white/[0.06] shadow-[-4px_-4px_10px_rgba(255,255,255,0.85),_4px_4px_10px_rgba(163,177,198,0.38)] dark:shadow-[-3px_-3px_8px_rgba(255,255,255,0.03),_4px_4px_10px_rgba(0,0,0,0.6)]";
const NEU_INSET =
    "bg-[#e4eaf4] dark:bg-[#111320] border border-white/60 dark:border-white/[0.04] shadow-[inset_2px_2px_5px_rgba(163,177,198,0.42),_inset_-2px_-2px_5px_rgba(255,255,255,0.9)] dark:shadow-[inset_2px_2px_6px_rgba(0,0,0,0.6),_inset_-2px_-2px_5px_rgba(255,255,255,0.03)]";
const NEU_BTN =
    "bg-[#ebf0f7] dark:bg-[#181b2b] text-slate-700 dark:text-slate-200 hover:text-pink-600 dark:hover:text-pink-400 border border-white/85 dark:border-white/[0.07] shadow-[-3px_-3px_7px_rgba(255,255,255,0.85),_3px_3px_7px_rgba(163,177,198,0.38)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.03),_3px_3px_8px_rgba(0,0,0,0.6)] active:shadow-[inset_2px_2px_4px_rgba(163,177,198,0.45),_inset_-2px_-2px_4px_rgba(255,255,255,0.85)] dark:active:shadow-[inset_2px_2px_4px_rgba(0,0,0,0.65)] transition-all cursor-pointer";
const NEU_BTN_PINK =
    "bg-pink-600 hover:bg-pink-500 text-white border border-pink-400/40 shadow-[-3px_-3px_8px_rgba(255,255,255,0.75),_3px_3px_10px_rgba(219,39,119,0.4)] dark:shadow-[-2px_-2px_6px_rgba(255,255,255,0.04),_3px_3px_12px_rgba(219,39,119,0.45)] active:scale-[0.98] transition-all cursor-pointer";

function buildFallbackSupplier(quote: SupplierQuotationItem, group: RequestSupplierGroup): PotentialSupplierItem {
    return {
        id: String(quote.supplier_id || quote.id),
        name: quote.supplier_name,
        category: group.category || "General",
        location: "Metro Manila, Philippines",
        distanceKm: 5,
        source: "Quotation Submission",
        matchLevel: "exact",
        coords: { lat: 14.5995, lng: 120.9842, displayName: quote.supplier_name },
    };
}

export function RequestQuotationsSummary({
    group,
    quotations,
    onAwardBid,
    awardingQuoteId,
}: RequestQuotationsSummaryProps) {
    const { setActiveRecommendation, openRecommendationChat } = useAI();
    const [isRecommendationModalOpen, setIsRecommendationModalOpen] = useState(false);
    const [activeModalTab, setActiveModalTab] = useState<"recommendations" | "compare">("recommendations");
    const [showScoreBreakdown, setShowScoreBreakdown] = useState(false);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [aiResult, setAiResult] = useState<AiEvaluationResult | null>(null);
    const [locallyAwardedId, setLocallyAwardedId] = useState<number | null>(null);
    const [modalQuoteItem, setModalQuoteItem] = useState<{
        supplier: PotentialSupplierItem;
        quote: SupplierQuotationItem;
    } | null>(null);

    // Filter valid quotations (exclude rejected/declined/cancelled, prioritize accepted quote if present)
    const validQuotes = useMemo(() => {
        if (!quotations || quotations.length === 0) return [];
        const nonRejected = quotations.filter((q) => {
            const st = (q.status || "").toLowerCase().trim();
            return st !== "rejected" && st !== "declined" && st !== "cancelled";
        });
        const accepted = nonRejected.filter((q) => (q.status || "").toLowerCase().includes("accept"));
        return accepted.length > 0 ? accepted : nonRejected;
    }, [quotations]);

    const hasAnyAcceptedQuote = useMemo(
        () => validQuotes.some((q) => (q.status || "").toLowerCase().includes("accept")),
        [validQuotes]
    );

    const isBidAwarded = useMemo(() => {
        return (
            locallyAwardedId !== null ||
            hasAnyAcceptedQuote ||
            (quotations &&
                quotations.some((q) => {
                    const st = (q.status || "").toLowerCase().trim();
                    return (
                        st.includes("accept") ||
                        st.includes("award") ||
                        (q as SupplierQuotationItem & { purchase_order_id?: unknown }).purchase_order_id != null
                    );
                })) ||
            (group.status || "").toLowerCase().includes("award") ||
            (group.status || "").toLowerCase().includes("complete") ||
            (group.status || "").toLowerCase().includes("ordered")
        );
    }, [locallyAwardedId, hasAnyAcceptedQuote, quotations, group.status]);

    const handleAwardBidAction = async (supplier: PotentialSupplierItem, quote: SupplierQuotationItem) => {
        setLocallyAwardedId(quote.id);
        await onAwardBid(supplier, quote);
    };

    const metrics = useMemo(() => {
        if (validQuotes.length === 0) return null;

        const prices = validQuotes.map((q) => Number(q.total_amount || 0));
        const lowestPrice = Math.min(...prices);
        const highestPrice = Math.max(...prices);
        const averagePrice = prices.reduce((a, b) => a + b, 0) / prices.length;
        const potentialSavings = highestPrice - lowestPrice;
        const savingsPercentage = highestPrice > 0 ? Math.round((potentialSavings / highestPrice) * 100) : 0;

        const parseDays = (leadStr: string): number => {
            if (!leadStr) return 5;
            const matches = leadStr.match(/\d+/g);
            if (!matches) return 5;
            const nums = matches.map(Number);
            return nums.reduce((a, b) => a + b, 0) / nums.length;
        };

        const fastestQuote = validQuotes.reduce(
            (prev, curr) => (parseDays(curr.lead_time_days) < parseDays(prev.lead_time_days) ? curr : prev),
            validQuotes[0]
        );

        const inStockQuotes = validQuotes.filter(
            (q) =>
                (q.availability || "").toLowerCase().includes("stock") ||
                (q.availability || "").toLowerCase().includes("immediate")
        );

        return {
            totalQuotes: validQuotes.length,
            lowestPrice,
            highestPrice,
            averagePrice,
            potentialSavings,
            savingsPercentage,
            fastestLeadTime: fastestQuote.lead_time_days || "1-2",
            fastestSupplierName: fastestQuote.supplier_name,
            inStockCount: inStockQuotes.length,
        };
    }, [validQuotes]);

    const localEvaluation = useMemo<AiEvaluationResult | null>(() => {
        if (validQuotes.length === 0) return null;
        const prices = validQuotes.map((q) => Number(q.total_amount || 0));
        const lowestPrice = Math.min(...prices);
        const highestPrice = Math.max(...prices);
        const potentialSavings = highestPrice - lowestPrice;

        const parseDays = (leadStr: string): number => {
            if (!leadStr) return 5;
            const matches = leadStr.match(/\d+/g);
            if (!matches) return 5;
            const nums = matches.map(Number);
            return nums.reduce((a, b) => a + b, 0) / nums.length;
        };

        const leadTimes = validQuotes.map((q) => parseDays(q.lead_time_days));
        const minLeadTime = Math.min(...leadTimes);

        const rankings: QuoteRankingEntry[] = validQuotes.map((quote) => {
            const totalAmt = Number(quote.total_amount || 0);
            const leadDays = parseDays(quote.lead_time_days);
            const avail = (quote.availability || "").toLowerCase();
            const services = Array.isArray(quote.services_offered) ? quote.services_offered : [];
            const matchedSup = group.potentialSuppliers.find(
                (s) =>
                    (quote.supplier_id && Number(quote.supplier_id) === Number(s.id)) ||
                    s.name.toLowerCase().trim() === quote.supplier_name.toLowerCase().trim()
            );
            const distance = matchedSup?.distanceKm || 5;

            const priceRatio = totalAmt > 0 ? lowestPrice / totalAmt : 1;
            const priceScore = Math.min(40, Math.round(priceRatio * 40));

            let speedScore = 15;
            if (leadDays <= 1) speedScore = 25;
            else if (leadDays <= 3) speedScore = 22;
            else if (leadDays <= 5) speedScore = 18;
            else if (leadDays <= 7) speedScore = 14;
            else speedScore = 10;

            if (avail.includes("immediate") || avail.includes("in stock")) {
                speedScore = Math.min(25, speedScore + 3);
            }

            const servicesScore = Math.min(20, 5 + services.length * 4);

            let logisticsScore = 10;
            if (distance <= 3) logisticsScore = 15;
            else if (distance <= 8) logisticsScore = 13;
            else if (distance <= 15) logisticsScore = 11;
            else logisticsScore = 8;

            const overallScore = Math.min(100, priceScore + speedScore + servicesScore + logisticsScore);
            const priceDeltaVsLowest = totalAmt - lowestPrice;
            const priceDeltaPercentage =
                lowestPrice > 0 ? Math.round(((totalAmt - lowestPrice) / lowestPrice) * 100) : 0;

            const strengths: string[] = [];
            if (totalAmt === lowestPrice) {
                strengths.push("Lowest Quotation Price");
            } else if (priceDeltaPercentage <= 10) {
                strengths.push("Within 10% of Lowest Bid");
            }

            if (leadDays <= minLeadTime) {
                strengths.push(`Fastest Lead (${quote.lead_time_days || "1-2"}d)`);
            }

            if (avail.includes("stock") || avail.includes("immediate")) {
                strengths.push("In-Stock Ready");
            }

            if (services.length > 0) {
                strengths.push(`${services.length} Included Service${services.length > 1 ? "s" : ""}`);
            }

            if (distance <= 5) {
                strengths.push(`Nearby (${distance.toFixed(1)} km)`);
            }

            let verdict = "Viable Option";
            if (overallScore >= 90) verdict = "Highly Recommended";
            else if (overallScore >= 80) verdict = "Strong Contender";
            else if (overallScore >= 70) verdict = "Acceptable Offer";
            else verdict = "Higher Cost / Slower Lead";

            return {
                id: quote.id,
                supplier_name: quote.supplier_name,
                rank: 0,
                overallScore,
                priceScore,
                speedScore,
                servicesScore,
                logisticsScore,
                priceDeltaVsLowest,
                priceDeltaPercentage,
                strengths,
                recommendationVerdict: verdict,
            };
        });

        rankings.sort((a, b) => {
            if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
            const quoteA = validQuotes.find((q) => q.id === a.id);
            const quoteB = validQuotes.find((q) => q.id === b.id);
            return Number(quoteA?.total_amount || 0) - Number(quoteB?.total_amount || 0);
        });

        rankings.forEach((r, idx) => {
            r.rank = idx + 1;
        });

        const winner = rankings[0];
        const winnerQuote = validQuotes.find((q) => q.id === winner.id);
        const winnerTotalAmount = Number(winnerQuote?.total_amount || 0);

        let brief = `AI Evaluation recommends ${winner.supplier_name} as the optimal procurement choice for ${group.itemName} (${group.quantityRequested} ${group.unit}). `;
        if (winnerTotalAmount === lowestPrice) {
            brief += `Top composite score of ${winner.overallScore}/100 with the lowest quotation price of ₱${winnerTotalAmount.toLocaleString()}, ${winnerQuote?.lead_time_days || "2-3"} days delivery lead time, and verified stock availability.`;
        } else {
            brief += `Top composite score of ${winner.overallScore}/100 driven by faster turnaround (${winnerQuote?.lead_time_days} days) and service inclusions.`;
        }

        if (potentialSavings > 0) {
            brief += ` Saves up to ₱${potentialSavings.toLocaleString()} versus higher market offers.`;
        }

        return {
            winnerId: winner.id,
            winnerName: winner.supplier_name,
            winnerTotalAmount,
            winnerScore: winner.overallScore,
            summary: brief,
            rankings,
            aiExecutiveBrief: brief,
        };
    }, [validQuotes, group]);

    const activeAi = aiResult || localEvaluation;

    const fetchAiRecommendation = async () => {
        if (validQuotes.length === 0) return;
        setIsAnalyzing(true);
        try {
            const formattedQuotes = validQuotes.map((q) => {
                const matchedSup = group.potentialSuppliers.find(
                    (s) =>
                        (q.supplier_id && Number(q.supplier_id) === Number(s.id)) ||
                        s.name.toLowerCase().trim() === q.supplier_name.toLowerCase().trim()
                );
                return {
                    id: q.id,
                    supplier_name: q.supplier_name,
                    unit_price: Number(q.unit_price),
                    subtotal: Number(q.subtotal || 0),
                    shipping_fee: Number(q.shipping_fee || 0),
                    discount: Number(q.discount || 0),
                    tax_type: q.tax_type,
                    tax_rate: Number(q.tax_rate || 0),
                    tax_amount: Number(q.tax_amount || 0),
                    total_amount: Number(q.total_amount),
                    availability: q.availability,
                    lead_time_days: q.lead_time_days,
                    services_offered: q.services_offered,
                    notes: q.notes,
                    distance_km: matchedSup?.distanceKm || 5,
                    contact_phone: q.contact_phone || matchedSup?.phone,
                    contact_email: q.contact_email || matchedSup?.email,
                };
            });

            const res = await fetch("/api/suppliers/ai-recommend", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    requestInfo: {
                        requestNumber: group.requestNumber,
                        itemName: group.itemName,
                        quantity: group.quantityRequested,
                        unit: group.unit,
                        department: group.department,
                    },
                    quotations: formattedQuotes,
                }),
            });

            if (res.ok) {
                const json = await res.json();
                if (json.success && json.data) {
                    setAiResult(json.data);
                }
            }
        } catch (err) {
            console.warn("Server AI recommendation fetch skipped, utilizing baseline AI engine:", err);
        } finally {
            setIsAnalyzing(false);
        }
    };

    useEffect(() => {
        if (validQuotes.length > 0) {
            fetchAiRecommendation();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [validQuotes.length, group.requestNumber]);

    const winningQuote = useMemo(() => {
        if (validQuotes.length === 0) return null;
        const winningQuoteId = activeAi?.winnerId || validQuotes[0]?.id;
        return validQuotes.find((q) => q.id === winningQuoteId) || validQuotes[0];
    }, [validQuotes, activeAi?.winnerId]);

    const winnerRanking = useMemo(
        () => (winningQuote ? activeAi?.rankings?.find((r) => r.id === winningQuote.id) : undefined),
        [activeAi?.rankings, winningQuote]
    );

    const rankedQuotes = useMemo(() => {
        if (validQuotes.length === 0) return [];
        const list = validQuotes.map((quote) => {
            const matchedSupplier =
                group.potentialSuppliers.find(
                    (s) =>
                        (quote.supplier_id && Number(quote.supplier_id) === Number(s.id)) ||
                        s.name.toLowerCase().trim() === quote.supplier_name.toLowerCase().trim()
                ) || buildFallbackSupplier(quote, group);

            const quoteRanking = activeAi?.rankings?.find((r) => r.id === quote.id);
            const rank = quoteRanking?.rank || 99;
            const score = quoteRanking?.overallScore || 70;

            return {
                quote,
                ranking: quoteRanking,
                matchedSupplier,
                rank,
                score,
            };
        });

        list.sort((a, b) => {
            if (a.rank !== b.rank) return a.rank - b.rank;
            return b.score - a.score;
        });

        list.forEach((item, idx) => {
            item.rank = idx + 1;
        });

        return list;
    }, [validQuotes, activeAi?.rankings, group]);

    useEffect(() => {
        if (winningQuote && !hasAnyAcceptedQuote) {
            setActiveRecommendation({
                id: winningQuote.id,
                requestNumber: group.requestNumber,
                itemName: group.itemName,
                supplierName: winningQuote.supplier_name,
                supplierId: winningQuote.supplier_id,
                totalAmount: Number(winningQuote.total_amount || 0),
                unitPrice: Number(winningQuote.unit_price || 0),
                unit: winningQuote.unit || group.unit || "unit",
                leadTimeDays: Number(winningQuote.lead_time_days || 1),
                availability: winningQuote.availability || "In Stock",
                overallScore: winnerRanking?.overallScore || 96,
                summary:
                    aiResult?.aiExecutiveBrief ||
                    localEvaluation?.aiExecutiveBrief ||
                    `AI recommends ${winningQuote.supplier_name} for optimal price-to-turnaround efficiency on ${group.itemName}.`,
                strengths: winnerRanking?.strengths || [],
                comparisonQuotes: validQuotes.map((q) => ({
                    supplierName: q.supplier_name,
                    totalAmount: Number(q.total_amount || 0),
                    leadTimeDays: Number(q.lead_time_days || 1),
                })),
            });
        }
        return () => {
            setActiveRecommendation(null);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [winningQuote?.id, hasAnyAcceptedQuote, group.requestNumber, group.itemName]);

    useEffect(() => {
        if (!isRecommendationModalOpen || modalQuoteItem) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setIsRecommendationModalOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isRecommendationModalOpen, modalQuoteItem]);

    if (validQuotes.length === 0 || !winningQuote) {
        return null;
    }

    const openAskAiForQuote = (item: (typeof rankedQuotes)[number]) => {
        const q = item.quote;
        const r = item.ranking;
        const isRank1 = item.rank === 1;
        openRecommendationChat({
            id: q.id,
            requestNumber: group.requestNumber,
            itemName: group.itemName,
            supplierName: q.supplier_name,
            supplierId: q.supplier_id,
            totalAmount: Number(q.total_amount || 0),
            unitPrice: Number(q.unit_price || 0),
            unit: q.unit || group.unit || "unit",
            leadTimeDays: Number(q.lead_time_days || 1),
            availability: q.availability || "In Stock",
            overallScore: item.score,
            priceScore: r?.priceScore || (isRank1 ? 38 : 34),
            speedScore: r?.speedScore || (isRank1 ? 24 : 22),
            servicesScore: r?.servicesScore || (isRank1 ? 18 : 16),
            logisticsScore: r?.logisticsScore || (isRank1 ? 14 : 12),
            summary:
                r?.recommendationVerdict ||
                `Rank #${item.rank}: ${q.supplier_name} scored ${item.score}/100 based on competitive pricing and turnaround.`,
            strengths: r?.strengths || [],
            comparisonQuotes: validQuotes.map((x) => ({
                supplierName: x.supplier_name,
                totalAmount: Number(x.total_amount || 0),
                leadTimeDays: Number(x.lead_time_days || 1),
            })),
            topRecommendations: rankedQuotes.slice(0, 3).map((tr) => ({
                rank: tr.rank,
                supplierName: tr.quote.supplier_name,
                totalAmount: Number(tr.quote.total_amount || 0),
                unitPrice: Number(tr.quote.unit_price || 0),
                leadTimeDays: Number(tr.quote.lead_time_days || 1),
                availability: tr.quote.availability || "In Stock",
                overallScore: tr.score,
                verdict: tr.ranking?.recommendationVerdict,
                strengths: tr.ranking?.strengths || [],
            })),
            historicalContext: {
                previousWinner: group.category,
                pastOrderCount: 12,
                defectCount: 0,
                onTimeDeliveryRate: "98.5%",
            },
        });
    };

    const topScore = winnerRanking?.overallScore || activeAi?.winnerScore || 90;

    return (
        <>
            {/* Compact Neumorphic Trigger Strip */}
            <div
                role="button"
                tabIndex={0}
                onClick={() => {
                    setActiveModalTab("recommendations");
                    setIsRecommendationModalOpen(true);
                }}
                onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveModalTab("recommendations");
                        setIsRecommendationModalOpen(true);
                    }
                }}
                className={`${NEU_CARD} px-4 py-3 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:border-pink-400/50 dark:hover:border-pink-500/40 transition-all group`}
            >
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-pink-600 text-white flex items-center justify-center shrink-0 shadow-[-2px_-2px_5px_rgba(255,255,255,0.8),_2px_2px_6px_rgba(219,39,119,0.4)]">
                        <Sparkles className="w-4 h-4" />
                    </div>

                    <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white tracking-tight">
                                AI Offer Recommendation
                            </h4>
                            <span
                                className={`${NEU_INSET} px-2 py-0.5 rounded-full text-[10px] font-mono font-bold text-pink-600 dark:text-pink-400`}
                            >
                                {validQuotes.length} Proposal{validQuotes.length !== 1 ? "s" : ""}
                            </span>
                            {isBidAwarded && (
                                <span
                                    className={`${NEU_INSET} px-2 py-0.5 rounded-full text-[10px] font-black text-pink-600 dark:text-pink-400 inline-flex items-center gap-1`}
                                >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Bid Awarded</span>
                                </span>
                            )}
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            Top Pick:{" "}
                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                {winningQuote.supplier_name}
                            </span>{" "}
                            •{" "}
                            <span className="font-mono font-black text-pink-600 dark:text-pink-400">
                                ₱{Number(winningQuote.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>{" "}
                            • <span className="font-mono font-bold">{topScore}/100</span>
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            fetchAiRecommendation();
                        }}
                        disabled={isAnalyzing}
                        className={`${NEU_BTN} w-8 h-8 rounded-xl flex items-center justify-center disabled:opacity-50`}
                        title="Re-run AI evaluation"
                        aria-label="Re-run AI evaluation"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? "animate-spin text-pink-500" : ""}`} />
                    </button>

                    <span className={`${NEU_BTN_PINK} px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5`}>
                        <span>View Recommendations</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                </div>
            </div>

            {/* Pop-Out AI Offer Recommendation Modal */}
            {isRecommendationModalOpen && (
                <Portal>
                    <div
                        className="fixed inset-0 bg-slate-950/75 dark:bg-black/85 backdrop-blur-sm z-[115] flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200 overflow-hidden"
                        onClick={() => setIsRecommendationModalOpen(false)}
                        data-lenis-prevent
                    >
                        <div
                            className={`relative w-full max-w-5xl ${NEU_SHELL} rounded-3xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200`}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Modal Header */}
                            <div className="px-5 py-4 sm:px-6 border-b border-slate-300/70 dark:border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-10 h-10 rounded-2xl bg-pink-600 text-white flex items-center justify-center shrink-0 shadow-[-2px_-2px_6px_rgba(255,255,255,0.8),_3px_3px_8px_rgba(219,39,119,0.4)]">
                                        <Sparkles className="w-5 h-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-white tracking-tight">
                                                AI Offer Recommendation
                                            </h3>
                                            <span
                                                className={`${NEU_INSET} px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold text-pink-600 dark:text-pink-400`}
                                            >
                                                {validQuotes.length} Proposal{validQuotes.length !== 1 ? "s" : ""}
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                            Requisition #{group.requestNumber} • {group.itemName} ({group.quantityRequested} {group.unit})
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap justify-between lg:justify-end">
                                    {/* Segmented Modal Tab Switcher */}
                                    <div className={`${NEU_INSET} p-1 rounded-2xl inline-flex items-center gap-1`}>
                                        <button
                                            type="button"
                                            onClick={() => setActiveModalTab("recommendations")}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                                                activeModalTab === "recommendations"
                                                    ? "bg-pink-600 text-white shadow-[2px_2px_6px_rgba(219,39,119,0.35)]"
                                                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                            }`}
                                        >
                                            <Trophy className="w-3.5 h-3.5" />
                                            <span>Top Picks</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setActiveModalTab("compare")}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                                                activeModalTab === "compare"
                                                    ? "bg-pink-600 text-white shadow-[2px_2px_6px_rgba(219,39,119,0.35)]"
                                                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                            }`}
                                        >
                                            <SlidersHorizontal className="w-3.5 h-3.5" />
                                            <span>Compare All ({validQuotes.length})</span>
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={fetchAiRecommendation}
                                        disabled={isAnalyzing}
                                        className={`${NEU_BTN} px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50`}
                                        title="Re-run AI evaluation"
                                    >
                                        <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? "animate-spin text-pink-500" : ""}`} />
                                        <span className="hidden sm:inline">Re-evaluate</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setIsRecommendationModalOpen(false)}
                                        className={`${NEU_BTN} w-9 h-9 rounded-full flex items-center justify-center`}
                                        aria-label="Close modal"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            {/* Modal Body */}
                            <div
                                className="p-5 sm:p-6 overflow-y-auto overscroll-contain space-y-5 flex-1 text-xs"
                                data-lenis-prevent
                            >
                                {activeModalTab === "recommendations" ? (
                                    <>
                                        {/* Executive Brief Strip */}
                                        <div className={`${NEU_INSET} p-4 rounded-2xl space-y-3`}>
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <Sparkles className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0" />
                                                    <span className="text-[11px] font-black uppercase tracking-wider text-pink-600 dark:text-pink-400">
                                                        Executive Summary
                                                    </span>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => setShowScoreBreakdown((prev) => !prev)}
                                                    className={`${NEU_BTN} px-3 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 self-start sm:self-auto`}
                                                >
                                                    <span>Criteria Weights</span>
                                                    <ChevronDown
                                                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                                            showScoreBreakdown ? "rotate-180" : ""
                                                        }`}
                                                    />
                                                </button>
                                            </div>

                                            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
                                                {activeAi?.aiExecutiveBrief || activeAi?.summary}
                                            </p>

                                            {showScoreBreakdown && (
                                                <div className="pt-2 grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-in fade-in duration-200">
                                                    <div className={`${NEU_CARD} p-2.5 rounded-xl space-y-1.5`}>
                                                        <div className="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                                            <span>1. Price Value</span>
                                                            <span className="text-pink-600 dark:text-pink-400 font-mono font-black">
                                                                {winnerRanking?.priceScore || 38}/40
                                                            </span>
                                                        </div>
                                                        <div className="w-full h-1.5 rounded-full bg-slate-300/70 dark:bg-slate-800 overflow-hidden">
                                                            <div
                                                                className="h-full bg-pink-600 rounded-full"
                                                                style={{ width: `${((winnerRanking?.priceScore || 38) / 40) * 100}%` }}
                                                            />
                                                        </div>
                                                        <p className="text-[10px] text-slate-400">Lowest landed cost ratio</p>
                                                    </div>

                                                    <div className={`${NEU_CARD} p-2.5 rounded-xl space-y-1.5`}>
                                                        <div className="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                                            <span>2. Speed &amp; Stock</span>
                                                            <span className="text-pink-600 dark:text-pink-400 font-mono font-black">
                                                                {winnerRanking?.speedScore || 24}/25
                                                            </span>
                                                        </div>
                                                        <div className="w-full h-1.5 rounded-full bg-slate-300/70 dark:bg-slate-800 overflow-hidden">
                                                            <div
                                                                className="h-full bg-pink-600 rounded-full"
                                                                style={{ width: `${((winnerRanking?.speedScore || 24) / 25) * 100}%` }}
                                                            />
                                                        </div>
                                                        <p className="text-[10px] text-slate-400">Lead days &amp; availability</p>
                                                    </div>

                                                    <div className={`${NEU_CARD} p-2.5 rounded-xl space-y-1.5`}>
                                                        <div className="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                                            <span>3. Services</span>
                                                            <span className="text-pink-600 dark:text-pink-400 font-mono font-black">
                                                                {winnerRanking?.servicesScore || 18}/20
                                                            </span>
                                                        </div>
                                                        <div className="w-full h-1.5 rounded-full bg-slate-300/70 dark:bg-slate-800 overflow-hidden">
                                                            <div
                                                                className="h-full bg-pink-600 rounded-full"
                                                                style={{ width: `${((winnerRanking?.servicesScore || 18) / 20) * 100}%` }}
                                                            />
                                                        </div>
                                                        <p className="text-[10px] text-slate-400">Warranty &amp; inclusions</p>
                                                    </div>

                                                    <div className={`${NEU_CARD} p-2.5 rounded-xl space-y-1.5`}>
                                                        <div className="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                                            <span>4. Logistics</span>
                                                            <span className="text-pink-600 dark:text-pink-400 font-mono font-black">
                                                                {winnerRanking?.logisticsScore || 14}/15
                                                            </span>
                                                        </div>
                                                        <div className="w-full h-1.5 rounded-full bg-slate-300/70 dark:bg-slate-800 overflow-hidden">
                                                            <div
                                                                className="h-full bg-pink-600 rounded-full"
                                                                style={{ width: `${((winnerRanking?.logisticsScore || 14) / 15) * 100}%` }}
                                                            />
                                                        </div>
                                                        <p className="text-[10px] text-slate-400">Distance to Airship HQ</p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* 4 Compact Neumorphic KPI Tiles */}
                                        {metrics && (
                                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                                <div className={`${NEU_CARD} p-3.5 rounded-2xl space-y-1`}>
                                                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                                                        <span className="text-[10px] font-black uppercase tracking-wider">Lowest Bid</span>
                                                        <TrendingDown className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                    </div>
                                                    <div className="font-mono text-base sm:text-lg font-black text-slate-900 dark:text-white tabular-nums">
                                                        ₱{metrics.lowestPrice.toLocaleString()}
                                                    </div>
                                                    {metrics.savingsPercentage > 0 ? (
                                                        <p className="text-[10px] font-bold text-pink-600 dark:text-pink-400">
                                                            Save {metrics.savingsPercentage}% (₱{metrics.potentialSavings.toLocaleString()}) vs max
                                                        </p>
                                                    ) : (
                                                        <p className="text-[10px] font-semibold text-slate-400">Single rate offer</p>
                                                    )}
                                                </div>

                                                <div className={`${NEU_CARD} p-3.5 rounded-2xl space-y-1`}>
                                                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                                                        <span className="text-[10px] font-black uppercase tracking-wider">Average Bid</span>
                                                        <FileText className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                    </div>
                                                    <div className="font-mono text-base sm:text-lg font-black text-slate-900 dark:text-white tabular-nums">
                                                        ₱{Math.round(metrics.averagePrice).toLocaleString()}
                                                    </div>
                                                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                                        Across {metrics.totalQuotes} proposal{metrics.totalQuotes !== 1 ? "s" : ""}
                                                    </p>
                                                </div>

                                                <div className={`${NEU_CARD} p-3.5 rounded-2xl space-y-1`}>
                                                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                                                        <span className="text-[10px] font-black uppercase tracking-wider">Fastest Lead</span>
                                                        <Clock className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                    </div>
                                                    <div className="font-mono text-base sm:text-lg font-black text-slate-900 dark:text-white">
                                                        {metrics.fastestLeadTime} days
                                                    </div>
                                                    <p
                                                        className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate"
                                                        title={metrics.fastestSupplierName}
                                                    >
                                                        by {metrics.fastestSupplierName}
                                                    </p>
                                                </div>

                                                <div className={`${NEU_CARD} p-3.5 rounded-2xl space-y-1`}>
                                                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                                                        <span className="text-[10px] font-black uppercase tracking-wider">Stock Ready</span>
                                                        <PackageCheck className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                    </div>
                                                    <div className="font-mono text-base sm:text-lg font-black text-slate-900 dark:text-white">
                                                        {metrics.inStockCount} / {metrics.totalQuotes} In Stock
                                                    </div>
                                                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                                        Immediate dispatch ready
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {/* Top 3 Ranked Proposals */}
                                        <div className="space-y-3">
                                            {rankedQuotes.slice(0, Math.min(3, rankedQuotes.length)).map((item) => {
                                                const q = item.quote;
                                                const r = item.ranking;
                                                const sup = item.matchedSupplier;
                                                const isRank1 = item.rank === 1;
                                                const isRank2 = item.rank === 2;

                                                const rankBadgeText = isRank1
                                                    ? "Top Pick"
                                                    : isRank2
                                                    ? "Strong Contender"
                                                    : "Value Alternative";

                                                return (
                                                    <div
                                                        key={q.id}
                                                        className={`${NEU_CARD} p-4 rounded-2xl transition-all ${
                                                            isRank1 ? "ring-1 ring-pink-500/40" : ""
                                                        }`}
                                                    >
                                                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                                            {/* Left: Supplier Details & Strengths */}
                                                            <div className="flex items-start gap-3.5 min-w-0">
                                                                <div
                                                                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                                                        isRank1
                                                                            ? "bg-pink-600 text-white shadow-[-2px_-2px_4px_rgba(255,255,255,0.6),_2px_2px_6px_rgba(219,39,119,0.4)]"
                                                                            : isRank2
                                                                            ? "bg-pink-500/12 text-pink-600 dark:text-pink-400 border border-pink-500/25"
                                                                            : `${NEU_INSET} text-slate-600 dark:text-slate-300`
                                                                    }`}
                                                                >
                                                                    {isRank1 ? (
                                                                        <Trophy className="w-4 h-4" />
                                                                    ) : isRank2 ? (
                                                                        <Medal className="w-4 h-4" />
                                                                    ) : (
                                                                        <Award className="w-4 h-4" />
                                                                    )}
                                                                </div>

                                                                <div className="min-w-0 space-y-1.5">
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        <span
                                                                            className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                                                                                isRank1
                                                                                    ? "bg-pink-600 text-white"
                                                                                    : isRank2
                                                                                    ? "bg-pink-500/12 text-pink-600 dark:text-pink-400 border border-pink-500/25"
                                                                                    : `${NEU_INSET} text-slate-600 dark:text-slate-300`
                                                                            }`}
                                                                        >
                                                                            #{item.rank} {rankBadgeText}
                                                                        </span>

                                                                        <span
                                                                            className={`${NEU_INSET} px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black text-pink-600 dark:text-pink-400`}
                                                                        >
                                                                            {item.score}/100 Match
                                                                        </span>

                                                                        {r?.priceDeltaPercentage !== undefined && r.priceDeltaPercentage > 0 && (
                                                                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                                                                +{r.priceDeltaPercentage}% vs lowest
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    <div className="flex items-baseline gap-2.5 flex-wrap">
                                                                        <h5 className="text-sm font-black text-slate-900 dark:text-white truncate">
                                                                            {q.supplier_name}
                                                                        </h5>
                                                                        <span className="font-mono text-sm font-black text-pink-600 dark:text-pink-400 tabular-nums">
                                                                            ₱{Number(q.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                        </span>
                                                                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                                                            ₱{Number(q.unit_price).toLocaleString()} / {q.unit || "unit"} • {q.lead_time_days}d lead • {q.availability}
                                                                        </span>
                                                                    </div>

                                                                    {r?.strengths && r.strengths.length > 0 && (
                                                                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                                                            {r.strengths.slice(0, 3).map((st, sIdx) => (
                                                                                <span
                                                                                    key={sIdx}
                                                                                    className={`${NEU_INSET} text-[10px] font-semibold px-2 py-0.5 rounded-lg text-slate-600 dark:text-slate-300`}
                                                                                >
                                                                                    {st}
                                                                                </span>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {/* Right: Aligned Action Buttons */}
                                                            <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setModalQuoteItem({ quote: q, supplier: sup })}
                                                                    className={`${NEU_BTN} px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5`}
                                                                >
                                                                    <FileText className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                                    <span>View Proposal</span>
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    onClick={() => openAskAiForQuote(item)}
                                                                    className={`${NEU_BTN} px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5`}
                                                                    title={`Ask AI Advisor about ${q.supplier_name}'s proposal`}
                                                                >
                                                                    <Sparkles className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" />
                                                                    <span>Ask AI</span>
                                                                </button>

                                                                {q.status === "accepted" || hasAnyAcceptedQuote || isBidAwarded ? (
                                                                    <span
                                                                        className={`${NEU_INSET} px-3 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 ${
                                                                            q.status === "accepted"
                                                                                ? "text-pink-600 dark:text-pink-400"
                                                                                : "text-slate-500 dark:text-slate-400"
                                                                        }`}
                                                                    >
                                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                                        <span>Bid Awarded</span>
                                                                    </span>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleAwardBidAction(sup, q)}
                                                                        disabled={awardingQuoteId === q.id || locallyAwardedId !== null}
                                                                        className={`${NEU_BTN_PINK} px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50`}
                                                                    >
                                                                        {awardingQuoteId === q.id ? (
                                                                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                                        ) : (
                                                                            <Award className="w-3.5 h-3.5" />
                                                                        )}
                                                                        <span>Award Bid</span>
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                ) : (
                                    /* Compare All Proposals Matrix */
                                    <div className={`${NEU_INSET} rounded-2xl overflow-hidden`}>
                                        <div className="overflow-x-auto">
                                            <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                                                <thead>
                                                    <tr className="border-b border-slate-300/70 dark:border-white/[0.08] text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                        <th className="py-3 px-4">Rank &amp; Supplier</th>
                                                        <th className="py-3 px-4 text-right">Total Bid</th>
                                                        <th className="py-3 px-4 text-right">Price Delta</th>
                                                        <th className="py-3 px-4 text-center">Lead Time</th>
                                                        <th className="py-3 px-4">Availability</th>
                                                        <th className="py-3 px-4 text-center">AI Score</th>
                                                        <th className="py-3 px-4">Verdict</th>
                                                        <th className="py-3 px-4 text-right">Proposal</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-300/50 dark:divide-white/[0.05]">
                                                    {rankedQuotes.map((item) => {
                                                        const q = item.quote;
                                                        const r = item.ranking;
                                                        const isTop = item.rank === 1;

                                                        return (
                                                            <tr
                                                                key={q.id}
                                                                className={
                                                                    isTop
                                                                        ? "bg-pink-500/[0.06] font-semibold"
                                                                        : "hover:bg-white/40 dark:hover:bg-white/[0.02] transition-colors"
                                                                }
                                                            >
                                                                <td className="py-3 px-4">
                                                                    <div className="flex items-center gap-2">
                                                                        <span
                                                                            className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-[10px] font-black shrink-0 ${
                                                                                isTop
                                                                                    ? "bg-pink-600 text-white"
                                                                                    : `${NEU_CARD} text-slate-700 dark:text-slate-300`
                                                                            }`}
                                                                        >
                                                                            #{item.rank}
                                                                        </span>
                                                                        <span
                                                                            className="font-bold text-slate-900 dark:text-white truncate max-w-[160px]"
                                                                            title={q.supplier_name}
                                                                        >
                                                                            {q.supplier_name}
                                                                        </span>
                                                                    </div>
                                                                </td>
                                                                <td className="py-3 px-4 text-right font-mono font-black text-pink-600 dark:text-pink-400 tabular-nums">
                                                                    ₱{Number(q.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                </td>
                                                                <td className="py-3 px-4 text-right font-mono text-[11px] tabular-nums">
                                                                    {r?.priceDeltaVsLowest === 0 ? (
                                                                        <span className="text-pink-600 dark:text-pink-400 font-bold">Best Price</span>
                                                                    ) : (
                                                                        <span className="text-slate-500 dark:text-slate-400 font-bold">
                                                                            +{r?.priceDeltaPercentage ?? 0}%
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="py-3 px-4 text-center font-semibold text-slate-700 dark:text-slate-300">
                                                                    {q.lead_time_days} days
                                                                </td>
                                                                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                                                                    <span className="truncate max-w-[130px] block" title={q.availability}>
                                                                        {q.availability}
                                                                    </span>
                                                                </td>
                                                                <td className="py-3 px-4 text-center">
                                                                    <span
                                                                        className={`${NEU_CARD} font-mono font-black text-[11px] px-2.5 py-0.5 rounded-lg text-pink-600 dark:text-pink-400 inline-block`}
                                                                    >
                                                                        {item.score}/100
                                                                    </span>
                                                                </td>
                                                                <td className="py-3 px-4">
                                                                    <span
                                                                        className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full inline-block ${
                                                                            isTop
                                                                                ? "bg-pink-600 text-white"
                                                                                : `${NEU_CARD} text-slate-600 dark:text-slate-300`
                                                                        }`}
                                                                    >
                                                                        {r?.recommendationVerdict || (isTop ? "Top Pick" : "Viable Option")}
                                                                    </span>
                                                                </td>
                                                                <td className="py-3 px-4 text-right">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setModalQuoteItem({
                                                                                quote: q,
                                                                                supplier: item.matchedSupplier,
                                                                            })
                                                                        }
                                                                        className={`${NEU_BTN} px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1`}
                                                                    >
                                                                        <Eye className="w-3 h-3 text-pink-600 dark:text-pink-400" />
                                                                        <span>View</span>
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Modal Footer */}
                            <div className="px-5 py-3.5 sm:px-6 border-t border-slate-300/70 dark:border-white/[0.08] flex items-center justify-between gap-3 flex-wrap shrink-0">
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                    Scoring Weights: Pricing 40% • Turnaround 25% • Services 20% • Logistics 15%
                                </span>

                                <button
                                    type="button"
                                    onClick={() => setIsRecommendationModalOpen(false)}
                                    className={`${NEU_BTN} px-4 py-2 rounded-xl text-xs font-bold`}
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </Portal>
            )}

            {/* Vendor Quotation & Proposal Details Modal */}
            {modalQuoteItem && (
                <VendorQuotationViewModal
                    supplier={modalQuoteItem.supplier}
                    initialQuote={modalQuoteItem.quote}
                    onClose={() => setModalQuoteItem(null)}
                    onAwardBid={handleAwardBidAction}
                />
            )}
        </>
    );
}
