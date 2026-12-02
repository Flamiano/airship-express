"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, Boxes, Check, ChevronDown, CircleAlert, Download, Edit3, Eye, Package, Plus, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import GlobalFooter from "../../../components/global/GlobalFooter";
import GlobalNavbar from "../../../components/global/GlobalNavbar";
import { fetchJson } from "../../../lib/api";
import { getCurrentRole, hasAppPermission } from "../../../lib/roleAccess";
import { useAutoDismissNotice } from "../../../lib/useAutoDismissNotice";

type SupplyRecord = Record<string, unknown> & {
  id: string | number;
  item_code?: string;
  item_name?: string;
  category?: string;
  unit?: string;
  current_stock?: number;
  minimum_stock?: number;
  quarantine_stock?: number;
  storage_location?: string | null;
  warehouse_storage_zone_id?: string | null;
  purchase_price?: number;
  supplier?: string | null;
  official_supplier_id?: string | null;
  description?: string | null;
  about?: string | null;
  status?: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
  updated_by?: string | null;
};
type Lookup = Record<string, unknown> & { id?: string | number; name?: string; zone_code?: string; label?: string };
type SupplyPayload = { items: SupplyRecord[]; zones: Lookup[]; suppliers: Lookup[]; lookupWarnings?: string[] };
type Filter = "all" | "available" | "low-stock" | "out-of-stock" | "reserved" | "quarantined" | "inactive";
type FormState = { item_code: string; item_name: string; category: string; unit: string; description: string; about: string; current_stock: string; minimum_stock: string; quarantine_stock: string; storage_location: string; warehouse_storage_zone_id: string; purchase_price: string; supplier: string; official_supplier_id: string; is_active: boolean };

const EMPTY_FORM: FormState = { item_code: "", item_name: "", category: "", unit: "pcs", description: "", about: "", current_stock: "0", minimum_stock: "0", quarantine_stock: "0", storage_location: "", warehouse_storage_zone_id: "", purchase_price: "0", supplier: "", official_supplier_id: "", is_active: true };
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const inputClass = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-2 focus:ring-rose-100";

