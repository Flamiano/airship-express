"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, ChevronDown, Loader2, MapPin, Search, X } from "lucide-react";
import {
  formatBranchLocationAddress,
  formatLocationDetail,
  resolveBranchLocationCoords,
  type BranchLocationRecord,
  type BranchLocationSelection,
  type BranchRecord,
} from "../../lib/branchLocations";

export interface BranchLocationSelectorProps {
  branchId?: string;
  locationId?: string;
  branchLabel?: string;
  locationLabel?: string;
  required?: boolean;
  compact?: boolean;
  disabled?: boolean;
  branches?: BranchRecord[];
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  onSelect: (selection: BranchLocationSelection) => void;
  className?: string;
}

export function BranchLocationSelector({
  branchId = "",
  locationId = "",
  branchLabel = "Branch",
  locationLabel = "Location",
  required = true,
  compact = false,
  disabled = false,
  branches: providedBranches,
  fetchImpl,
  onSelect,
  className = "",
}: BranchLocationSelectorProps) {
  const doFetch = fetchImpl ?? fetch;
  const containerRef = useRef<HTMLDivElement>(null);

  const [internalBranches, setInternalBranches] = useState<BranchRecord[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(!providedBranches);
  const [branchesError, setBranchesError] = useState("");

  const [locations, setLocations] = useState<BranchLocationRecord[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(false);
  const [locationsError, setLocationsError] = useState("");

  const [branchOpen, setBranchOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [branchQuery, setBranchQuery] = useState("");
  const [locationQuery, setLocationQuery] = useState("");

  const branches = providedBranches ?? internalBranches;

  const loadBranches = useCallback(async () => {
    if (providedBranches) return;
    setBranchesLoading(true);
    setBranchesError("");
    try {
      const res = await doFetch("/api/branches?status=active", { cache: "no-store" });
      const data = (await res.json()) as { branches?: BranchRecord[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Unable to load branches.");
      setInternalBranches(Array.isArray(data.branches) ? data.branches : []);
    } catch (err) {
      setBranchesError(err instanceof Error ? err.message : "Unable to load branches.");
    } finally {
      setBranchesLoading(false);
    }
  }, [doFetch, providedBranches]);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  const loadLocations = useCallback(
    async (targetBranchId: string) => {
      if (!targetBranchId) {
        setLocations([]);
        setLocationsError("");
        return;
      }
      setLocationsLoading(true);
      setLocationsError("");
      try {
        const res = await doFetch(
          `/api/branches/${encodeURIComponent(targetBranchId)}/locations?status=active`,
          { cache: "no-store" }
        );
        const data = (await res.json()) as { locations?: BranchLocationRecord[]; error?: string };
        if (!res.ok) throw new Error(data.error || "Unable to load locations.");
        setLocations(Array.isArray(data.locations) ? data.locations : []);
      } catch (err) {
        setLocationsError(err instanceof Error ? err.message : "Unable to load locations.");
        setLocations([]);
      } finally {
        setLocationsLoading(false);
      }
    },
    [doFetch]
  );

  useEffect(() => {
    void loadLocations(branchId);
  }, [branchId, loadLocations]);

  // Close menus on outside click or Escape key
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setBranchOpen(false);
        setLocationOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setBranchOpen(false);
        setLocationOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === branchId) || null,
    [branches, branchId]
  );
  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === locationId) || null,
    [locations, locationId]
  );

  const filteredBranches = useMemo(() => {
    const q = branchQuery.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter((b) =>
      [b.branch_code, b.branch_name, b.city_municipality, b.barangay, b.branch_address]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [branchQuery, branches]);

  const filteredLocations = useMemo(() => {
    const q = locationQuery.trim().toLowerCase();
    if (!q) return locations;
    return locations.filter((l) =>
      [l.location_name, l.building_name, l.floor_number, l.room_or_department, l.specific_address]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [locationQuery, locations]);

  const emitBranch = (branch: BranchRecord | null) => {
    setBranchOpen(false);
    setLocationOpen(false);
    setBranchQuery("");
    setLocationQuery("");
    const coords = resolveBranchLocationCoords(branch, null);
    // Reset selected location whenever branch changes
    onSelect({
      branchId: branch?.id || "",
      branch,
      locationId: "",
      location: null,
      resolvedLabel: branch ? branch.branch_name : "",
      resolvedAddress: branch ? branch.branch_address : "",
      latitude: coords.latitude,
      longitude: coords.longitude,
    });
  };

  const emitLocation = (location: BranchLocationRecord | null) => {
    setLocationOpen(false);
    setLocationQuery("");
    const branch = selectedBranch;
    const coords = resolveBranchLocationCoords(branch, location);
    onSelect({
      branchId: branch?.id || "",
      branch,
      locationId: location?.id || "",
      location,
      resolvedLabel: branch
        ? location
          ? `${branch.branch_name} — ${location.location_name}`
          : branch.branch_name
        : location?.location_name || "",
      resolvedAddress: formatBranchLocationAddress(branch, location),
      latitude: coords.latitude,
      longitude: coords.longitude,
    });
  };

  const triggerClass = compact
    ? "flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-2.5 text-left text-[11px] text-slate-900 transition hover:border-rose-300 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
    : "flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 text-left text-xs text-slate-900 shadow-inner transition hover:border-rose-300 focus:border-[#b80049] focus:outline-none focus:ring-2 focus:ring-rose-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400";

  const labelClass = compact
    ? "mb-0.5 block text-[10px] font-semibold text-slate-600"
    : "mb-1 block text-[11px] font-semibold text-slate-700";

  return (
    <div ref={containerRef} className={`grid gap-3 sm:grid-cols-2 ${className}`}>
      {/* Branch Dropdown */}
      <div className="relative">
        <label className={labelClass}>
          {branchLabel}
          {required ? " *" : ""}
        </label>
        <button
          type="button"
          disabled={disabled || branchesLoading}
          onClick={() => {
            setBranchOpen((prev) => !prev);
            setLocationOpen(false);
          }}
          aria-haspopup="listbox"
          aria-expanded={branchOpen}
          className={triggerClass}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {branchesLoading ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-400" />
            ) : (
              <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            )}
            <span className={`truncate ${selectedBranch ? "font-medium text-slate-900" : "text-slate-400"}`}>
              {branchesLoading
                ? "Loading branches…"
                : selectedBranch
                  ? `${selectedBranch.branch_name} (${selectedBranch.branch_code})`
                  : "Select branch (e.g. Manila HQ)"}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {selectedBranch && !disabled && (
              <span
                role="button"
                tabIndex={0}
                aria-label="Clear branch"
                onClick={(e) => {
                  e.stopPropagation();
                  emitBranch(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.stopPropagation();
                    emitBranch(null);
                  }
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </span>
        </button>

        {branchesError && <p className="mt-1 text-[10px] font-medium text-rose-600">{branchesError}</p>}

        {branchOpen && (
          <div className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-100 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={branchQuery}
                  onChange={(e) => setBranchQuery(e.target.value)}
                  placeholder="Search branch name, code, city…"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 outline-none focus:border-rose-400 focus:bg-white"
                />
              </div>
            </div>
            <ul role="listbox" className="max-h-56 overflow-y-auto py-1 text-xs">
              {filteredBranches.length === 0 ? (
                <li className="px-3 py-4 text-center text-[11px] text-slate-400">
                  No matching active branches found.
                </li>
              ) : (
                filteredBranches.map((b) => {
                  const active = b.id === branchId;
                  return (
                    <li key={b.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => emitBranch(b)}
                        className={`flex w-full flex-col gap-0.5 px-3 py-2 text-left transition ${
                          active ? "bg-rose-50 text-rose-900" : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">{b.branch_name}</span>
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                            {b.branch_code}
                          </span>
                        </div>
                        <span className="truncate text-[10px] text-slate-500">
                          {b.city_municipality}
                          {b.barangay ? ` · ${b.barangay}` : ""}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        )}
      </div>

      {/* Dependent Location Dropdown */}
      <div className="relative">
        <label className={labelClass}>
          {locationLabel}
          {required ? " *" : ""}
        </label>
        <button
          type="button"
          disabled={disabled || !branchId || locationsLoading}
          onClick={() => {
            setLocationOpen((prev) => !prev);
            setBranchOpen(false);
          }}
          aria-haspopup="listbox"
          aria-expanded={locationOpen}
          className={triggerClass}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {locationsLoading ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-400" />
            ) : (
              <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            )}
            <span className={`truncate ${selectedLocation ? "font-medium text-slate-900" : "text-slate-400"}`}>
              {!branchId
                ? "Select a branch first"
                : locationsLoading
                  ? "Loading locations…"
                  : selectedLocation
                    ? selectedLocation.location_name
                    : "Select location (e.g. Bldg A, 3rd Floor)"}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {selectedLocation && !disabled && (
              <span
                role="button"
                tabIndex={0}
                aria-label="Clear location"
                onClick={(e) => {
                  e.stopPropagation();
                  emitLocation(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.stopPropagation();
                    emitLocation(null);
                  }
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </span>
        </button>

        {locationsError && <p className="mt-1 text-[10px] font-medium text-rose-600">{locationsError}</p>}

        {locationOpen && branchId && (
          <div className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-100 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={locationQuery}
                  onChange={(e) => setLocationQuery(e.target.value)}
                  placeholder="Search building, floor, room, dept…"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 outline-none focus:border-rose-400 focus:bg-white"
                />
              </div>
            </div>
            <ul role="listbox" className="max-h-56 overflow-y-auto py-1 text-xs">
              {filteredLocations.length === 0 ? (
                <li className="px-3 py-4 text-center text-[11px] text-slate-400">
                  No active locations found for this branch.
                </li>
              ) : (
                filteredLocations.map((loc) => {
                  const active = loc.id === locationId;
                  const detail = formatLocationDetail(loc);
                  return (
                    <li key={loc.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => emitLocation(loc)}
                        className={`flex w-full flex-col gap-0.5 px-3 py-2 text-left transition ${
                          active ? "bg-rose-50 text-rose-900" : "hover:bg-slate-50"
                        }`}
                      >
                        <span className="truncate font-semibold">{loc.location_name}</span>
                        {detail && <span className="truncate text-[10px] text-slate-500">{detail}</span>}
                        {loc.specific_address && (
                          <span className="truncate text-[10px] text-slate-400">{loc.specific_address}</span>
                        )}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default BranchLocationSelector;
