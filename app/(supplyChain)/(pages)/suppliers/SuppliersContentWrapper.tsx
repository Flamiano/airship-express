// client orchestrator connecting suppliers hook with presentation tables and modals

"use client";

import React from "react";
import { useSuppliers } from "./hooks/useSuppliers";
import { SuppliersHeader } from "./components/common/SuppliersHeader";
import { SuppliersStatsCards } from "./components/common/SuppliersStatsCards";
import { SuppliersCharts } from "./components/charts/SuppliersCharts";
import { SupplierDirectoryTable } from "./components/tables/SupplierDirectoryTable";
import { RecentPurchaseHistoryTable } from "./components/tables/RecentPurchaseHistoryTable";
import { ContractsAndSupplierDocumentsTab } from "./components/tables/ContractsAndSupplierDocumentsTab";
import { SupplierMeetingsTab } from "./components/tables/SupplierMeetingsTab";
import { SupplierViewModal } from "./components/modals/SupplierViewModal";
import { SupplierEditModal } from "./components/modals/SupplierEditModal";
import { PurchaseOrderDetailModal } from "./components/modals/PurchaseOrderDetailModal";
import { SupplierActivityDetailModal } from "./components/modals/SupplierActivityDetailModal";
import { SupplierCategoryDetailModal } from "./components/modals/SupplierCategoryDetailModal";
import { SupplierAccountModal } from "./components/modals/SupplierAccountModal";
import { SupplierMessageModal } from "./components/modals/SupplierMessageModal";
import { ITEMS_PER_PAGE, PO_ITEMS_PER_PAGE, Supplier, isAdminOrExecutiveRole } from "./types";
import { user } from "../../lib/services/Class/user";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { Info, Video, ShieldAlert } from "lucide-react";
import { supabase } from "../../lib/services/client/supabase";
import { InactiveUnofficialSuppliersTab } from "./components/tables/InactiveUnofficialSuppliersTab";

