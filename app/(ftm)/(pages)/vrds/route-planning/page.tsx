"use client";

import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import RoutePlanningWorkspace from "./RoutePlanningWorkspace";

export default function RoutePlanningPage() {
  return (
    <div className="ftm-route-planner flex min-h-0 flex-col bg-[#f5f7f8] text-slate-800">
      <GlobalNavbar />
      <RoutePlanningWorkspace />
      <GlobalFooter />
    </div>
  );
}
