"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Boxes, Clock3, FileText, MapPin, Package, Pencil, ShieldCheck, Truck, X } from "lucide-react";
import { determineWorkflowForVehicle, WORKFLOW_SHORT_LABELS } from "../../../../lib/transportationWorkflows";
import {
  formatDate,
  getAssignmentLabel,
  getExpiryLabel,
  getExpiryTone,
  isVehicleAssigned,
  textValue,
  valueOf,
  type InventoryRecord,
  type VehicleDocument,
} from "./inventoryTypes";
import type { FleetVehicleStatus } from "../../fleetData";
import VehicleCargoManifest from "./VehicleCargoManifest";

type DriverOption = { id: string; full_name?: string | null; email?: string | null };

type Props = {
  vehicle: InventoryRecord;
  status: FleetVehicleStatus;
  maintenanceRecords: InventoryRecord[];
  documents: VehicleDocument[];
  documentsLoading: boolean;
  documentsError: string;
  canCreate: boolean;
  canUpdate: boolean;
  canManageDesignated?: boolean;
  drivers?: DriverOption[];
  updatingDesignated?: boolean;
  onUpdateDesignatedDriver?: (driverId: string, vehicleId: string | null) => Promise<void>;
  onClose: () => void;
  onEdit: () => void;
  onChangeStatus: () => void;
  onDeactivate: () => void;
  onUpload: (file: File, type: string, documentNumber: string, expiry: string) => Promise<boolean>;
};

type DrawerTab = "specs" | "cargo" | "maintenance" | "documents";

const STATUS_TONE: Record<string, string> = {
  Available: "border-emerald-200 bg-emerald-50 text-emerald-700",
  "On Trip": "border-sky-200 bg-sky-50 text-sky-700",
  "Under Maintenance": "border-amber-200 bg-amber-50 text-amber-800",
  Inactive: "border-slate-200 bg-slate-100 text-slate-600",
  Unverified: "border-rose-200 bg-rose-50 text-rose-700",
};
const INPUT = "mt-1 block w-full rounded-lg border border-pink-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-[#c2185b] focus:ring-2 focus:ring-pink-100";

