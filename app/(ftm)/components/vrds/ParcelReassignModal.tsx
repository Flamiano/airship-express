"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bike, CheckCircle2, MapPin, Truck, X } from "lucide-react";
import { fetchJson } from "../../lib/api";
import {
  matchParcelToDesignatedZones,
  type DriverDesignatedZone,
} from "../../lib/autoParcelAssignment";
import { extractBarangayArea } from "../../lib/motorcycleOperations";
import type { Parcel } from "../../lib/parcelTypes";

export type ReassignDriverOption = {
  driverId: string;
  driverName: string;
  isActive: boolean;
  hasActiveTrip: boolean;
  activeTripId: string | null;
  designatedVehicle: {
    id: string;
    plateNumber: string;
    vehicleType: string;
    vehicleCategory: string;
    capacityKg: number;
    isAvailable: boolean;
  } | null;
  designatedZones: DriverDesignatedZone[];
  todayCompletedParcels: number;
  todayAssignedParcels: number;
};

export default function ParcelReassignModal({
  parcel,
  currentDriverId,
  drivers,
  maxDistanceKm,
  onClose,
  onReassigned,
}: {
  parcel: Parcel;
  currentDriverId: string | null;
  drivers: ReassignDriverOption[];
  maxDistanceKm: number;
  onClose: () => void;
  onReassigned: (message: string) => void;
}) {
  const [selectedDriverId, setSelectedDriverId] = useState(currentDriverId || "");
  const [allowZoneOverride, setAllowZoneOverride] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setAllowZoneOverride(false);
    setReason("");
    setError("");
  }, [selectedDriverId]);

  const parcelArea = useMemo(
    () =>
      extractBarangayArea(
        parcel.destinationAddress || "",
        null,
        parcel.destLat ?? null,
        parcel.destLng ?? null
      ),
    [parcel.destLat, parcel.destLng, parcel.destinationAddress]
  );

  const enrichedDrivers = useMemo(() => {
    return drivers
      .filter((d) => d.isActive)
      .map((d) => {
        const isMotorcycle = d.designatedVehicle?.vehicleCategory === "motorcycle";
        const match =
          isMotorcycle && d.designatedZones.length > 0
            ? matchParcelToDesignatedZones(
                {
                  destinationAddress: parcel.destinationAddress || "",
                  city: null,
                  lat: parcel.destLat ?? null,
                  lng: parcel.destLng ?? null,
                },
                d.designatedZones,
                maxDistanceKm
              )
            : null;
        return {
          ...d,
          isMotorcycle,
          zoneMatched: match ? match.matched : null,
        };
      })
      .sort((a, b) => {
        // Matching & available drivers first
        const aScore = (a.zoneMatched ? 0 : 2) + (a.hasActiveTrip ? 4 : 0) + (a.designatedVehicle ? 0 : 8);
        const bScore = (b.zoneMatched ? 0 : 2) + (b.hasActiveTrip ? 4 : 0) + (b.designatedVehicle ? 0 : 8);
        if (aScore !== bScore) return aScore - bScore;
        return a.driverName.localeCompare(b.driverName);
      });
  }, [drivers, maxDistanceKm, parcel.destLat, parcel.destLng, parcel.destinationAddress]);

  const selectedDriver = enrichedDrivers.find((d) => d.driverId === selectedDriverId) || null;
  const needsOverride = Boolean(
    selectedDriver?.isMotorcycle &&
      selectedDriver.designatedZones.length > 0 &&
      selectedDriver.zoneMatched === false
  );
  const weightOverCapacity = Boolean(
    selectedDriver?.designatedVehicle &&
      parcel.weightKg > 0 &&
      parcel.weightKg > selectedDriver.designatedVehicle.capacityKg
  );

  const handleSubmit = async () => {
    if (!selectedDriver) {
      setError("Select a driver to assign this parcel.");
      return;
    }
    if (!selectedDriver.designatedVehicle) {
      setError("Selected driver does not have a designated vehicle. Link one in Vehicle & Barangay Rules.");
      return;
    }
    if (needsOverride && !allowZoneOverride) {
      setError("Confirm the designated-barangay override checkbox to assign outside this rider's zone.");
      return;
    }
    if (needsOverride && !reason.trim()) {
      setError("Provide a short reason for overriding the driver's designated barangay.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const res = (await fetchJson("/api/vrds/auto-parcel-assignment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reassign_parcel",
          parcelId: parcel.id,
          targetDriverId: selectedDriver.driverId,
          targetVehicleId: selectedDriver.designatedVehicle.id,
          allowZoneOverride: needsOverride ? allowZoneOverride : false,
          reason: reason.trim() || null,
        }),
      })) as { driverName?: string; vehiclePlate?: string; solverEngine?: string };

      onReassigned(
        `Assigned ${parcel.trackingNumber} to ${res.driverName || selectedDriver.driverName} (${res.vehiclePlate || selectedDriver.designatedVehicle.plateNumber})${res.solverEngine ? ` · ${res.solverEngine}` : ""}.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reassign parcel.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Assign or reassign parcel"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
              {currentDriverId ? "Manual Parcel Reassignment" : "Assign Parcel to Driver"}
            </p>
            <h3 className="mt-1 font-mono text-lg font-bold text-slate-950">
              {parcel.trackingNumber}
            </h3>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-rose-500" />
              {parcelArea.label} · {parcel.weightKg ? `${parcel.weightKg} kg` : "Weight N/A"} ·{" "}
              {parcel.priority || "Normal"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="text-[10px] font-bold uppercase text-slate-400">Destination Address</p>
            <p className="mt-0.5 font-semibold text-slate-900">
              {parcel.destinationAddress || "—"}
            </p>
          </div>

          <div>
            <label htmlFor="reassign-driver-select" className="block text-xs font-bold text-slate-800">
              Select Driver (Designated Vehicle Auto-Populates)
            </label>
            <select
              id="reassign-driver-select"
              value={selectedDriverId}
              disabled={saving}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
            >
              <option value="">Choose an active driver…</option>
              {enrichedDrivers.map((d) => {
                const vehicleLabel = d.designatedVehicle
                  ? `${d.designatedVehicle.plateNumber} (${d.designatedVehicle.vehicleType})`
                  : "No designated vehicle";
                const statusTag = d.hasActiveTrip
                  ? " [On Active Trip]"
                  : d.zoneMatched
                    ? " [Zone Match ✓]"
                    : "";
                const workload = `${d.todayAssignedParcels + d.todayCompletedParcels} today`;
                return (
                  <option key={d.driverId} value={d.driverId}>
                    {d.driverName} — {vehicleLabel} · {workload}
                    {statusTag}
                  </option>
                );
              })}
            </select>
          </div>

          {selectedDriver && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  {selectedDriver.isMotorcycle ? (
                    <Bike className="h-4 w-4 text-rose-700" />
                  ) : (
                    <Truck className="h-4 w-4 text-indigo-700" />
                  )}
                  <span>
                    {selectedDriver.designatedVehicle
                      ? `${selectedDriver.designatedVehicle.plateNumber} · ${selectedDriver.designatedVehicle.vehicleType}`
                      : "No designated vehicle linked"}
                  </span>
                </div>
                {selectedDriver.designatedVehicle && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    Cap: {selectedDriver.designatedVehicle.capacityKg} kg
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase text-slate-400">
                  Designated Zones:
                </span>
                {selectedDriver.designatedZones.length > 0 ? (
                  selectedDriver.designatedZones.map((z) => (
                    <span
                      key={z.areaKey}
                      className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200"
                    >
                      {z.label}
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] italic text-slate-400">
                    No predefined barangay zones set
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                {selectedDriver.hasActiveTrip ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-800 ring-1 ring-amber-200">
                    <AlertTriangle className="h-3 w-3" />
                    On active trip ({selectedDriver.activeTripId})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 ring-1 ring-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    Available for assignment
                  </span>
                )}
                <span className="text-slate-500">
                  Workload today: <b>{selectedDriver.todayAssignedParcels}</b> assigned ·{" "}
                  <b>{selectedDriver.todayCompletedParcels}</b> delivered
                </span>
              </div>
            </div>
          )}

          {weightOverCapacity && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Parcel weight ({parcel.weightKg} kg) exceeds{" "}
                {selectedDriver?.designatedVehicle?.plateNumber} capacity (
                {selectedDriver?.designatedVehicle?.capacityKg} kg). Select a larger vehicle driver.
              </span>
            </div>
          )}

          {needsOverride && (
            <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <p className="flex items-start gap-1.5 font-bold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Outside designated barangay! This parcel is in <strong>{parcelArea.label}</strong>,
                  which is outside {selectedDriver?.driverName}&apos;s predefined coverage area.
                </span>
              </p>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={allowZoneOverride}
                  onChange={(e) => setAllowZoneOverride(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-400 text-rose-700 focus:ring-rose-500"
                />
                Authorize dispatcher override for this parcel
              </label>
              {allowZoneOverride && (
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason for override (e.g. nearby rider absent, urgent SLA)…"
                  className="h-9 w-full rounded-lg border border-amber-300 bg-white px-3 text-xs outline-none focus:border-rose-400"
                />
              )}
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              saving ||
              !selectedDriver ||
              !selectedDriver.designatedVehicle ||
              selectedDriver.hasActiveTrip ||
              weightOverCapacity ||
              (needsOverride && (!allowZoneOverride || !reason.trim()))
            }
            onClick={() => void handleSubmit()}
            className="rounded-lg bg-rose-700 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
          >
            {saving ? "Assigning…" : currentDriverId ? "Confirm Reassignment" : "Assign Parcel"}
          </button>
        </div>
      </div>
    </div>
  );
}
