import { isWithinMetroManila, normalizeMetroManilaCity, METRO_MANILA_CITIES } from "./metroManilaGeo";

export { METRO_MANILA_CITIES };

export type BranchStatus = "active" | "inactive";

export interface BranchRecord {
  id: string;
  branch_code: string;
  branch_name: string;
  branch_address: string;
  city_municipality: string;
  barangay: string;
  latitude: number | null;
  longitude: number | null;
  status: BranchStatus;
  created_at: string;
  updated_at: string;
}

export interface BranchLocationRecord {
  id: string;
  branch_id: string;
  location_name: string;
  building_name: string;
  floor_number: string;
  room_or_department: string;
  specific_address: string;
  latitude: number | null;
  longitude: number | null;
  status: BranchStatus;
  created_at: string;
  updated_at: string;
  branch?: Pick<BranchRecord, "id" | "branch_code" | "branch_name" | "city_municipality" | "barangay" | "status">;
}

export interface BranchWithLocations extends BranchRecord {
  locations?: BranchLocationRecord[];
  location_count?: number;
  active_location_count?: number;
}

export interface BranchInput {
  branch_code: string;
  branch_name: string;
  branch_address: string;
  city_municipality: string;
  barangay?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  status?: BranchStatus;
}

export interface BranchLocationInput {
  branch_id?: string;
  location_name: string;
  building_name?: string;
  floor_number?: string;
  room_or_department?: string;
  specific_address?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  status?: BranchStatus;
}

export interface BranchLocationSelection {
  branchId: string;
  branch: BranchRecord | null;
  locationId: string;
  location: BranchLocationRecord | null;
  resolvedLabel: string;
  resolvedAddress: string;
  latitude: number | null;
  longitude: number | null;
}

function cleanText(value: unknown, maxLen = 250): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, maxLen);
}

export function normalizeStatus(value: unknown, fallback: BranchStatus = "active"): BranchStatus {
  const s = String(value ?? "").trim().toLowerCase();
  if (s === "inactive" || s === "disabled" || s === "archived") return "inactive";
  if (s === "active" || s === "enabled") return "active";
  return fallback;
}

function parseCoordinate(
  value: unknown,
  min: number,
  max: number,
  label: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null || String(value).trim() === "") {
    return { ok: true, value: null };
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, error: `${label} must be a number between ${min} and ${max}.` };
  }
  return { ok: true, value: Number(num.toFixed(6)) };
}

export function normalizeBranchInput(
  raw: Record<string, unknown>,
  options: { partial?: boolean } = {}
): { ok: true; value: Partial<BranchRecord> } | { ok: false; error: string } {
  const partial = Boolean(options.partial);
  const out: Partial<BranchRecord> = {};

  if (!partial || raw.branch_code !== undefined || raw.code !== undefined) {
    const code = cleanText(raw.branch_code ?? raw.code, 40).toUpperCase();
    if (!code) return { ok: false, error: "Branch code is required." };
    out.branch_code = code;
  }

  if (!partial || raw.branch_name !== undefined || raw.name !== undefined) {
    const name = cleanText(raw.branch_name ?? raw.name, 160);
    if (!name) return { ok: false, error: "Branch name is required." };
    out.branch_name = name;
  }

  if (!partial || raw.branch_address !== undefined || raw.address !== undefined) {
    const address = cleanText(raw.branch_address ?? raw.address, 400);
    if (!address) return { ok: false, error: "Branch address is required." };
    out.branch_address = address;
  }

  if (!partial || raw.city_municipality !== undefined || raw.city !== undefined) {
    const city = cleanText(raw.city_municipality ?? raw.city, 120);
    if (!city) return { ok: false, error: "City/Municipality is required." };
    const ncrCity = normalizeMetroManilaCity(city);
    if (!ncrCity) return { ok: false, error: "City/Municipality must be within Metro Manila (NCR)." };
    out.city_municipality = ncrCity;
  }

  if (!partial || raw.barangay !== undefined) {
    out.barangay = cleanText(raw.barangay, 120);
  }

  if (!partial || raw.latitude !== undefined || raw.lat !== undefined) {
    const lat = parseCoordinate(raw.latitude ?? raw.lat, -90, 90, "Latitude");
    if (!lat.ok) return lat;
    out.latitude = lat.value;
  }

  if (!partial || raw.longitude !== undefined || raw.lng !== undefined) {
    const lng = parseCoordinate(raw.longitude ?? raw.lng, -180, 180, "Longitude");
    if (!lng.ok) return lng;
    out.longitude = lng.value;
  }

  if (out.latitude != null && out.longitude != null && !isWithinMetroManila(out.latitude, out.longitude)) {
    return { ok: false, error: "Branch coordinates must be within Metro Manila (NCR)." };
  }

  if (!partial || raw.status !== undefined) {
    out.status = normalizeStatus(raw.status, "active");
  }

  return { ok: true, value: out };
}

