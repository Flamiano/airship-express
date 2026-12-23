"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Eye,
  FileText,
  Package,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import styles from "../portal.module.css";
import type {
  ApprovedSupplyChainRequest,
  ApprovedSupplyChainRequestItem,
} from "../../../../lib/incomingTransportTypes";

export interface SupplyRequestSelection {
  request: ApprovedSupplyChainRequest;
  items: Array<{ item: ApprovedSupplyChainRequestItem; quantity: number }>;
}

interface ManifestSelectionRef {
  sc_request_id: string;
  sc_item_id: string;
  quantity: number;
}

interface SupplyRequestSelectorProps {
  requests: ApprovedSupplyChainRequest[];
  registeredDepartments?: Array<{ id?: string; name: string }>;
  departmentScopeNote?: string;
  loading: boolean;
  error: string;
  selectedItems?: ManifestSelectionRef[];
  onRefresh: () => void;
  onSelect: (selection: SupplyRequestSelection) => void;
}

interface DepartmentGroup {
  department: string;
  isRegistered: boolean;
  registeredOrder: number;
  requests: ApprovedSupplyChainRequest[];
}

function getEffectiveSelectableQty(item: ApprovedSupplyChainRequestItem): number {
  if (item.eligible_for_transport === false) return 0;
  return Math.max(0, item.selectable_qty ?? item.available_to_issue);
}

