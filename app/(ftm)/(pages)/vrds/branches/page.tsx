"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Code2,
  Edit3,
  MapPin,
  Plus,
  Power,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import { BranchLocationSelector } from "../../../components/shared/BranchLocationSelector";
import { fetchJson } from "../../../lib/api";
import {
  formatLocationDetail,
  type BranchLocationRecord,
  type BranchLocationSelection,
  type BranchStatus,
  type BranchWithLocations,
} from "../../../lib/branchLocations";
import { METRO_MANILA_CITIES } from "../../../lib/metroManilaGeo";
import { getCurrentRole } from "../../../lib/roleAccess";

type BranchFormState = {
  id?: string;
  branch_code: string;
  branch_name: string;
  branch_address: string;
  city_municipality: string;
  barangay: string;
  latitude: string;
  longitude: string;
  status: BranchStatus;
};

type LocationFormState = {
  id?: string;
  location_name: string;
  building_name: string;
  floor_number: string;
  room_or_department: string;
  specific_address: string;
  latitude: string;
  longitude: string;
  status: BranchStatus;
};

const emptyBranchForm: BranchFormState = {
  branch_code: "",
  branch_name: "",
  branch_address: "",
  city_municipality: "",
  barangay: "",
  latitude: "",
  longitude: "",
  status: "active",
};

const emptyLocationForm: LocationFormState = {
  location_name: "",
  building_name: "",
  floor_number: "",
  room_or_department: "",
  specific_address: "",
  latitude: "",
  longitude: "",
  status: "active",
};