export function normalizeBranchLocationInput(
  raw: Record<string, unknown>,
  options: { partial?: boolean } = {}
): { ok: true; value: Partial<BranchLocationRecord> } | { ok: false; error: string } {
  const partial = Boolean(options.partial);
  const out: Partial<BranchLocationRecord> = {};

  if (raw.branch_id !== undefined || raw.branchId !== undefined) {
    const branchId = cleanText(raw.branch_id ?? raw.branchId, 120);
    if (branchId) out.branch_id = branchId;
  }

  if (!partial || raw.location_name !== undefined || raw.name !== undefined) {
    const name = cleanText(raw.location_name ?? raw.name, 160);
    if (!name) return { ok: false, error: "Location name is required." };
    out.location_name = name;
  }

  if (!partial || raw.building_name !== undefined || raw.building !== undefined) {
    out.building_name = cleanText(raw.building_name ?? raw.building, 120);
  }

  if (!partial || raw.floor_number !== undefined || raw.floor !== undefined) {
    out.floor_number = cleanText(raw.floor_number ?? raw.floor, 60);
  }

  if (!partial || raw.room_or_department !== undefined || raw.room !== undefined || raw.department !== undefined) {
    out.room_or_department = cleanText(raw.room_or_department ?? raw.room ?? raw.department, 160);
  }

  if (!partial || raw.specific_address !== undefined || raw.address !== undefined) {
    out.specific_address = cleanText(raw.specific_address ?? raw.address, 400);
  }

  if (!partial || raw.latitude !== undefined || raw.lat !== undefined) {
    const lat = parseCoordinate(raw.latitude ?? raw.lat, -90, 90, "Latitude");
    if (!lat.ok) return lat;
    out.latitude = lat.value;
  }

  if (!partial || raw.longitude !== undefined || raw.lng !== undefined) {
    const lng = parseCoordinate(raw.longitude ?? raw.lng, -180, 180, "Longitude");
    if (!lng.ok) return lng;
    out.longitude = lng.value;
  }

  if (out.latitude != null && out.longitude != null && !isWithinMetroManila(out.latitude, out.longitude)) {
    return { ok: false, error: "Location coordinates must be within Metro Manila (NCR)." };
  }

  if (!partial || raw.status !== undefined) {
    out.status = normalizeStatus(raw.status, "active");
  }

  return { ok: true, value: out };
}

export function formatLocationDetail(loc?: Partial<BranchLocationRecord> | null): string {
  if (!loc) return "";
  return [loc.building_name, loc.floor_number, loc.room_or_department]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

export function formatBranchLocationAddress(
  branch?: Partial<BranchRecord> | null,
  loc?: Partial<BranchLocationRecord> | null
): string {
  if (loc?.specific_address?.trim()) {
    const base = loc.specific_address.trim();
    const city = branch?.city_municipality?.trim() || "";
    if (city && !base.toLowerCase().includes(city.toLowerCase())) {
      return `${base}, ${city}`;
    }
    return base;
  }
  if (branch?.branch_address?.trim()) {
    const detail = formatLocationDetail(loc);
    return detail ? `${detail}, ${branch.branch_address.trim()}` : branch.branch_address.trim();
  }
  return "";
}

export function resolveBranchLocationCoords(
  branch?: Partial<BranchRecord> | null,
  loc?: Partial<BranchLocationRecord> | null
): { latitude: number | null; longitude: number | null } {
  const validCoord = (lat: unknown, lng: unknown) => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    return (
      lat != null &&
      lng != null &&
      Number.isFinite(nLat) &&
      Number.isFinite(nLng) &&
      !(nLat === 0 && nLng === 0)
    );
  };
  if (loc && validCoord(loc.latitude, loc.longitude)) {
    return { latitude: Number(loc.latitude), longitude: Number(loc.longitude) };
  }
  if (branch && validCoord(branch.latitude, branch.longitude)) {
    return { latitude: Number(branch.latitude), longitude: Number(branch.longitude) };
  }
  return { latitude: null, longitude: null };
}

