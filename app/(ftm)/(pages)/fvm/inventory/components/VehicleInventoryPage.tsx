"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Filter, Plus, RefreshCw, Search, ShieldAlert, Truck, X } from "lucide-react";
import GlobalFooter from "../../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../../components/global/GlobalNavbar";
import RoleRestricted from "../../../../components/global/RoleRestricted";
import { createVehicle, createVehicleDocument, fetchJson, getNextVehicleId, updateVehicle, uploadVehicleDocument } from "../../../../lib/api";
import { getCurrentRole, hasAppPermission } from "../../../../lib/roleAccess";
import { useAutoDismissNotice } from "../../../../lib/useAutoDismissNotice";
import FvmSubnavBar from "../../components/FvmSubnavBar";
import VehicleDetailsPanel from "./VehicleDetailsPanel";
import VehicleFormDialog, { type VehicleDocumentDraft } from "./VehicleFormDialog";
import VehicleInventoryTable from "./VehicleInventoryTable";
import {
  documentExpiry,
  getAssignmentLabel,
  getVehicleStatus,
  isVehicleAssigned,
  valueOf,
  VEHICLE_STATUSES,
  type InventoryRecord,
  type InventoryRow,
  type VehicleDocument,
  type VehicleFormValues,
  type VehicleSortField,
} from "./inventoryTypes";
import type { FleetVehicleStatus } from "../../fleetData";
import { determineWorkflowForVehicle } from "../../../../lib/transportationWorkflows";

type AssignmentFilter = "all" | "assigned" | "unassigned" | "unverified";
type InventorySectionTab = "all" | "eligible" | "active" | "blocked" | "fixed_moto";
type DriverOption = { id: string; full_name?: string | null; email?: string | null; is_active?: boolean | null };
type ConfirmAction = "status" | "deactivate" | null;

const PAGE_SIZE = 12;
const EMPTY_FORM: VehicleFormValues = {
  plate_number: "",
  vehicle_type: "",
  status: "Available",
  manufacturer: "",
  model: "",
  year: "",
  capacity_kg: "",
  fuel_type: "",
  mileage: "0",
  registration_expiry: "",
  insurance_expiry: "",
  acquisition_date: "",
  or_cr_number: "",
  insurance_provider: "",
  insurance_policy_number: "",
  vin_number: "",
  engine_number: "",
};

function toForm(vehicle?: InventoryRecord): VehicleFormValues {
  if (!vehicle) return EMPTY_FORM;
  return {
    plate_number: String(vehicle.plate_number || ""),
    vehicle_type: String(valueOf(vehicle, "vehicle_type", "type") || ""),
    status: String(vehicle.status || "Available"),
    manufacturer: String(vehicle.manufacturer || ""),
    model: String(vehicle.model || ""),
    year: String(vehicle.year || ""),
    capacity_kg: String(valueOf(vehicle, "capacity_kg", "capacity") ?? ""),
    fuel_type: String(valueOf(vehicle, "fuel_type", "fuelType") || ""),
    mileage: String(valueOf(vehicle, "mileage", "odometer") ?? "0"),
    registration_expiry: String(valueOf(vehicle, "registration_expiry", "registrationExpiry") || "").slice(0, 10),
    insurance_expiry: String(valueOf(vehicle, "insurance_expiry", "insuranceExpiry") || "").slice(0, 10),
    acquisition_date: String(vehicle.acquisition_date || "").slice(0, 10),
    or_cr_number: String(vehicle.or_cr_number || ""),
    insurance_provider: String(vehicle.insurance_provider || ""),
    insurance_policy_number: String(vehicle.insurance_policy_number || ""),
    vin_number: String(vehicle.vin_number || ""),
    engine_number: String(vehicle.engine_number || ""),
  };
}

function assignmentState(vehicle: InventoryRecord): AssignmentFilter {
  if (vehicle.assignment_conflict && !vehicle.active_trip?.id) return "unverified";
  if (vehicle.assignment_data_available === false && !isVehicleAssigned(vehicle)) return "unverified";
  return isVehicleAssigned(vehicle) ? "assigned" : "unassigned";
}

function responseMessage(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed. Try again.";
}

function Metric({ label, value, tone, onClick }: { label: string; value: number; tone: string; onClick?: () => void }) {
  const content = <div className="flex items-baseline justify-between gap-2"><p className="text-[9px] font-black uppercase tracking-[0.12em] text-slate-500">{label}</p><p className="text-lg font-black tabular-nums text-slate-900">{value}</p></div>;
  return onClick ? <button type="button" onClick={onClick} className={`rounded-xl border border-pink-100 bg-white px-3 py-2 text-left shadow-[0_4px_14px_rgba(15,23,42,0.03)] transition hover:border-pink-300 ${tone}`}>{content}</button> : <article className={`rounded-xl border border-pink-100 bg-white px-3 py-2 shadow-[0_4px_14px_rgba(15,23,42,0.03)] ${tone}`}>{content}</article>;
}