export default function SuppliersContentWrapper() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();

    type SupplierTabType = "registered" | "documents" | "meetings" | "inactive-unofficial";

    const parseTabParam = (tabStr: string | null): SupplierTabType => {
        if (!tabStr) return "registered";
        const normalized = tabStr.toLowerCase().trim();
        if (
            normalized === "documents" ||
            normalized === "contracts" ||
            normalized === "supplier-documents" ||
            normalized === "contracts-documents" ||
            normalized === "docs"
        ) {
            return "documents";
        }
        if (
            normalized === "meetings" ||
            normalized === "meeting" ||
            normalized === "schedule" ||
            normalized === "supplier-meetings"
        ) {
            return "meetings";
        }
        if (
            normalized === "inactive" ||
            normalized === "inactive-unofficial" ||
            normalized === "unofficial" ||
            normalized === "unverified"
        ) {
            return "inactive-unofficial";
        }
        return "registered";
    };

    const urlTab = searchParams.get("tab");
    const [activeTab, setActiveTab] = React.useState<SupplierTabType>(() => parseTabParam(urlTab));
    const [isTabSwitching, setIsTabSwitching] = React.useState(false);
    const [activeMeetingsCount, setActiveMeetingsCount] = React.useState<number>(0);

    const [canManageSuppliers, setCanManageSuppliers] = React.useState(false);
    const [roleLoaded, setRoleLoaded] = React.useState(false);
    React.useEffect(() => {
        const syncRole = () => {
            setCanManageSuppliers(isAdminOrExecutiveRole(user.getRole()));
            setRoleLoaded(true);
        };
        syncRole();
        window.addEventListener("storage", syncRole);
        return () => window.removeEventListener("storage", syncRole);
    }, []);

    // Synchronize active tab and enforce Admin/Executive restriction on non-registered tabs
    React.useEffect(() => {
        const resolvedTab = parseTabParam(urlTab);

        if (roleLoaded && !canManageSuppliers && (resolvedTab !== "registered" || activeTab !== "registered")) {
            setActiveTab("registered");
            try {
                const currentParams = new URLSearchParams(searchParams.toString());
                currentParams.set("tab", "registered");
                window.history.replaceState(null, "", `${pathname}?${currentParams.toString()}`);
            } catch {
                // fallback
            }
            return;
        }

        if (resolvedTab !== activeTab && (canManageSuppliers || resolvedTab === "registered")) {
            setActiveTab(resolvedTab);
            if (resolvedTab === "registered") {
                setIsTabSwitching(true);
                setTimeout(() => {
                    setIsTabSwitching(false);
                }, 200);
            }
        }
    }, [urlTab, activeTab, roleLoaded, canManageSuppliers, pathname, searchParams]);

    // Fetch and subscribe in realtime to active meetings count for the tab badge
    React.useEffect(() => {
        const fetchMeetingsCount = async () => {
            try {
                const { count } = await supabase
                    .from("supplier_meetings")
                    .select("*", { count: "exact", head: true })
                    .ilike("status", "scheduled");
                if (count !== null && count !== undefined) {
                    setActiveMeetingsCount(count);
                }
            } catch (err) {
                console.error("Error fetching meetings count:", err);
            }
        };

        fetchMeetingsCount();

        const channel = supabase
            .channel(`suppliers_wrapper_meetings_realtime_${Date.now()}`)
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "supplier_meetings" },
                () => {
                    fetchMeetingsCount();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, []);

    const {
        suppliers,
        potentialCount,
        purchaseOrders,
        isLoading,
        searchTerm,
        setSearchTerm,
        categoryFilter,
        setCategoryFilter,
        categories,
        selectedSupplier,
        setSelectedSupplier,
        showModal,
        setShowModal,
        showEditSupplierModal,
        setShowEditSupplierModal,
        isSubmitting,
        selectedSuppliers,
        setSelectedSuppliers,
        editingSupplier,
        setEditingSupplier,
        showActivityDetailModal,
        setShowActivityDetailModal,
        showCategoryDetailModal,
        setShowCategoryDetailModal,
        selectedChartData,
        currentPOPage,
        setCurrentPOPage,
        currentPage,
        setCurrentPage,
        newSupplier,
        setNewSupplier,
        selectedPurchaseOrder,
        showPurchaseOrderModal,
        setShowPurchaseOrderModal,
        activityChartRef,
        categoryChartRef,
        filteredSuppliers,
        totalPages,
        paginatedSuppliers,
        activeSuppliers,
        paginatedPurchaseOrders,
        POTotalPages,
        topSupplier,
        topCategory,
        supplierStats,
        unreadMessageCounts,
        totalUnreadMessages,
        markSupplierMessagesAsRead,
        fetchSuppliers,
        redrawCharts,
        handleAddSupplier,
        handleUpdateSupplier,
        handleDeleteSupplier,
        handleBulkDelete,
        handleToggleSelect,
        handleSelectAll,
        handleToggleActive,
        handleViewPurchaseOrder,
    } = useSuppliers();

    const [showAccountModal, setShowAccountModal] = React.useState(false);
    const [accountSupplier, setAccountSupplier] = React.useState<Supplier | null>(null);

    const [showMessageModal, setShowMessageModal] = React.useState(false);
    const [messageSupplier, setMessageSupplier] = React.useState<Supplier | null>(null);

    // Smooth tab switching handler that updates the ?tab= URL param
    const handleTabChange = (tab: SupplierTabType) => {
        if (tab !== "registered" && !canManageSuppliers) return;
        if (tab === activeTab) return;
        setActiveTab(tab);

        // Update URL query parameter seamlessly without full page reload
        try {
            const currentParams = new URLSearchParams(searchParams.toString());
            currentParams.set("tab", tab);
            const updatedUrl = `${pathname}?${currentParams.toString()}`;
            window.history.replaceState(null, "", updatedUrl);
        } catch {
            // fallback
        }

        if (tab === "registered") {
            setIsTabSwitching(true);
            setTimeout(() => {
                setIsTabSwitching(false);
                redrawCharts();
            }, 250);
        }
    };

    // Trigger chart redraw whenever activeTab becomes registered
    React.useEffect(() => {
        if (activeTab === "registered" && !isLoading) {
            const timer = setTimeout(() => {
                redrawCharts();
            }, 100);
            return () => clearTimeout(timer);
        }
    }, [activeTab, isLoading, redrawCharts]);

    const isRegisteredLoading = isLoading || isTabSwitching;

    return (
        <div className="min-h-screen bg-[#ebf0f7] dark:bg-[#14151c] p-4 sm:p-6 lg:p-8 fade-in bgCard">
            <div className="max-w-[1440px] mx-auto space-y-5">
                {/* page header */}
                <SuppliersHeader
                    totalSuppliers={suppliers.length}
                    activeSuppliers={activeSuppliers}
                    selectedCount={selectedSuppliers.size}
                    totalUnreadMessages={totalUnreadMessages}
                    canDelete={canManageSuppliers}
                    onBulkDelete={handleBulkDelete}
                    onRefresh={fetchSuppliers}
                    isRefreshing={isLoading}
                />

                {/* Tab Switcher */}
                <div className="w-full flex items-center justify-start overflow-x-auto no-scrollbar py-0.5">
                    <div className="inline-flex items-center gap-1.5 bg-[#ebf0f7] dark:bg-[#12131b] p-1.5 rounded-2xl border border-white/60 dark:border-white/[0.04] shadow-[inset_3px_3px_7px_rgba(166,175,195,0.36),inset_-3px_-3px_7px_rgba(255,255,255,0.9)] dark:shadow-[inset_3px_3px_7px_rgba(0,0,0,0.6),inset_-2px_-2px_6px_rgba(255,255,255,0.025)] max-w-full overflow-x-auto no-scrollbar relative z-10">
                        <button
                            type="button"
                            onClick={() => handleTabChange("registered")}
                            className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all duration-200 flex items-center gap-2 relative cursor-pointer active:scale-[0.98] shrink-0 whitespace-nowrap select-none ${
                                activeTab === "registered"
                                    ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                            }`}
                        >
                            <i className={`fa-solid fa-building text-xs ${activeTab === "registered" ? "text-white" : "text-slate-400"}`} />
                            <span>Registered Suppliers</span>
                            <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black ${
                                    activeTab === "registered"
                                        ? "bg-white text-pink-600 shadow-xs"
                                        : "bg-[#f0f3f8] dark:bg-[#1b1c28] text-pink-600 dark:text-pink-400"
                                }`}
                            >
                                {suppliers.length}
                            </span>
                        </button>

                        {roleLoaded && canManageSuppliers && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => handleTabChange("documents")}
                                    className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all duration-200 flex items-center gap-2 relative cursor-pointer active:scale-[0.98] shrink-0 whitespace-nowrap select-none ${
                                        activeTab === "documents"
                                            ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                    }`}
                                >
                                    <i className={`fa-solid fa-file-contract text-xs ${activeTab === "documents" ? "text-white" : "text-slate-400"}`} />
                                    <span>Contracts &amp; Supplier Documents</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleTabChange("meetings")}
                                    className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all duration-200 flex items-center gap-2 relative cursor-pointer active:scale-[0.98] shrink-0 whitespace-nowrap select-none ${
                                        activeTab === "meetings"
                                            ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                    }`}
                                >
                                    <Video className={`w-3.5 h-3.5 ${activeTab === "meetings" ? "text-white" : "text-slate-400"}`} />
                                    <span>Supplier Meetings</span>
                                    {activeMeetingsCount > 0 && (
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black ${
                                                activeTab === "meetings"
                                                    ? "bg-white text-pink-600 shadow-xs"
                                                    : "bg-[#f0f3f8] dark:bg-[#1b1c28] text-pink-600 dark:text-pink-400"
                                            }`}
                                        >
                                            {activeMeetingsCount}
                                        </span>
                                    )}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleTabChange("inactive-unofficial")}
                                    className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all duration-200 flex items-center gap-2 relative cursor-pointer active:scale-[0.98] shrink-0 whitespace-nowrap select-none ${
                                        activeTab === "inactive-unofficial"
                                            ? "bg-pink-500 text-white shadow-[3px_3px_8px_rgba(236,72,153,0.28)]"
                                            : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-[#f0f3f8]/80 dark:hover:bg-[#1b1c28]/80"
                                    }`}
                                >
                                    <ShieldAlert className={`w-3.5 h-3.5 ${activeTab === "inactive-unofficial" ? "text-white" : "text-slate-400"}`} />
                                    <span>Inactive &amp; Unofficial Suppliers</span>
                                    {potentialCount > 0 && (
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-black ${
                                                activeTab === "inactive-unofficial"
                                                    ? "bg-white text-pink-600 shadow-xs"
                                                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                            }`}
                                        >
                                            {potentialCount}
                                        </span>
                                    )}
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Tab 1: Registered Suppliers View */}
                {activeTab === "registered" && (
                    <div className="space-y-6 animate-in fade-in duration-150">
                        {/* statistics cards */}
                        <SuppliersStatsCards
                            isLoading={isRegisteredLoading}
                            activeSuppliers={activeSuppliers}
                            totalSuppliers={suppliers.length}
                            supplierStats={supplierStats}
                            topSupplier={topSupplier}
                            topCategory={topCategory}
                        />

                        {/* visual charts */}
                        <SuppliersCharts
                            isLoading={isRegisteredLoading}
                            suppliersCount={suppliers.length}
                            purchaseOrdersCount={purchaseOrders.length}
                            activityChartRef={activityChartRef}
                            categoryChartRef={categoryChartRef}
                            onRedraw={redrawCharts}
                        />

                        {/* supplier directory table */}
                        <SupplierDirectoryTable
                            isLoading={isRegisteredLoading}
                            searchTerm={searchTerm}
                            setSearchTerm={setSearchTerm}
                            categoryFilter={categoryFilter}
                            setCategoryFilter={setCategoryFilter}
                            categories={categories}
                            filteredSuppliers={filteredSuppliers}
                            paginatedSuppliers={paginatedSuppliers}
                            selectedSuppliers={selectedSuppliers}
                            unreadMessageCounts={unreadMessageCounts}
                            currentPage={currentPage}
                            totalPages={totalPages}
                            itemsPerPage={ITEMS_PER_PAGE}
                            setCurrentPage={setCurrentPage}
                            onToggleSelect={handleToggleSelect}
                            onSelectAll={handleSelectAll}
                            onBulkDelete={handleBulkDelete}
                            onClearSelection={() => setSelectedSuppliers(new Set())}
                            onToggleActive={handleToggleActive}
                            canEditDelete={canManageSuppliers}
                            onViewSupplier={(supplier) => {
                                setSelectedSupplier(supplier);
                                setShowModal(true);
                            }}
                            onEditSupplier={(supplier) => {
                                setEditingSupplier({ ...supplier });
                                setShowEditSupplierModal(true);
                            }}
                            onDeleteSupplier={handleDeleteSupplier}
                            onMessageSupplier={(supplier) => {
                                setMessageSupplier(supplier);
                                setShowMessageModal(true);
                                if (supplier?.id) {
                                    markSupplierMessagesAsRead(supplier.id);
                                }
                            }}
                            onManageAccount={(supplier) => {
                                setAccountSupplier(supplier);
                                setShowAccountModal(true);
                            }}
                        />

                        {/* recent purchase history table (view only) */}
                        <RecentPurchaseHistoryTable
                            isLoading={isRegisteredLoading}
                            purchaseOrders={purchaseOrders}
                            paginatedPurchaseOrders={paginatedPurchaseOrders}
                            currentPOPage={currentPOPage}
                            POTotalPages={POTotalPages}
                            POItemsPerPage={PO_ITEMS_PER_PAGE}
                            setCurrentPOPage={setCurrentPOPage}
                            onViewPurchaseOrder={handleViewPurchaseOrder}
                        />
                    </div>
                )}

                {/* Tab 2: Contracts & Supplier Documents (Admin & Executive Only) */}
                {roleLoaded && canManageSuppliers && activeTab === "documents" && (
                    <div className="animate-in fade-in duration-150">
                        <ContractsAndSupplierDocumentsTab
                            registeredSuppliers={suppliers}
                            onRefresh={fetchSuppliers}
                        />
                    </div>
                )}

                {/* Tab 3: Supplier Meetings (Admin & Executive Only) */}
                {roleLoaded && canManageSuppliers && activeTab === "meetings" && (
                    <div className="animate-in fade-in duration-150">
                        <SupplierMeetingsTab
                            suppliers={suppliers}
                            onMeetingCountChange={setActiveMeetingsCount}
                        />
                    </div>
                )}

                {/* Tab 4: Inactive & Unofficial Suppliers (Admin & Executive Only) */}
                {roleLoaded && canManageSuppliers && activeTab === "inactive-unofficial" && (
                    <div className="animate-in fade-in duration-150">
                        <InactiveUnofficialSuppliersTab
                            onRefreshParent={fetchSuppliers}
                            onViewPurchaseOrder={handleViewPurchaseOrder}
                        />
                    </div>
                )}

            {/* view supplier modal */}
            <SupplierViewModal
                isOpen={showModal}
                supplier={selectedSupplier}
                purchaseOrders={purchaseOrders}
                canEditDelete={canManageSuppliers}
                onClose={() => setShowModal(false)}
                onEdit={(supplier) => {
                    setEditingSupplier({ ...supplier });
                    setShowEditSupplierModal(true);
                }}
                onDelete={handleDeleteSupplier}
            />

            {/* edit supplier modal */}
            <SupplierEditModal
                isOpen={showEditSupplierModal}
                isSubmitting={isSubmitting}
                editingSupplier={editingSupplier}
                categories={categories}
                setEditingSupplier={setEditingSupplier}
                onClose={() => {
                    setShowEditSupplierModal(false);
                    setEditingSupplier(null);
                }}
                onSubmit={handleUpdateSupplier}
            />

            {/* supplier account modal */}
            <SupplierAccountModal
                isOpen={showAccountModal}
                supplier={accountSupplier}
                onClose={() => {
                    setShowAccountModal(false);
                    setAccountSupplier(null);
                }}
            />

            {/* supplier message modal */}
            <SupplierMessageModal
                isOpen={showMessageModal}
                supplier={messageSupplier}
                onMessagesRead={markSupplierMessagesAsRead}
                onClose={() => {
                    setShowMessageModal(false);
                    setMessageSupplier(null);
                }}
            />

            {/* purchase order detail modal */}
            <PurchaseOrderDetailModal
                isOpen={showPurchaseOrderModal}
                purchaseOrder={selectedPurchaseOrder}
                onClose={() => setShowPurchaseOrderModal(false)}
            />

            {/* activity chart detail modal */}
            <SupplierActivityDetailModal
                isOpen={showActivityDetailModal}
                chartData={selectedChartData}
                purchaseOrders={purchaseOrders}
                onClose={() => setShowActivityDetailModal(false)}
            />

            {/* category chart detail modal */}
            <SupplierCategoryDetailModal
                isOpen={showCategoryDetailModal}
                chartData={selectedChartData}
                purchaseOrders={purchaseOrders}
                onClose={() => setShowCategoryDetailModal(false)}
            />
            </div>
        </div>
    );
}
