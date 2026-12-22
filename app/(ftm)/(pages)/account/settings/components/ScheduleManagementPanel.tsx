"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Plus, Save, Trash2 } from "lucide-react";
import { DEFAULT_DELIVERY_SCHEDULE, deliverySlotLabels, normalizeDeliverySchedule, type DeliveryScheduleConfig } from "../../../../lib/deliverySchedule";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const inputClass = "h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none focus:border-pink-400";

export default function ScheduleManagementPanel() {
  const [config, setConfig] = useState<DeliveryScheduleConfig>(DEFAULT_DELIVERY_SCHEDULE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/system-settings", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Unable to load schedule settings.");
      const setting = Array.isArray(body.settings) ? body.settings.find((row: { category?: string }) => row.category === "transportation") : null;
      if (active && setting?.config) setConfig(normalizeDeliverySchedule(setting.config));
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Unable to load schedule settings.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const save = async () => {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/system-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "transportation", config }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Unable to save delivery schedule.");
      setMessage("Schedule saved. The request calendar now reflects these settings.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save delivery schedule.");
    } finally {
      setSaving(false);
    }
  };

  const addHoliday = () => setConfig((current) => ({ ...current, holidays: [...current.holidays, { date: "", label: "Holiday" }] }));
  const generatedSlots = deliverySlotLabels({ ...config, blockedSlots: [] });

  return <section className="settings-soft-card rounded-[28px] border border-pink-100 bg-white/80 p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-pink-50 text-pink-700"><CalendarClock size={19} /></span><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-pink-700">FTM Admin Settings</p><h2 className="mt-1 text-lg font-black text-slate-900">Schedule Management</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">Set portal operating hours, slot length and capacity, holidays, and dates unavailable for delivery.</p></div></div>
      <button type="button" onClick={() => void save()} disabled={saving || loading} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-pink-500 to-rose-600 px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-60"><Save size={14} />{saving ? "Saving…" : "Save schedule"}</button>
    </div>
    {message && <p role="status" className="mt-4 rounded-xl bg-pink-50 px-3 py-2 text-xs font-semibold text-pink-800">{message}</p>}
    <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="grid gap-1.5 text-[11px] font-bold text-slate-600">Opens<input className={inputClass} type="time" value={config.startTime} onChange={(event) => setConfig({ ...config, startTime: event.target.value })} /></label>
      <label className="grid gap-1.5 text-[11px] font-bold text-slate-600">Closes<input className={inputClass} type="time" value={config.endTime} onChange={(event) => setConfig({ ...config, endTime: event.target.value })} /></label>
      <label className="grid gap-1.5 text-[11px] font-bold text-slate-600">Slot length<select className={inputClass} value={config.slotDurationMinutes} onChange={(event) => setConfig({ ...config, slotDurationMinutes: Number(event.target.value) })}>{[30, 60, 90, 120, 180, 240].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}</select></label>
      <label className="grid gap-1.5 text-[11px] font-bold text-slate-600">Bookings per slot<input className={inputClass} type="number" min={1} max={100} value={config.capacityPerSlot} onChange={(event) => setConfig({ ...config, capacityPerSlot: Number(event.target.value) })} /></label>
    </div>
    <fieldset className="mt-5"><legend className="text-[11px] font-bold text-slate-600">Operating days</legend><div className="mt-2 flex flex-wrap gap-2">{WEEKDAYS.map((day, index) => <label key={day} className={`cursor-pointer rounded-xl border px-3 py-2 text-[11px] font-bold ${config.operatingDays.includes(index) ? "border-pink-200 bg-pink-50 text-pink-800" : "border-slate-200 bg-white text-slate-500"}`}><input type="checkbox" className="sr-only" checked={config.operatingDays.includes(index)} onChange={(event) => setConfig({ ...config, operatingDays: event.target.checked ? [...config.operatingDays, index].sort() : config.operatingDays.filter((value) => value !== index) })} />{day}</label>)}</div></fieldset>
    <fieldset className="mt-5"><legend className="text-[11px] font-bold text-slate-600">Available delivery slots</legend><p className="mt-1 text-[10px] text-slate-500">Slots are generated from operating hours and slot length. Uncheck a slot to block it every operating day.</p><div className="mt-2 flex flex-wrap gap-2">{generatedSlots.length ? generatedSlots.map((slot) => { const available = !config.blockedSlots.includes(slot); return <label key={slot} className={`cursor-pointer rounded-xl border px-3 py-2 text-[10px] font-bold ${available ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-100 text-slate-500"}`}><input type="checkbox" className="sr-only" checked={available} onChange={(event) => setConfig({ ...config, blockedSlots: event.target.checked ? config.blockedSlots.filter((item) => item !== slot) : [...config.blockedSlots, slot] })} />{slot.replace("-", " – ")}</label>; }) : <span className="text-[10px] text-rose-600">Set valid opening and closing hours to create slots.</span>}</div></fieldset>
    <div className="mt-5 grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3"><div className="flex items-center justify-between"><div><h3 className="text-xs font-black text-slate-800">Holidays</h3><p className="mt-0.5 text-[10px] text-slate-500">Dates are unavailable for every delivery request.</p></div><button type="button" onClick={addHoliday} className="inline-flex items-center gap-1 rounded-lg border border-pink-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-pink-700"><Plus size={12} />Add holiday</button></div>
        <div className="mt-3 grid gap-2">{config.holidays.map((holiday, index) => <div key={`${index}-${holiday.date}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2"><input aria-label="Holiday date" className={inputClass} type="date" value={holiday.date} onChange={(event) => setConfig({ ...config, holidays: config.holidays.map((item, i) => i === index ? { ...item, date: event.target.value } : item) })} /><input aria-label="Holiday name" className={inputClass} value={holiday.label} onChange={(event) => setConfig({ ...config, holidays: config.holidays.map((item, i) => i === index ? { ...item, label: event.target.value } : item) })} /><button type="button" aria-label="Remove holiday" onClick={() => setConfig({ ...config, holidays: config.holidays.filter((_, i) => i !== index) })} className="rounded-lg px-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button></div>)}</div>
      </div>
      <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3"><h3 className="text-xs font-black text-slate-800">Blocked dates</h3><p className="mt-0.5 text-[10px] text-slate-500">Add one unavailable date per line (YYYY-MM-DD).</p><textarea aria-label="Blocked dates" className="mt-3 min-h-24 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs outline-none focus:border-pink-400" value={config.blockedDates.join("\n")} onChange={(event) => setConfig({ ...config, blockedDates: event.target.value.split(/\s+/).map((date) => date.trim()).filter(Boolean) })} placeholder="2026-12-24" /></div>
    </div>
  </section>;
}