function fmtShortDate(value: string | null | undefined): string {
  if (!value) return "Not provided";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value.slice(0, 10)
    : d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "Not provided";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function SupplyRequestSelector({
  requests,
  registeredDepartments = [],
  departmentScopeNote,
  loading,
  error,
  selectedItems = [],
  onRefresh,
  onSelect,
}: SupplyRequestSelectorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const deptListRef = useRef<HTMLDivElement>(null);
  const reqListRef = useRef<HTMLDivElement>(null);
  const leaveTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  // Windows 11-style floating cascading flyout state (desktop)
  const [hoveredDept, setHoveredDept] = useState<string | null>(null);
  const [hoveredRequestId, setHoveredRequestId] = useState<string | null>(null);
  const [deptFlyoutTop, setDeptFlyoutTop] = useState(0);
  const [reqFlyoutTop, setReqFlyoutTop] = useState(0);

  // Click-to-expand state (mobile & tablet)
  const [expandedMobileDept, setExpandedMobileDept] = useState<string | null>(null);
  const [expandedMobileReqId, setExpandedMobileReqId] = useState<string | null>(null);

  // Full Supply Request Details Modal state
  const [detail, setDetail] = useState<ApprovedSupplyChainRequest | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const resetDesktopHover = () => {
    setHoveredDept(null);
    setHoveredRequestId(null);
    setDeptFlyoutTop(0);
    setReqFlyoutTop(0);
  };

  const scheduleLeaveReset = () => {
    cancelLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      resetDesktopHover();
    }, 220);
  };

  useEffect(() => {
    return () => cancelLeaveTimer();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !detail) {
        setOpen(false);
        resetDesktopHover();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (detail) return;
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        resetDesktopHover();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, detail]);

  // Only show approved, eligible Supply Chain requests (never pending/rejected/completed)
  const approvedRequests = useMemo(
    () =>
      requests
        .filter((req) => {
          const st = (req.status || "").trim().toLowerCase();
          const isApprovedStatus = st === "approved" || st === "partially released";
          return (
            isApprovedStatus &&
            req.eligible_for_transport !== false &&
            req.items.some((i) => getEffectiveSelectableQty(i) > 0)
          );
        })
        .map((req) => ({ ...req, eligible_for_transport: true })),
    [requests]
  );

  const searchFiltered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return approvedRequests;
    return approvedRequests.filter((req) => {
      const hay = [
        req.request_number,
        req.department,
        req.status,
        req.requested_by || "",
        req.delivery_location || "",
        req.branch || "",
        req.purpose || "",
        ...req.items.map((i) => `${i.item_name} ${i.item_code || ""} ${i.item_id}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(term);
    });
  }, [approvedRequests, search]);

  const departmentGroups = useMemo(() => {
    const map = new Map<string, DepartmentGroup>();
    const term = search.trim().toLowerCase();

    registeredDepartments.forEach((deptRow, idx) => {
      const cleanName = (deptRow?.name || "").trim();
      if (!cleanName) return;
      if (term && !cleanName.toLowerCase().includes(term)) return;
      const key = cleanName.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          department: cleanName,
          isRegistered: true,
          registeredOrder: idx,
          requests: [],
        });
      }
    });

    for (const req of searchFiltered) {
      const dept = (req.department || "Unassigned").trim() || "Unassigned";
      const key = dept.toLowerCase();
      let group = map.get(key);
      if (!group) {
        const regIdx = registeredDepartments.findIndex(
          (d) => (d?.name || "").trim().toLowerCase() === key
        );
        group = {
          department: regIdx >= 0 ? registeredDepartments[regIdx].name.trim() : dept,
          isRegistered: regIdx >= 0,
          registeredOrder: regIdx >= 0 ? regIdx : Number.MAX_SAFE_INTEGER,
          requests: [],
        };
        map.set(key, group);
      }
      group.requests.push(req);
    }

    return [...map.values()].sort((a, b) => {
      if (a.registeredOrder !== b.registeredOrder) {
        return a.registeredOrder - b.registeredOrder;
      }
      return a.department.localeCompare(b.department);
    });
  }, [registeredDepartments, search, searchFiltered]);

  const registeredGroups = useMemo(
    () => departmentGroups.filter((g) => g.isRegistered),
    [departmentGroups]
  );
  const extraGroups = useMemo(
    () => departmentGroups.filter((g) => !g.isRegistered),
    [departmentGroups]
  );

  const activeHoveredDeptGroup = useMemo(
    () => (hoveredDept ? departmentGroups.find((g) => g.department === hoveredDept) || null : null),
    [departmentGroups, hoveredDept]
  );

  const activeHoveredRequest = useMemo(
    () =>
      activeHoveredDeptGroup && hoveredRequestId
        ? activeHoveredDeptGroup.requests.find((r) => r.request_id === hoveredRequestId) || null
        : null,
    [activeHoveredDeptGroup, hoveredRequestId]
  );

  const activateDepartmentRow = (departmentName: string, rowEl: HTMLButtonElement) => {
    cancelLeaveTimer();
    const listScroll = deptListRef.current?.scrollTop || 0;
    const relativeTop = Math.max(0, Math.min(280, rowEl.offsetTop - listScroll));
    setDeptFlyoutTop(relativeTop);
    if (hoveredDept !== departmentName) {
      setHoveredDept(departmentName);
      setHoveredRequestId(null);
    }
  };

  const activateRequestRow = (requestId: string, rowEl: HTMLButtonElement) => {
    cancelLeaveTimer();
    const listScroll = reqListRef.current?.scrollTop || 0;
    const rowOffset = Math.max(0, Math.min(210, rowEl.offsetTop - listScroll));
    setReqFlyoutTop(deptFlyoutTop + rowOffset);
    setHoveredRequestId(requestId);
  };

  const openDetails = (request: ApprovedSupplyChainRequest) => {
    const existingForRequest = new Map(
      selectedItems
        .filter((s) => s.sc_request_id === request.request_id)
        .map((s) => [s.sc_item_id, s.quantity])
    );
    setDetail(request);
    setQuantities(
      Object.fromEntries(
        request.items.map((item) => {
          const maxQty = getEffectiveSelectableQty(item);
          const pre = existingForRequest.get(item.item_id) || 0;
          return [item.item_id, Math.min(maxQty, pre)];
        })
      )
    );
  };

  const selectAllAvailable = () => {
    if (!detail) return;
    setQuantities(
      Object.fromEntries(
        detail.items.map((item) => [item.item_id, getEffectiveSelectableQty(item)])
      )
    );
  };

  const clearAllQuantities = () => {
    if (!detail) return;
    setQuantities(Object.fromEntries(detail.items.map((item) => [item.item_id, 0])));
  };

  const applySelectedItems = () => {
    if (!detail || detail.eligible_for_transport === false) return;
    const picked = detail.items
      .filter((item) => Number(quantities[item.item_id]) > 0)
      .map((item) => ({ item, quantity: Number(quantities[item.item_id]) }));
    if (
      !picked.length ||
      picked.some(
        ({ item, quantity }) =>
          !Number.isInteger(quantity) ||
          quantity <= 0 ||
          quantity > getEffectiveSelectableQty(item)
      )
    ) {
      return;
    }
    onSelect({ request: detail, items: picked });
    setDetail(null);
    setOpen(false);
    resetDesktopHover();
  };

  const manifestCountByRequest = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of selectedItems) {
      if (s.quantity > 0) {
        counts.set(s.sc_request_id, (counts.get(s.sc_request_id) || 0) + 1);
      }
    }
    return counts;
  }, [selectedItems]);

  const renderDepartmentRow = (group: DepartmentGroup) => {
    const active = hoveredDept === group.department;
    return (
      <button
        key={group.department}
        type="button"
        title={group.department}
        onMouseEnter={(e) => activateDepartmentRow(group.department, e.currentTarget)}
        onFocus={(e) => activateDepartmentRow(group.department, e.currentTarget)}
        onClick={(e) => activateDepartmentRow(group.department, e.currentTarget)}
        className={`${styles.flyoutRow} ${active ? styles.flyoutRowActive : ""}`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Building2 className="h-4 w-4 shrink-0 text-[#ec4899]" />
          <span className="line-clamp-2 leading-snug">{group.department}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className={`${styles.flyoutBadge} ${active ? styles.flyoutBadgeActive : ""}`}>
            {group.requests.length}
          </span>
          <ChevronRight className="h-3.5 w-3.5 opacity-70" />
        </span>
      </button>
    );
  };

  return (
    <div ref={containerRef} className="relative w-full space-y-2.5">
      {/* Centralized Dropdown Trigger */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (!next) resetDesktopHover();
              return next;
            });
          }}
          className="flex min-h-[46px] flex-1 items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-left text-xs text-slate-800 shadow-sm transition hover:border-[#b80049] focus:border-[#b80049] focus:outline-none focus:ring-2 focus:ring-rose-100"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <ClipboardList className="h-4 w-4 shrink-0 text-[#b80049]" />
            <span className="min-w-0">
              <span className="block font-bold text-slate-900">
                {loading ? "Loading approved Supply Chain requests..." : "Select Supply Request"}
              </span>
              <span className="block truncate text-[11px] text-slate-500">
                {departmentGroups.length} department(s) · {approvedRequests.length} approved request(s) ready ·{" "}
                {selectedItems.length} cargo item(s) selected
              </span>
            </span>
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#b80049] transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-sm hover:border-rose-300 hover:text-[#b80049] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Stock
        </button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Windows 11-style Floating Cascading Flyout Dropdown */}
      {open && (
        <div
          onMouseEnter={cancelLeaveTimer}
          onMouseLeave={scheduleLeaveReset}
          className={styles.flyoutAnchor}
        >
          {/* Desktop Floating Cascading Menu */}
          <div className={styles.flyoutDesktop}>
            {/* Level 1: Floating Department Menu */}
            <section
              role="dialog"
              aria-label="Select Supply Request cascading dropdown"
              className={`${styles.flyoutPanel} absolute left-0 top-1.5 z-[70] w-[290px] lg:w-[320px]`}
            >
              <div className={styles.flyoutHeader}>
                <div className="flex items-center justify-between gap-2">
                  <span className={styles.flyoutTitle}>Department ({departmentGroups.length})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      resetDesktopHover();
                    }}
                    aria-label="Close supply request menu"
                    className="rounded-md p-1 opacity-70 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="relative mt-1.5">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-60" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search department, PR#, item..."
                    className="h-8 w-full rounded-lg pl-8 pr-2.5 text-xs outline-none"
                  />
                </div>
                {departmentScopeNote && (
                  <p className={`${styles.flyoutMuted} mt-1.5 leading-snug`}>{departmentScopeNote}</p>
                )}
              </div>

              <div className={styles.flyoutDivider} />

              {loading && !approvedRequests.length && departmentGroups.length === 0 ? (
                <div className="space-y-1.5 p-2">
                  <div className="h-8 animate-pulse rounded-lg bg-slate-200/50" />
                  <div className="h-8 animate-pulse rounded-lg bg-slate-200/50" />
                </div>
              ) : departmentGroups.length === 0 ? (
                <p className={styles.flyoutEmpty}>
                  No approved Supply Chain requests match the current search.
                </p>
              ) : (
                <div ref={deptListRef} className="max-h-[370px] space-y-0.5 overflow-y-auto px-0.5 pb-1">
                  {registeredGroups.map(renderDepartmentRow)}
                  {registeredGroups.length > 0 && extraGroups.length > 0 && (
                    <div className={styles.flyoutDivider} />
                  )}
                  {extraGroups.map(renderDepartmentRow)}
                </div>
              )}
            </section>

            {/* Level 2: Floating Approved Requests Submenu beside Hovered Department */}
            {activeHoveredDeptGroup && (
              <div
                onMouseEnter={cancelLeaveTimer}
                style={{ top: `${deptFlyoutTop}px` }}
                className={`${styles.flyoutPanel} absolute left-[296px] top-0 z-[80] w-[275px] lg:left-[326px] lg:w-[300px]`}
              >
                <div className={styles.flyoutBridge} />
                <div className={styles.flyoutHeader}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={styles.flyoutTitle}>Approved Requests</span>
                    <span className={styles.flyoutBadge}>{activeHoveredDeptGroup.requests.length}</span>
                  </div>
                  <p className={`${styles.flyoutMuted} truncate`}>{activeHoveredDeptGroup.department}</p>
                </div>

                <div className={styles.flyoutDivider} />

                <div ref={reqListRef} className="max-h-[320px] space-y-0.5 overflow-y-auto px-0.5 pb-1">
                  {activeHoveredDeptGroup.requests.length === 0 ? (
                    <p className={styles.flyoutEmpty}>
                      No approved Supply Chain requests for {activeHoveredDeptGroup.department}.
                    </p>
                  ) : (
                    activeHoveredDeptGroup.requests.map((req) => {
                      const active = hoveredRequestId === req.request_id;
                      const pickedCount = manifestCountByRequest.get(req.request_id) || 0;
                      return (
                        <button
                          key={req.request_id}
                          type="button"
                          onMouseEnter={(e) => activateRequestRow(req.request_id, e.currentTarget)}
                          onFocus={(e) => activateRequestRow(req.request_id, e.currentTarget)}
                          onClick={() => openDetails(req)}
                          className={`${styles.flyoutRow} ${active ? styles.flyoutRowActive : ""}`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Package className="h-4 w-4 shrink-0 text-[#ec4899]" />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate font-mono font-bold">
                                  {req.request_number}
                                </span>
                                {pickedCount > 0 && (
                                  <span className={`${styles.flyoutBadge} ${styles.flyoutBadgeActive}`}>
                                    {pickedCount}
                                  </span>
                                )}
                              </span>
                              <span className={`${styles.flyoutMuted} block truncate`}>
                                {req.items.length} item(s) · {fmtShortDate(req.created_at)}
                                {req.partially_available ? " · Partial" : ""}
                              </span>
                            </span>
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Level 3: Floating Approved Request Details Preview beside Hovered PR */}
            {activeHoveredRequest && (
              <div
                onMouseEnter={cancelLeaveTimer}
                style={{ top: `${reqFlyoutTop}px` }}
                className={`${styles.flyoutPanel} absolute left-[577px] top-0 z-[90] w-[295px] p-3 lg:left-[632px] lg:w-[320px]`}
              >
                <div className={styles.flyoutBridge} />
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="font-mono text-sm font-bold text-[#ec4899]">
                      {activeHoveredRequest.request_number}
                    </span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      {activeHoveredRequest.status}
                    </span>
                  </div>

                  <div className={styles.flyoutDivider} />

                  <div className={`${styles.flyoutCardBox} grid grid-cols-2 gap-2 text-[11px]`}>
                    <div>
                      <span className={`${styles.flyoutMuted} block text-[9px] font-bold uppercase`}>
                        Requester
                      </span>
                      <span className="font-semibold">
                        {activeHoveredRequest.requested_by || "Not provided"}
                      </span>
                    </div>
                    <div>
                      <span className={`${styles.flyoutMuted} block text-[9px] font-bold uppercase`}>
                        Delivery Location
                      </span>
                      <span className="font-semibold">
                        {activeHoveredRequest.delivery_location ||
                          activeHoveredRequest.branch ||
                          "Not provided"}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className={`${styles.flyoutMuted} block text-[9px] font-bold uppercase`}>
                        Purpose
                      </span>
                      <span className="line-clamp-2 opacity-90">
                        {activeHoveredRequest.purpose ||
                          activeHoveredRequest.description ||
                          "Not provided"}
                      </span>
                    </div>
                  </div>

                  <div className={styles.flyoutCardBox}>
                    <p className={`${styles.flyoutMuted} mb-1.5 text-[10px] font-bold uppercase`}>
                      Approved Items ({activeHoveredRequest.items.length})
                    </p>
                    <div className="max-h-[140px] space-y-1.5 overflow-y-auto text-[11px]">
                      {activeHoveredRequest.items.map((item) => (
                        <div
                          key={item.item_id}
                          className="flex items-center justify-between gap-2 border-b border-slate-400/15 pb-1 last:border-0 last:pb-0"
                        >
                          <span className="truncate font-medium">{item.item_name}</span>
                          <span className="shrink-0 font-mono text-[10px] font-semibold text-[#ec4899]">
                            Avail {getEffectiveSelectableQty(item)}/{item.requested_qty}{" "}
                            {item.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openDetails(activeHoveredRequest)}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#b80049] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#9b003c]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    View Supply Request
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile & Tablet Click-to-Expand Floating Menu */}
          <div className={`${styles.flyoutPanel} ${styles.flyoutMobile} mt-1.5 w-full`}>
            <div className={styles.flyoutHeader}>
              <div className="flex items-center justify-between gap-2">
                <span className={styles.flyoutTitle}>Department &rarr; Approved Requests</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close mobile supply request menu"
                  className="rounded-md p-1 opacity-70 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-60" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search department, PR#, item..."
                  className="h-8 w-full rounded-lg pl-8 pr-2.5 text-xs outline-none"
                />
              </div>
              {departmentScopeNote && (
                <p className={`${styles.flyoutMuted} mt-1.5`}>{departmentScopeNote}</p>
              )}
            </div>

            <div className={styles.flyoutDivider} />

            {departmentGroups.length === 0 ? (
              <p className={styles.flyoutEmpty}>
                No approved Supply Chain requests match the current search.
              </p>
            ) : (
              <div className="space-y-1 p-1">
                {departmentGroups.map((group) => {
                  const deptOpen = expandedMobileDept === group.department;
                  return (
                    <div key={group.department}>
                      <button
                        type="button"
                        aria-expanded={deptOpen}
                        onClick={() => {
                          setExpandedMobileDept(deptOpen ? null : group.department);
                          setExpandedMobileReqId(null);
                        }}
                        className={`${styles.flyoutRow} ${deptOpen ? styles.flyoutRowActive : ""}`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Building2 className="h-4 w-4 shrink-0 text-[#ec4899]" />
                          <span className="truncate">{group.department}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className={`${styles.flyoutBadge} ${deptOpen ? styles.flyoutBadgeActive : ""}`}>
                            {group.requests.length}
                          </span>
                          <ChevronDown className={`h-3.5 w-3.5 transition ${deptOpen ? "rotate-180" : ""}`} />
                        </span>
                      </button>

                      {deptOpen && (
                        <div className="mt-1 space-y-1 pl-4">
                          {group.requests.length === 0 ? (
                            <p className={styles.flyoutEmpty}>No approved requests.</p>
                          ) : (
                            group.requests.map((req) => {
                              const reqOpen = expandedMobileReqId === req.request_id;
                              return (
                                <div key={req.request_id} className="space-y-1">
                                  <button
                                    type="button"
                                    aria-expanded={reqOpen}
                                    onClick={() =>
                                      setExpandedMobileReqId(reqOpen ? null : req.request_id)
                                    }
                                    className={`${styles.flyoutRow} ${reqOpen ? styles.flyoutRowActive : ""}`}
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <Package className="h-3.5 w-3.5 shrink-0 text-[#ec4899]" />
                                      <span className="truncate font-mono font-bold">
                                        {req.request_number}
                                      </span>
                                    </span>
                                    <span className={styles.flyoutMuted}>
                                      {req.items.length} item(s)
                                    </span>
                                  </button>

                                  {reqOpen && (
                                    <div className={`${styles.flyoutCardBox} space-y-2 text-[11px]`}>
                                      <p>
                                        <b>Requester:</b> {req.requested_by || "Not provided"} ·{" "}
                                        <b>To:</b> {req.delivery_location || req.branch || "Not provided"}
                                      </p>
                                      {req.purpose && <p className={styles.flyoutMuted}>{req.purpose}</p>}
                                      <button
                                        type="button"
                                        onClick={() => openDetails(req)}
                                        className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[#b80049] text-xs font-semibold text-white"
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                        View Supply Request
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Detailed Supply Request Details Modal (Approved Requests Only) */}
      {detail && (
        <div
          className="fixed inset-0 z-[1900] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetail(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="supply-request-detail-title"
            className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-rose-50/40 px-5 py-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#b80049]">
                  Approved Supply Chain Request &middot; {detail.department}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h2 id="supply-request-detail-title" className="font-mono text-lg font-bold text-slate-950">
                    {detail.request_number}
                  </h2>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                    {detail.status}
                  </span>
                  {detail.partially_available && (
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                      Partially Available
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setDetail(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-white"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="space-y-5 overflow-y-auto p-5">
              {/* Section 1: Request Information */}
              <div>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                  Request Information
                </h3>
                <dl className="grid gap-2.5 sm:grid-cols-3">
                  {[
                    ["Supply Request Ref #", `${detail.request_number} (${detail.request_id})`],
                    ["Requesting Department", detail.department],
                    ["Requester Name", detail.requested_by],
                    ["Request Date", fmtDateTime(detail.created_at)],
                    ["Request status", detail.status],
                    ["Request Priority", detail.priority],
                    ["Requested Delivery Date", detail.needed_by_date?.slice(0, 10)],
                    ["Branch / Delivery Location", detail.delivery_location || detail.branch],
                    ["Purpose / Description", detail.purpose || detail.description],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                      <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                        {label}
                      </dt>
                      <dd className="mt-1 break-words text-xs font-semibold text-slate-800">
                        {value || "Not provided by Supply Chain"}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {/* Section 2: Approved Supply Items */}
              <div>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-[#b80049]" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Approved Supply Items ({detail.items.length})
                    </h3>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={selectAllAvailable}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-[#b80049] hover:bg-rose-100"
                    >
                      Select All Available
                    </button>
                    <button
                      type="button"
                      onClick={clearAllQuantities}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {detail.items.map((item) => {
                    const maxQty = getEffectiveSelectableQty(item);
                    const qty = Number(quantities[item.item_id] || 0);
                    const isItemSelectable = maxQty > 0;
                    const qtyInvalid = qty > maxQty || (qty > 0 && !Number.isInteger(qty));

                    return (
                      <div
                        key={item.item_id}
                        className={`grid gap-3 rounded-xl border p-3.5 sm:grid-cols-[1fr_140px_130px] sm:items-center ${
                          qty > 0 && isItemSelectable
                            ? "border-rose-300 bg-rose-50/30"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-950">{item.item_name}</span>
                            {item.item_code && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                Code: {item.item_code}
                              </span>
                            )}
                            {item.category && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#b80049]">
                                {item.category}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] text-slate-600">
                            {item.description || "Description not provided"} · SC Item ID:{" "}
                            <span className="font-mono">{item.item_id}</span>
                          </p>
                          {item.handling_instructions && (
                            <p className="mt-1 text-[10px] font-semibold text-slate-700">
                              Handling Instructions: {item.handling_instructions}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                              Requested Qty: {item.requested_qty} {item.unit}
                            </span>
                            <span className="rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
                              Approved Qty: {item.approved_qty ?? item.remaining_qty} {item.unit}
                            </span>
                            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                              Available Qty: {maxQty} {item.unit}
                            </span>
                            {(item.already_committed_qty ?? 0) > 0 && (
                              <span className="rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                                Queued in FTM: {item.already_committed_qty} {item.unit}
                              </span>
                            )}
                          </div>
                          {!isItemSelectable && item.ineligible_reason && (
                            <p className="mt-1.5 text-[10px] font-semibold text-amber-800">
                              {item.ineligible_reason}
                            </p>
                          )}
                        </div>

                        <label className="text-[10px] font-semibold text-slate-700">
                          Transport Qty ({item.unit})
                          <input
                            type="number"
                            min="0"
                            max={maxQty}
                            step="1"
                            disabled={!isItemSelectable}
                            value={isItemSelectable ? qty : 0}
                            onChange={(event) => {
                              const raw = Number(event.target.value);
                              setQuantities((current) => ({
                                ...current,
                                [item.item_id]: Number.isFinite(raw) ? Math.max(0, raw) : 0,
                              }));
                            }}
                            className={`mt-1 h-9 w-full rounded-lg border px-2.5 text-xs ${
                              qtyInvalid
                                ? "border-rose-500 bg-rose-50 text-rose-900"
                                : "border-slate-300 bg-white"
                            }`}
                          />
                        </label>

                        <button
                          type="button"
                          disabled={!isItemSelectable}
                          onClick={() =>
                            setQuantities((current) => ({
                              ...current,
                              [item.item_id]: qty > 0 ? 0 : maxQty,
                            }))
                          }
                          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-rose-300 hover:text-[#b80049] disabled:opacity-40"
                        >
                          {qty > 0 ? "Deselect" : `Use Max (${maxQty})`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Additional Information */}
              <div>
                <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                  <FileText className="h-3.5 w-3.5 text-[#b80049]" />
                  Additional Information
                </h3>
                <dl className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    ["Delivery / Requester Notes", detail.requester_notes],
                    [
                      "Approval Info",
                      detail.reviewed_at ? `Approved on ${fmtDateTime(detail.reviewed_at)}` : null,
                    ],
                    ["Urgency Reason", detail.urgency_reason],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                      <dt className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                        {label}
                      </dt>
                      <dd className="mt-1 break-words text-xs text-slate-700">
                        {value || "Not provided by Supply Chain"}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-4">
              <span className="text-xs text-slate-600">
                {detail.items.filter((i) => Number(quantities[i.item_id]) > 0).length} item(s) selected for FTM delivery
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={
                    !detail.items.some((item) => Number(quantities[item.item_id]) > 0) ||
                    detail.items.some((item) => {
                      const val = Number(quantities[item.item_id] || 0);
                      return val > getEffectiveSelectableQty(item) || (val > 0 && !Number.isInteger(val));
                    })
                  }
                  onClick={applySelectedItems}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#b80049] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#9b003c] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  Use Selected Supply Request &amp; Items
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
