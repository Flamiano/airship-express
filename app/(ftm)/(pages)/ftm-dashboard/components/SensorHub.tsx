import type { DashboardVehicle } from "../page";

export default function SensorHub({ vehicles }: { vehicles: DashboardVehicle[]; trips?: unknown[] }) {
  const locatedVehicles = vehicles
    .filter((vehicle) => Number.isFinite(Number(vehicle.locationLat)) && Number.isFinite(Number(vehicle.locationLng)) && vehicle.locationLat != null && vehicle.locationLng != null && !(Number(vehicle.locationLat) === 0 && Number(vehicle.locationLng) === 0))
    .sort((a, b) => (Date.parse(b.locationRecordedAt || "") || 0) - (Date.parse(a.locationRecordedAt || "") || 0));
  const latestVehicle = locatedVehicles[0];
  const latestTime = latestVehicle?.locationRecordedAt ? Date.parse(latestVehicle.locationRecordedAt) : NaN;
  const capacityValues = vehicles.map((vehicle) => Number(vehicle.capacityKg)).filter((value) => Number.isFinite(value) && value > 0);
  const capacity = capacityValues.reduce((sum, value) => sum + value, 0);
  const trackingShare = vehicles.length ? Math.round(locatedVehicles.length / vehicles.length * 100) : null;

  return <section className="panel flex h-48 flex-shrink-0 flex-col rounded-2xl bg-panel-gradient p-4">
    <h2 className="panel-title mb-4 text-sm font-semibold uppercase tracking-wider text-text">Sensor Hub</h2>
    <div className="flex min-h-0 flex-1 items-center justify-between gap-4">
      <div className="relative grid h-20 w-20 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#b80049 0% ${trackingShare ?? 0}%, #e2e8f0 ${trackingShare ?? 0}% 100%)` }}>
        <div className="grid h-[68px] w-[68px] place-content-center rounded-full bg-white text-center shadow-inner"><span className="data-value text-xl leading-none">{locatedVehicles.length}</span><span className="text-[9px] font-semibold uppercase text-text-muted">Tracked</span></div>
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs"><span className="flex shrink-0 items-center gap-1.5 font-medium text-text"><span className="h-2 w-2 rounded-full bg-brand" />Latest location</span><span className="truncate text-right font-semibold text-brand">{latestVehicle ? `${Number(latestVehicle.locationLat).toFixed(5)}, ${Number(latestVehicle.locationLng).toFixed(5)}` : "No telemetry"}</span></div>
          <p className="mt-1 text-[10px] text-text-muted">{latestVehicle?.plate_number || latestVehicle?.plateNumber || "Vehicle not identified"}{Number.isFinite(latestTime) ? ` · ${new Date(latestTime).toLocaleString("en-PH", { dateStyle: "short", timeStyle: "short" })}` : " · Time unavailable"}</p>
        </div>
        <div className="flex items-start justify-between gap-2 border-t border-outline-variant pt-2 text-xs"><span className="font-medium text-text">Registered capacity</span><span className="text-right font-semibold text-text">{capacityValues.length ? `${capacity.toLocaleString("en-PH")} kg` : "No capacity data"}</span></div>
        <p className="text-[10px] text-text-muted">{vehicles.length ? `${locatedVehicles.length} of ${vehicles.length} vehicles reporting location${capacityValues.length < vehicles.length ? ` · capacity recorded for ${capacityValues.length}` : ""}` : "No vehicles loaded"}</p>
      </div>
    </div>
  </section>;
}
