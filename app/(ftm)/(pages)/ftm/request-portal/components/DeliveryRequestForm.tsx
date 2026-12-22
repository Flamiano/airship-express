"use client";

import { portalFetch as fetch } from "../../../../lib/departmentPortalApi";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "../portal.module.css";
import { SupplyRequestSelector, type SupplyRequestSelection } from "./SupplyRequestSelector";
import { BranchLocationSelector } from "../../../../components/shared/BranchLocationSelector";
import type { BranchRecord } from "../../../../lib/branchLocations";
import { DEFAULT_DELIVERY_SCHEDULE, type DeliveryScheduleConfig } from "../../../../lib/deliverySchedule";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Loader2,
  MapPin,
  Pencil,
  Package,
  Paperclip,
  Plus,
  Send,
  Save,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  ATTACHMENT_CATEGORY_LABELS,
  DELIVERY_REQUEST_TYPE_LABELS,
  HANDLING_REQUIREMENT_OPTIONS,
  TRANSPORT_PRIORITY_OPTIONS,
  VEHICLE_TYPE_PREFERENCES,
  type ApprovedSupplyChainRequest,
  type DeliveryRequestType,
  type DepartmentPortalUser,
  type IncomingTransportRequest,
  type RegisteredLocationOption,
  type TransportAttachmentCategory,
  type TransportRequestPriority,
} from "../../../../lib/incomingTransportTypes";

interface DraftItem {
  key: string;
  catalog_item_id: string;
  sc_item_id: string;
  sc_request_id: string;
  sc_request_number: string;
  department: string;
  item_code: string;
  is_custom: boolean;
  item_name: string;
  item_category: string;
  item_description: string;
  quantity: string;
  unit_of_measurement: string;
  total_weight_kg: string;
  length_cm: string;
  width_cm: string;
  height_cm: string;
  handling_requirements: string[];
  requested_qty: number | null;
  approved_qty: number | null;
  issued_qty: number | null;
  remaining_qty: number | null;
  available_to_issue: number | null;
  already_committed_qty: number;
  selectable_qty: number | null;
  in_stock: number | null;
}

interface DraftDestination {
  key: string;
  presetId: string;
  branch_id: string;
  branch_name: string;
  location_id: string;
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  name: string;
  address: string;
  recipient_name: string;
  recipient_contact_number: string;
  delivery_instructions: string;
}

interface StagedAttachment {
  key: string;
  category: TransportAttachmentCategory;
  file: File;
}

interface DeliveryRequestFormProps {
  user: DepartmentPortalUser;
  registeredLocations: RegisteredLocationOption[];
  departments: Array<{ id: string; name: string }>;
  existingRequests: IncomingTransportRequest[];
  onSubmitted: (created: IncomingTransportRequest) => void;
  onOpenExisting: (existing: IncomingTransportRequest) => void;
  onCancel: () => void;
}

const REQUEST_TYPES: Array<{
  value: DeliveryRequestType;
  label: string;
  hint: string;
}> = [
  {
    value: "company_supplies",
    label: "Company Supplies",
    hint: "Departmental supplies, consumables, and office equipment",
  },
  {
    value: "interdepartmental_transfer",
    label: "Interdepartmental Transfer",
    hint: "Move items directly from one department to another",
  },
  {
    value: "warehouse_to_branch",
    label: "Warehouse-to-Branch",
    hint: "Replenishment or stock transfer to branch hubs",
  },
  {
    value: "business_parcel",
    label: "Business Parcel",
    hint: "Documents, commercial parcels, or multi-stop deliveries",
  },
];

const PURPOSE_PRESETS: Record<DeliveryRequestType, string[]> = {
  company_supplies: ["Department Supply Delivery", "Equipment Dispatch", "Operational Replenishment", "Other"],
  interdepartmental_transfer: ["Interdepartmental Asset Transfer", "Shared Equipment Relocation", "Document Handover", "Other"],
  warehouse_to_branch: ["Branch Replenishment", "Warehouse Transfer", "Emergency Stock Dispatch", "Other"],
  business_parcel: ["Business Parcel Delivery", "Corporate Document Courier", "Client / Partner Dispatch", "Other"],
};

const UNIT_OPTIONS = ["pcs", "boxes", "packs", "pallets", "sets", "rolls", "kg", "crates"];

const fieldClass =
  "h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#b80049] focus:ring-2 focus:ring-rose-100";

type ScheduleSnapshot = { config: DeliveryScheduleConfig; slots: string[]; counts: Record<string, Record<string, number>> };

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addMonths(year: number, month: number, amount: number) {
  return new Date(year, month + amount, 1);
}

function makeBlankItem(): DraftItem {
  return {
    key: crypto.randomUUID(),
    catalog_item_id: "",
    sc_item_id: "",
    sc_request_id: "",
    sc_request_number: "",
    department: "",
    item_code: "",
    is_custom: false,
    item_name: "",
    item_category: "",
    item_description: "",
    quantity: "1",
    unit_of_measurement: "pcs",
    total_weight_kg: "",
    length_cm: "",
    width_cm: "",
    height_cm: "",
    handling_requirements: [],
    requested_qty: null,
    approved_qty: null,
    issued_qty: null,
    remaining_qty: null,
    available_to_issue: null,
    already_committed_qty: 0,
    selectable_qty: null,
    in_stock: null,
  };
}

function makeBlankDestination(): DraftDestination {
  return {
    key: crypto.randomUUID(),
    presetId: "",
    branch_id: "",
    branch_name: "",
    location_id: "",
    location_name: "",
    latitude: null,
    longitude: null,
    name: "",
    address: "",
    recipient_name: "",
    recipient_contact_number: "",
    delivery_instructions: "",
  };
}