function num(value: unknown) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; }
function text(value: unknown, fallback = "—") { const result = String(value ?? "").trim(); return result || fallback; }
function supplierOptionLabel(supplier: Lookup) { return text(supplier.name ?? supplier.supplier_name ?? supplier.company_name ?? supplier.official_name, String(supplier.id ?? "Supplier")); }
function supplierLabel(item: SupplyRecord, suppliers: Lookup[]) { const linked = suppliers.find((supplier) => String(supplier.id) === String(item.official_supplier_id)); return text(item.supplier, linked ? supplierOptionLabel(linked) : "Unassigned"); }
function zoneOptionLabel(zone: Lookup) { return text(zone.zone_code, text(zone.zone_name ?? zone.name, String(zone.id ?? "Zone"))); }
function zoneLabel(item: SupplyRecord, zones: Lookup[]) { const linked = zones.find((zone) => String(zone.id) === String(item.warehouse_storage_zone_id)); return text(item.storage_location, linked ? `${zoneOptionLabel(linked)}${linked.zone_name ? ` · ${linked.zone_name}` : ""}` : "Unassigned"); }
function stockStatus(item: SupplyRecord): "available" | "low-stock" | "out-of-stock" | "reserved" {
  const raw = String(item.status || "").toLowerCase().replaceAll("_", "-");
  if (["available", "low-stock", "out-of-stock", "reserved"].includes(raw)) return raw as "available" | "low-stock" | "out-of-stock" | "reserved";
  const stock = num(item.current_stock);
  return stock <= 0 ? "out-of-stock" : stock <= num(item.minimum_stock) ? "low-stock" : "available";
}
function statusLabel(status: string) { return ({ available: "Available", "low-stock": "Low stock", "out-of-stock": "Out of stock", reserved: "Reserved" } as Record<string, string>)[status] || status; }
function money(value: number) { return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 2 }).format(value); }
function dateLabel(value: unknown) { if (!value) return "—"; const date = new Date(String(value)); return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-PH", { day: "2-digit", month: "short", year: "numeric" }); }
function csvCell(value: unknown) { return `"${String(value ?? "").replaceAll('"', '""')}"`; }

function MetricCard({ title, value, hint, icon, selected, onClick, tone = "slate" }: { title: string; value: string | number; hint: string; icon: React.ReactNode; selected?: boolean; onClick?: () => void; tone?: "slate" | "emerald" | "amber" | "rose" }) {
  const iconTone = { slate: "bg-slate-100 text-slate-600", emerald: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-700", rose: "bg-rose-50 text-rose-700" }[tone];
  return <button type="button" onClick={onClick} className={`min-w-0 rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-rose-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${selected ? "border-rose-300 ring-2 ring-rose-100" : "border-slate-200"}`}><span className={`flex h-9 w-9 items-center justify-center rounded-lg ${iconTone}`}>{icon}</span><span className="mt-3 block text-xs font-semibold text-slate-500">{title}</span><span className="mt-1 block truncate text-2xl font-bold tracking-tight text-slate-950 tabular-nums">{value}</span><span className="mt-1 block truncate text-[11px] text-slate-500">{hint}</span></button>;
}

export default function FvmSupplyManagementPage() {
  const [items, setItems] = useState<SupplyRecord[]>([]);
  const [zones, setZones] = useState<Lookup[]>([]);
  const [suppliers, setSuppliers] = useState<Lookup[]>([]);
  const [lookupWarnings, setLookupWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useAutoDismissNotice(notice, setNotice, "");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [activeFilter, setActiveFilter] = useState("all");
  const [sortBy, setSortBy] = useState<keyof SupplyRecord>("item_name");
  const [sortDesc, setSortDesc] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState<SupplyRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SupplyRecord | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const role = getCurrentRole();
  const canCreate = hasAppPermission(role, "fvm", "create");
  const canUpdate = hasAppPermission(role, "fvm", "update");
  const canDelete = hasAppPermission(role, "fvm", "delete");

  const refresh = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const result = await fetchJson("/api/fvm/supplies", { cache: "no-store" }) as SupplyPayload;
      setItems(Array.isArray(result.items) ? result.items : []);
      setZones(Array.isArray(result.zones) ? result.zones : []);
      setSuppliers(Array.isArray(result.suppliers) ? result.suppliers : []);
      setLookupWarnings(Array.isArray(result.lookupWarnings) ? result.lookupWarnings : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load supply inventory.");
    } finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => { const timer = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(timer); }, [refresh]);

  const categories = useMemo(() => [...new Set(items.map((item) => text(item.category, "Uncategorized")))].sort((a, b) => a.localeCompare(b)), [items]);
  const supplierNames = useMemo(() => [...new Set(items.map((item) => supplierLabel(item, suppliers)))].sort((a, b) => a.localeCompare(b)), [items, suppliers]);
  const locations = useMemo(() => [...new Set(items.map((item) => zoneLabel(item, zones)))].sort((a, b) => a.localeCompare(b)), [items, zones]);

  const stats = useMemo(() => {
    const active = items.filter((item) => item.is_active !== false);
    const out = active.filter((item) => num(item.current_stock) <= 0);
    const low = active.filter((item) => num(item.current_stock) > 0 && stockStatus(item) === "low-stock");
    const available = active.filter((item) => num(item.current_stock) > 0 && stockStatus(item) === "available");
    const quarantine = active.reduce((sum, item) => sum + num(item.quarantine_stock), 0);
    const value = active.reduce((sum, item) => sum + num(item.current_stock) * num(item.purchase_price), 0);
    return { active: active.length, available: available.length, low: low.length, out: out.length, quarantine, value };
  }, [items]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const rows = items.filter((item) => {
      const status = stockStatus(item);
      if (filter === "available" && status !== "available") return false;
      if (filter === "low-stock" && status !== "low-stock") return false;
      if (filter === "out-of-stock" && status !== "out-of-stock") return false;
      if (filter === "reserved" && status !== "reserved") return false;
      if (filter === "quarantined" && num(item.quarantine_stock) <= 0) return false;
      if (filter === "inactive" && item.is_active !== false) return false;
      if (category !== "all" && text(item.category, "Uncategorized") !== category) return false;
      if (supplierFilter !== "all" && supplierLabel(item, suppliers) !== supplierFilter) return false;
      if (locationFilter !== "all" && zoneLabel(item, zones) !== locationFilter) return false;
      if (activeFilter === "active" && item.is_active === false) return false;
      if (activeFilter === "inactive" && item.is_active !== false) return false;
      if (term && ![item.item_code, item.item_name, item.category, supplierLabel(item, suppliers), zoneLabel(item, zones), item.unit].some((value) => String(value || "").toLowerCase().includes(term))) return false;
      return true;
    });
    return rows.sort((a, b) => {
      const av = a[sortBy]; const bv = b[sortBy];
      const compare = typeof av === "number" || typeof bv === "number" ? num(av) - num(bv) : String(av ?? "").localeCompare(String(bv ?? ""), undefined, { numeric: true, sensitivity: "base" });
      return sortDesc ? -compare : compare;
    });
  }, [items, suppliers, zones, query, filter, category, supplierFilter, locationFilter, activeFilter, sortBy, sortDesc]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visiblePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((visiblePage - 1) * pageSize, visiblePage * pageSize);

  const startCreate = () => { setEditing(null); setForm(EMPTY_FORM); setFormError(""); setFormOpen(true); };
  const startEdit = (item: SupplyRecord) => {
    setSelected(null); setEditing(item); setForm({ item_code: text(item.item_code, ""), item_name: text(item.item_name, ""), category: text(item.category, ""), unit: text(item.unit, "pcs"), description: text(item.description, ""), about: text(item.about, ""), current_stock: String(num(item.current_stock)), minimum_stock: String(num(item.minimum_stock)), quarantine_stock: String(num(item.quarantine_stock)), storage_location: text(item.storage_location, ""), warehouse_storage_zone_id: text(item.warehouse_storage_zone_id, ""), purchase_price: String(num(item.purchase_price)), supplier: text(item.supplier, ""), official_supplier_id: text(item.official_supplier_id, ""), is_active: item.is_active !== false });
    setFormError(""); setFormOpen(true);
  };
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (saving) return;
    setSaving(true); setFormError("");
    const payload = { ...form, current_stock: Number(form.current_stock), minimum_stock: Number(form.minimum_stock), quarantine_stock: Number(form.quarantine_stock), purchase_price: Number(form.purchase_price) };
    try {
      const result = await fetchJson(editing ? `/api/fvm/supplies/${encodeURIComponent(String(editing.id))}` : "/api/fvm/supplies", { method: editing ? "PATCH" : "POST", body: JSON.stringify(payload) }) as SupplyRecord;
      if (editing) setItems((current) => current.map((item) => item.id === editing.id ? result : item));
      else setItems((current) => [...current, result]);
      setFormOpen(false); setNotice(editing ? "Supply item updated." : "Supply item created.");
    } catch (reason) { setFormError(reason instanceof Error ? reason.message : "Unable to save supply item."); }
    finally { setSaving(false); }
  };
  const toggleActive = async (item: SupplyRecord) => {
    if (!canUpdate) return;
    try {
      const result = await fetchJson(`/api/fvm/supplies/${encodeURIComponent(String(item.id))}`, { method: "PATCH", body: JSON.stringify({ is_active: item.is_active === false }) }) as SupplyRecord;
      setItems((current) => current.map((row) => row.id === item.id ? result : row));
      setSelected(result); setNotice(item.is_active === false ? "Supply item reactivated." : "Supply item deactivated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to update active status."); }
  };
  const deleteItem = async (item: SupplyRecord) => {
    if (!canDelete || !window.confirm(`Delete ${text(item.item_name)} (${text(item.item_code)})? This may be blocked when related records exist.`)) return;
    try {
      await fetchJson(`/api/fvm/supplies/${encodeURIComponent(String(item.id))}`, { method: "DELETE" });
      setItems((current) => current.filter((row) => row.id !== item.id)); setSelected(null); setNotice("Supply item deleted.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to delete supply item."); }
  };
  const exportCsv = () => {
    const columns: Array<[string, (item: SupplyRecord) => unknown]> = [["Item Code", (item) => item.item_code], ["Item Name", (item) => item.item_name], ["Category", (item) => item.category], ["Current Stock", (item) => item.current_stock], ["Minimum Stock", (item) => item.minimum_stock], ["Unit", (item) => item.unit], ["Storage Location", (item) => zoneLabel(item, zones)], ["Supplier", (item) => supplierLabel(item, suppliers)], ["Purchase Price", (item) => item.purchase_price], ["Inventory Value", (item) => num(item.current_stock) * num(item.purchase_price)], ["Quarantine Stock", (item) => item.quarantine_stock], ["Status", (item) => statusLabel(stockStatus(item))], ["Active", (item) => item.is_active !== false ? "Yes" : "No"], ["Last Updated", (item) => item.updated_at]];
    const content = [columns.map(([heading]) => csvCell(heading)).join(","), ...filtered.map((item) => columns.map(([, value]) => csvCell(value(item))).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "ftm-supply-inventory.csv"; anchor.click(); URL.revokeObjectURL(url);
  };
  const setSort = (field: keyof SupplyRecord) => { if (sortBy === field) setSortDesc((value) => !value); else { setSortBy(field); setSortDesc(false); } };
  const resetFilters = () => { setQuery(""); setFilter("all"); setCategory("all"); setSupplierFilter("all"); setLocationFilter("all"); setActiveFilter("all"); };
  const setZone = (zoneId: string) => {
    const zone = zones.find((entry) => String(entry.id) === zoneId);
    const zoneCode = text(zone?.zone_code, "");
    setForm((current) => ({ ...current, warehouse_storage_zone_id: zoneId, storage_location: zoneCode || current.storage_location }));
  };
  const setOfficialSupplier = (supplierId: string) => {
    const supplier = suppliers.find((entry) => String(entry.id) === supplierId);
    setForm((current) => ({ ...current, official_supplier_id: supplierId, supplier: text(supplier?.name, current.supplier) }));
  };

  const categoryTotals = useMemo(() => {
    const result = new Map<string, { count: number; value: number }>();
    items.filter((item) => item.is_active !== false).forEach((item) => { const key = text(item.category, "Uncategorized"); const prev = result.get(key) || { count: 0, value: 0 }; result.set(key, { count: prev.count + 1, value: prev.value + num(item.current_stock) * num(item.purchase_price) }); });
    return [...result.entries()].sort((a, b) => b[1].value - a[1].value);
  }, [items]);
  const maxCategoryValue = Math.max(1, ...categoryTotals.map(([, value]) => value.value));
  const attention = useMemo(() => items.filter((item) => item.is_active !== false && (stockStatus(item) === "low-stock" || stockStatus(item) === "out-of-stock" || num(item.quarantine_stock) > 0)).slice(0, 6), [items]);

  const filterCards: Array<{ key: Filter; title: string; value: string | number; hint: string; icon: React.ReactNode; tone: "slate" | "emerald" | "amber" | "rose" }> = [
    { key: "all", title: "Active supply items", value: loading ? "—" : stats.active, hint: `${items.length} total records`, icon: <Boxes className="h-4 w-4" />, tone: "slate" },
    { key: "available", title: "Available items", value: loading ? "—" : stats.available, hint: "In stock and active", icon: <Check className="h-4 w-4" />, tone: "emerald" },
    { key: "low-stock", title: "Low stock", value: loading ? "—" : stats.low, hint: "At or near minimum", icon: <CircleAlert className="h-4 w-4" />, tone: "amber" },
    { key: "out-of-stock", title: "Out of stock", value: loading ? "—" : stats.out, hint: "No available units", icon: <ShieldAlert className="h-4 w-4" />, tone: "rose" },
  ];

  return <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900"><GlobalNavbar /><main className="mx-auto w-full max-w-[1580px] flex-1 space-y-5 px-4 py-5 sm:px-6 lg:px-8">
    <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end"><div><p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-rose-700"><Package className="h-4 w-4" /> Fleet &amp; Vehicle Management</p><h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">Supply Management</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">Manage warehouse supplies, inventory availability, stock levels, suppliers, and storage locations.</p></div><div className="flex flex-wrap gap-2"><button onClick={() => void refresh(true)} disabled={refreshing} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh</button><button onClick={exportCsv} disabled={!filtered.length} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700 disabled:opacity-50"><Download className="h-4 w-4" /> Export CSV</button>{canCreate && <button onClick={startCreate} className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2"><Plus className="h-4 w-4" /> Add Supply</button>}</div></header>
    {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span><button onClick={() => void refresh(true)} className="ml-auto shrink-0 font-semibold underline">Retry</button></div>}
    {lookupWarnings.map((warning) => <div role="status" key={warning} className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">{warning}</div>)}
    {notice && <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"><Check className="h-4 w-4" />{notice}</div>}
    <section aria-label="Inventory overview" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{filterCards.map(({ key, ...card }) => <MetricCard key={key} {...card} selected={filter === key} onClick={() => setFilter(key)} />)}</section>
    <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.72fr)]">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-bold text-slate-950">Inventory by category</h2><p className="mt-1 text-xs text-slate-500">Current stock value from active items</p></div><span className="rounded-lg bg-rose-50 p-2 text-rose-700"><Archive className="h-4 w-4" /></span></div>{loading ? <div className="mt-5 h-28 animate-pulse rounded-lg bg-slate-100" /> : categoryTotals.length ? <div className="mt-4 space-y-3">{categoryTotals.slice(0, 5).map(([name, data]) => <button key={name} onClick={() => setCategory(name)} className="group w-full text-left"><span className="mb-1 flex justify-between gap-3 text-xs"><span className="truncate font-medium text-slate-700 group-hover:text-rose-700">{name} <span className="text-slate-400">· {data.count}</span></span><span className="shrink-0 font-semibold tabular-nums text-slate-700">{money(data.value)}</span></span><span className="block h-1.5 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-rose-500 transition-all" style={{ width: `${Math.max(1, data.value / maxCategoryValue * 100)}%` }} /></span></button>)}</div> : <p className="py-10 text-center text-sm text-slate-500">No inventory data available.</p>}<div className="mt-4 flex flex-wrap gap-4 border-t border-slate-100 pt-3 text-xs text-slate-600"><span>Quarantined quantity <b className="ml-1 text-slate-900">{loading ? "—" : stats.quarantine.toLocaleString()}</b></span><span>Total inventory value <b className="ml-1 text-slate-900">{loading ? "—" : money(stats.value)}</b></span></div></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between"><div><h2 className="text-sm font-bold text-slate-950">Needs attention</h2><p className="mt-1 text-xs text-slate-500">Stock conditions from current inventory</p></div><span className="rounded-lg bg-amber-50 p-2 text-amber-700"><CircleAlert className="h-4 w-4" /></span></div>{loading ? <div className="mt-5 h-28 animate-pulse rounded-lg bg-slate-100" /> : attention.length ? <div className="mt-3 divide-y divide-slate-100">{attention.map((item) => <button key={item.id} onClick={() => setSelected(item)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-slate-50"><span className="min-w-0"><span className="block truncate text-xs font-semibold text-slate-800">{text(item.item_name)}</span><span className="block truncate text-[11px] text-slate-500">{text(item.item_code)} · {text(item.storage_location, "Location not set")}</span></span><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${stockStatus(item) === "out-of-stock" ? "bg-rose-50 text-rose-700" : stockStatus(item) === "low-stock" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{num(item.quarantine_stock) > 0 ? `${num(item.quarantine_stock)} quarantined` : statusLabel(stockStatus(item))}</span></button>)}</div> : <div className="py-10 text-center"><Check className="mx-auto h-5 w-5 text-emerald-600" /><p className="mt-2 text-xs font-medium text-slate-600">No active stock alerts.</p></div>}</div>
    </section>

    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="space-y-3 border-b border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-bold text-slate-950">Supply inventory</h2><p className="mt-0.5 text-xs text-slate-500">{loading ? "Loading records…" : `${filtered.length.toLocaleString()} matching ${filtered.length === 1 ? "item" : "items"}`}</p></div><button onClick={resetFilters} className="text-xs font-semibold text-slate-600 underline-offset-2 hover:text-rose-700 hover:underline">Reset filters</button></div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_repeat(4,minmax(140px,1fr))]"><label className="relative sm:col-span-2 xl:col-span-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search code, item, supplier, location…" className={`${inputClass} pl-9`} /></label><FilterSelect label="Category" value={category} options={categories} onChange={setCategory} /><FilterSelect label="Supplier" value={supplierFilter} options={supplierNames} onChange={setSupplierFilter} /><FilterSelect label="Location" value={locationFilter} options={locations} onChange={setLocationFilter} /><FilterSelect label="Record status" value={activeFilter} options={["active", "inactive"]} labels={["Active items", "Inactive items"]} onChange={setActiveFilter} /></div>
      <div className="flex flex-wrap gap-1.5">{([["all", "All items"], ["available", "Available"], ["low-stock", "Low stock"], ["out-of-stock", "Out of stock"], ["reserved", "Reserved"], ["quarantined", "Quarantined"], ["inactive", "Inactive"]] as Array<[Filter, string]>).map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filter === key ? "border-rose-700 bg-rose-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:text-rose-700"}`}>{label}{key === "quarantined" && <span className="ml-1 tabular-nums">{items.filter((item) => num(item.quarantine_stock) > 0).length}</span>}</button>)}</div></div>
      {loading ? <div className="space-y-2 p-4" aria-label="Loading inventory">{[0, 1, 2, 3, 4].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}</div> : !filtered.length ? <div className="px-5 py-16 text-center"><Package className="mx-auto h-8 w-8 text-slate-300" /><h3 className="mt-3 text-sm font-semibold text-slate-800">{items.length ? "No supplies match these filters" : "No supply records yet"}</h3><p className="mt-1 text-xs text-slate-500">{items.length ? "Try changing the search or filters." : "Add supply items to begin tracking warehouse inventory."}</p>{!items.length && canCreate && <button onClick={startCreate} className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-rose-700 px-3.5 text-xs font-semibold text-white hover:bg-rose-800"><Plus className="h-4 w-4" /> Add first supply</button>}</div> : <div className="overflow-x-auto"><table className="w-full min-w-[1250px] border-collapse text-left"><thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr>{([["item_code", "Item code"], ["item_name", "Supply item"], ["category", "Category"], ["current_stock", "Current stock"], ["minimum_stock", "Minimum"], ["storage_location", "Location"], ["supplier", "Supplier"], ["purchase_price", "Unit price"], ["status", "Stock status"], ["updated_at", "Updated"]] as Array<[keyof SupplyRecord, string]>).map(([field, label]) => <th key={field} className="whitespace-nowrap px-3 py-3"><button onClick={() => setSort(field)} className="inline-flex items-center gap-1 hover:text-slate-900">{label}{sortBy === field && <span aria-label={sortDesc ? "descending" : "ascending"}>{sortDesc ? "↓" : "↑"}</span>}</button></th>)}<th className="px-3 py-3">Value</th><th className="sticky right-0 bg-slate-50 px-3 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{pageRows.map((item) => { const status = stockStatus(item); return <tr key={item.id} className="group align-middle hover:bg-slate-50/80"><td className="whitespace-nowrap px-3 py-3 text-xs font-semibold text-slate-700">{text(item.item_code)}</td><td className="max-w-[220px] px-3 py-3"><button onClick={() => setSelected(item)} className="block max-w-full truncate text-left text-xs font-semibold text-slate-900 hover:text-rose-700">{text(item.item_name)}</button><span className="mt-0.5 block truncate text-[10px] text-slate-500">{item.is_active === false ? "Inactive" : text(item.unit, "Unit not set")}</span></td><td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{text(item.category, "Uncategorized")}</td><td className="whitespace-nowrap px-3 py-3 text-xs font-semibold tabular-nums text-slate-900">{num(item.current_stock).toLocaleString()} <span className="font-normal text-slate-500">{text(item.unit, "")}</span></td><td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-600">{num(item.minimum_stock).toLocaleString()}</td><td className="max-w-[145px] truncate px-3 py-3 text-xs text-slate-600">{zoneLabel(item, zones)}</td><td className="max-w-[145px] truncate px-3 py-3 text-xs text-slate-600">{supplierLabel(item, suppliers)}</td><td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-700">{money(num(item.purchase_price))}</td><td className="whitespace-nowrap px-3 py-3"><span className={`inline-flex rounded-full border px-2 py-1 text-[10px] font-semibold ${status === "available" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : status === "low-stock" ? "border-amber-200 bg-amber-50 text-amber-800" : status === "out-of-stock" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-sky-200 bg-sky-50 text-sky-700"}`}>{statusLabel(status)}</span>{num(item.quarantine_stock) > 0 && <span className="ml-1 inline-flex rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">Q {num(item.quarantine_stock)}</span>}</td><td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">{dateLabel(item.updated_at || item.created_at)}</td><td className="whitespace-nowrap px-3 py-3 text-xs font-semibold tabular-nums text-slate-800">{money(num(item.current_stock) * num(item.purchase_price))}</td><td className="sticky right-0 bg-white px-3 py-3 text-right group-hover:bg-slate-50"><div className="flex justify-end gap-1"><button onClick={() => setSelected(item)} aria-label={`View ${text(item.item_name)}`} title="View details" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"><Eye className="h-4 w-4" /></button>{canUpdate && <button onClick={() => startEdit(item)} aria-label={`Edit ${text(item.item_name)}`} title="Edit supply" className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Edit3 className="h-4 w-4" /></button>}</div></td></tr>; })}</tbody></table></div>}
      {!loading && filtered.length > 0 && <footer className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between"><span>Showing {(visiblePage - 1) * pageSize + 1}–{Math.min(visiblePage * pageSize, filtered.length)} of {filtered.length}</span><div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2">Rows <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} className="h-8 rounded-md border border-slate-300 bg-white px-2">{PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}</select></label><button disabled={visiblePage <= 1} onClick={() => setPage((value) => value - 1)} className="h-8 rounded-md border border-slate-300 px-3 font-semibold disabled:opacity-40">Previous</button><span className="tabular-nums">Page {visiblePage} of {pageCount}</span><button disabled={visiblePage >= pageCount} onClick={() => setPage((value) => value + 1)} className="h-8 rounded-md border border-slate-300 px-3 font-semibold disabled:opacity-40">Next</button></div></footer>}
    </section>
  </main><GlobalFooter />

  {formOpen && <div className="fixed inset-0 z-[1700] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setFormOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="supply-form-title" className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"><header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">FVM inventory</p><h2 id="supply-form-title" className="mt-1 text-lg font-bold text-slate-950">{editing ? "Edit supply item" : "Add supply"}</h2><p className="mt-1 text-xs text-slate-500">Changes are saved to the FTM inventory database.</p></div><button onClick={() => setFormOpen(false)} aria-label="Close form" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button></header><form onSubmit={(event) => void save(event)} className="min-h-0 space-y-5 overflow-y-auto p-5"><FormSection title="Basic information"><div className="grid gap-3 sm:grid-cols-2"><FormField label="Item code" required><input required maxLength={80} value={form.item_code} onChange={(event) => setForm({ ...form, item_code: event.target.value })} className={inputClass} placeholder="e.g. SUP-001" /></FormField><FormField label="Item name" required><input required maxLength={180} value={form.item_name} onChange={(event) => setForm({ ...form, item_name: event.target.value })} className={inputClass} placeholder="Supply name" /></FormField><FormField label="Category" required><input required list="supply-categories" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className={inputClass} placeholder="Parts, safety, packaging…" /><datalist id="supply-categories">{categories.map((entry) => <option key={entry} value={entry} />)}</datalist></FormField><FormField label="Unit" required><input required maxLength={40} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} className={inputClass} placeholder="pcs, box, liter" /></FormField><FormField label="Description"><textarea maxLength={600} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} rows={2} className={`${inputClass} h-auto py-2`} /></FormField><FormField label="About"><textarea maxLength={600} value={form.about} onChange={(event) => setForm({ ...form, about: event.target.value })} rows={2} className={`${inputClass} h-auto py-2`} /></FormField></div></FormSection><FormSection title="Stock and purchasing"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><FormField label="Current stock" required><input required type="number" min="0" step="any" value={form.current_stock} onChange={(event) => setForm({ ...form, current_stock: event.target.value })} className={inputClass} /></FormField><FormField label="Minimum stock" required><input required type="number" min="0" step="any" value={form.minimum_stock} onChange={(event) => setForm({ ...form, minimum_stock: event.target.value })} className={inputClass} /></FormField><FormField label="Quarantine stock"><input type="number" min="0" step="any" value={form.quarantine_stock} onChange={(event) => setForm({ ...form, quarantine_stock: event.target.value })} className={inputClass} /></FormField><FormField label="Purchase price"><input type="number" min="0" step="0.01" value={form.purchase_price} onChange={(event) => setForm({ ...form, purchase_price: event.target.value })} className={inputClass} /></FormField></div></FormSection><FormSection title="Storage and supplier"><div className="grid gap-3 sm:grid-cols-2"><FormField label="Warehouse zone"><select value={form.warehouse_storage_zone_id} onChange={(event) => setZone(event.target.value)} className={inputClass}><option value="">No zone selected</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{text(zone.zone_code, text(zone.name, String(zone.id)))}{zone.name ? ` · ${zone.name}` : ""}</option>)}</select></FormField><FormField label="Storage location"><input value={form.storage_location} onChange={(event) => setForm({ ...form, storage_location: event.target.value })} className={inputClass} placeholder="Aisle / rack / bin" /></FormField><FormField label="Official supplier"><select value={form.official_supplier_id} onChange={(event) => setOfficialSupplier(event.target.value)} className={inputClass}><option value="">No official supplier selected</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplierOptionLabel(supplier)}</option>)}</select></FormField><FormField label="Supplier name"><input value={form.supplier} onChange={(event) => setForm({ ...form, supplier: event.target.value })} className={inputClass} placeholder="Supplier" /></FormField></div></FormSection><label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked })} className="h-4 w-4 rounded border-slate-300 accent-rose-700" /> Active supply item</label>{formError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{formError}</p>}<footer className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setFormOpen(false)} className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button><button disabled={saving} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60">{saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving ? "Saving…" : editing ? "Save changes" : "Create supply"}</button></footer></form></section></div>}

  {selected && <div className="fixed inset-0 z-[1650] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}><section role="dialog" aria-modal="true" aria-labelledby="supply-detail-title" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"><header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">Supply detail</p><h2 id="supply-detail-title" className="mt-1 text-lg font-bold text-slate-950">{text(selected.item_name)}</h2><p className="mt-1 text-xs text-slate-500">{text(selected.item_code)} · {text(selected.category, "Uncategorized")}</p></div><button onClick={() => setSelected(null)} aria-label="Close details" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button></header><div className="overflow-y-auto p-5"><div className="grid gap-3 sm:grid-cols-3"><Detail label="Current stock" value={`${num(selected.current_stock).toLocaleString()} ${text(selected.unit, "")}`} /><Detail label="Minimum stock" value={`${num(selected.minimum_stock).toLocaleString()} ${text(selected.unit, "")}`} /><Detail label="Quarantine" value={`${num(selected.quarantine_stock).toLocaleString()} ${text(selected.unit, "")}`} /><Detail label="Stock status" value={statusLabel(stockStatus(selected))} /><Detail label="Inventory value" value={money(num(selected.current_stock) * num(selected.purchase_price))} /><Detail label="Purchase price" value={money(num(selected.purchase_price))} /><Detail label="Storage location" value={zoneLabel(selected, zones)} /><Detail label="Warehouse zone" value={zoneLabel(selected, zones)} /><Detail label="Supplier" value={supplierLabel(selected, suppliers)} /><Detail label="Active status" value={selected.is_active === false ? "Inactive" : "Active"} /><Detail label="Created" value={dateLabel(selected.created_at)} /><Detail label="Last updated" value={dateLabel(selected.updated_at)} /></div>{selected.description && <section className="mt-4 rounded-lg border border-slate-200 p-4"><h3 className="text-xs font-semibold text-slate-500">Description</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.description}</p></section>}{selected.about && <section className="mt-3 rounded-lg border border-slate-200 p-4"><h3 className="text-xs font-semibold text-slate-500">About</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selected.about}</p></section>}</div><footer className="flex flex-wrap justify-between gap-2 border-t border-slate-200 px-5 py-4"><div className="flex gap-2">{canUpdate && <button onClick={() => startEdit(selected)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"><Edit3 className="h-3.5 w-3.5" /> Edit</button>}{canUpdate && <button onClick={() => void toggleActive(selected)} className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">{selected.is_active === false ? "Reactivate" : "Deactivate"}</button>}</div><div className="flex gap-2">{canDelete && <button onClick={() => void deleteItem(selected)} className="h-9 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50">Delete</button>}<button onClick={() => setSelected(null)} className="h-9 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800">Close</button></div></footer></section></div>}
  </div>;
}

function FilterSelect({ label, value, options, onChange, labels }: { label: string; value: string; options: string[]; onChange: (value: string) => void; labels?: string[] }) { return <label className="relative"><span className="sr-only">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} appearance-none pr-8`}><option value="all">All {label.toLowerCase()}</option>{options.map((option, index) => <option key={option} value={option}>{labels?.[index] || option}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /></label>; }
function FormSection({ title, children }: { title: string; children: React.ReactNode }) { return <section><h3 className="mb-3 border-b border-slate-100 pb-2 text-xs font-bold uppercase tracking-wide text-slate-600">{title}</h3>{children}</section>; }
function FormField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) { return <label className="block min-w-0 space-y-1.5"><span className="block text-xs font-semibold text-slate-700">{label}{required && <span className="ml-1 text-rose-600">*</span>}</span>{children}</label>; }
function Detail({ label, value }: { label: string; value: string }) { return <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</p></div>; }