export default function VehicleInventoryPage() {
  const [role, setRole] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<InventoryRecord[]>([]);
  const [maintenance, setMaintenance] = useState<InventoryRecord[]>([]);
  const [relationshipsReady, setRelationshipsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");
  const [query, setQuery] = useState("");
  const [sectionTab, setSectionTab] = useState<InventorySectionTab>("all");
  const [drivers, setDrivers] = useState<DriverOption[]>([]);
  const [updatingDesignated, setUpdatingDesignated] = useState(false);
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>("all");
  const [sortField, setSortField] = useState<VehicleSortField>("plate_number");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formVehicle, setFormVehicle] = useState<InventoryRecord | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<VehicleDocument[]>([]);
  const [documentsVehicleId, setDocumentsVehicleId] = useState<string | null>(null);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState("");
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [pendingStatus, setPendingStatus] = useState<FleetVehicleStatus>("Available");
  const [confirming, setConfirming] = useState(false);
  const [bulkAvailableConfirmOpen, setBulkAvailableConfirmOpen] = useState(false);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [complianceExpanded, setComplianceExpanded] = useState(false);
  const [resetAssignmentsOpen, setResetAssignmentsOpen] = useState(false);
  const [resetAssignmentsPhrase, setResetAssignmentsPhrase] = useState("");
  const [resettingAssignments, setResettingAssignments] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setRole(getCurrentRole()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const canCreate = hasAppPermission(role, "fvm", "create");
  const canUpdate = hasAppPermission(role, "fvm", "update");
  const canResetAssignments = role === "admin";
  const canManageDesignated = role === "admin";

  useEffect(() => {
    if (!canManageDesignated) return;
    let active = true;
    void fetchJson("/api/drivers", { cache: "no-store" })
      .then((res) => {
        if (active && Array.isArray(res)) {
          setDrivers((res as DriverOption[]).filter((d) => d.id && d.is_active !== false));
        }
      })
      .catch(() => {
        if (active) setDrivers([]);
      });
    return () => { active = false; };
  }, [canManageDesignated]);

  async function updateDesignatedDriver(driverId: string, vehicleId: string | null) {
    setUpdatingDesignated(true);
    setError("");
    try {
      await fetchJson("/api/drivers/designated-vehicle", {
        method: "PUT",
        body: JSON.stringify({ driverId, vehicleId }),
      });
      await loadData(true);
      showNotice(vehicleId ? "Fixed designated driver updated and synchronized." : "Fixed designated vehicle link released.");
    } catch (reason) {
      setError(responseMessage(reason));
    } finally {
      setUpdatingDesignated(false);
    }
  }

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");

    const [vehicleResult, maintenanceResult] = await Promise.allSettled([
      fetchJson("/api/vehicles?include_assignments=true", { cache: "no-store" }),
      fetchJson("/api/maintenance", { cache: "no-store" }),
    ]);
    const nextVehicles = vehicleResult.status === "fulfilled" && Array.isArray(vehicleResult.value)
      ? vehicleResult.value as InventoryRecord[]
      : [];
    const nextMaintenance = maintenanceResult.status === "fulfilled" && Array.isArray(maintenanceResult.value)
      ? maintenanceResult.value as InventoryRecord[]
      : [];

    if (vehicleResult.status === "rejected") setError(responseMessage(vehicleResult.reason));
    else if (maintenanceResult.status === "rejected") setError(`Maintenance status could not be verified: ${responseMessage(maintenanceResult.reason)}`);

    setVehicles(nextVehicles);
    setMaintenance(nextMaintenance);
    setRelationshipsReady(
      vehicleResult.status === "fulfilled"
      && maintenanceResult.status === "fulfilled"
      && nextVehicles.every((vehicle) => vehicle.trip_data_available !== false),
    );
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const firstLoad = window.setTimeout(() => void loadData(), 0);
    const interval = window.setInterval(() => void loadData(true), 30_000);
    const events = new EventSource("/api/events/assignments");
    let refreshTimer = 0;
    const refreshSoon = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void loadData(true), 400);
    };
    events.addEventListener("assignment", refreshSoon);
    events.addEventListener("tracking", refreshSoon);
    return () => {
      window.clearTimeout(firstLoad);
      window.clearInterval(interval);
      if (refreshTimer) window.clearTimeout(refreshTimer);
      events.close();
    };
  }, [loadData]);

  useEffect(() => {
    if (!selectedVehicleId) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setDocuments([]);
      setDocumentsError("");
      setDocumentsLoading(true);
      void fetchJson(`/api/vehicles/documents?vehicle_id=${encodeURIComponent(selectedVehicleId)}`, { cache: "no-store" })
        .then((result) => {
          if (active) {
            setDocuments(Array.isArray(result) ? result as VehicleDocument[] : []);
            setDocumentsVehicleId(selectedVehicleId);
          }
        })
        .catch((loadError) => {
          if (active) {
            setDocumentsError(responseMessage(loadError));
            setDocumentsVehicleId(selectedVehicleId);
          }
        })
        .finally(() => {
          if (active) setDocumentsLoading(false);
        });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [selectedVehicleId]);

  const rows = useMemo<InventoryRow[]>(() => vehicles.map((vehicle) => ({
    vehicle,
    status: getVehicleStatus(vehicle, maintenance, relationshipsReady),
  })), [vehicles, maintenance, relationshipsReady]);
  const eligibleForAvailable = useMemo(
    () => rows.filter(({ vehicle, status }) =>
      status === "Inactive"
      && !isVehicleAssigned(vehicle)
      && vehicle.assignment_data_available !== false
      && !vehicle.assignment_conflict,
    ),
    [rows],
  );

  const vehicleTypes = useMemo(() => [...new Set(rows.map(({ vehicle }) => String(valueOf(vehicle, "vehicle_type", "type") || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows]);
  const statusOptions = useMemo(() => [...new Set(rows.map((row) => row.status))].sort((a, b) => VEHICLE_STATUSES.indexOf(a) - VEHICLE_STATUSES.indexOf(b)), [rows]);

  const sectionCounts = useMemo(() => ({
    all: rows.length,
    eligible: rows.filter(({ vehicle, status }) => status === "Available" && vehicle.assignment_eligible !== false).length,
    active: rows.filter(({ vehicle, status }) => status === "On Trip" || isVehicleAssigned(vehicle)).length,
    blocked: rows.filter(({ vehicle, status }) => vehicle.assignment_eligible === false || status === "Under Maintenance" || status === "Inactive").length,
    fixedMoto: rows.filter(({ vehicle }) => determineWorkflowForVehicle(String(valueOf(vehicle, "vehicle_type", "type") || "")) === "motorcycle_last_mile" && Boolean(vehicle.designated_driver_id)).length,
  }), [rows]);

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = rows.filter(({ vehicle, status }) => {
      if (sectionTab === "eligible" && !(status === "Available" && vehicle.assignment_eligible !== false)) return false;
      if (sectionTab === "active" && !(status === "On Trip" || isVehicleAssigned(vehicle))) return false;
      if (sectionTab === "blocked" && !(vehicle.assignment_eligible === false || status === "Under Maintenance" || status === "Inactive")) return false;
      if (sectionTab === "fixed_moto" && !(determineWorkflowForVehicle(String(valueOf(vehicle, "vehicle_type", "type") || "")) === "motorcycle_last_mile" && Boolean(vehicle.designated_driver_id))) return false;
      const vehicleType = String(valueOf(vehicle, "vehicle_type", "type") || "");
      if (typeFilter !== "all" && vehicleType !== typeFilter) return false;
      if (statusFilter !== "all" && status !== statusFilter) return false;
      const state = assignmentState(vehicle);
      if (assignmentFilter !== "all" && state !== assignmentFilter) return false;
      if (needle) {
        const trip = vehicle.active_trip as InventoryRecord | null;
        const searchable = [
          vehicle.id,
          vehicle.plate_number,
          vehicle.vehicle_type,
          vehicle.manufacturer,
          vehicle.model,
          vehicle.fuel_type,
          vehicle.driver,
          vehicle.driver_id,
          vehicle.designated_driver_name,
          ...(Array.isArray(vehicle.designated_barangays) ? vehicle.designated_barangays : []),
          trip?.id,
          trip?.to_location,
          status,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!searchable.includes(needle)) return false;
      }
      return true;
    });

    const valueForSort = (row: InventoryRow) => {
      if (sortField === "status") return row.status;
      if (sortField === "assignment") return getAssignmentLabel(row.vehicle);
      return row.vehicle[sortField] ?? "";
    };
    filtered.sort((left, right) => {
      const leftValue = valueForSort(left);
      const rightValue = valueForSort(right);
      let comparison = 0;
      if (["capacity_kg", "mileage"].includes(sortField)) comparison = (Number(leftValue) || 0) - (Number(rightValue) || 0);
      else if (["registration_expiry", "insurance_expiry"].includes(sortField)) {
        const leftTime = leftValue ? Date.parse(String(leftValue)) : Number.MAX_SAFE_INTEGER;
        const rightTime = rightValue ? Date.parse(String(rightValue)) : Number.MAX_SAFE_INTEGER;
        comparison = leftTime - rightTime;
      } else comparison = String(leftValue).localeCompare(String(rightValue), undefined, { numeric: true, sensitivity: "base" });
      return comparison * (sortDirection === "asc" ? 1 : -1);
    });
    return filtered;
  }, [rows, sectionTab, query, typeFilter, statusFilter, assignmentFilter, sortField, sortDirection]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const counts = useMemo(() => ({
    total: rows.length,
    available: rows.filter((row) => row.status === "Available").length,
    onTrip: rows.filter((row) => row.status === "On Trip").length,
    attention: rows.filter((row) => ["Under Maintenance", "Inactive", "Unverified"].includes(row.status)).length,
    assigned: rows.filter(({ vehicle }) => isVehicleAssigned(vehicle)).length,
  }), [rows]);

  const complianceWarnings = useMemo(() => {
    let registrations = 0;
    let insurance = 0;
    let incomplete = 0;
    vehicles.forEach((vehicle) => {
      const registration = documentExpiry(valueOf(vehicle, "registration_expiry", "registrationExpiry"));
      const policy = documentExpiry(valueOf(vehicle, "insurance_expiry", "insuranceExpiry"));
      if (registration === "missing" || registration === "expired" || registration === "soon") registrations += 1;
      if (policy === "missing" || policy === "expired" || policy === "soon") insurance += 1;
      if (!vehicle.plate_number || !valueOf(vehicle, "vehicle_type", "type") || !vehicle.manufacturer || !vehicle.model || vehicle.capacity_kg == null || !valueOf(vehicle, "fuel_type", "fuelType")) incomplete += 1;
    });
    const unavailable = rows.filter((row) => row.status === "Under Maintenance" || row.status === "Inactive").length;
    return { registrations, insurance, incomplete, unavailable };
  }, [vehicles, rows]);

  const selectedVehicle = selectedVehicleId ? vehicles.find((vehicle) => String(vehicle.id) === selectedVehicleId) || null : null;
  const selectedStatus = selectedVehicle ? getVehicleStatus(selectedVehicle, maintenance, relationshipsReady) : "Unverified";
  const selectedMaintenance = selectedVehicle
    ? maintenance.filter((record) => String(record.vehicle_id || "") === String(selectedVehicle.id))
      .sort((left, right) => (Date.parse(String(right.performed_at || right.scheduled_at || "")) || 0) - (Date.parse(String(left.performed_at || left.scheduled_at || "")) || 0))
    : [];

  function showNotice(message: string) {
    setNotice(message);
  }

  function openCreate() {
    setFormVehicle(null);
    setFormError("");
    setFormMode("create");
  }

  function openEdit(vehicle: InventoryRecord) {
    setFormVehicle(vehicle);
    setFormError("");
    setFormMode("edit");
  }

  async function saveVehicle(payload: Record<string, unknown>, documentDrafts: VehicleDocumentDraft[] = []) {
    setSaving(true);
    setFormError("");
    try {
      const savingMode = formMode;
      const plate = String(payload.plate_number || "").trim().toUpperCase();
      const duplicate = vehicles.find((vehicle) =>
        String(vehicle.plate_number || "").trim().toUpperCase() === plate
        && String(vehicle.id) !== String(formVehicle?.id || ""),
      );
      if (duplicate) throw new Error("This plate number is already registered.");

      const result = savingMode === "create"
        ? await createVehicle({ ...payload, id: await getNextVehicleId() })
        : await updateVehicle(String(formVehicle?.id || ""), payload);
      const vehicleId = String(result?.id || formVehicle?.id || "");
      const failedDocuments: string[] = [];
      if (vehicleId) {
        for (const document of documentDrafts) {
          try {
            await persistVehicleDocument(vehicleId, document.file, document.type, document.number, document.expiry);
          } catch (documentError) {
            failedDocuments.push(`${document.type}: ${responseMessage(documentError)}`);
          }
        }
      }
      setFormMode(null);
      if (savingMode === "create" && vehicleId) setSelectedVehicleId(vehicleId);
      const vehicleLabel = String(result?.plate_number || result?.id || "Vehicle");
      showNotice(failedDocuments.length
        ? `${vehicleLabel} ${savingMode === "create" ? "registered" : "updated"}; ${failedDocuments.length} document upload${failedDocuments.length === 1 ? "" : "s"} failed. Open the vehicle record to retry.`
        : `${vehicleLabel} ${savingMode === "create" ? "registered" : "updated"}${documentDrafts.length ? ` with ${documentDrafts.length} document${documentDrafts.length === 1 ? "" : "s"}` : ""}.`);
      await loadData(true);
    } catch (saveError) {
      setFormError(responseMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function persistVehicleDocument(vehicleId: string, file: File, type: string, documentNumber: string, expiry: string) {
    if (file.size > 15 * 1024 * 1024) throw new Error("The selected file exceeds the 15 MB limit.");
    if (!file.type.startsWith("image/") && file.type !== "application/pdf") throw new Error("Choose a PDF or image file.");
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${vehicleId}/${Date.now()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    await uploadVehicleDocument({ path, content: btoa(binary), content_type: file.type || "application/octet-stream" });
    await createVehicleDocument({
      vehicle_id: vehicleId,
      document_type: type,
      document_number: documentNumber || null,
      expiry_date: expiry || null,
      file_url: path,
      status: "Valid",
    });
  }

  async function uploadDocument(file: File, type: string, documentNumber: string, expiry: string) {
    setDocumentsError("");
    try {
      if (!selectedVehicle) throw new Error("Select a vehicle before uploading a document.");
      await persistVehicleDocument(String(selectedVehicle.id), file, type, documentNumber, expiry);
      const result = await fetchJson(`/api/vehicles/documents?vehicle_id=${encodeURIComponent(String(selectedVehicle.id))}`, { cache: "no-store" });
      setDocuments(Array.isArray(result) ? result as VehicleDocument[] : []);
      showNotice(`${type} document uploaded.`);
      return true;
    } catch (uploadError) {
      setDocumentsError(responseMessage(uploadError));
      return false;
    }
  }

  function startStatusChange() {
    if (!selectedVehicle) return;
    setPendingStatus(selectedStatus === "Available" ? "Under Maintenance" : "Available");
    setConfirmAction("status");
  }

  async function confirmVehicleAction() {
    if (!selectedVehicle) return;
    setConfirming(true);
    setError("");
    try {
      const nextStatus = confirmAction === "deactivate" ? "Inactive" : pendingStatus;
      await updateVehicle(String(selectedVehicle.id), { status: nextStatus });
      setConfirmAction(null);
      showNotice(`${String(selectedVehicle.plate_number || selectedVehicle.id)} marked ${nextStatus}.`);
      await loadData(true);
    } catch (actionError) {
      setError(responseMessage(actionError));
    } finally {
      setConfirming(false);
    }
  }

  async function markEligibleVehiclesAvailable() {
    if (!relationshipsReady) {
      setError("Refresh the inventory after trip and maintenance status has been verified.");
      return;
    }

    const candidates = rows.filter(({ vehicle, status }) =>
      status === "Inactive"
      && !isVehicleAssigned(vehicle)
      && vehicle.assignment_data_available !== false
      && !vehicle.assignment_conflict,
    );
    if (!candidates.length) {
      setBulkAvailableConfirmOpen(false);
      showNotice("There are no inactive, unassigned vehicles eligible to mark Available.");
      return;
    }

    setBulkUpdating(true);
    setBulkAvailableConfirmOpen(false);
    setError("");
    setNotice("");
    let updated = 0;
    const failures: string[] = [];

    for (const { vehicle } of candidates) {
      const id = String(vehicle.id || "");
      const label = String(vehicle.plate_number || id || "Vehicle");
      if (!id) {
        failures.push(label);
        continue;
      }
      try {
        await updateVehicle(id, { status: "Available" });
        updated += 1;
      } catch (actionError) {
        failures.push(`${label}: ${responseMessage(actionError)}`);
      }
    }

    await loadData(true);
    if (failures.length) {
      const examples = failures.slice(0, 3).join("; ");
      setError(`Marked ${updated} of ${candidates.length} vehicles Available. ${failures.length} were not updated: ${examples}${failures.length > 3 ? "; additional failures omitted" : ""}`);
    } else {
      showNotice(`Marked ${updated} eligible vehicles Available. Active-trip and maintenance restrictions were preserved.`);
    }
    setBulkUpdating(false);
  }

  async function resetAllAssignments() {
    if (resetAssignmentsPhrase !== "RESET ALL") return;
    setResettingAssignments(true);
    setError("");
    setNotice("");
    try {
      const response = await fetchJson("/api/admin/assignments/reset", {
        method: "POST",
        body: JSON.stringify({ confirmation: resetAssignmentsPhrase }),
      }) as { result?: Record<string, number> };
      const result = response.result || {};
      const links = Number(result.booking_assignments_deleted || 0) + Number(result.driver_assignments_deleted || 0);
      setResetAssignmentsOpen(false);
      setResetAssignmentsPhrase("");
      await loadData(true);
      showNotice(`Reset complete: ${links} assignment links removed; ${Number(result.trip_statuses_reset || 0)} trip statuses set to pending, ${Number(result.booking_statuses_reset || 0)} booking statuses set to Pending, and ${Number(result.route_plan_statuses_reset || 0)} route-plan statuses set to draft. Records and event history were preserved.`);
    } catch (resetError) {
      setError(responseMessage(resetError));
    } finally {
      setResettingAssignments(false);
    }
  }

  function toggleSort(field: VehicleSortField) {
    if (sortField === field) setSortDirection((direction) => direction === "asc" ? "desc" : "asc");
    else {
      setSortField(field);
      setSortDirection("asc");
    }
  }

  function clearFilters() {
    setQuery("");
    setTypeFilter("all");
    setStatusFilter("all");
    setAssignmentFilter("all");
    setPage(1);
  }

  return (
    <RoleRestricted permission={{ module: "fvm", action: "view" }} hideWhenRestricted>
      <div className="fvm-page-shell flex min-h-screen flex-col bg-[#fffafd] text-slate-800">
        <GlobalNavbar />
        <main className="mx-auto flex w-full max-w-[1720px] flex-1 flex-col gap-3 px-3 py-3.5 sm:px-5 lg:px-6">
          <div className="flex flex-col gap-2.5">
            <header className="rounded-xl border border-pink-100 bg-white px-4 py-3 shadow-[0_6px_20px_rgba(236,72,153,0.05)]">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#c2185b]">Fleet &amp; Vehicle Management</p>
                  <h1 className="text-lg font-black tracking-tight text-slate-900">Vehicle Inventory</h1>
                  <p className="text-[11px] text-slate-500">Specs, fixed driver links, workflow classification, compliance docs, and active assignment context.</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto">
                  <button type="button" onClick={() => void loadData(true)} disabled={refreshing} aria-label="Refresh vehicle inventory" title="Refresh inventory" className="grid h-8 w-8 place-items-center rounded-lg border border-pink-200 bg-white text-slate-600 transition hover:bg-pink-50 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} /></button>
                  {canUpdate && <button type="button" onClick={() => { setError(""); setBulkAvailableConfirmOpen(true); }} disabled={loading || refreshing || bulkUpdating || !relationshipsReady || eligibleForAvailable.length === 0} title={!relationshipsReady ? "Trip and maintenance status must be verified first" : "Mark eligible inactive vehicles as Available"} className="h-8 rounded-lg border border-emerald-200 bg-white px-2.5 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50">{bulkUpdating ? "Updating…" : `Set Available (${eligibleForAvailable.length})`}</button>}
                  {canResetAssignments && <button type="button" onClick={() => { setResetAssignmentsPhrase(""); setResetAssignmentsOpen(true); setError(""); }} disabled={loading || refreshing || resettingAssignments} className="h-8 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-bold text-rose-800 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50">Reset Assignments</button>}
                  {canCreate && <button type="button" onClick={openCreate} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#c2185b] px-3 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#a9134d]"><Plus className="h-3.5 w-3.5" />Register Vehicle</button>}
                </div>
              </div>
            </header>
            <FvmSubnavBar />
          </div>

          {!loading && <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            <Metric label="Registered vehicles" value={counts.total} tone="" />
            <Metric label="Available" value={counts.available} tone="" onClick={() => { setStatusFilter("Available"); setPage(1); }} />
            <Metric label="On trip" value={counts.onTrip} tone="" onClick={() => { setStatusFilter("On Trip"); setPage(1); }} />
            <Metric label="Needs attention" value={counts.attention} tone="" onClick={() => { setStatusFilter("all"); setPage(1); }} />
            <Metric label="Assigned" value={counts.assigned} tone="" onClick={() => { setAssignmentFilter("assigned"); setPage(1); }} />
          </section>}

          {(error || notice) && <div role={error ? "alert" : "status"} className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            {error ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}{error || notice}
            {error && <button type="button" onClick={() => void loadData()} className="ml-auto shrink-0 font-bold underline">Retry</button>}
          </div>}

          {!loading && vehicles.length > 0 && (complianceWarnings.registrations > 0 || complianceWarnings.insurance > 0 || complianceWarnings.incomplete > 0 || complianceWarnings.unavailable > 0) && <section className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2">
            <button type="button" onClick={() => setComplianceExpanded((prev) => !prev)} className="flex w-full flex-wrap items-center justify-between gap-2 text-left">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span className="text-[11px] font-bold text-amber-900">Record &amp; Document Checks</span>
                <div className="flex flex-wrap gap-1.5 text-[9px] font-bold text-amber-900">
                  {complianceWarnings.registrations > 0 && <span className="rounded-full border border-amber-200 bg-white px-2 py-0.5">Reg: {complianceWarnings.registrations}</span>}
                  {complianceWarnings.insurance > 0 && <span className="rounded-full border border-amber-200 bg-white px-2 py-0.5">Ins: {complianceWarnings.insurance}</span>}
                  {complianceWarnings.incomplete > 0 && <span className="rounded-full border border-amber-200 bg-white px-2 py-0.5">Incomplete: {complianceWarnings.incomplete}</span>}
                  {complianceWarnings.unavailable > 0 && <span className="rounded-full border border-amber-200 bg-white px-2 py-0.5">Unavailable: {complianceWarnings.unavailable}</span>}
                </div>
              </div>
              <ChevronDown className={`h-3.5 w-3.5 text-amber-700 transition-transform ${complianceExpanded ? "rotate-180" : ""}`} />
            </button>
            {complianceExpanded && <p className="mt-1.5 border-t border-amber-200/70 pt-1.5 text-[10px] text-amber-800">Warnings reflect missing fields (plate, type, brand, model, capacity, fuel type) or registration/insurance expiry dates within 30 days or past due.</p>}
          </section>}

          <div role="tablist" aria-label="Vehicle inventory views" className="flex flex-wrap items-center gap-1 rounded-xl border border-pink-100 bg-white p-1 shadow-[0_4px_12px_rgba(15,23,42,0.03)]">
            {[
              { id: "all", label: `All Vehicles (${sectionCounts.all})` },
              { id: "eligible", label: `Available & Eligible (${sectionCounts.eligible})` },
              { id: "active", label: `Assigned / On Trip (${sectionCounts.active})` },
              { id: "blocked", label: `Unavailable / Blocked (${sectionCounts.blocked})` },
              { id: "fixed_moto", label: `Fixed Motorcycle Links (${sectionCounts.fixedMoto})` },
            ].map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={sectionTab === tab.id}
                onClick={() => { setSectionTab(tab.id as InventorySectionTab); setPage(1); }}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold transition whitespace-nowrap ${
                  sectionTab === tab.id ? "bg-[#c2185b] text-white shadow-xs" : "text-slate-600 hover:bg-pink-50 hover:text-[#c2185b]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <section className="rounded-xl border border-pink-100 bg-white p-2.5 shadow-[0_6px_18px_rgba(15,23,42,0.03)]">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1.6fr)_repeat(3,minmax(140px,1fr))_auto] xl:items-center">
              <label className="relative block">
                <span className="sr-only">Search vehicles</span><Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search plate, ID, make, driver, trip…" className="h-8 w-full rounded-lg border border-pink-200 bg-white pl-8 pr-2 text-[11px] outline-none focus:border-[#c2185b] focus:ring-2 focus:ring-pink-100" />
              </label>
              <label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[10px] font-bold text-slate-500"><Truck className="h-3.5 w-3.5 text-[#c2185b]" /><span className="sr-only">Filter vehicle type</span><select value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 outline-none"><option value="all">All vehicle types</option>{vehicleTypes.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
              <label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[10px] font-bold text-slate-500"><Filter className="h-3.5 w-3.5 text-[#c2185b]" /><span className="sr-only">Filter vehicle status</span><select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 outline-none"><option value="all">All statuses</option>{statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
              <label className="flex h-8 items-center gap-1.5 rounded-lg border border-pink-200 bg-white px-2.5 text-[10px] font-bold text-slate-500"><span className="sr-only">Filter assignment state</span><select value={assignmentFilter} onChange={(event) => { setAssignmentFilter(event.target.value as AssignmentFilter); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 outline-none"><option value="all">All assignments</option><option value="assigned">Assigned</option><option value="unassigned">Unassigned</option><option value="unverified">Unverified</option></select></label>
              {(query || typeFilter !== "all" || statusFilter !== "all" || assignmentFilter !== "all") ? <button type="button" onClick={clearFilters} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50"><X className="h-3 w-3" />Clear</button> : <span className="text-[10px] font-semibold text-slate-400">{filteredRows.length}/{vehicles.length}</span>}
            </div>
          </section>

          {loading ? <section aria-label="Loading vehicle inventory" className="space-y-2 rounded-2xl border border-pink-100 bg-white p-4">{Array.from({ length: 7 }, (_, index) => <div key={index} className="h-12 animate-pulse rounded-lg bg-pink-50" />)}</section> : vehicles.length === 0 && !error ? <section className="rounded-2xl border border-dashed border-pink-200 bg-white px-5 py-14 text-center"><Truck className="mx-auto h-8 w-8 text-pink-300" /><h2 className="mt-3 text-sm font-black text-slate-900">No vehicle records yet</h2><p className="mx-auto mt-1 max-w-md text-xs text-slate-500">Register a vehicle to begin building the live fleet inventory.</p>{canCreate && <button type="button" onClick={openCreate} className="mt-4 rounded-lg bg-pink-600 px-4 py-2 text-xs font-bold text-white hover:bg-pink-700">Register first vehicle</button>}</section> : <VehicleInventoryTable
            rows={pageRows}
            page={currentPage}
            pageCount={pageCount}
            pageSize={pageSize}
            totalRows={filteredRows.length}
            sortField={sortField}
            sortDirection={sortDirection}
            canUpdate={canUpdate}
            onSort={toggleSort}
            onPage={setPage}
            onPageSize={(size) => { setPageSize(size); setPage(1); }}
            onView={(row) => setSelectedVehicleId(String(row.vehicle.id))}
            onEdit={(row) => openEdit(row.vehicle)}
          />}
        </main>
        <GlobalFooter />

        {formMode && <VehicleFormDialog
          key={`${formMode}-${String(formVehicle?.id || "new")}`}
          mode={formMode}
          title={formMode === "create" ? "Register a vehicle" : `Edit ${String(formVehicle?.plate_number || formVehicle?.id || "vehicle")}`}
          initialValues={toForm(formVehicle || undefined)}
          saving={saving}
          error={formError}
          onClose={() => { if (!saving) setFormMode(null); }}
          onSubmit={saveVehicle}
        />}

        {selectedVehicle && <VehicleDetailsPanel
          vehicle={selectedVehicle}
          status={selectedStatus}
          maintenanceRecords={selectedMaintenance}
          documents={documents}
          documentsLoading={documentsLoading || documentsVehicleId !== selectedVehicleId}
          documentsError={documentsError}
          canCreate={canCreate}
          canUpdate={canUpdate}
          canManageDesignated={canManageDesignated}
          drivers={drivers}
          updatingDesignated={updatingDesignated}
          onUpdateDesignatedDriver={updateDesignatedDriver}
          onClose={() => { setSelectedVehicleId(null); setConfirmAction(null); }}
          onEdit={() => openEdit(selectedVehicle)}
          onChangeStatus={startStatusChange}
          onDeactivate={() => setConfirmAction("deactivate")}
          onUpload={uploadDocument}
        />}

        {confirmAction && selectedVehicle && <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !confirming) setConfirmAction(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="vehicle-confirm-title" className="w-full max-w-md rounded-2xl border border-pink-100 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3"><div className="rounded-xl bg-amber-50 p-2 text-amber-700"><AlertTriangle className="h-4 w-4" /></div><div><h2 id="vehicle-confirm-title" className="text-sm font-black text-slate-900">{confirmAction === "deactivate" ? "Deactivate vehicle?" : "Update operational status?"}</h2><p className="mt-1 text-xs leading-relaxed text-slate-600">{confirmAction === "deactivate" ? `This marks ${String(selectedVehicle.plate_number || selectedVehicle.id)} as Inactive. Its vehicle and trip history will remain in the system.` : `Change status for ${String(selectedVehicle.plate_number || selectedVehicle.id)}. Active trip and maintenance rules are checked by the server.`}</p></div></div>
            {confirmAction === "status" && <label className="mt-4 block text-[10px] font-bold text-slate-600">New status<select value={pendingStatus} onChange={(event) => setPendingStatus(event.target.value as FleetVehicleStatus)} className="mt-1 w-full rounded-lg border border-pink-200 bg-white px-3 py-2.5 text-xs outline-none focus:border-pink-500"><option value="Available">Available</option><option value="Under Maintenance">Under Maintenance</option><option value="Inactive">Inactive</option></select></label>}
            {error && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] text-rose-800">{error}</p>}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setConfirmAction(null)} disabled={confirming} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">Cancel</button><button type="button" onClick={() => void confirmVehicleAction()} disabled={confirming || (confirmAction === "status" && pendingStatus === selectedStatus)} className={`rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${confirmAction === "deactivate" || pendingStatus === "Inactive" ? "bg-rose-600 hover:bg-rose-700" : "bg-pink-600 hover:bg-pink-700"}`}>{confirming ? "Updating…" : confirmAction === "deactivate" ? "Deactivate vehicle" : "Confirm status"}</button></div>
          </section>
        </div>}

        {bulkAvailableConfirmOpen && <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !bulkUpdating) setBulkAvailableConfirmOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="bulk-available-title" className="w-full max-w-md rounded-2xl border border-pink-100 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3"><div className="rounded-xl bg-amber-50 p-2 text-amber-700"><AlertTriangle className="h-4 w-4" /></div><div><h2 id="bulk-available-title" className="text-sm font-black text-slate-900">Mark eligible vehicles Available?</h2><p className="mt-1 text-xs leading-relaxed text-slate-600">This will update {eligibleForAvailable.length} inactive, unassigned vehicle{eligibleForAvailable.length === 1 ? "" : "s"} through the existing status checks. Vehicles with active trips, active maintenance, or unverified assignments will not be changed.</p></div></div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setBulkAvailableConfirmOpen(false)} disabled={bulkUpdating} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">Cancel</button><button type="button" onClick={() => void markEligibleVehiclesAvailable()} disabled={bulkUpdating || eligibleForAvailable.length === 0} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{bulkUpdating ? "Updating…" : `Mark ${eligibleForAvailable.length} Available`}</button></div>
          </section>
        </div>}

        {resetAssignmentsOpen && <div className="fixed inset-0 z-[1600] flex items-center justify-center bg-slate-950/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !resettingAssignments) setResetAssignmentsOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="reset-assignments-title" className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3"><div className="rounded-xl bg-rose-50 p-2 text-rose-700"><AlertTriangle className="h-4 w-4" /></div><div><h2 id="reset-assignments-title" className="text-sm font-black text-slate-900">Reset all FTM assignments and statuses?</h2><p className="mt-1 text-xs leading-relaxed text-slate-600">This removes Airship Express driver/vehicle assignment links and resets primary statuses for scoped records: trips to pending, bookings to Pending, and route plans to draft—including active or completed records. Parcel data and event history are preserved. This action cannot be undone.</p></div></div>
            <label className="mt-4 block text-[10px] font-bold text-slate-600">Type <span className="font-mono text-rose-700">RESET ALL</span> to continue<input value={resetAssignmentsPhrase} onChange={(event) => setResetAssignmentsPhrase(event.target.value)} autoComplete="off" disabled={resettingAssignments} className="mt-1 w-full rounded-lg border border-rose-200 bg-white px-3 py-2.5 text-xs outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-100" /></label>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setResetAssignmentsOpen(false)} disabled={resettingAssignments} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 disabled:opacity-50">Cancel</button><button type="button" onClick={() => void resetAllAssignments()} disabled={resettingAssignments || resetAssignmentsPhrase !== "RESET ALL"} className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50">{resettingAssignments ? "Resetting…" : "Reset all assignment links"}</button></div>
          </section>
        </div>}
      </div>
    </RoleRestricted>
  );
}