const SEED_TIMESTAMP = "2026-12-20T00:00:00.000Z";

export const DEFAULT_SEED_BRANCHES: BranchRecord[] = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    branch_code: "MNL-HQ",
    branch_name: "Manila HQ (Binondo Hub)",
    branch_address: "Quintin Paredes St., Binondo, Manila, Metro Manila",
    city_municipality: "Manila",
    barangay: "Barangay 291 (Binondo)",
    latitude: 14.6019,
    longitude: 120.9749,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    branch_code: "MKT-BR",
    branch_name: "Makati Branch",
    branch_address: "Ayala Ave. cor. Paseo de Roxas, Bel-Air, Makati City",
    city_municipality: "Makati",
    barangay: "Bel-Air",
    latitude: 14.5547,
    longitude: 121.0244,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "10000000-0000-4000-8000-000000000003",
    branch_code: "QC-BR",
    branch_name: "Quezon City Branch",
    branch_address: "East Ave., Diliman / Cubao Corridor, Quezon City",
    city_municipality: "Quezon City",
    barangay: "Pinyahan",
    latitude: 14.6366,
    longitude: 121.0461,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "10000000-0000-4000-8000-000000000004",
    branch_code: "PSG-BR",
    branch_name: "Pasig Branch",
    branch_address: "A. Z. Avis Sr. Ext., Bagong Ilog / Ortigas, Pasig City",
    city_municipality: "Pasig",
    barangay: "Bagong Ilog",
    latitude: 14.5681,
    longitude: 121.0744,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "10000000-0000-4000-8000-000000000005",
    branch_code: "CAL-BR",
    branch_name: "Caloocan Branch",
    branch_address: "Rizal Ave. Ext., Grace Park / Monumento, Caloocan City",
    city_municipality: "Caloocan",
    barangay: "Barangay 73",
    latitude: 14.6572,
    longitude: 120.9841,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "10000000-0000-4000-8000-000000000006",
    branch_code: "TGG-BR",
    branch_name: "Taguig BGC Branch",
    branch_address: "High Street South Corporate Plaza, Fort Bonifacio, Taguig City",
    city_municipality: "Taguig",
    barangay: "Fort Bonifacio",
    latitude: 14.5495,
    longitude: 121.0489,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
];

