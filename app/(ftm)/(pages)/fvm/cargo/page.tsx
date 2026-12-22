import { Suspense } from "react";
import CargoMonitoringWorkspace from "./components/CargoMonitoringWorkspace";

export default function VehicleCargoMonitoringPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#fffafd] p-6 text-xs text-slate-500">Loading cargo monitoring…</div>}>
      <CargoMonitoringWorkspace />
    </Suspense>
  );
}
