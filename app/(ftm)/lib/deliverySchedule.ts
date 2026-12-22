export type DeliveryScheduleConfig = {
  operatingDays: number[];
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  capacityPerSlot: number;
  blockedSlots: string[];
  holidays: Array<{ date: string; label: string }>;
  blockedDates: string[];
};

export const DEFAULT_DELIVERY_SCHEDULE: DeliveryScheduleConfig = {
  operatingDays: [1, 2, 3, 4, 5, 6],
  startTime: "08:00",
  endTime: "17:00",
  slotDurationMinutes: 120,
  capacityPerSlot: 4,
  blockedSlots: [],
  holidays: [],
  blockedDates: [],
};

export function normalizeDeliverySchedule(value: unknown): DeliveryScheduleConfig {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const validTime = (v: unknown, fallback: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : fallback;
  const operatingDays = Array.isArray(raw.operatingDays)
    ? [...new Set(raw.operatingDays.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
    : DEFAULT_DELIVERY_SCHEDULE.operatingDays;
  const holidays = Array.isArray(raw.holidays)
    ? raw.holidays.flatMap((holiday) => {
        if (!holiday || typeof holiday !== "object") return [];
        const entry = holiday as Record<string, unknown>;
        const date = String(entry.date || "");
        return /^\d{4}-\d{2}-\d{2}$/.test(date) ? [{ date, label: String(entry.label || "Holiday").slice(0, 80) }] : [];
      })
    : [];
  const blockedDates = Array.isArray(raw.blockedDates)
    ? [...new Set(raw.blockedDates.map(String).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)))]
    : [];
  const blockedSlots = Array.isArray(raw.blockedSlots)
    ? [...new Set(raw.blockedSlots.map(String).filter((slot) => /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(slot)))]
    : [];
  const startTime = validTime(raw.startTime, DEFAULT_DELIVERY_SCHEDULE.startTime);
  const endTime = validTime(raw.endTime, DEFAULT_DELIVERY_SCHEDULE.endTime);
  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return {
    operatingDays,
    startTime: toMinutes(startTime) < toMinutes(endTime) ? startTime : DEFAULT_DELIVERY_SCHEDULE.startTime,
    endTime: toMinutes(startTime) < toMinutes(endTime) ? endTime : DEFAULT_DELIVERY_SCHEDULE.endTime,
    slotDurationMinutes: [30, 60, 90, 120, 180, 240].includes(Number(raw.slotDurationMinutes)) ? Number(raw.slotDurationMinutes) : DEFAULT_DELIVERY_SCHEDULE.slotDurationMinutes,
    capacityPerSlot: Number.isInteger(Number(raw.capacityPerSlot)) && Number(raw.capacityPerSlot) >= 1 && Number(raw.capacityPerSlot) <= 100 ? Number(raw.capacityPerSlot) : DEFAULT_DELIVERY_SCHEDULE.capacityPerSlot,
    blockedSlots,
    holidays,
    blockedDates,
  };
}

export function deliverySlotLabels(config: DeliveryScheduleConfig): string[] {
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const fmt = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  const slots: string[] = [];
  for (let start = minute(config.startTime); start + config.slotDurationMinutes <= minute(config.endTime); start += config.slotDurationMinutes) {
    slots.push(`${fmt(start)}-${fmt(start + config.slotDurationMinutes)}`);
  }
  return slots.filter((slot) => !config.blockedSlots.includes(slot));
}

export function manilaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
}