export const DEFAULT_SEED_LOCATIONS: BranchLocationRecord[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    branch_id: "10000000-0000-4000-8000-000000000001",
    location_name: "Bldg A - Main Receiving Dock",
    building_name: "Building A",
    floor_number: "Ground Floor",
    room_or_department: "Central Receiving & Dispatch",
    specific_address: "Loading Bay 1-3, Quintin Paredes St., Binondo, Manila",
    latitude: 14.6019,
    longitude: 120.9749,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    branch_id: "10000000-0000-4000-8000-000000000001",
    location_name: "Bldg A - Admin & HR Office",
    building_name: "Building A",
    floor_number: "3rd Floor",
    room_or_department: "Administration / HRMS",
    specific_address: "Suite 301, Building A, Binondo, Manila",
    latitude: 14.60205,
    longitude: 120.97505,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000003",
    branch_id: "10000000-0000-4000-8000-000000000001",
    location_name: "Bldg B - Supply Chain Warehouse",
    building_name: "Building B",
    floor_number: "Ground Floor",
    room_or_department: "Supply Chain & Inventory",
    specific_address: "Warehouse Annex, Binondo, Manila",
    latitude: 14.60172,
    longitude: 120.97468,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000004",
    branch_id: "10000000-0000-4000-8000-000000000001",
    location_name: "Bldg A - Finance Core",
    building_name: "Building A",
    floor_number: "4th Floor",
    room_or_department: "Financial Management System",
    specific_address: "Suite 402, Building A, Binondo, Manila",
    latitude: 14.60212,
    longitude: 120.9751,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000005",
    branch_id: "10000000-0000-4000-8000-000000000002",
    location_name: "Tower 1 - Receiving Desk",
    building_name: "Tower 1",
    floor_number: "Ground Floor",
    room_or_department: "Operations & Parcel Desk",
    specific_address: "Paseo Entrance, Ayala Ave., Makati City",
    latitude: 14.5547,
    longitude: 121.0244,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000006",
    branch_id: "10000000-0000-4000-8000-000000000002",
    location_name: "Tower 1 - Executive & CRM Floor",
    building_name: "Tower 1",
    floor_number: "7th Floor",
    room_or_department: "Customer Relationship & Business Control",
    specific_address: "Unit 704, Ayala Ave., Makati City",
    latitude: 14.55485,
    longitude: 121.02455,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000007",
    branch_id: "10000000-0000-4000-8000-000000000003",
    location_name: "QC Hub - Dispatch Bay",
    building_name: "Main Hub Building",
    floor_number: "Ground Floor",
    room_or_department: "Fleet & Dispatch Staging",
    specific_address: "Gate 2, East Ave., Quezon City",
    latitude: 14.6366,
    longitude: 121.0461,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000008",
    branch_id: "10000000-0000-4000-8000-000000000003",
    location_name: "QC Hub - Supply Storage Room",
    building_name: "Main Hub Building",
    floor_number: "2nd Floor",
    room_or_department: "Regional Supply Stockroom",
    specific_address: "Room 205, East Ave., Quezon City",
    latitude: 14.63674,
    longitude: 121.04628,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000009",
    branch_id: "10000000-0000-4000-8000-000000000004",
    location_name: "Pasig Annex - Loading Dock",
    building_name: "Warehouse Annex",
    floor_number: "Ground Floor",
    room_or_department: "Freight Staging & Receiving",
    specific_address: "A. Z. Avis Sr. Ext., Bagong Ilog, Pasig City",
    latitude: 14.5681,
    longitude: 121.0744,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000010",
    branch_id: "10000000-0000-4000-8000-000000000004",
    location_name: "Pasig Annex - Branch Admin",
    building_name: "Office Wing",
    floor_number: "2nd Floor",
    room_or_department: "Branch Operations & Admin",
    specific_address: "Unit 202, Bagong Ilog, Pasig City",
    latitude: 14.56822,
    longitude: 121.07452,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000011",
    branch_id: "10000000-0000-4000-8000-000000000005",
    location_name: "Monumento Depot - Parcel Bay",
    building_name: "North Depot",
    floor_number: "Ground Floor",
    room_or_department: "Last-Mile Sorting & Receiving",
    specific_address: "Rizal Ave. Ext., Brgy. 73, Caloocan City",
    latitude: 14.6572,
    longitude: 120.9841,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000012",
    branch_id: "10000000-0000-4000-8000-000000000005",
    location_name: "Monumento Depot - Fleet Support",
    building_name: "North Depot",
    floor_number: "2nd Floor",
    room_or_department: "Fleet & Transportation Management",
    specific_address: "Room 201, Brgy. 73, Caloocan City",
    latitude: 14.65734,
    longitude: 120.98421,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000013",
    branch_id: "10000000-0000-4000-8000-000000000006",
    location_name: "BGC Plaza - Mailroom & Receiving",
    building_name: "High Street South Plaza",
    floor_number: "Basement 1",
    room_or_department: "Service Dock & Mailroom",
    specific_address: "Service Ramp B1, Fort Bonifacio, Taguig City",
    latitude: 14.5495,
    longitude: 121.0489,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000014",
    branch_id: "10000000-0000-4000-8000-000000000006",
    location_name: "BGC Plaza - Network Control",
    building_name: "High Street South Plaza",
    floor_number: "5th Floor",
    room_or_department: "Service Provider & Network Control",
    specific_address: "Unit 508, Fort Bonifacio, Taguig City",
    latitude: 14.54961,
    longitude: 121.04902,
    status: "active",
    created_at: SEED_TIMESTAMP,
    updated_at: SEED_TIMESTAMP,
  },
];
