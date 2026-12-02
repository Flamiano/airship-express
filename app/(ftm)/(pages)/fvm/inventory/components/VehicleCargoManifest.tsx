"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Clock3, Package, Plus, RefreshCw } from "lucide-react";
import { fetchJson } from "../../../../lib/api";
import type { InventoryRecord } from "./inventoryTypes";

type CargoPayload = { cargo_type: string; supply_storage_available: boolean; parcels: InventoryRecord[]; supply_items: InventoryRecord[]; supply_events: InventoryRecord[] };
const EMPTY: CargoPayload = { cargo_type: "", supply_storage_available: false, parcels: [], supply_items: [], supply_events: [] };
const CARGO_STATUS_LABEL: Record<string, string> = { pending: "Pending", loaded: "Loaded", in_transit: "In transit", delivered: "Delivered", issue: "Issue" };
const CARGO_STATUS_TONE: Record<string, string> = {
  pending: "bg-slate-100 text-slate-700", loaded: "bg-sky-100 text-sky-800", in_transit: "bg-indigo-100 text-indigo-800",
  delivered: "bg-emerald-100 text-emerald-800", issue: "bg-rose-100 text-rose-800",
};

function val(record: InventoryRecord, ...keys: string[]) {
  for (const key of keys) if (record[key] !== null && record[key] !== undefined && String(record[key]).trim()) return String(record[key]);
  return "";
}
function dateTime(value: unknown) {
  if (!value) return "Time not recorded";
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date.toLocaleString("en-PH", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Time not recorded";
}

export default function VehicleCargoManifest({ tripId, canUpdate }: { tripId: string; canUpdate: boolean }) {
  const [data, setData] = useState<CargoPayload>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [itemName, setItemName] = useState("");
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("unit");
  const [weightKg, setWeightKg] = useState("");
  const [receivingDepartment, setReceivingDepartment] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [notes, setNotes] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const result = await fetchJson(`/api/trips/${encodeURIComponent(tripId)}/cargo`, { cache: "no-store" }) as CargoPayload;
      setData({ cargo_type: result.cargo_type || "", supply_storage_available: result.supply_storage_available === true, parcels: Array.isArray(result.parcels) ? result.parcels : [], supply_items: Array.isArray(result.supply_items) ? result.supply_items : [], supply_events: Array.isArray(result.supply_events) ? result.supply_events : [] });
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load cargo details.");
    } finally { setLoading(false); }
  }, [tripId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    const interval = window.setInterval(() => void load(true), 30_000);
    return () => { window.clearTimeout(timer); window.clearInterval(interval); };
  }, [load]);

  async function addSupplyItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await fetchJson(`/api/trips/${encodeURIComponent(tripId)}/cargo`, { method: "POST", body: JSON.stringify({ item_name: itemName, description, quantity: Number(quantity), unit, weight_kg: weightKg || null, receiving_department: receivingDepartment, delivery_location: deliveryLocation, notes }) });
      setItemName(""); setDescription(""); setQuantity("1"); setUnit("unit"); setWeightKg(""); setReceivingDepartment(""); setDeliveryLocation(""); setNotes("");
      await load(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save supply item."); }
    finally { setSaving(false); }
  }

  async function updateSupplyStatus(itemId: string, status: string) {
    setSaving(true); setError("");
    try {
      await fetchJson(`/api/trips/${encodeURIComponent(tripId)}/cargo`, { method: "PATCH", body: JSON.stringify({ item_id: itemId, status }) });
      await load(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to update item status."); }
    finally { setSaving(false); }
  }

  return <section className="rounded-2xl border border-pink-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.03)]">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><Package className="h-4 w-4 text-pink-700" /><div><h3 className="text-xs font-black text-slate-900">Complete cargo manifest</h3><p className="mt-0.5 text-[10px] text-slate-500">Parcel records and itemized company supplies for this trip</p></div></div><button type="button" onClick={() => void load(true)} aria-label="Refresh cargo manifest" className="rounded-lg border border-pink-100 p-2 text-slate-500 hover:bg-pink-50"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /></button></div>
    {error && <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] text-amber-900"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />{error}</div>}
    {loading ? <div className="mt-3 h-20 animate-pulse rounded-xl bg-slate-50" /> : <>
      <div className="mt-4 flex items-center justify-between"><h4 className="text-[10px] font-black uppercase tracking-wide text-slate-600">Parcels</h4><span className="text-[9px] text-slate-400">{data.parcels.length} linked records</span></div>
      {data.parcels.length ? <div className="mt-2 space-y-2">{data.parcels.map((parcel) => <article key={String(parcel.id)} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-[10px] font-bold text-pink-700">{val(parcel, "tracking_number", "trackingNumber") || String(parcel.id)}</p><p className="mt-1 text-[11px] font-semibold text-slate-800">{val(parcel, "parcel_type", "parcelType") || "Parcel"}{val(parcel, "quantity", "package_count", "parcel_count") ? ` · Qty ${val(parcel, "quantity", "package_count", "parcel_count")}` : ""}</p></div><span className={`rounded-full px-2 py-1 text-[9px] font-bold capitalize ${CARGO_STATUS_TONE[String(parcel.status || "").toLowerCase()] || "bg-slate-100 text-slate-700"}`}>{String(parcel.status || "Status not recorded").replace(/[_-]+/g, " ")}</span></div>
        <div className="mt-2 grid gap-x-3 gap-y-1.5 text-[9px] sm:grid-cols-2"><p><span className="text-slate-400">Recipient:</span> <span className="text-slate-700">{val(parcel, "recipient_name", "recipientName") || "Not recorded"}</span></p><p><span className="text-slate-400">Type / weight:</span> <span className="text-slate-700">{val(parcel, "parcel_type", "parcelType") || "Not recorded"} · {Number(parcel.weight_kg ?? parcel.weightKg) || 0} kg</span></p><p className="sm:col-span-2"><span className="text-slate-400">Delivery address:</span> <span className="text-slate-700">{val(parcel, "delivery_address", "dropoff_location", "destination", "address") || "Not recorded"}</span></p>{val(parcel, "sender_name", "senderName") && <p><span className="text-slate-400">Sender:</span> <span className="text-slate-700">{val(parcel, "sender_name", "senderName")}</span></p>}{val(parcel, "notes") && <p className="sm:col-span-2"><span className="text-slate-400">Notes:</span> <span className="text-slate-700">{val(parcel, "notes")}</span></p>}<p><span className="text-slate-400">Last parcel update:</span> <span className="text-slate-700">{dateTime(parcel.updated_at || parcel.collected_at || parcel.received_at)}</span></p></div>
      </article>)}</div> : <p className="mt-2 rounded-lg bg-slate-50 p-3 text-[10px] text-slate-500">No parcel records are linked to this trip.</p>}

      {(data.cargo_type === "company_supply" || data.supply_items.length > 0) && <div>
      <div className="mt-5 flex items-center justify-between"><h4 className="text-[10px] font-black uppercase tracking-wide text-slate-600">Company supply items</h4><span className="text-[9px] text-slate-400">{data.supply_items.length} itemized lines</span></div>
      {!data.supply_storage_available && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10px] text-amber-900">The itemized supply tables are not installed yet. Apply migration <span className="font-mono">20261129_create_trip_supply_items.sql</span> to add and track supply lines.</p>}
      {data.supply_items.length ? <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-100">{data.supply_items.map((item) => {
        const itemId = String(item.id);
        const events = data.supply_events.filter((entry) => String(entry.supply_item_id) === itemId);
        const status = String(item.status || "pending").toLowerCase();
        return <article key={itemId} className="p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-[11px] font-bold text-slate-800">{val(item, "item_name")}</p><p className="mt-1 text-[10px] text-slate-600">{Number(item.quantity)} {val(item, "unit") || "unit"}{val(item, "description") ? ` · ${val(item, "description")}` : ""}{item.weight_kg != null ? ` · ${Number(item.weight_kg).toLocaleString()} kg` : " · Weight not recorded"}</p>{(val(item, "receiving_department") || val(item, "delivery_location")) && <p className="mt-1 text-[9px] text-slate-500">Deliver to {val(item, "receiving_department") || "Department not recorded"}{val(item, "delivery_location") ? ` · ${val(item, "delivery_location")}` : ""}</p>}{val(item, "notes") && <p className="mt-1 text-[9px] text-slate-500">{val(item, "notes")}</p>}</div>{canUpdate ? <select aria-label={`Update status for ${val(item, "item_name")}`} disabled={saving} value={status} onChange={(event) => void updateSupplyStatus(itemId, event.target.value)} className={`rounded-full border-0 px-2.5 py-1 text-[9px] font-bold ${CARGO_STATUS_TONE[status] || "bg-slate-100 text-slate-700"}`}><option value="pending">Pending</option><option value="loaded">Loaded</option><option value="in_transit">In transit</option><option value="delivered">Delivered</option><option value="issue">Issue</option></select> : <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${CARGO_STATUS_TONE[status] || "bg-slate-100 text-slate-700"}`}>{CARGO_STATUS_LABEL[status] || status}</span>}</div>
          {events.length > 0 && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[9px] text-slate-500"><span className="inline-flex items-center gap-1 font-semibold"><Clock3 className="h-3 w-3" />Status history</span>{events.map((event) => <span key={String(event.id)}>{CARGO_STATUS_LABEL[String(event.status)] || String(event.status)} · {dateTime(event.created_at)}{val(event, "remarks") ? ` · ${val(event, "remarks")}` : ""}</span>)}</div>}
        </article>;
      })}</div> : <p className="mt-2 rounded-lg bg-slate-50 p-3 text-[10px] text-slate-500">No structured supply items have been added to this trip.</p>}
      {canUpdate && data.cargo_type === "company_supply" && <form onSubmit={(event) => void addSupplyItem(event)} className="mt-3 rounded-xl border border-dashed border-pink-200 bg-pink-50/30 p-3">
        <p className="text-[10px] font-bold text-slate-700">Add itemized supply</p><div className="mt-2 grid gap-2 sm:grid-cols-2"><input required maxLength={160} value={itemName} onChange={(event) => setItemName(event.target.value)} placeholder="Item name" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Description / size" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input required min="0.001" step="0.001" type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} aria-label="Quantity" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input required maxLength={40} value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="Unit" aria-label="Unit" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input min="0" step="0.001" type="number" value={weightKg} onChange={(event) => setWeightKg(event.target.value)} placeholder="Weight kg (optional)" aria-label="Weight in kilograms" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input maxLength={120} value={receivingDepartment} onChange={(event) => setReceivingDepartment(event.target.value)} placeholder="Receiving department" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input maxLength={300} value={deliveryLocation} onChange={(event) => setDeliveryLocation(event.target.value)} placeholder="Drop-off location / stop" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /><input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Handling or delivery notes" className="rounded-lg border border-slate-200 px-2.5 py-2 text-[10px]" /></div><button type="submit" disabled={saving || !itemName.trim()} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-pink-700 disabled:opacity-50"><Plus className="h-3 w-3" />{saving ? "Saving…" : "Add supply item"}</button>
      </form>}
      </div>}
    </>}
  </section>;
}