export default function BranchManagementPage() {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    setRole(getCurrentRole());
  }, []);
  const canManage = role === "admin" || role === "fleet_manager";

  const [branches, setBranches] = useState<BranchWithLocations[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [branchSearch, setBranchSearch] = useState("");
  const [branchStatusFilter, setBranchStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [locationSearch, setLocationSearch] = useState("");
  const [locationStatusFilter, setLocationStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const [branchModal, setBranchModal] = useState<BranchFormState | null>(null);
  const [locationModal, setLocationModal] = useState<LocationFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [showApiDocs, setShowApiDocs] = useState(false);
  const [previewSelection, setPreviewSelection] = useState<BranchLocationSelection | null>(null);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = (await fetchJson("/api/branches?status=all&includeLocations=true", {
        cache: "no-store",
      })) as { branches?: BranchWithLocations[]; migrationPending?: boolean };
      const list = Array.isArray(res.branches) ? res.branches : [];
      setBranches(list);
      setMigrationPending(Boolean(res.migrationPending));
      setSelectedBranchId((prev) => {
        if (prev && list.some((b) => b.id === prev)) return prev;
        return list[0]?.id || "";
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load branches and locations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    return branches.filter((b) => {
      if (branchStatusFilter !== "all" && b.status !== branchStatusFilter) return false;
      if (!q) return true;
      return [b.branch_code, b.branch_name, b.city_municipality, b.barangay, b.branch_address]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [branchSearch, branchStatusFilter, branches]);

  const filteredLocations = useMemo(() => {
    const all = selectedBranch?.locations || [];
    const q = locationSearch.trim().toLowerCase();
    return all.filter((l) => {
      if (locationStatusFilter !== "all" && l.status !== locationStatusFilter) return false;
      if (!q) return true;
      return [l.location_name, l.building_name, l.floor_number, l.room_or_department, l.specific_address]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [locationSearch, locationStatusFilter, selectedBranch]);

  const totals = useMemo(() => {
    let totalLocations = 0;
    let activeLocations = 0;
    for (const b of branches) {
      const locs = b.locations || [];
      totalLocations += locs.length;
      activeLocations += locs.filter((l) => l.status === "active").length;
    }
    return {
      totalBranches: branches.length,
      activeBranches: branches.filter((b) => b.status === "active").length,
      totalLocations,
      activeLocations,
    };
  }, [branches]);

  const geocodeAddress = async (address: string, target: "branch" | "location") => {
    const query = address.trim();
    if (!query) {
      setError("Enter an address first before geocoding.");
      return;
    }
    setGeocoding(true);
    setError("");
    try {
      const res = (await fetchJson(`/api/geocode?q=${encodeURIComponent(query)}`, {
        cache: "no-store",
      })) as Array<{ lat?: string | number; lon?: string | number }>;
      const first = Array.isArray(res) ? res[0] : null;
      const lat = Number(first?.lat);
      const lon = Number(first?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        setError("No coordinates found for that address.");
        return;
      }
      if (target === "branch" && branchModal) {
        setBranchModal({ ...branchModal, latitude: lat.toFixed(6), longitude: lon.toFixed(6) });
      } else if (target === "location" && locationModal) {
        setLocationModal({ ...locationModal, latitude: lat.toFixed(6), longitude: lon.toFixed(6) });
      }
      setNotice(`Coordinates resolved: ${lat.toFixed(6)}, ${lon.toFixed(6)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Geocoding failed.");
    } finally {
      setGeocoding(false);
    }
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchModal || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        branch_code: branchModal.branch_code,
        branch_name: branchModal.branch_name,
        branch_address: branchModal.branch_address,
        city_municipality: branchModal.city_municipality,
        barangay: branchModal.barangay,
        latitude: branchModal.latitude === "" ? null : Number(branchModal.latitude),
        longitude: branchModal.longitude === "" ? null : Number(branchModal.longitude),
        status: branchModal.status,
      };
      if (branchModal.id) {
        await fetchJson(`/api/branches/${encodeURIComponent(branchModal.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        setNotice(`Updated branch "${branchModal.branch_name}".`);
      } else {
        const res = (await fetchJson("/api/branches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })) as { branch?: BranchWithLocations };
        if (res.branch?.id) setSelectedBranchId(res.branch.id);
        setNotice(`Created branch "${branchModal.branch_name}".`);
      }
      setBranchModal(null);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save branch.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleBranchStatus = async (branch: BranchWithLocations) => {
    setError("");
    setNotice("");
    try {
      if (branch.status === "active") {
        await fetchJson(`/api/branches/${encodeURIComponent(branch.id)}`, { method: "DELETE" });
        setNotice(`Deactivated "${branch.branch_name}". Historical references are preserved.`);
      } else {
        await fetchJson(`/api/branches/${encodeURIComponent(branch.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "active" }),
        });
        setNotice(`Reactivated "${branch.branch_name}".`);
      }
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update branch status.");
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationModal || !selectedBranch || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        location_name: locationModal.location_name,
        building_name: locationModal.building_name,
        floor_number: locationModal.floor_number,
        room_or_department: locationModal.room_or_department,
        specific_address: locationModal.specific_address,
        latitude: locationModal.latitude === "" ? null : Number(locationModal.latitude),
        longitude: locationModal.longitude === "" ? null : Number(locationModal.longitude),
        status: locationModal.status,
      };
      if (locationModal.id) {
        await fetchJson(`/api/locations/${encodeURIComponent(locationModal.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        setNotice(`Updated location "${locationModal.location_name}".`);
      } else {
        await fetchJson(`/api/branches/${encodeURIComponent(selectedBranch.id)}/locations`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        setNotice(`Added location "${locationModal.location_name}" under ${selectedBranch.branch_name}.`);
      }
      setLocationModal(null);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save location.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLocationStatus = async (loc: BranchLocationRecord) => {
    setError("");
    setNotice("");
    try {
      if (loc.status === "active") {
        await fetchJson(`/api/locations/${encodeURIComponent(loc.id)}`, { method: "DELETE" });
        setNotice(`Deactivated "${loc.location_name}". Historical delivery references are preserved.`);
      } else {
        await fetchJson(`/api/locations/${encodeURIComponent(loc.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "active" }),
        });
        setNotice(`Reactivated "${loc.location_name}".`);
      }
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update location status.");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <GlobalNavbar />

      <main className="mx-auto w-full max-w-[1520px] flex-1 space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-rose-700">
              <Building2 className="h-3.5 w-3.5" />
              Centralized Directory
            </p>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-slate-950">
              Branch &amp; Location Management
              <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-700">
                Metro Manila (NCR) Only
              </span>
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Manage official branches and their sub-locations (buildings, floors, rooms) used across FTM dropdowns, Route Planning, Driver App, and Supply Chain APIs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDirectory()}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setBranchModal({ ...emptyBranchForm })}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                <Plus className="h-4 w-4" />
                Add Branch
              </button>
            )}
          </div>
        </header>

        {migrationPending && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <strong>Storage note:</strong> Running on the live FTM Supabase directory store until{" "}
            <code>app/(ftm)/supabase/migrations/20261220_branch_and_location_management.sql</code> is applied to Postgres.
          </div>
        )}

        {notice && (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <CircleAlert className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Compact KPI Strip */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Total Branches", value: totals.totalBranches, tone: "text-slate-950" },
            { label: "Active Branches", value: totals.activeBranches, tone: "text-emerald-700" },
            { label: "Total Locations", value: totals.totalLocations, tone: "text-slate-950" },
            { label: "Active Locations", value: totals.activeLocations, tone: "text-rose-700" },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
              <p className="text-[11px] font-medium text-slate-500">{item.label}</p>
              <p className={`mt-0.5 text-2xl font-bold tabular-nums ${item.tone}`}>
                {loading ? "—" : item.value}
              </p>
            </div>
          ))}
        </section>

        {/* Master-Detail Workspace */}
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Branches List */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs lg:col-span-5">
            <div className="space-y-2 border-b border-slate-100 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Branches ({filteredBranches.length})
                </h2>
                <select
                  aria-label="Filter branches by status"
                  value={branchStatusFilter}
                  onChange={(e) => setBranchStatusFilter(e.target.value as "all" | "active" | "inactive")}
                  className="h-7 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  placeholder="Search branch code, name, city, barangay…"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs outline-none focus:border-rose-400"
                />
              </div>
            </div>

            <div className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
              {filteredBranches.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-slate-400">No branches match your filter.</p>
              ) : (
                filteredBranches.map((branch) => {
                  const selected = branch.id === selectedBranchId;
                  return (
                    <div
                      key={branch.id}
                      onClick={() => setSelectedBranchId(branch.id)}
                      className={`cursor-pointer px-3.5 py-3 transition ${
                        selected ? "bg-rose-50/70 ring-1 ring-inset ring-rose-200" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-slate-950">{branch.branch_name}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                              {branch.branch_code}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                                branch.status === "active"
                                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                  : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
                              }`}
                            >
                              {branch.status}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-600">
                            {branch.city_municipality}
                            {branch.barangay ? ` · ${branch.barangay}` : ""}
                          </p>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {branch.active_location_count ?? 0} active / {branch.location_count ?? 0} total location(s)
                            {branch.latitude != null && branch.longitude != null
                              ? ` · ${branch.latitude.toFixed(4)}, ${branch.longitude.toFixed(4)}`
                              : ""}
                          </p>
                        </div>
                        {canManage && (
                          <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              aria-label={`Edit ${branch.branch_name}`}
                              onClick={() =>
                                setBranchModal({
                                  id: branch.id,
                                  branch_code: branch.branch_code,
                                  branch_name: branch.branch_name,
                                  branch_address: branch.branch_address,
                                  city_municipality: branch.city_municipality,
                                  barangay: branch.barangay || "",
                                  latitude: branch.latitude != null ? String(branch.latitude) : "",
                                  longitude: branch.longitude != null ? String(branch.longitude) : "",
                                  status: branch.status,
                                })
                              }
                              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-rose-300 hover:text-rose-700"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={branch.status === "active" ? `Deactivate ${branch.branch_name}` : `Activate ${branch.branch_name}`}
                              onClick={() => void handleToggleBranchStatus(branch)}
                              className={`rounded-md border p-1.5 ${
                                branch.status === "active"
                                  ? "border-slate-200 bg-white text-slate-500 hover:border-rose-300 hover:text-rose-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Locations Panel */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 p-3">
              <div>
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <MapPin className="h-3.5 w-3.5 text-rose-600" />
                  {selectedBranch ? `${selectedBranch.branch_name} — Locations` : "Branch Locations"}
                </h2>
                {selectedBranch && (
                  <p className="mt-0.5 text-[11px] text-slate-500">{selectedBranch.branch_address}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter locations by status"
                  value={locationStatusFilter}
                  onChange={(e) => setLocationStatusFilter(e.target.value as "all" | "active" | "inactive")}
                  className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
                {canManage && selectedBranch && (
                  <button
                    type="button"
                    onClick={() =>
                      setLocationModal({
                        ...emptyLocationForm,
                        specific_address: selectedBranch.branch_address,
                        latitude: selectedBranch.latitude != null ? String(selectedBranch.latitude) : "",
                        longitude: selectedBranch.longitude != null ? String(selectedBranch.longitude) : "",
                      })
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Location
                  </button>
                )}
              </div>
            </div>

            <div className="border-b border-slate-100 px-3 py-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={locationSearch}
                  onChange={(e) => setLocationSearch(e.target.value)}
                  placeholder="Search location name, building, floor, room/department…"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-rose-400 focus:bg-white"
                />
              </div>
            </div>

            {!selectedBranch ? (
              <p className="px-4 py-12 text-center text-xs text-slate-400">Select a branch on the left to manage its locations.</p>
            ) : filteredLocations.length === 0 ? (
              <p className="px-4 py-12 text-center text-xs text-slate-400">No locations found for this branch.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                  <thead className="bg-white text-[10px] font-bold uppercase text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th className="px-3.5 py-2">Location &amp; Detail</th>
                      <th className="px-3 py-2">Specific Address &amp; Coords</th>
                      <th className="px-3 py-2">Status</th>
                      {canManage && <th className="px-3.5 py-2 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLocations.map((loc) => (
                      <tr key={loc.id} className="align-top hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5">
                          <p className="font-bold text-slate-900">{loc.location_name}</p>
                          <p className="text-[11px] text-slate-500">{formatLocationDetail(loc) || "—"}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-slate-700">{loc.specific_address || selectedBranch.branch_address}</p>
                          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {loc.latitude != null && loc.longitude != null
                              ? `${loc.latitude.toFixed(6)}, ${loc.longitude.toFixed(6)}`
                              : "Inherits branch coordinates"}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              loc.status === "active"
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
                            }`}
                          >
                            {loc.status}
                          </span>
                        </td>
                        {canManage && (
                          <td className="px-3.5 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Edit ${loc.location_name}`}
                                onClick={() =>
                                  setLocationModal({
                                    id: loc.id,
                                    location_name: loc.location_name,
                                    building_name: loc.building_name || "",
                                    floor_number: loc.floor_number || "",
                                    room_or_department: loc.room_or_department || "",
                                    specific_address: loc.specific_address || "",
                                    latitude: loc.latitude != null ? String(loc.latitude) : "",
                                    longitude: loc.longitude != null ? String(loc.longitude) : "",
                                    status: loc.status,
                                  })
                                }
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleLocationStatus(loc)}
                                className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${
                                  loc.status === "active"
                                    ? "border-slate-200 bg-white text-slate-600 hover:border-rose-300 hover:text-rose-700"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                {loc.status === "active" ? "Deactivate" : "Reactivate"}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Live Dependent Dropdown Preview */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="mb-2 text-xs font-bold text-slate-900">Live Dependent Dropdown Preview</p>
          <BranchLocationSelector
            branchId={previewSelection?.branchId || ""}
            locationId={previewSelection?.locationId || ""}
            branches={branches.filter((b) => b.status === "active")}
            onSelect={setPreviewSelection}
          />
          {previewSelection?.branch && (
            <p className="mt-2 text-[11px] text-slate-600">
              Resolved: <strong>{previewSelection.resolvedLabel}</strong> — {previewSelection.resolvedAddress}
              {previewSelection.latitude != null && previewSelection.longitude != null && (
                <span className="ml-1 font-mono text-slate-500">
                  ({previewSelection.latitude.toFixed(6)}, {previewSelection.longitude.toFixed(6)})
                </span>
              )}
            </p>
          )}
        </section>

        {/* Collapsible Supply Chain API Reference */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setShowApiDocs((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-bold text-slate-900 hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-rose-700" />
              Supply Chain Integration Endpoints
            </span>
            {showApiDocs ? <ChevronUp className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />}
          </button>
          {showApiDocs && (
            <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-700">
              <p>Authenticate server-to-server requests with <code>x-api-key: &lt;SC_FLEET_API_KEY&gt;</code> or <code>Authorization: Bearer &lt;SC_FTM_INTEGRATION_SECRET&gt;</code>.</p>
              <ul className="space-y-1 font-mono text-[11px]">
                <li><b>GET</b> /api/branches?status=active&amp;q=&amp;city=</li>
                <li><b>GET</b> /api/branches/[id]/locations?status=active&amp;q=</li>
                <li><b>GET</b> /api/locations?branchId=&amp;branchCode=&amp;city=&amp;barangay=&amp;q=</li>
              </ul>
              <p className="text-[11px] text-slate-500">
                Full documentation &amp; sample JSON responses: <code>app/(ftm)/docs/branch-location-api-guide.md</code>
              </p>
            </div>
          )}
        </section>
      </main>

      <GlobalFooter />

      {/* Branch Create/Edit Modal */}
      {branchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveBranch}
            className="w-full max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-950">
                {branchModal.id ? "Edit Branch" : "Add Branch"}
              </h3>
              <button type="button" onClick={() => setBranchModal(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <label className="font-semibold text-slate-700">
                Branch Code *
                <input
                  required
                  value={branchModal.branch_code}
                  onChange={(e) => setBranchModal({ ...branchModal, branch_code: e.target.value.toUpperCase() })}
                  placeholder="e.g. MNL-HQ"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Status
                <select
                  value={branchModal.status}
                  onChange={(e) => setBranchModal({ ...branchModal, status: e.target.value as BranchStatus })}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
              <label className="font-semibold text-slate-700 sm:col-span-2">
                Branch Name *
                <input
                  required
                  value={branchModal.branch_name}
                  onChange={(e) => setBranchModal({ ...branchModal, branch_name: e.target.value })}
                  placeholder="e.g. Manila HQ"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700 sm:col-span-2">
                Branch Address *
                <input
                  required
                  value={branchModal.branch_address}
                  onChange={(e) => setBranchModal({ ...branchModal, branch_address: e.target.value })}
                  placeholder="Complete street address"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                City / Municipality (Metro Manila) *
                <select
                  required
                  value={branchModal.city_municipality}
                  onChange={(e) => setBranchModal({ ...branchModal, city_municipality: e.target.value })}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                >
                  <option value="">Select Metro Manila city…</option>
                  {!METRO_MANILA_CITIES.includes(branchModal.city_municipality as (typeof METRO_MANILA_CITIES)[number]) &&
                    branchModal.city_municipality && (
                      <option value={branchModal.city_municipality}>{branchModal.city_municipality} (outside NCR)</option>
                    )}
                  {METRO_MANILA_CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="font-semibold text-slate-700">
                Barangay
                <input
                  value={branchModal.barangay}
                  onChange={(e) => setBranchModal({ ...branchModal, barangay: e.target.value })}
                  placeholder="e.g. Binondo"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Latitude
                <input
                  type="number"
                  step="any"
                  value={branchModal.latitude}
                  onChange={(e) => setBranchModal({ ...branchModal, latitude: e.target.value })}
                  placeholder="14.6019"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Longitude
                <input
                  type="number"
                  step="any"
                  value={branchModal.longitude}
                  onChange={(e) => setBranchModal({ ...branchModal, longitude: e.target.value })}
                  placeholder="120.9749"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={geocoding}
                onClick={() => void geocodeAddress(`${branchModal.branch_address}, ${branchModal.city_municipality}`, "branch")}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {geocoding ? "Geocoding…" : "Geocode Address"}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setBranchModal(null)} className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-600">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-lg bg-rose-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50">
                  {saving ? "Saving…" : "Save Branch"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Location Create/Edit Modal */}
      {locationModal && selectedBranch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveLocation}
            className="w-full max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-950">
                  {locationModal.id ? "Edit Location" : "Add Location"}
                </h3>
                <p className="text-[11px] text-slate-500">Branch: {selectedBranch.branch_name}</p>
              </div>
              <button type="button" onClick={() => setLocationModal(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <label className="font-semibold text-slate-700 sm:col-span-2">
                Location Name *
                <input
                  required
                  value={locationModal.location_name}
                  onChange={(e) => setLocationModal({ ...locationModal, location_name: e.target.value })}
                  placeholder="e.g. Bldg A, 3rd Floor"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Building Name
                <input
                  value={locationModal.building_name}
                  onChange={(e) => setLocationModal({ ...locationModal, building_name: e.target.value })}
                  placeholder="e.g. Building A"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Floor Number
                <input
                  value={locationModal.floor_number}
                  onChange={(e) => setLocationModal({ ...locationModal, floor_number: e.target.value })}
                  placeholder="e.g. 3rd Floor"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Room / Department
                <input
                  value={locationModal.room_or_department}
                  onChange={(e) => setLocationModal({ ...locationModal, room_or_department: e.target.value })}
                  placeholder="e.g. Admin Office"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Status
                <select
                  value={locationModal.status}
                  onChange={(e) => setLocationModal({ ...locationModal, status: e.target.value as BranchStatus })}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
              <label className="font-semibold text-slate-700 sm:col-span-2">
                Specific Address
                <input
                  value={locationModal.specific_address}
                  onChange={(e) => setLocationModal({ ...locationModal, specific_address: e.target.value })}
                  placeholder="Loading bay, gate, suite, street address"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Latitude
                <input
                  type="number"
                  step="any"
                  value={locationModal.latitude}
                  onChange={(e) => setLocationModal({ ...locationModal, latitude: e.target.value })}
                  placeholder="Inherits branch if blank"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Longitude
                <input
                  type="number"
                  step="any"
                  value={locationModal.longitude}
                  onChange={(e) => setLocationModal({ ...locationModal, longitude: e.target.value })}
                  placeholder="Inherits branch if blank"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 font-mono"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={geocoding}
                onClick={() => void geocodeAddress(`${locationModal.specific_address || selectedBranch.branch_address}, ${selectedBranch.city_municipality}`, "location")}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {geocoding ? "Geocoding…" : "Geocode Address"}
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setLocationModal(null)} className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-600">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-lg bg-rose-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50">
                  {saving ? "Saving…" : "Save Location"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