export default function VehicleDetailsPanel({
  vehicle,
  status,
  maintenanceRecords,
  documents,
  documentsLoading,
  documentsError,
  canCreate,
  canUpdate,
  canManageDesignated = false,
  drivers = [],
  updatingDesignated = false,
  onUpdateDesignatedDriver,
  onClose,
  onEdit,
  onChangeStatus,
  onDeactivate,
  onUpload,
}: Props) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("specs");
  const [selectedDriverForLink, setSelectedDriverForLink] = useState<string>(String(vehicle.designated_driver_id || ""));
  const [documentType, setDocumentType] = useState("Registration");
  const [documentNumber, setDocumentNumber] = useState("");
  const [documentExpiry, setDocumentExpiry] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const trip = vehicle.active_trip as InventoryRecord | null | undefined;
  const transport = trip?.transport_context as Record<string, unknown> | undefined;
  const assigned = isVehicleAssigned(vehicle);
  const workflowLabel = WORKFLOW_SHORT_LABELS[determineWorkflowForVehicle(String(valueOf(vehicle, "vehicle_type", "type") || ""))];

  const formatDateTime = (value: unknown) => {
    if (!value) return "Not recorded";
    const date = new Date(String(value));
    return Number.isFinite(date.getTime()) ? date.toLocaleString("en-PH", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Not recorded";
  };

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape" && !uploading) onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, uploading]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setUploading(true);
    try {
      const saved = await onUpload(file, documentType, documentNumber.trim(), documentExpiry);
      if (saved) {
        setFile(null);
        setDocumentNumber("");
        setDocumentExpiry("");
        const input = event.currentTarget.querySelector<HTMLInputElement>('input[type="file"]');
        if (input) input.value = "";
      }
    } finally {
      setUploading(false);
    }
  }

  const registration = valueOf(vehicle, "registration_expiry", "registrationExpiry");
  const insurance = valueOf(vehicle, "insurance_expiry", "insuranceExpiry");
  const missing = [
    !vehicle.plate_number && "Plate number",
    !valueOf(vehicle, "vehicle_type", "type") && "Vehicle type",
    !vehicle.manufacturer && "Brand",
    !vehicle.model && "Model",
    vehicle.capacity_kg == null && "Cargo capacity",
    !valueOf(vehicle, "fuel_type", "fuelType") && "Fuel type",
  ].filter(Boolean) as string[];

  return (
    <div className="fixed inset-0 z-[1300] flex justify-end bg-slate-950/35 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget && !uploading) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="vehicle-details-title" className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-pink-100 bg-[#fffafd] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-pink-100 bg-white px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.16em] text-[#c2185b]">{workflowLabel} · {textValue(vehicle.id)}</p>
            <h2 id="vehicle-details-title" className="mt-0.5 truncate font-mono text-xl font-black text-slate-900">{textValue(vehicle.plate_number, "Vehicle details")}</h2>
            <p className="text-[11px] text-slate-500">{[vehicle.manufacturer, vehicle.model, vehicle.year].filter(Boolean).map(String).join(" · ") || "Specifications not fully recorded"}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <Link href={`/fvm/cargo?vehicleId=${encodeURIComponent(String(vehicle.id))}`} className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-pink-50 px-2.5 py-1.5 text-[10px] font-bold text-[#c2185b] hover:bg-pink-100">
              <Boxes className="h-3.5 w-3.5" /> Cargo Load
            </Link>
            <button type="button" onClick={onClose} aria-label="Close vehicle details" className="shrink-0 rounded-lg border border-pink-100 bg-white p-1.5 text-slate-500 hover:bg-pink-50"><X className="h-4 w-4" /></button>
          </div>
        </header>

        {/* Compact Drawer Tabs */}
        <nav className="flex items-center gap-1 border-b border-pink-100 bg-white px-5 py-2">
          {[
            { id: "specs", label: "Specs & Status" },
            { id: "cargo", label: "Assignment & Cargo" },
            { id: "maintenance", label: `Maintenance (${maintenanceRecords.length})` },
            { id: "documents", label: `Documents (${documents.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as DrawerTab)}
              className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition whitespace-nowrap ${
                activeTab === tab.id ? "bg-[#c2185b] text-white" : "text-slate-600 hover:bg-pink-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {activeTab === "specs" && (
            <>
              <section className="rounded-xl border border-pink-100 bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-pink-50 text-[#c2185b]"><Truck className="h-4 w-4" /></div>
                    <div>
                      <p className="text-[9px] font-black uppercase tracking-wider text-slate-400">Operational status</p>
                      <span className={`mt-0.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_TONE[status] || STATUS_TONE.Unverified}`}>{status}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {canUpdate && <button type="button" onClick={onChangeStatus} disabled={status === "On Trip" || status === "Unverified"} className="rounded-lg border border-pink-200 px-2.5 py-1.5 text-[10px] font-bold text-[#c2185b] transition hover:bg-pink-50 disabled:cursor-not-allowed disabled:opacity-45">Change status</button>}
                    {canUpdate && status !== "Inactive" && <button type="button" onClick={onDeactivate} disabled={status === "On Trip" || status === "Unverified"} className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-[10px] font-bold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45">Deactivate</button>}
                    {canUpdate && <button type="button" onClick={onEdit} className="inline-flex items-center gap-1 rounded-lg bg-[#c2185b] px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-[#a9134d]"><Pencil className="h-3 w-3" />Edit record</button>}
                  </div>
                </div>
                {status === "On Trip" && <p className="mt-2 text-[10px] text-sky-800">This vehicle is assigned to an active trip. Status changes are blocked until that trip is resolved.</p>}
                {status === "Unverified" && <p className="mt-2 text-[10px] text-rose-800">Trip or maintenance relationship data is unavailable. Refresh before changing status.</p>}
              </section>

              {missing.length > 0 && <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>Missing vehicle information: {missing.join(", ")}.</span></div>}

              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  ["Vehicle type", valueOf(vehicle, "vehicle_type", "type")],
                  ["Cargo capacity", vehicle.capacity_kg == null ? null : `${vehicle.capacity_kg} kg`],
                  ["Fuel type", valueOf(vehicle, "fuel_type", "fuelType")],
                  ["Odometer", vehicle.mileage == null ? null : `${Number(vehicle.mileage).toLocaleString()} km`],
                  ["Acquisition date", vehicle.acquisition_date],
                  ["OR/CR number", vehicle.or_cr_number],
                  ["Insurance provider", vehicle.insurance_provider],
                  ["Insurance policy number", vehicle.insurance_policy_number],
                  ["VIN", vehicle.vin_number],
                  ["Engine number", vehicle.engine_number],
                  ["Registration expiry", registration],
                  ["Insurance expiry", insurance],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border border-pink-100 bg-white px-3 py-2">
                    <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{String(label)}</p>
                    <p className="mt-0.5 break-words text-xs font-semibold text-slate-800">{label === "Registration expiry" || label === "Insurance expiry" ? formatDate(value) : textValue(value)}</p>
                    {(label === "Registration expiry" || label === "Insurance expiry") && <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[9px] font-bold ${getExpiryTone(value)}`}>{getExpiryLabel(value)}</span>}
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === "cargo" && (
            <>
              <div className={`rounded-xl border px-3 py-2 text-[11px] font-semibold ${vehicle.assignment_eligible === false ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
                {vehicle.assignment_eligible === false
                  ? `Blocked from new assignments: ${vehicle.assignment_block_reason || "Vehicle unavailable"}`
                  : "Eligible for new dispatch assignments"}
              </div>

              <section className="rounded-xl border border-pink-100 bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-[#c2185b]" /><div><h3 className="text-xs font-black text-slate-900">Driver Assignment &amp; Fixed Link</h3><p className="text-[10px] text-slate-500">Synchronized with VRDS &amp; permanent vehicle ownership</p></div></div>
                  {canUpdate && <a href="/vrds/missions?tab=assignment" className="rounded-lg border border-pink-200 px-2.5 py-1 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50">Manage assignments</a>}
                </div>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-2.5"><p className="text-[9px] font-bold uppercase text-slate-400">Assignment state</p><p className="mt-0.5 text-xs font-bold text-slate-800">{getAssignmentLabel(vehicle)}</p><p className="mt-0.5 text-[10px] text-slate-500">{assigned ? textValue(vehicle.driver, `Driver ${String(vehicle.driver_id || trip?.driver_id || "assigned")}`) : "No linked driver assignment"}</p></div>
                  <div className="rounded-lg bg-pink-50/70 p-2.5"><p className="text-[9px] font-bold uppercase text-slate-400">Fixed Designated Driver</p><p className="mt-0.5 text-xs font-bold text-slate-800">{vehicle.designated_driver_name ? String(vehicle.designated_driver_name) : "Pool vehicle (not fixed)"}</p></div>
                  {Array.isArray(vehicle.designated_barangays) && vehicle.designated_barangays.length > 0 && (
                    <div className="rounded-lg border border-pink-100 bg-pink-50/40 p-2.5 sm:col-span-2">
                      <p className="text-[9px] font-bold uppercase text-[#c2185b]">Designated Barangays (Max 2/day)</p>
                      <p className="mt-0.5 text-xs font-bold text-slate-800">{vehicle.designated_barangays.join(" · ")}</p>
                    </div>
                  )}
                </div>
                {canManageDesignated && onUpdateDesignatedDriver && (
                  <div className="mt-3 border-t border-pink-50 pt-3">
                    <p className="mb-1.5 text-[9px] font-black uppercase tracking-wider text-slate-500">Admin: Fixed Driver-to-Vehicle Link</p>
                    <div className="flex flex-wrap gap-1.5">
                      <select
                        value={selectedDriverForLink}
                        onChange={(e) => setSelectedDriverForLink(e.target.value)}
                        disabled={updatingDesignated || status === "Inactive" || status === "Under Maintenance"}
                        className="h-8 flex-1 rounded-lg border border-pink-200 bg-white px-2 text-[11px] outline-none focus:border-[#c2185b] disabled:opacity-50"
                      >
                        <option value="">Select active driver…</option>
                        {drivers.map((d) => (
                          <option key={d.id} value={d.id}>{d.full_name || d.email || d.id}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedDriverForLink || updatingDesignated || status === "Inactive" || status === "Under Maintenance"}
                        onClick={() => void onUpdateDesignatedDriver(selectedDriverForLink, String(vehicle.id))}
                        className="h-8 rounded-lg bg-[#c2185b] px-2.5 text-[10px] font-bold text-white hover:bg-[#a9134d] disabled:opacity-50"
                      >
                        {updatingDesignated ? "Saving…" : "Save Link"}
                      </button>
                      {vehicle.designated_driver_id && (
                        <button
                          type="button"
                          disabled={updatingDesignated}
                          onClick={() => void onUpdateDesignatedDriver(String(vehicle.designated_driver_id), null)}
                          className="h-8 rounded-lg border border-rose-200 bg-white px-2.5 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          Release
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {vehicle.cargo_workload && (
                <section className="grid grid-cols-5 gap-1.5 rounded-xl border border-pink-100 bg-white p-2.5 text-center">
                  <div className="rounded-lg bg-slate-50 p-1.5"><p className="text-[8px] font-bold uppercase text-slate-500">Assigned</p><p className="text-sm font-black text-slate-900">{vehicle.cargo_workload.assigned_count}</p></div>
                  <div className="rounded-lg bg-pink-50 p-1.5"><p className="text-[8px] font-bold uppercase text-[#c2185b]">Loaded</p><p className="text-sm font-black text-slate-900">{vehicle.cargo_workload.loaded_count}</p></div>
                  <div className="rounded-lg bg-emerald-50 p-1.5"><p className="text-[8px] font-bold uppercase text-emerald-700">Delivered</p><p className="text-sm font-black text-emerald-900">{vehicle.cargo_workload.delivered_count}</p></div>
                  <div className="rounded-lg bg-red-50 p-1.5"><p className="text-[8px] font-bold uppercase text-red-700">Failed</p><p className="text-sm font-black text-red-900">{vehicle.cargo_workload.failed_count}</p></div>
                  <div className="rounded-lg bg-rose-50 p-1.5"><p className="text-[8px] font-bold uppercase text-rose-700">Returned</p><p className="text-sm font-black text-rose-900">{vehicle.cargo_workload.returned_count}</p></div>
                </section>
              )}

              {trip?.id && transport && <section className="rounded-xl border border-pink-200 bg-white p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2"><Package className="h-4 w-4 text-[#c2185b]" /><div><h3 className="text-xs font-black text-slate-900">Current Transport</h3><p className="text-[10px] text-slate-500">Trip {textValue(trip.id)}</p></div></div>
                  <a href="/vrds/missions" className="rounded-lg border border-pink-200 px-2.5 py-1 text-[9px] font-bold text-[#c2185b] hover:bg-pink-50">Open trip monitor</a>
                </div>
                <dl className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-2.5"><dt className="text-[9px] font-bold uppercase text-slate-400">Status / progress</dt><dd className="mt-0.5 text-xs font-semibold text-slate-800">{textValue(transport.status, "Status not recorded")}{transport.progress != null && Number.isFinite(Number(transport.progress)) ? ` · ${Number(transport.progress)}%` : ""}</dd></div>
                  <div className="rounded-lg bg-slate-50 p-2.5"><dt className="text-[9px] font-bold uppercase text-slate-400">Cargo weight / capacity</dt><dd className="mt-0.5 text-xs font-semibold text-slate-800">{transport.cargo_weight_kg == null ? "Weight not recorded" : `${Number(transport.cargo_weight_kg).toLocaleString()} kg`}{vehicle.capacity_kg != null ? ` / ${Number(vehicle.capacity_kg).toLocaleString()} kg` : ""}</dd></div>
                  <div className="rounded-lg bg-slate-50 p-2.5 sm:col-span-2"><dt className="flex items-center gap-1 text-[9px] font-bold uppercase text-slate-400"><MapPin className="h-3 w-3" />Pickup → Destination</dt><dd className="mt-0.5 text-xs font-semibold text-slate-800">{textValue(transport.pickup_location)} → {textValue(transport.destination)}</dd></div>
                  <div className="rounded-lg bg-slate-50 p-2.5 sm:col-span-2"><dt className="flex items-center gap-1 text-[9px] font-bold uppercase text-slate-400"><Clock3 className="h-3 w-3" />Expected / actual arrival</dt><dd className="mt-0.5 text-xs font-semibold text-slate-800">{formatDateTime(transport.estimated_arrival)}{transport.actual_arrival ? ` · Actual ${formatDateTime(transport.actual_arrival)}` : ""}</dd></div>
                </dl>
              </section>}

              {trip?.id ? (
                <VehicleCargoManifest tripId={String(trip.id)} canUpdate={canUpdate} />
              ) : (
                <p className="rounded-xl border border-dashed border-pink-200 bg-white p-6 text-center text-[11px] text-slate-500">No active trip manifest linked to this vehicle.</p>
              )}
            </>
          )}

          {activeTab === "maintenance" && (
            <section className="rounded-xl border border-pink-100 bg-white p-4">
              <div className="flex items-center gap-2"><Clock3 className="h-4 w-4 text-[#c2185b]" /><div><h3 className="text-xs font-black text-slate-900">Maintenance History &amp; Schedule</h3><p className="text-[10px] text-slate-500">Linked records for this vehicle</p></div></div>
              {maintenanceRecords.length ? <div className="mt-3 divide-y divide-pink-100">{maintenanceRecords.map((record) => <div key={String(record.id)} className="flex flex-wrap items-start justify-between gap-2 py-2.5"><div><p className="text-xs font-semibold text-slate-800">{textValue(record.maintenance_type, "Maintenance")}</p><p className="mt-0.5 text-[10px] text-slate-500">{textValue(record.status, "Status not recorded")} · Scheduled {formatDate(record.scheduled_at)}{record.performed_at ? ` · Performed ${formatDate(record.performed_at)}` : ""}</p></div><span className="text-[10px] text-slate-500">{record.next_due_date ? `Next due ${formatDate(record.next_due_date)}` : record.next_due_mileage != null ? `Next due ${Number(record.next_due_mileage).toLocaleString()} km` : "Next service not recorded"}</span></div>)}</div> : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-[10px] text-slate-500">No linked maintenance records.</p>}
            </section>
          )}

          {activeTab === "documents" && (
            <section className="rounded-xl border border-pink-100 bg-white p-4">
              <div className="flex items-center gap-2"><FileText className="h-4 w-4 text-[#c2185b]" /><div><h3 className="text-xs font-black text-slate-900">Registration Documents</h3><p className="text-[10px] text-slate-500">Linked files and expiry metadata</p></div></div>
              {documentsLoading ? <div className="mt-3 h-16 animate-pulse rounded-xl bg-pink-50" /> : documentsError ? <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-[10px] text-rose-800">{documentsError}</div> : documents.length ? (
                <div className="mt-3 divide-y divide-pink-100">
                  {documents.map((document) => (
                    <div key={String(document.id || `${document.document_type}-${document.file_url}`)} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0"><p className="text-xs font-bold text-slate-800">{textValue(document.document_type, "Vehicle document")}</p><p className="mt-0.5 truncate text-[10px] text-slate-500">{textValue(document.document_number, "No document number")} · Expires {formatDate(document.expiry_date)}</p></div>
                      {document.signed_url ? <a href={String(document.signed_url)} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-pink-200 px-2.5 py-1.5 text-[10px] font-bold text-[#c2185b] hover:bg-pink-50">Open file<ArrowUpRight className="h-3 w-3" /></a> : <span className="text-[9px] text-slate-400">File unavailable</span>}
                    </div>
                  ))}
                </div>
              ) : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-[10px] text-slate-500">No linked document records.</p>}

              {canCreate && <form onSubmit={(event) => void upload(event)} className="mt-4 border-t border-pink-100 pt-4">
                <p className="text-[9px] font-black uppercase tracking-[0.13em] text-slate-500">Add a document</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="text-[9px] font-bold text-slate-600">Document type<select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className={INPUT}><option>Registration</option><option>Insurance</option><option>Permit</option><option>Inspection</option><option>Other</option></select></label>
                  <label className="text-[9px] font-bold text-slate-600">Document number<input value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} maxLength={80} className={INPUT} /></label>
                  <label className="text-[9px] font-bold text-slate-600">Expiry date<input type="date" value={documentExpiry} onChange={(event) => setDocumentExpiry(event.target.value)} className={INPUT} /></label>
                  <label className="text-[9px] font-bold text-slate-600">File (PDF or image)<input required type="file" accept="application/pdf,image/*" onChange={(event) => setFile(event.target.files?.[0] || null)} className={`${INPUT} file:mr-2 file:rounded-md file:border-0 file:bg-pink-50 file:px-2 file:py-1 file:text-[9px] file:font-bold file:text-[#c2185b]`} /></label>
                </div>
                <button type="submit" disabled={!file || uploading} className="mt-3 rounded-lg bg-[#c2185b] px-3 py-1.5 text-[10px] font-bold text-white hover:bg-[#a9134d] disabled:cursor-not-allowed disabled:opacity-50">{uploading ? "Uploading…" : "Upload document"}</button>
                <p className="mt-1.5 text-[9px] text-slate-400">Maximum file size: 15 MB. Stored in private storage.</p>
              </form>}
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