export function DeliveryRequestForm({
  user,
  registeredLocations,
  departments,
  existingRequests,
  onSubmitted,
  onOpenExisting,
  onCancel,
}: DeliveryRequestFormProps) {
  const [todayStr] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date()));
  const [defaultDeliveryDate] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)));

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [requestType, setRequestType] = useState<DeliveryRequestType>("company_supplies");
  const [requesterName, setRequesterName] = useState(user.full_name || "");
  const [requesterContact, setRequesterContact] = useState(user.phone || "");
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(defaultDeliveryDate);
  const [requestPriority, setRequestPriority] = useState<TransportRequestPriority>("Normal");
  const [preferredDeliveryTime, setPreferredDeliveryTime] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const [year, month] = todayStr.split("-").map(Number);
    return new Date(year, month - 1, 1);
  });
  const [schedule, setSchedule] = useState<ScheduleSnapshot>({ config: DEFAULT_DELIVERY_SCHEDULE, slots: [], counts: {} });
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleError, setScheduleError] = useState("");
  const [scheduleConflict, setScheduleConflict] = useState("");
  const [formStep, setFormStep] = useState(0);
  const formSteps = ["Request details", "Pickup & delivery", "Cargo & review"];
  const [purposePreset, setPurposePreset] = useState("Department Supply Delivery");
  const [customPurpose, setCustomPurpose] = useState("");
  const [externalReference, setExternalReference] = useState("");
  const [receivingDepartment, setReceivingDepartment] = useState("");

  const refreshSchedule = useCallback(async (month = calendarMonth) => {
    const monthStart = localDateKey(new Date(month.getFullYear(), month.getMonth(), 1));
    const monthEnd = localDateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
    try {
      const response = await fetch(`/api/delivery-portal/schedule?start=${monthStart}&end=${monthEnd}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as Partial<ScheduleSnapshot> & { error?: string };
      if (!response.ok) throw new Error(body.error || "Unable to check delivery schedule.");
      setSchedule({ config: { ...DEFAULT_DELIVERY_SCHEDULE, ...body.config }, slots: body.slots || [], counts: body.counts || {} });
      setScheduleError("");
      setScheduleLoading(false);
      return { config: body.config || DEFAULT_DELIVERY_SCHEDULE, slots: body.slots || [], counts: body.counts || {} } as ScheduleSnapshot;
    } catch (error) {
      setScheduleError(error instanceof Error ? error.message : "Unable to check delivery schedule.");
      setScheduleLoading(false);
      return null;
    }
  }, [calendarMonth]);

  useEffect(() => {
    const initial = window.setTimeout(() => void refreshSchedule(), 0);
    const timer = window.setInterval(() => void refreshSchedule(), 15_000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, [refreshSchedule]);

  const dayStatus = (date: string): "available" | "partial" | "full" | "blocked" => {
    const [year, month, day] = date.split("-").map(Number);
    const dayOfWeek = new Date(year, month - 1, day).getDay();
    const blocked = date < todayStr || !schedule.config.operatingDays.includes(dayOfWeek)
      || schedule.config.blockedDates.includes(date) || schedule.config.holidays.some((holiday) => holiday.date === date)
      || schedule.slots.length === 0;
    if (blocked) return "blocked";
    const counts = schedule.counts[date] || {};
    const booked = schedule.slots.reduce((total, slot) => total + (counts[slot] || 0), 0);
    const availableSlots = schedule.slots.filter((slot) => (counts[slot] || 0) < schedule.config.capacityPerSlot).length;
    if (availableSlots === 0) return "full";
    return booked > 0 ? "partial" : "available";
  };

  const findNextAvailable = (fromDate = todayStr, snapshot = schedule) => {
    for (let offset = 0; offset <= 90; offset += 1) {
      const date = new Date(`${fromDate}T12:00:00`);
      date.setDate(date.getDate() + offset);
      const dateKey = localDateKey(date);
      const [year, month, day] = dateKey.split("-").map(Number);
      const weekday = new Date(year, month - 1, day).getDay();
      if (dateKey < todayStr || !snapshot.config.operatingDays.includes(weekday) || snapshot.config.blockedDates.includes(dateKey) || snapshot.config.holidays.some((holiday) => holiday.date === dateKey)) continue;
      const slot = snapshot.slots.find((item) => (snapshot.counts[dateKey]?.[item] || 0) < snapshot.config.capacityPerSlot);
      if (slot) return { date: dateKey, slot };
    }
    return null;
  };

  useEffect(() => {
    if (scheduleLoading || !schedule.slots.length) return;
    const selectedCount = schedule.counts[requestedDeliveryDate]?.[preferredDeliveryTime] || 0;
    if (dayStatus(requestedDeliveryDate) !== "blocked" && dayStatus(requestedDeliveryDate) !== "full"
      && preferredDeliveryTime && selectedCount < schedule.config.capacityPerSlot) return;
    const next = findNextAvailable(requestedDeliveryDate);
    if (!next) return;
    if (requestedDeliveryDate !== next.date || preferredDeliveryTime !== next.slot) {
      // This synchronizes selected fields with live schedule data from the server.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRequestedDeliveryDate(next.date);
      setPreferredDeliveryTime(next.slot);
      const [nextYear, nextMonth] = next.date.split("-").map(Number);
      setCalendarMonth(new Date(nextYear, nextMonth - 1, 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, scheduleLoading]);

  // Pickup
  const [directoryBranches, setDirectoryBranches] = useState<BranchRecord[]>([]);
  const [pickupBranchId, setPickupBranchId] = useState("");
  const [pickupBranchName, setPickupBranchName] = useState("");
  const [pickupLocationId, setPickupLocationId] = useState("");
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);
  const [pickupPresetId, setPickupPresetId] = useState("");
  const [pickupLocationName, setPickupLocationName] = useState("");
  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupContactPerson, setPickupContactPerson] = useState(user.full_name || "");
  const [pickupContactNumber, setPickupContactNumber] = useState(user.phone || "");
  const [pickupInstructions, setPickupInstructions] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch("/api/branches?status=active", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { branches?: BranchRecord[] };
        if (active && Array.isArray(data.branches)) setDirectoryBranches(data.branches);
      } catch {
        // Non-blocking: BranchLocationSelector also handles fallback messaging
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Destinations (1 primary + optional multi-drop stops)
  const [destinations, setDestinations] = useState<DraftDestination[]>([makeBlankDestination()]);
  const [expandedDestinationKey, setExpandedDestinationKey] = useState<string | null>(null);
  const [stopEditSnapshot, setStopEditSnapshot] = useState<DraftDestination | null>(null);
  const [newDestinationKey, setNewDestinationKey] = useState<string | null>(null);

  // Items
  const [items, setItems] = useState<DraftItem[]>([]);
  const [totalPackagesOverride, setTotalPackagesOverride] = useState("");
  const [supplyRequests, setSupplyRequests] = useState<ApprovedSupplyChainRequest[]>([]);
  const [supplyRequestDepartments, setSupplyRequestDepartments] = useState<Array<{ id?: string; name: string }>>([]);
  const [supplyRequestLoading, setSupplyRequestLoading] = useState(false);
  const [supplyRequestError, setSupplyRequestError] = useState("");
  const [selectedSupplyRequest, setSelectedSupplyRequest] = useState<ApprovedSupplyChainRequest | null>(null);
  const allowCustomItems =
    !user.is_supply_chain_department &&
    (requestType === "business_parcel" || requestType === "interdepartmental_transfer");
  const canBrowseAllDepartments =
    Boolean(user.is_supply_chain_department) ||
    ["admin", "fleet_manager", "dispatcher"].includes(user.role);
  const loadSupplyRequests = useCallback(async () => {
    setSupplyRequestLoading(true);
    setSupplyRequestError("");
    try {
      const response = await fetch("/api/delivery-portal/supply-requests?includeReference=false", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load approved Supply Chain requests.");
      setSupplyRequests(Array.isArray(data.requests) ? data.requests : []);
      setSupplyRequestDepartments(Array.isArray(data.departments) ? data.departments : []);
    } catch (reason) {
      setSupplyRequestError(reason instanceof Error ? reason.message : "Unable to load approved Supply Chain requests.");
    } finally {
      setSupplyRequestLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void loadSupplyRequests(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSupplyRequests]);
  const selectedOriginDepartments = useMemo(
    () => [...new Set(items.map((item) => item.department.trim()).filter(Boolean))],
    [items]
  );
  const selectedScRequestNumbers = useMemo(
    () => [...new Set(items.map((item) => item.sc_request_number.trim()).filter(Boolean))],
    [items]
  );
  const selectSupplyRequestContext = (request: ApprovedSupplyChainRequest, isFirstSelection: boolean) => {
    setSelectedSupplyRequest((prev) => prev || request);
    if (isFirstSelection) {
      setRequestType("company_supplies");
      setExternalReference(request.request_number);
      setReceivingDepartment(request.department);
      if (request.requested_by) setRequesterName(request.requested_by);
      if (request.requester_contact) setRequesterContact(request.requester_contact);
      if (request.needed_by_date) setRequestedDeliveryDate(request.needed_by_date.slice(0, 10));
      const pri = (request.priority || "").trim();
      const matchedPri = TRANSPORT_PRIORITY_OPTIONS.find((p) => p.toLowerCase() === pri.toLowerCase());
      if (matchedPri) setRequestPriority(matchedPri);
      setPurposePreset("Other");
      setCustomPurpose(request.purpose || request.description || `Transportation for ${request.request_number}`);
      if (request.requester_notes && !additionalRemarks.trim()) {
        setAdditionalRemarks(request.requester_notes);
      }
    } else {
      setExternalReference((prev) => {
        const parts = [...new Set([...prev.split(",").map((p) => p.trim()).filter(Boolean), request.request_number])];
        return parts.join(", ");
      });
    }

    const destName = (request.delivery_location || request.branch || "").trim();
    const destAddr = (request.delivery_location || request.branch || "").trim();
    if (destName || destAddr) {
      setDestinations((previous) => {
        const firstEmpty = !previous[0]?.name.trim() && !previous[0]?.address.trim();
        if (firstEmpty) {
          return previous.map((dest, index) =>
            index === 0
              ? {
                  ...dest,
                  name: destName || request.department,
                  address: destAddr || destName || request.department,
                  recipient_name: request.requested_by || dest.recipient_name,
                  recipient_contact_number: request.requester_contact || dest.recipient_contact_number,
                  delivery_instructions: dest.delivery_instructions || request.requester_notes || "",
                }
              : dest
          );
        }
        const alreadyListed = previous.some(
          (d) =>
            d.name.trim().toLowerCase() === (destName || request.department).toLowerCase() &&
            d.address.trim().toLowerCase() === (destAddr || destName || request.department).toLowerCase()
        );
        if (alreadyListed) return previous;
        return [
          ...previous,
          {
            ...makeBlankDestination(),
            name: destName || request.department,
            address: destAddr || destName || request.department,
            recipient_name: request.requested_by || "",
            recipient_contact_number: request.requester_contact || "",
          },
        ];
      });
    }
  };
  const chooseSupplyRequest = ({ request, items: selectedItems }: SupplyRequestSelection) => {
    const isFirst = !items.some((i) => Boolean(i.sc_request_id));
    selectSupplyRequestContext(request, isFirst);
    const nextRows = items.filter((row) => !(row.sc_request_id === request.request_id && selectedItems.some((s) => s.item.item_id === row.sc_item_id)));
    const addedRows: DraftItem[] = selectedItems.map(({ item, quantity }) => ({
      ...makeBlankItem(),
      catalog_item_id: item.catalog_item_id || "",
      sc_item_id: item.item_id,
      sc_request_id: request.request_id,
      sc_request_number: request.request_number,
      department: request.department,
      item_code: item.item_code || "",
      item_name: item.item_name,
      item_category: item.category || "",
      item_description: item.description || "",
      quantity: String(quantity),
      unit_of_measurement: item.unit,
      requested_qty: item.requested_qty,
      approved_qty: item.approved_qty ?? item.requested_qty,
      issued_qty: item.issued_qty,
      remaining_qty: item.remaining_qty,
      available_to_issue: item.available_to_issue,
      already_committed_qty: item.already_committed_qty ?? 0,
      selectable_qty: item.selectable_qty ?? item.available_to_issue,
      in_stock: null,
    }));
    const merged = [...nextRows, ...addedRows];
    setItems(merged);
    setTotalPackagesOverride(String(merged.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)));
  };
  const addCustomItem = () => {
    if (!allowCustomItems || items.length >= 50) return;
    setSelectedSupplyRequest(null);
    setItems((previous) => [...previous, { ...makeBlankItem(), is_custom: true }]);
  };
  const updateItemQuantity = (key: string, value: string) => {
    const next = items.map((item) => item.key === key ? { ...item, quantity: value } : item);
    setItems(next);
    if (selectedSupplyRequest) setTotalPackagesOverride(String(next.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)));
  };

  // Transport hints & attachments
  const [preferredVehicleType, setPreferredVehicleType] = useState("");
  const [specialVehicleRequirements, setSpecialVehicleRequirements] = useState("");
  const [loadingAssistance, setLoadingAssistance] = useState(false);
  const [unloadingAssistance, setUnloadingAssistance] = useState(false);
  const [additionalRemarks, setAdditionalRemarks] = useState("");
  const [attachments, setAttachments] = useState<StagedAttachment[]>([]);
  const [attachmentCategory, setAttachmentCategory] =
    useState<TransportAttachmentCategory>("delivery_documents");
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [linkedConflict, setLinkedConflict] = useState<IncomingTransportRequest | null>(null);

  const matchedExternal = useMemo(() => {
    const clean = externalReference.trim().toLowerCase();
    if (!clean) return null;
    return (
      existingRequests.find((row) =>
        [row.request_reference, row.fleet_delivery_id, row.sc_request_number, row.sc_request_id, row.external_reference]
          .filter(Boolean)
          .some((val) => String(val).trim().toLowerCase() === clean)
      ) || null
    );
  }, [externalReference, existingRequests]);

  const totalUnits = useMemo(
    () => items.reduce((sum, it) => sum + (it.item_name.trim() && Number(it.quantity) > 0 ? Number(it.quantity) : 0), 0),
    [items]
  );
  const totalWeightKg = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.total_weight_kg) > 0 ? Number(it.total_weight_kg) : 0), 0),
    [items]
  );

  const applyPickupPreset = (presetId: string) => {
    setPickupPresetId(presetId);
    const match = registeredLocations.find((loc) => loc.id === presetId);
    if (!match) return;
    setPickupLocationName(match.name);
    if (match.address) setPickupAddress(match.address);
    if (match.contact_person) setPickupContactPerson(match.contact_person);
    if (match.contact_number) setPickupContactNumber(match.contact_number);
  };

  const applyDestPreset = (destKey: string, presetId: string) => {
    const match = registeredLocations.find((loc) => loc.id === presetId);
    setDestinations((prev) =>
      prev.map((d) =>
        d.key !== destKey
          ? d
          : {
              ...d,
              presetId,
              name: match ? match.name : d.name,
              address: match?.address || d.address,
              recipient_name: match?.contact_person || d.recipient_name,
              recipient_contact_number: match?.contact_number || d.recipient_contact_number,
            }
      )
    );
  };

  const openDestinationEditor = (destination: DraftDestination, isNew = false) => {
    setExpandedDestinationKey(destination.key);
    setStopEditSnapshot({ ...destination });
    setNewDestinationKey(isNew ? destination.key : null);
  };

  const addDestination = () => {
    const destination = makeBlankDestination();
    setDestinations((previous) => [...previous, destination]);
    openDestinationEditor(destination, true);
  };

  const closeDestinationEditor = (save: boolean, destinationKey: string) => {
    if (!save && newDestinationKey === destinationKey) {
      setDestinations((previous) => previous.filter((destination) => destination.key !== destinationKey));
    } else if (!save && stopEditSnapshot?.key === destinationKey) {
      setDestinations((previous) => previous.map((destination) => destination.key === destinationKey ? stopEditSnapshot : destination));
    }
    setExpandedDestinationKey(null);
    setStopEditSnapshot(null);
    setNewDestinationKey(null);
  };

  const moveDestination = (destinationKey: string, direction: -1 | 1) => {
    setDestinations((previous) => {
      const index = previous.findIndex((destination) => destination.key === destinationKey);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const toggleItemHandling = (itemKey: string, tag: string) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.key !== itemKey) return it;
        const exists = it.handling_requirements.includes(tag);
        return {
          ...it,
          handling_requirements: exists
            ? it.handling_requirements.filter((h) => h !== tag)
            : [...it.handling_requirements, tag],
        };
      })
    );
  };

  const handleFilePick = (files: FileList | null) => {
    if (!files?.length) return;
    const next: StagedAttachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        setErrorMsg(`"${file.name}" exceeds the 10 MB per-file limit.`);
        continue;
      }
      next.push({ key: crypto.randomUUID(), category: attachmentCategory, file });
    }
    setAttachments((prev) => [...prev, ...next]);
  };

  const buildValidatedPayload = () => {
    setErrorMsg(null);
    setLinkedConflict(null);

    if (scheduleLoading || !preferredDeliveryTime || dayStatus(requestedDeliveryDate) === "blocked" || dayStatus(requestedDeliveryDate) === "full"
      || (schedule.counts[requestedDeliveryDate]?.[preferredDeliveryTime] || 0) >= schedule.config.capacityPerSlot) {
      setErrorMsg("Choose an available delivery date and time from the schedule calendar.");
      return null;
    }

    if (matchedExternal && !items.some((it) => Boolean(it.sc_request_id))) {
      setLinkedConflict(matchedExternal);
      setErrorMsg(
        `Reference "${externalReference.trim()}" is already tracked on ${matchedExternal.request_reference}. Open that existing request instead of creating a duplicate.`
      );
      return null;
    }

    if (!items.length) {
      setErrorMsg("Select at least one Supply Chain request item or cargo line before submitting the delivery request.");
      return null;
    }

    const effectivePurpose =
      purposePreset === "Other" ? customPurpose.trim() : purposePreset;
    if (!requesterName.trim() || !requesterContact.trim() || !effectivePurpose) {
      setErrorMsg("Enter requester name, contact number, and transportation purpose.");
      return null;
    }
    if (requestType === "interdepartmental_transfer" && !receivingDepartment.trim()) {
      setErrorMsg("Select the receiving department for an interdepartmental transfer.");
      return null;
    }
    if (
      !pickupLocationName.trim() ||
      !pickupAddress.trim() ||
      !pickupContactPerson.trim() ||
      !pickupContactNumber.trim()
    ) {
      setErrorMsg("Complete all required pickup location, address, and contact fields.");
      return null;
    }

    for (let i = 0; i < destinations.length; i++) {
      const d = destinations[i];
      if (!d.name.trim() || !d.address.trim() || !d.recipient_name.trim() || !d.recipient_contact_number.trim()) {
        setErrorMsg(`Complete destination name, address, recipient name, and contact for Destination #${i + 1}.`);
        return null;
      }
    }

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it.catalog_item_id && !it.sc_item_id && !(allowCustomItems && it.is_custom)) {
        setErrorMsg(`Choose an approved Supply Chain supply for item #${i + 1}.`);
        return null;
      }
      if (!it.item_name.trim() || !(Number(it.quantity) > 0) || !it.unit_of_measurement.trim()) {
        setErrorMsg(`Cargo item #${i + 1} requires an item name, positive quantity, and unit.`);
        return null;
      }
      if (it.sc_item_id && it.selectable_qty !== null && Number(it.quantity) > it.selectable_qty) {
        setErrorMsg(
          `Quantity for "${it.item_name}" (${it.quantity}) exceeds available quantity (${it.selectable_qty} ${it.unit_of_measurement}).`
        );
        return null;
      }
    }

    const primaryDest = destinations[0];
    const primaryScItem = items.find((it) => it.sc_request_id);
    return {
      idempotency_key: idempotencyKey,
      request_type: requestType,
      requester_name: requesterName.trim(),
      requester_contact_number: requesterContact.trim(),
      request_priority: requestPriority,
      requested_delivery_date: requestedDeliveryDate,
      preferred_delivery_time: preferredDeliveryTime,
      purpose_of_transportation: effectivePurpose,
      external_reference: externalReference.trim() || selectedScRequestNumbers.join(", ") || undefined,
      sc_request_id: selectedSupplyRequest?.request_id || primaryScItem?.sc_request_id,
      sc_request_number: selectedScRequestNumbers.join(", ") || selectedSupplyRequest?.request_number,
      origin_department: selectedOriginDepartments.join(", ") || user.department_name,
      receiving_department:
        requestType === "interdepartmental_transfer" ? receivingDepartment.trim() : undefined,
      pickup_branch_id: pickupBranchId || null,
      pickup_branch_name: pickupBranchName || null,
      pickup_location_id: pickupLocationId || null,
      pickup_lat: pickupLat,
      pickup_lng: pickupLng,
      pickup_location_name: pickupLocationName.trim(),
      pickup_complete_address: pickupAddress.trim(),
      pickup_contact_person: pickupContactPerson.trim(),
      pickup_contact_number: pickupContactNumber.trim(),
      pickup_instructions: pickupInstructions.trim(),
      destination_branch_id: primaryDest.branch_id || null,
      destination_location_id: primaryDest.location_id || null,
      destination_location_name: primaryDest.location_name || null,
      destination_lat: primaryDest.latitude,
      destination_lng: primaryDest.longitude,
      destination_branch: primaryDest.name.trim(),
      delivery_complete_address: primaryDest.address.trim(),
      recipient_name: primaryDest.recipient_name.trim(),
      recipient_contact_number: primaryDest.recipient_contact_number.trim(),
      delivery_instructions: primaryDest.delivery_instructions.trim(),
      delivery_destinations: destinations.map((d) => ({
        name: d.name.trim(),
        address: d.address.trim(),
        recipient_name: d.recipient_name.trim(),
        recipient_contact_number: d.recipient_contact_number.trim(),
        delivery_instructions: d.delivery_instructions.trim() || undefined,
        branch_id: d.branch_id || null,
        branch_name: d.branch_name || null,
        location_id: d.location_id || null,
        location_name: d.location_name || null,
        latitude: d.latitude,
        longitude: d.longitude,
      })),
      items: items.map((it) => ({
        catalog_item_id: it.sc_item_id ? undefined : it.catalog_item_id || undefined,
        sc_item_id: it.sc_item_id || undefined,
        sc_request_id: it.sc_request_id || undefined,
        sc_request_number: it.sc_request_number || undefined,
        department: it.department || undefined,
        item_name: it.item_name.trim(),
        item_category:
          it.item_category.trim() ||
          (requestType === "business_parcel" ? "Business Parcel" : DELIVERY_REQUEST_TYPE_LABELS[requestType]),
        item_description: it.item_description.trim(),
        quantity: Number(it.quantity),
        unit_of_measurement: it.unit_of_measurement.trim(),
        total_weight_kg: Number(it.total_weight_kg) > 0 ? Number(it.total_weight_kg) : 0,
        length_cm: it.length_cm.trim() ? Number(it.length_cm) : null,
        width_cm: it.width_cm.trim() ? Number(it.width_cm) : null,
        height_cm: it.height_cm.trim() ? Number(it.height_cm) : null,
        handling_requirements: it.handling_requirements,
      })),
      estimated_total_weight_kg: Math.round(totalWeightKg * 1000) / 1000,
      total_items_packages:
        Number(totalPackagesOverride) > 0 ? Math.trunc(Number(totalPackagesOverride)) : items.length,
      preferred_vehicle_type: preferredVehicleType.trim(),
      loading_assistance_required: loadingAssistance,
      unloading_assistance_required: unloadingAssistance,
      special_vehicle_requirements: specialVehicleRequirements.trim(),
      additional_remarks: additionalRemarks.trim(),
    };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const payload = buildValidatedPayload();
    if (!payload) return;
    setShowConfirmModal(true);
  };

  const executeSubmit = async () => {
    if (submitting) return;
    const payload = buildValidatedPayload();
    if (!payload) {
      setShowConfirmModal(false);
      return;
    }

    setSubmitting(true);
    try {
      let response: Response;
      if (attachments.length > 0) {
        const fd = new FormData();
        fd.append("payload", JSON.stringify(payload));
        for (const att of attachments) {
          fd.append(att.category, att.file, att.file.name);
        }
        response = await fetch("/api/delivery-portal/requests", {
          method: "POST",
          body: fd,
        });
      } else {
        response = await fetch("/api/delivery-portal/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }

      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        request?: IncomingTransportRequest;
        error?: string;
        already_linked_supply_chain?: boolean;
        schedule_unavailable?: boolean;
      };

      if (!response.ok || !json.request) {
        if (json.request) setLinkedConflict(json.request);
        if (response.status === 409 && json.schedule_unavailable) {
          const start = todayStr;
          const future = new Date(`${todayStr}T12:00:00`);
          future.setDate(future.getDate() + 90);
          const end = localDateKey(future);
          const refreshedResponse = await fetch(`/api/delivery-portal/schedule?start=${start}&end=${end}`, { cache: "no-store" }).catch(() => null);
          const refreshed = refreshedResponse?.ok ? await refreshedResponse.json().catch(() => null) as ScheduleSnapshot | null : null;
          if (refreshed?.config && refreshed.slots) {
            const next = findNextAvailable(requestedDeliveryDate, refreshed);
            setSchedule({ config: { ...DEFAULT_DELIVERY_SCHEDULE, ...refreshed.config }, slots: refreshed.slots, counts: refreshed.counts || {} });
            if (next) {
              setRequestedDeliveryDate(next.date);
              setPreferredDeliveryTime(next.slot);
              const [nextYear, nextMonth] = next.date.split("-").map(Number);
              setCalendarMonth(new Date(nextYear, nextMonth - 1, 1));
              setScheduleConflict(`That slot became unavailable. The next available schedule is ${next.date} at ${next.slot.replace("-", " – ")}.`);
            } else {
              setScheduleConflict("That slot became unavailable. No schedule is currently available in the next 90 days.");
            }
          }
        }
        setErrorMsg(json.error || `Request submission failed (HTTP ${response.status}).`);
        setShowConfirmModal(false);
        return;
      }

      setShowConfirmModal(false);
      setIdempotencyKey(crypto.randomUUID());
      onSubmitted(json.request);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error submitting delivery request.");
      setShowConfirmModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  const schedulePicker = (
    <section className={styles.schedulePicker} aria-label="Delivery schedule picker">
      <div className={styles.scheduleHeader}>
        <div><h3>Delivery schedule</h3><p>Select an open date and time.</p></div>
        <div className={styles.scheduleMonthControls}>
          <button type="button" aria-label="Previous month" onClick={() => setCalendarMonth((value) => addMonths(value.getFullYear(), value.getMonth(), -1))}>‹</button>
          <strong>{calendarMonth.toLocaleDateString("en-PH", { month: "short", year: "numeric" })}</strong>
          <button type="button" aria-label="Next month" onClick={() => setCalendarMonth((value) => addMonths(value.getFullYear(), value.getMonth(), 1))}>›</button>
        </div>
      </div>
      {scheduleError && <p role="alert" className={styles.scheduleError}>{scheduleError}</p>}
      {scheduleConflict && <p role="status" className={styles.scheduleConflict}>{scheduleConflict}</p>}
      <div className={styles.scheduleLegend} aria-label="Schedule availability legend">
        <span><i className="available" />Available</span><span><i className="partial" />Partial</span><span><i className="full" />Full</span><span><i className="blocked" />Blocked</span>
      </div>
      <div className={styles.calendarGrid} role="grid" aria-label="Delivery dates">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day} className={styles.calendarWeekday}>{day}</span>)}
        {Array.from({ length: new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1).getDay() }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
        {Array.from({ length: new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate() }, (_, index) => {
          const date = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index + 1);
          const dateKey = localDateKey(date);
          const status = scheduleLoading ? "blocked" : dayStatus(dateKey);
          const disabled = status === "blocked" || status === "full";
          return <button key={dateKey} type="button" disabled={disabled} aria-pressed={requestedDeliveryDate === dateKey} aria-label={`${date.toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric" })}: ${status}`} onClick={() => { setRequestedDeliveryDate(dateKey); setScheduleConflict(""); const nextSlot = schedule.slots.find((slot) => (schedule.counts[dateKey]?.[slot] || 0) < schedule.config.capacityPerSlot); setPreferredDeliveryTime(nextSlot || ""); }} className={`${styles.calendarDate} ${styles[`calendarDate${status[0].toUpperCase()}${status.slice(1)}`]} ${requestedDeliveryDate === dateKey ? styles.calendarDateSelected : ""}`}>
            {index + 1}<small>{status === "partial" ? "Partial" : status === "full" ? "Full" : status === "blocked" ? "Closed" : "Open"}</small>
          </button>;
        })}
      </div>
      <div className={styles.scheduleSlots}>
        <span className={styles.scheduleSlotLabel}>{requestedDeliveryDate || "Selected date"} time slots</span>
        {scheduleLoading ? <span className={styles.scheduleHint}>Checking live availability…</span> : schedule.slots.map((slot) => {
          const used = schedule.counts[requestedDeliveryDate]?.[slot] || 0;
          const remaining = Math.max(0, schedule.config.capacityPerSlot - used);
          return <button key={slot} type="button" disabled={remaining === 0 || dayStatus(requestedDeliveryDate) === "blocked"} aria-pressed={preferredDeliveryTime === slot} onClick={() => { setPreferredDeliveryTime(slot); setScheduleConflict(""); }} className={`${styles.scheduleSlot} ${preferredDeliveryTime === slot ? styles.scheduleSlotSelected : ""} ${remaining === 0 ? styles.scheduleSlotFull : ""}`}>
            <strong>{slot.replace("-", " – ")}</strong><small>{remaining ? `${remaining} left` : "Fully booked"}</small>
          </button>;
        })}
      </div>
      <p className={styles.selectedSchedule}><CalendarClock size={13} /> {requestedDeliveryDate} {preferredDeliveryTime ? `· ${preferredDeliveryTime.replace("-", " – ")}` : "· Choose a time"}</p>
    </section>
  );

  return (
    <form onSubmit={handleSubmit} className={styles.formShell} noValidate>
      <div className={styles.formSections}>
      {errorMsg && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#b80049]" />
            <span>{errorMsg}</span>
          </div>
          {linkedConflict && (
            <button
              type="button"
              onClick={() => onOpenExisting(linkedConflict)}
              className="rounded-lg bg-[#b80049] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9b003c]"
            >
              View {linkedConflict.request_reference}
            </button>
          )}
        </div>
      )}

      <nav className={styles.formStepper} aria-label="Request form steps">
        {formSteps.map((label, index) => <button type="button" key={label} aria-current={formStep === index ? "step" : undefined} onClick={() => setFormStep(index)} className={formStep === index ? styles.formStepActive : ""}><span>{index + 1}</span>{label}</button>)}
      </nav>

      {formStep === 0 && <>
      {/* 1. Request Type */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
              Step 1 · Request Classification
            </p>
            <h2 className="text-base font-bold text-slate-950">Delivery Request Type</h2>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-600">
            Ref: Auto-assigned · Date: {todayStr}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {REQUEST_TYPES.map((rt) => {
            const active = requestType === rt.value;
            return (
              <button
                key={rt.value}
                type="button"
                onClick={() => {
                  setRequestType(rt.value);
                  setPurposePreset(PURPOSE_PRESETS[rt.value][0]);
                }}
                aria-pressed={active}
                className={`${styles.requestType} ${active ? styles.requestTypeActive : ""}`}
              >
                <p className={`text-xs font-bold ${active ? "text-[#b80049]" : "text-slate-900"}`}>
                  {rt.label}
                </p>
                <p className="mt-1 text-[11px] leading-snug text-slate-500">{rt.hint}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Request Information */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
          Step 2 · Request Information
        </p>
        <h2 className="mt-0.5 mb-4 text-base font-bold text-slate-950">Requester Details</h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-1">
              {selectedOriginDepartments.length > 0 ? "Originating Department(s)" : "Requesting Department"}
            </label>
            <input id="portal-field-1"
              value={selectedOriginDepartments.join(", ") || user.department_name}
              readOnly
              className={`${fieldClass} bg-slate-50 font-semibold text-slate-700`}
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-2">
              Requester Name *
            </label>
            <input id="portal-field-2"
              value={requesterName}
              onChange={(e) => setRequesterName(e.target.value)}
              aria-label="Full name" placeholder="Full name"
              required
              className={fieldClass}
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-3">
              Requester Contact Number *
            </label>
            <input id="portal-field-3"
              value={requesterContact}
              onChange={(e) => setRequesterContact(e.target.value)}
              aria-label="e.g. 0917-000-0000" placeholder="e.g. 0917-000-0000"
              required
              className={fieldClass}
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-6">
              Priority
            </label>
            <select id="portal-field-6"
              value={requestPriority}
              onChange={(e) => setRequestPriority(e.target.value as TransportRequestPriority)}
              className={fieldClass}
            >
              {TRANSPORT_PRIORITY_OPTIONS.map((pri) => (
                <option key={pri} value={pri}>
                  {pri}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-7">
              Transportation Purpose *
            </label>
            <select id="portal-field-7"
              value={purposePreset}
              onChange={(e) => setPurposePreset(e.target.value)}
              className={fieldClass}
            >
              {PURPOSE_PRESETS[requestType].map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          {purposePreset === "Other" && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-8">
                Specify Purpose *
              </label>
              <input id="portal-field-8"
                value={customPurpose}
                onChange={(e) => setCustomPurpose(e.target.value)}
                aria-label="Describe transportation purpose..." placeholder="Describe transportation purpose..."
                className={fieldClass}
              />
            </div>
          )}

          {requestType === "interdepartmental_transfer" && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-9">
                Receiving Department *
              </label>
              <select id="portal-field-9"
                value={receivingDepartment}
                onChange={(e) => setReceivingDepartment(e.target.value)}
                className={fieldClass}
              >
                <option value="">Select receiving department…</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.name}>
                    {dept.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-10">
              External / PR Reference (optional)
            </label>
            <input id="portal-field-10"
              value={externalReference}
              onChange={(e) => setExternalReference(e.target.value)}
              aria-label="e.g. PR-2026-0042 or internal memo #" placeholder="e.g. PR-2026-0042 or internal memo #"
              className={fieldClass}
            />
            {matchedExternal && (
              <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5" />
                Already linked to {matchedExternal.request_reference}.
              </p>
            )}
          </div>
        </div>
      </section>

      </>}
      {formStep === 1 && <>
      {/* Pickup and delivery stay together; only the Step 4 stop panel scrolls. */}
      <div className={`${styles.pickupStopsGrid} grid gap-5 lg:grid-cols-2`}>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
                Step 3 · Origin
              </p>
              <h2 className="text-base font-bold text-slate-950">Pickup Information</h2>
            </div>
            <MapPin className="h-4 w-4 text-[#b80049]" />
          </div>

          <div className="space-y-3">
            <BranchLocationSelector
              branchLabel="Pickup Branch"
              locationLabel="Pickup Location"
              branchId={pickupBranchId}
              locationId={pickupLocationId}
              branches={directoryBranches}
              fetchImpl={fetch}
              required={false}
              onSelect={(sel) => {
                setPickupBranchId(sel.branchId);
                setPickupBranchName(sel.branch?.branch_name || "");
                setPickupLocationId(sel.locationId);
                setPickupLat(sel.latitude);
                setPickupLng(sel.longitude);
                if (sel.resolvedLabel) setPickupLocationName(sel.resolvedLabel);
                if (sel.resolvedAddress) setPickupAddress(sel.resolvedAddress);
              }}
            />

            {registeredLocations.length > 0 && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600" htmlFor="portal-field-11">
                  Quick Fill from Registered Location
                </label>
                <select id="portal-field-11"
                  value={pickupPresetId}
                  onChange={(e) => applyPickupPreset(e.target.value)}
                  className={fieldClass}
                >
                  <option value="">Select a saved warehouse/hub or type below…</option>
                  {registeredLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-12">
                Pickup Location / Warehouse *
              </label>
              <input id="portal-field-12"
                value={pickupLocationName}
                onChange={(e) => setPickupLocationName(e.target.value)}
                aria-label="e.g. Main Warehouse — Building A" placeholder="e.g. Main Warehouse — Building A"
                required
                className={fieldClass}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-13">
                Complete Pickup Address *
              </label>
              <input id="portal-field-13"
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                aria-label="Street, Barangay, City, Province" placeholder="Street, Barangay, City, Province"
                required
                className={fieldClass}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-14">
                  Pickup Contact Person *
                </label>
                <input id="portal-field-14"
                  value={pickupContactPerson}
                  onChange={(e) => setPickupContactPerson(e.target.value)}
                  required
                  className={fieldClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-15">
                  Pickup Contact Number *
                </label>
                <input id="portal-field-15"
                  value={pickupContactNumber}
                  onChange={(e) => setPickupContactNumber(e.target.value)}
                  required
                  className={fieldClass}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-16">
                Pickup Instructions
              </label>
              <input id="portal-field-16"
                value={pickupInstructions}
                onChange={(e) => setPickupInstructions(e.target.value)}
                aria-label="Loading bay, gate pass requirement, dock hours..." placeholder="Loading bay, gate pass requirement, dock hours..."
                className={fieldClass}
              />
            </div>
          </div>
        </section>

        <section className={`${styles.destinationStep} rounded-2xl border border-slate-200 bg-white p-5 shadow-sm`}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
                Step 4 · Destination(s)
              </p>
              <h2 className="text-base font-bold text-slate-950">Delivery Destinations</h2>
            </div>
            <button
              type="button"
              onClick={addDestination}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-[#b80049] hover:bg-rose-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Stop
            </button>
          </div>

          <div className="space-y-4">
            {destinations.map((dest, idx) => (
              <div key={dest.key} className={styles.stopCard}>
                <div className={styles.stopSummary}>
                  <div className={styles.stopSummaryText}>
                    <strong>Stop {idx + 1}{idx === 0 ? " · Primary" : ""}</strong>
                    <span>{dest.name.trim() || "Add a branch or delivery location"}</span>
                    {dest.address && <small>{dest.address}</small>}
                  </div>
                  <div className={styles.stopActions}>
                    <button type="button" title="Move stop up" aria-label={`Move stop ${idx + 1} up`} disabled={idx === 0} onClick={() => moveDestination(dest.key, -1)}><ArrowUp size={13} /></button>
                    <button type="button" title="Move stop down" aria-label={`Move stop ${idx + 1} down`} disabled={idx === destinations.length - 1} onClick={() => moveDestination(dest.key, 1)}><ArrowDown size={13} /></button>
                    <button type="button" title="Edit stop" aria-label={`Edit stop ${idx + 1}`} onClick={() => openDestinationEditor(dest)}><Pencil size={13} /></button>
                    {destinations.length > 1 && <button type="button" title="Remove stop" aria-label={`Remove stop ${idx + 1}`} onClick={() => { setDestinations((prev) => prev.filter((item) => item.key !== dest.key)); if (expandedDestinationKey === dest.key) closeDestinationEditor(false, dest.key); }}><Trash2 size={13} /></button>}
                  </div>
                </div>

                {expandedDestinationKey === dest.key && <div className={styles.stopEditor}>

                <BranchLocationSelector
                  branchLabel="Destination Branch"
                  locationLabel="Destination Location"
                  branchId={dest.branch_id}
                  locationId={dest.location_id}
                  branches={directoryBranches}
                  fetchImpl={fetch}
                  required={false}
                  onSelect={(sel) =>
                    setDestinations((prev) =>
                      prev.map((d) =>
                        d.key !== dest.key
                          ? d
                          : {
                              ...d,
                              branch_id: sel.branchId,
                              branch_name: sel.branch?.branch_name || "",
                              location_id: sel.locationId,
                              location_name: sel.location?.location_name || "",
                              latitude: sel.latitude,
                              longitude: sel.longitude,
                              name: sel.resolvedLabel || d.name,
                              address: sel.resolvedAddress || d.address,
                            }
                      )
                    )
                  }
                />

                {registeredLocations.length > 0 && (
                  <select
                    value={dest.presetId}
                    onChange={(e) => applyDestPreset(dest.key, e.target.value)}
                    className={fieldClass}
                  >
                    <option value="">Quick fill registered branch/hub…</option>
                    {registeredLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.label}
                      </option>
                    ))}
                  </select>
                )}

                <input
                  value={dest.name}
                  onChange={(e) =>
                    setDestinations((prev) =>
                      prev.map((d) => (d.key === dest.key ? { ...d, name: e.target.value } : d))
                    )
                  }
                  aria-label="Destination branch / office name *" placeholder="Destination branch / office name *"
                  required
                  className={fieldClass}
                />

                <input
                  value={dest.address}
                  onChange={(e) =>
                    setDestinations((prev) =>
                      prev.map((d) => (d.key === dest.key ? { ...d, address: e.target.value } : d))
                    )
                  }
                  aria-label="Complete delivery street address *" placeholder="Complete delivery street address *"
                  required
                  className={fieldClass}
                />

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    value={dest.recipient_name}
                    onChange={(e) =>
                      setDestinations((prev) =>
                        prev.map((d) => (d.key === dest.key ? { ...d, recipient_name: e.target.value } : d))
                      )
                    }
                    aria-label="Recipient name *" placeholder="Recipient name *"
                    required
                    className={fieldClass}
                  />
                  <input
                    value={dest.recipient_contact_number}
                    onChange={(e) =>
                      setDestinations((prev) =>
                        prev.map((d) =>
                          d.key === dest.key ? { ...d, recipient_contact_number: e.target.value } : d
                        )
                      )
                    }
                    aria-label="Recipient contact *" placeholder="Recipient contact *"
                    required
                    className={fieldClass}
                  />
                </div>

                <input
                  value={dest.delivery_instructions}
                  onChange={(e) =>
                    setDestinations((prev) =>
                      prev.map((d) =>
                        d.key === dest.key ? { ...d, delivery_instructions: e.target.value } : d
                      )
                    )
                  }
                  aria-label="Drop-off instructions (receiving desk, floor, call on arrival...)" placeholder="Drop-off instructions (receiving desk, floor, call on arrival...)"
                  className={fieldClass}
                />
                <div className={styles.stopEditorActions}>
                  <button type="button" onClick={() => closeDestinationEditor(false, dest.key)} className={styles.stopCancel}>Cancel</button>
                  <button type="button" onClick={() => closeDestinationEditor(true, dest.key)} className={styles.stopSave}><Save size={13} /> Save Stop</button>
                </div>
                </div>}
              </div>
            ))}
          </div>
        </section>
      </div>

      </>}
      {formStep === 2 && <>
      {/* 5. Cargo / Item Details */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
              Step 5 · Cargo Manifest
            </p>
            <h2 className="text-base font-bold text-slate-950">Items / Parcels to Transport</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {items.length} line(s) · {totalUnits} total qty · {totalWeightKg.toFixed(1)} kg
            </span>
          </div>
        </div>

        <div className="mb-4 space-y-3">
          <p className="text-xs leading-5 text-slate-600">
            {canBrowseAllDepartments
              ? "Browse originating departments below, open their approved Supply Chain request, and add specific supply items and quantities to this FTM cargo manifest. You may combine items from multiple department requests into one delivery."
              : "Start by selecting your department in the Supply Request selector below to open your approved Supply Chain requests and add requested items to this delivery."}
          </p>
          {supplyRequestError && <p role="alert" className="text-xs font-medium text-rose-700">Supply Chain request feed warning: {supplyRequestError}</p>}
          {selectedScRequestNumbers.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-900">
              <span>
                Linked Supply Chain Request(s): {selectedScRequestNumbers.join(", ")} · Department(s):{" "}
                {selectedOriginDepartments.join(", ")}
              </span>
            </div>
          )}
        </div>

        <div className="mb-5 space-y-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">Supply / Item *</label>
            <SupplyRequestSelector requests={supplyRequests}
              registeredDepartments={
                supplyRequestDepartments.length > 0
                  ? supplyRequestDepartments
                  : canBrowseAllDepartments
                    ? departments
                    : [{ id: user.department_id || user.department_name, name: user.department_name }]
              }
              departmentScopeNote={
                canBrowseAllDepartments
                  ? undefined
                  : `Showing Supply Chain requests for ${user.department_name}. Sign in with Supply Chain & Inventory Management or FTM staff to browse all departments.`
              }
              loading={supplyRequestLoading}
              error={supplyRequestError}
              selectedItems={items.filter((i) => i.sc_request_id && i.sc_item_id).map((i) => ({ sc_request_id: i.sc_request_id, sc_item_id: i.sc_item_id, quantity: Number(i.quantity) || 0 }))}
              onRefresh={() => void loadSupplyRequests()}
              onSelect={chooseSupplyRequest}
            />
          </div>

          {allowCustomItems && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <p className="text-[11px] text-slate-600">
                Shipping an ad-hoc business parcel or non-catalog departmental transfer?
              </p>
              <button
                type="button"
                onClick={addCustomItem}
                disabled={items.length >= 50}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#b80049] px-3.5 text-xs font-semibold text-white hover:bg-[#9b003c] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add custom parcel / transfer item
              </button>
            </div>
          )}
        </div>

        {items.length > 0 ? <div className="space-y-3">
          {items.map((item, idx) => (
            <div key={item.key} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Package className="h-3.5 w-3.5 text-[#b80049]" />
                    Item #{idx + 1}
                  </span>
                  {item.department && (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-[#b80049]">
                      Dept: {item.department}
                    </span>
                  )}
                  {item.sc_request_number && (
                    <span className="rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-800">
                      PR: {item.sc_request_number}
                    </span>
                  )}
                </div>
                {(
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((i) => i.key !== item.key))}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove Item
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">Supply / Item *</label>
                  {item.is_custom ? <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800">Custom item / business parcel</p> : <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800">{item.item_name || "Select a supply above"}{item.item_code ? ` (${item.item_code})` : ""}</p>}
                  {item.sc_item_id && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600">
                        SC ID: {item.sc_item_id}
                      </span>
                      {item.requested_qty !== null && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                          Req: {item.requested_qty}
                        </span>
                      )}
                      {item.approved_qty !== null && (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-800">
                          Appr: {item.approved_qty}
                        </span>
                      )}
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                        Avail: {item.selectable_qty ?? item.available_to_issue ?? "—"} {item.unit_of_measurement}
                      </span>
                      {item.already_committed_qty > 0 && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                          Queued: {item.already_committed_qty}
                        </span>
                      )}
                    </div>
                  )}
                  {allowCustomItems && item.is_custom && <input id={"portal-field-17-" + item.key} aria-label={`Custom item name ${idx + 1}`} value={item.item_name} onChange={(event) => setItems((previous) => previous.map((row) => row.key === item.key ? { ...row, item_name: event.target.value } : row))} placeholder="Item / parcel name" required className={`${fieldClass} mt-2`} />}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor={"portal-field-18-" + item.key}>Category</label>
                  <input id={"portal-field-18-" + item.key}
                    readOnly={Boolean(item.catalog_item_id || item.sc_item_id)}
                    value={item.item_category}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.key === item.key ? { ...x, item_category: e.target.value } : x))
                      )
                    }
                    aria-label="Supplies / Equipment" placeholder="Supplies / Equipment"
                    className={fieldClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor={"portal-field-19-" + item.key}>Transport Qty *</label>
                  <input id={"portal-field-19-" + item.key}
                    type="number"
                    min="1"
                    max={item.sc_item_id ? (item.selectable_qty ?? item.available_to_issue ?? undefined) : undefined}
                    step={item.sc_item_id ? "1" : "any"}
                    value={item.quantity}
                    onChange={(e) => updateItemQuantity(item.key, e.target.value)}
                    required
                    className={fieldClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor={"portal-field-20-" + item.key}>Unit *</label>
                  <select id={"portal-field-20-" + item.key}
                    disabled={Boolean(item.catalog_item_id || item.sc_item_id)}
                    value={item.unit_of_measurement}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) =>
                          x.key === item.key ? { ...x, unit_of_measurement: e.target.value } : x
                        )
                      )
                    }
                    className={fieldClass}
                  >
                    {[...new Set([item.unit_of_measurement, ...UNIT_OPTIONS])].filter(Boolean).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor={"portal-field-21-" + item.key}>
                    Est. Weight (kg)
                  </label>
                  <input id={"portal-field-21-" + item.key}
                    type="number"
                    min="0"
                    step="0.1"
                    value={item.total_weight_kg}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.key === item.key ? { ...x, total_weight_kg: e.target.value } : x))
                      )
                    }
                    aria-label="0.0" placeholder="0.0"
                    className={fieldClass}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="lg:col-span-2">
                  <input
                    value={item.item_description}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x) => (x.key === item.key ? { ...x, item_description: e.target.value } : x))
                      )
                    }
                    aria-label="Cargo / parcel description or contents..." placeholder="Cargo / parcel description or contents..."
                    className={fieldClass}
                  />
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={item.length_cm}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((x) => (x.key === item.key ? { ...x, length_cm: e.target.value } : x))
                    )
                  }
                  aria-label="Length (cm)" placeholder="Length (cm)"
                  className={fieldClass}
                />
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={item.width_cm}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((x) => (x.key === item.key ? { ...x, width_cm: e.target.value } : x))
                    )
                  }
                  aria-label="Width (cm)" placeholder="Width (cm)"
                  className={fieldClass}
                />
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={item.height_cm}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((x) => (x.key === item.key ? { ...x, height_cm: e.target.value } : x))
                    )
                  }
                  aria-label="Height (cm)" placeholder="Height (cm)"
                  className={fieldClass}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-semibold text-slate-600">Handling:</span>
                {HANDLING_REQUIREMENT_OPTIONS.map((tag) => {
                  const selected = item.handling_requirements.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleItemHandling(item.key, tag)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                        selected
                          ? "border-[#b80049] bg-[#b80049] text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-rose-200"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div> : <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500">Choose a supply above to add it to this delivery request.</p>}
      </section>

      {/* 6. Supporting Information */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#b80049]">
              Step 6 · Supporting Information
            </p>
            <h2 className="text-base font-bold text-slate-950">Item Count, Notes &amp; Documents</h2>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-23">
              Total Parcel / Box Count (optional)
            </label>
            <input id="portal-field-23"
              type="number"
              min="1"
              value={totalPackagesOverride}
              onChange={(e) => setTotalPackagesOverride(e.target.value)}
              placeholder={`Defaults to ${items.length}`}
              className={fieldClass}
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-vehicle-pref">
              Preferred Vehicle Type (optional)
            </label>
            <select
              id="portal-field-vehicle-pref"
              value={preferredVehicleType}
              onChange={(e) => setPreferredVehicleType(e.target.value)}
              className={fieldClass}
            >
              <option value="">Let FTM assign optimal vehicle</option>
              {VEHICLE_TYPE_PREFERENCES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-vehicle-req">
              Special Vehicle Requirements (optional)
            </label>
            <input
              id="portal-field-vehicle-req"
              value={specialVehicleRequirements}
              onChange={(e) => setSpecialVehicleRequirements(e.target.value)}
              placeholder="e.g. Tail-lift, covered van, cold chain..."
              className={fieldClass}
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-5 text-xs text-slate-700">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={loadingAssistance}
              onChange={(e) => setLoadingAssistance(e.target.checked)}
              className="h-4 w-4 rounded accent-[#b80049]"
            />
            Loading assistance required at pickup
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={unloadingAssistance}
              onChange={(e) => setUnloadingAssistance(e.target.checked)}
              className="h-4 w-4 rounded accent-[#b80049]"
            />
            Unloading assistance required at destination
          </label>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700" htmlFor="portal-field-25">
              Additional Remarks / Special Notes
            </label>
            <textarea id="portal-field-25"
              rows={3}
              value={additionalRemarks}
              onChange={(e) => setAdditionalRemarks(e.target.value)}
              aria-label="Optional notes for FTM reviewers and dispatchers..." placeholder="Optional notes for FTM reviewers and dispatchers..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#b80049] focus:ring-2 focus:ring-rose-100"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Paperclip className="h-3.5 w-3.5 text-[#b80049]" />
                Supporting Attachments (max 10 MB/file)
              </span>
              <select
                value={attachmentCategory}
                onChange={(e) => setAttachmentCategory(e.target.value as TransportAttachmentCategory)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700"
              >
                {Object.entries(ATTACHMENT_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
              onChange={(e) => {
                handleFilePick(e.target.files);
                e.target.value = "";
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-rose-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#b80049] hover:file:bg-rose-100"
            />
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {attachments.map((att) => (
                  <span
                    key={att.key}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700"
                  >
                    <span className="font-semibold">{att.file.name}</span>
                    <span className="text-slate-400">
                      ({ATTACHMENT_CATEGORY_LABELS[att.category]})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.key !== att.key))
                      }
                      className="text-rose-700 hover:text-rose-900"
                      aria-label={`Remove ${att.file.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      </>}
      <div className={styles.formStepActions}>
        <button type="button" disabled={submitting} onClick={onCancel} className={styles.stepCancel}>Cancel</button>
        <div className="flex flex-wrap gap-2">
          {formStep > 0 && <button type="button" disabled={submitting} onClick={() => setFormStep((step) => Math.max(0, step - 1))} className={styles.stepBack}>Back</button>}
          {formStep < formSteps.length - 1 ? <button type="button" onClick={() => setFormStep((step) => Math.min(formSteps.length - 1, step + 1))} className={styles.stepNext}>Continue <ChevronRight size={14} /></button> : <button type="submit" disabled={submitting} className={styles.stepNext}>{submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send size={14} />}{submitting ? "Submitting…" : "Review & Submit Request"}</button>}
        </div>
      </div>
      </div>
      <aside className={styles.formSummary} aria-label="Delivery request summary">
        {schedulePicker}
        <div className={styles.summaryCompact}>
          <div><span>Department</span><strong>{user.department_name}</strong></div>
          <div><span>Request type</span><strong>{DELIVERY_REQUEST_TYPE_LABELS[requestType]}</strong></div>
          <div><span>Cargo / stops</span><strong>{items.length} lines · {destinations.length} stops</strong></div>
          <div><span>Schedule</span><strong>{requestedDeliveryDate} {preferredDeliveryTime}</strong></div>
        </div>
        <p className={styles.summaryNote}>After submission, FTM will review the request and confirm dispatch details. Track updates in My Dept Requests.</p>
      </aside>

      {/* Pre-Submission Confirmation Summary Modal */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-[1950] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) setShowConfirmModal(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delivery-summary-title"
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-rose-50/40 px-5 py-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#b80049]">
                  Confirm FTM Transportation Request
                </p>
                <h2 id="confirm-delivery-summary-title" className="mt-0.5 text-base font-bold text-slate-950">
                  Review Selected Supply Chain Items &amp; Delivery Summary
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close confirmation"
                disabled={submitting}
                onClick={() => setShowConfirmModal(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Department &amp; Reference</p>
                  <p className="mt-1 font-bold text-slate-900">
                    Origin Dept(s): {selectedOriginDepartments.join(", ") || user.department_name}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    Submitted By: {user.department_name} ({requesterName})
                  </p>
                  {selectedScRequestNumbers.length > 0 && (
                    <p className="mt-0.5 font-mono font-semibold text-[#b80049]">
                      SC Request(s): {selectedScRequestNumbers.join(", ")}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Schedule &amp; Vehicle Preferences</p>
                  <p className="mt-1 font-bold text-slate-900">
                    {requestedDeliveryDate} · Priority: {requestPriority}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    Time: {preferredDeliveryTime || "Anytime"}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    <Truck className="mr-1 inline h-3.5 w-3.5 text-[#b80049]" />
                    Vehicle Hint: {preferredVehicleType || "FTM Optimal Assignment"}
                    {loadingAssistance || unloadingAssistance
                      ? ` (${[loadingAssistance ? "Loading" : "", unloadingAssistance ? "Unloading" : ""].filter(Boolean).join(" & ")} assistance)`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Pickup Origin</p>
                  <p className="mt-1 font-bold text-slate-900">{pickupLocationName}</p>
                  <p className="text-slate-600">{pickupAddress}</p>
                  <p className="mt-0.5 text-slate-500">
                    Contact: {pickupContactPerson} ({pickupContactNumber})
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">
                    Delivery Destination(s) ({destinations.length})
                  </p>
                  {destinations.map((dest, idx) => (
                    <div key={dest.key} className={idx > 0 ? "mt-2 border-t border-slate-100 pt-2" : "mt-1"}>
                      <p className="font-bold text-slate-900">
                        {destinations.length > 1 ? `Stop #${idx + 1}: ` : ""}
                        {dest.name}
                      </p>
                      <p className="text-slate-600">{dest.address}</p>
                      <p className="text-slate-500">
                        Recipient: {dest.recipient_name} ({dest.recipient_contact_number})
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 font-bold text-slate-800">
                  Selected Cargo Items ({items.length} line(s) · {totalUnits} total units)
                </div>
                <div className="divide-y divide-slate-100">
                  {items.map((it) => (
                    <div key={it.key} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                      <div>
                        <p className="font-bold text-slate-900">{it.item_name}</p>
                        <p className="text-[10px] text-slate-500">
                          {it.department ? `${it.department} · ` : ""}
                          {it.sc_request_number ? `${it.sc_request_number} · ` : ""}
                          {it.sc_item_id || "Catalog Item"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-[#b80049]">
                          {it.quantity} {it.unit_of_measurement}
                        </p>
                        {it.selectable_qty !== null && (
                          <p className="text-[10px] text-slate-500">
                            of {it.selectable_qty} available
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900">
                Submitting creates an FTM Incoming Delivery Request only. Supply Chain stock is not deducted and original Supply Chain approvals remain untouched until FTM picks up the cargo.
              </p>
            </div>

            <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowConfirmModal(false)}
                className="h-10 rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void executeSubmit()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#b80049] px-5 text-xs font-semibold text-white shadow-sm hover:bg-[#9b003c] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Submitting to FTM…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Confirm &amp; Submit to FTM
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      )}
    </form>
  );
}
