"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Box, CheckCircle2, Info, Package, RotateCcw } from "lucide-react";
import type {
  FvmCargoManifestItem,
  FvmVehicleCargoSnapshot,
  FvmVisualVehicleKind,
} from "../../../../lib/fvmCargoMonitoring";

type Props = {
  plateNumber: string;
  vehicleType: string;
  visualKind: FvmVisualVehicleKind;
  cargo: FvmVehicleCargoSnapshot;
  selectedItemId: string | null;
  onSelectItem: (item: FvmCargoManifestItem) => void;
};

type IsoBoxSlot = {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
};

const MAX_RENDERED_SLOTS = 24;

function buildIsoGridSlots(
  originX: number,
  originY: number,
  cols: number,
  rows: number,
  maxLayers: number,
  stepX: number,
  stepY: number,
  boxW: number,
  boxD: number,
  boxH: number
): IsoBoxSlot[] {
  const slots: IsoBoxSlot[] = [];
  for (let layer = 0; layer < maxLayers; layer += 1) {
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const x = originX + c * stepX - r * (boxD * 0.62);
        const y = originY + c * (stepX * 0.42) + r * stepY - layer * (boxH + 2);
        slots.push({ x, y, w: boxW, d: boxD, h: boxH });
        if (slots.length >= MAX_RENDERED_SLOTS) return slots;
      }
    }
  }
  return slots;
}

function getBoxColors(item: FvmCargoManifestItem, selected: boolean) {
  if (selected) {
    return { top: "#ec4899", left: "#be185d", right: "#db2777", stroke: "#831843" };
  }
  if (item.state === "delivered") {
    return { top: "#d1fae5", left: "#34d399", right: "#6ee7b7", stroke: "#059669" };
  }
  if (item.state === "returned") {
    return { top: "#ffe4e6", left: "#fb7185", right: "#fda4af", stroke: "#e11d48" };
  }
  if (item.state === "failed") {
    return { top: "#fee2e2", left: "#ef4444", right: "#f87171", stroke: "#b91c1c" };
  }
  if (item.state === "pending") {
    return { top: "#f1f5f9", left: "#cbd5e1", right: "#e2e8f0", stroke: "#94a3b8" };
  }
  // Loaded / In Vehicle
  if (item.kind === "supply") {
    return { top: "#fce7f3", left: "#db2777", right: "#f472b6", stroke: "#9d174d" };
  }
  if (item.isFragileOrSpecial) {
    return { top: "#fef3c7", left: "#d97706", right: "#fbbf24", stroke: "#b45309" };
  }
  return { top: "#fde2f0", left: "#be185d", right: "#f472b6", stroke: "#9d174d" };
}

function IsoCargoBlock({
  slot,
  item,
  selected,
  onClick,
  onHover,
  onLeave,
}: {
  slot: IsoBoxSlot;
  item: FvmCargoManifestItem;
  selected: boolean;
  onClick: () => void;
  onHover: (item: FvmCargoManifestItem) => void;
  onLeave: () => void;
}) {
  const { x, y, w, d, h } = slot;
  const dx = w;
  const dy = w * 0.42;
  const rx = -d * 0.62;
  const ry = d * 0.36;

  // Bottom origin (x, y) is the front-bottom-left corner
  const topLeft = [x, y - h] as const;
  const topFront = [x + dx, y + dy - h] as const;
  const topRight = [x + dx + rx, y + dy + ry - h] as const;
  const topBack = [x + rx, y + ry - h] as const;
  const botFront = [x + dx, y + dy] as const;
  const botRight = [x + dx + rx, y + dy + ry] as const;
  const botLeft = [x, y] as const;

  const colors = getBoxColors(item, selected);
  const opacity = item.state === "pending" ? 0.65 : item.state === "delivered" ? 0.52 : 1;
  const dashed = item.state === "pending";

  const pts = (coords: ReadonlyArray<readonly [number, number]>) =>
    coords.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" ");

  const labelX = (topLeft[0] + topRight[0]) / 2;
  const labelY = (topLeft[1] + topRight[1]) / 2;

  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${item.displayRef} ${item.title} (${item.state})`}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      onMouseEnter={() => onHover(item)}
      onMouseLeave={onLeave}
      className="cursor-pointer transition-opacity focus:outline-none"
      style={{ opacity }}
    >
      {/* Top face */}
      <polygon
        points={pts([topLeft, topFront, topRight, topBack])}
        fill={colors.top}
        stroke={colors.stroke}
        strokeWidth={selected ? 1.8 : 0.9}
        strokeDasharray={dashed ? "3 2" : undefined}
      />
      {/* Left front face */}
      <polygon
        points={pts([topLeft, topFront, botFront, botLeft])}
        fill={colors.left}
        stroke={colors.stroke}
        strokeWidth={selected ? 1.8 : 0.9}
        strokeDasharray={dashed ? "3 2" : undefined}
      />
      {/* Right side face */}
      <polygon
        points={pts([topFront, topRight, botRight, botFront])}
        fill={colors.right}
        stroke={colors.stroke}
        strokeWidth={selected ? 1.8 : 0.9}
        strokeDasharray={dashed ? "3 2" : undefined}
      />
      {/* Tape / pallet detail line on top */}
      <line
        x1={(topLeft[0] + topBack[0]) / 2}
        y1={(topLeft[1] + topBack[1]) / 2}
        x2={(topFront[0] + topRight[0]) / 2}
        y2={(topFront[1] + topRight[1]) / 2}
        stroke={item.kind === "supply" ? "#ffffff" : "rgba(255,255,255,0.65)"}
        strokeWidth={1.2}
      />
      {/* Fragile dot indicator */}
      {item.isFragileOrSpecial && (
        <circle cx={labelX} cy={labelY} r={3} fill="#b45309" stroke="#ffffff" strokeWidth={0.9} />
      )}
    </g>
  );
}

function getVehicleBayConfig(kind: FvmVisualVehicleKind) {
  switch (kind) {
    case "motorcycle":
      return {
        label: "Motorcycle Top Box & Rack",
        cols: 3,
        rows: 2,
        maxLayers: 2,
        originX: 185,
        originY: 136,
        stepX: 20,
        stepY: 10,
        boxW: 16,
        boxD: 15,
        boxH: 13,
      };
    case "car":
      return {
        label: "Vehicle Rear Cargo Trunk",
        cols: 3,
        rows: 2,
        maxLayers: 2,
        originX: 168,
        originY: 156,
        stepX: 24,
        stepY: 11,
        boxW: 20,
        boxD: 17,
        boxH: 14,
      };
    case "l300":
      return {
        label: "L300 Aluminum Cargo Bay",
        cols: 4,
        rows: 2,
        maxLayers: 3,
        originX: 146,
        originY: 154,
        stepX: 27,
        stepY: 12,
        boxW: 23,
        boxD: 18,
        boxH: 17,
      };
    case "van":
      return {
        label: "Delivery Van Cargo Bay",
        cols: 4,
        rows: 2,
        maxLayers: 3,
        originX: 146,
        originY: 158,
        stepX: 26,
        stepY: 12,
        boxW: 22,
        boxD: 18,
        boxH: 16,
      };
    case "truck":
    default:
      return {
        label: "Box Truck Cargo Container",
        cols: 4,
        rows: 2,
        maxLayers: 3,
        originX: 120,
        originY: 148,
        stepX: 30,
        stepY: 13,
        boxW: 26,
        boxD: 21,
        boxH: 19,
      };
  }
}

function VehicleShell({ kind }: { kind: FvmVisualVehicleKind }) {
  if (kind === "motorcycle") {
    return (
      <g>
        {/* Ground shadow */}
        <ellipse cx="220" cy="212" rx="115" ry="18" fill="rgba(190,24,93,0.08)" />
        {/* Wheels */}
        <ellipse cx="145" cy="196" rx="20" ry="20" fill="#1e293b" stroke="#0f172a" strokeWidth="2" />
        <ellipse cx="145" cy="196" rx="9" ry="9" fill="#f8fafc" />
        <ellipse cx="290" cy="198" rx="21" ry="21" fill="#1e293b" stroke="#0f172a" strokeWidth="2" />
        <ellipse cx="290" cy="198" rx="9" ry="9" fill="#f8fafc" />
        {/* Frame & body */}
        <path d="M145 196 L186 168 L255 166 L290 198" fill="none" stroke="#be185d" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M250 166 L278 134 L298 138 L292 178 Z" fill="#fff1f7" stroke="#be185d" strokeWidth="1.5" />
        {/* Seat */}
        <path d="M196 156 L248 156 L252 167 L192 167 Z" fill="#334155" />
        {/* Handlebar */}
        <path d="M278 134 L270 116 M270 116 L286 112" stroke="#1e293b" strokeWidth="4" strokeLinecap="round" />
        {/* Open Cargo Top Box */}
        <polygon points="150,152 246,152 246,102 150,102" fill="#fff7fb" stroke="#db2777" strokeWidth="1.6" />
        <polygon points="150,152 126,136 126,86 150,102" fill="#fce7f3" stroke="#db2777" strokeWidth="1.6" />
        <polygon points="126,86 222,86 246,102 150,102" fill="none" stroke="#ec4899" strokeWidth="1.2" strokeDasharray="4 3" />
        {/* Open lid */}
        <polygon points="126,86 222,86 210,54 114,54" fill="#fbcfe8" fillOpacity="0.65" stroke="#be185d" strokeWidth="1.4" />
        {/* Rack floor */}
        <polygon points="150,152 246,152 222,136 126,136" fill="#ffffff" stroke="#f472b6" strokeWidth="1" />
      </g>
    );
  }

  if (kind === "car") {
    return (
      <g>
        <ellipse cx="220" cy="212" rx="145" ry="18" fill="rgba(190,24,93,0.08)" />
        {/* Wheels */}
        <circle cx="136" cy="196" r="18" fill="#1e293b" />
        <circle cx="136" cy="196" r="8" fill="#f1f5f9" />
        <circle cx="296" cy="196" r="18" fill="#1e293b" />
        <circle cx="296" cy="196" r="8" fill="#f1f5f9" />
        {/* Lower chassis */}
        <path d="M98 190 L110 144 L236 144 L268 112 L316 116 L342 152 L348 190 Z" fill="#fff7fb" stroke="#db2777" strokeWidth="1.6" />
        {/* Pink side accent */}
        <rect x="114" y="166" width="218" height="10" rx="3" fill="#ec4899" fillOpacity="0.22" />
        {/* Cabin windshield */}
        <polygon points="246,144 270,118 308,120 330,146" fill="#e0f2fe" stroke="#64748b" strokeWidth="1" />
        {/* Open rear trunk floor cutaway */}
        <polygon points="116,146 232,146 218,176 102,176" fill="#ffffff" stroke="#f472b6" strokeWidth="1.2" />
        {/* Open hatchback door */}
        <polygon points="116,146 210,146 188,82 94,88" fill="#fbcfe8" fillOpacity="0.55" stroke="#be185d" strokeWidth="1.5" />
      </g>
    );
  }

  if (kind === "l300" || kind === "van") {
    return (
      <g>
        <ellipse cx="220" cy="214" rx="158" ry="20" fill="rgba(190,24,93,0.08)" />
        {/* Back floor & wall */}
        <polygon points="94,166 246,166 286,192 134,192" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.2" />
        <polygon points="94,86 246,86 246,166 94,166" fill="#fff1f7" stroke="#f472b6" strokeWidth="1.3" />
        <polygon points="94,86 134,112 134,192 94,166" fill="#fce7f3" stroke="#db2777" strokeWidth="1.3" />
        {/* Roof cutaway rim */}
        <polygon points="94,86 246,86 286,112 134,112" fill="#ffffff" fillOpacity="0.35" stroke="#ec4899" strokeWidth="1.3" strokeDasharray="5 3" />
        {/* Cab front */}
        <path
          d={
            kind === "l300"
              ? "M246 96 L310 96 L336 136 L342 188 L246 188 Z"
              : "M246 92 L298 92 L344 134 L348 188 L246 188 Z"
          }
          fill="#ffffff"
          stroke="#db2777"
          strokeWidth="1.6"
        />
        {/* Windshield */}
        <polygon
          points={
            kind === "l300"
              ? "M264 106 L306 106 L326 138 L264 138"
              : "M262 104 L296 104 L330 138 L262 138"
          }
          fill="#e0f2fe"
          stroke="#94a3b8"
          strokeWidth="1.1"
        />
        {/* Side accent stripe */}
        <polygon points="248,158 342,158 342,168 248,168" fill="#c2185b" fillOpacity="0.8" />
        {/* Rear door frame */}
        <polygon points="134,192 94,166 72,180 112,206" fill="#fbcfe8" fillOpacity="0.55" stroke="#be185d" strokeWidth="1.2" />
        {/* Wheels */}
        <circle cx="156" cy="196" r="19" fill="#1e293b" />
        <circle cx="156" cy="196" r="8" fill="#f1f5f9" />
        <circle cx="308" cy="196" r="19" fill="#1e293b" />
        <circle cx="308" cy="196" r="8" fill="#f1f5f9" />
      </g>
    );
  }

  // Box Truck
  return (
    <g>
      <ellipse cx="222" cy="216" rx="178" ry="20" fill="rgba(190,24,93,0.09)" />
      {/* Cargo container floor (wooden pallet deck) */}
      <polygon points="74,162 246,162 288,190 116,190" fill="#fef3c7" stroke="#d97706" strokeWidth="1.1" />
      {/* Deck slats */}
      {[104, 134, 164, 194, 224].map((sx) => (
        <line key={sx} x1={sx} y1={162} x2={sx + 42} y2={190} stroke="#f59e0b" strokeWidth="0.7" strokeOpacity="0.5" />
      ))}
      {/* Back interior wall */}
      <polygon points="74,64 246,64 246,162 74,162" fill="#fff5fa" stroke="#db2777" strokeWidth="1.5" />
      {/* Left cutaway wall */}
      <polygon points="74,64 116,92 116,190 74,162" fill="#fce7f3" stroke="#db2777" strokeWidth="1.5" />
      {/* Top open rim */}
      <polygon points="74,64 246,64 288,92 116,92" fill="#ffffff" fillOpacity="0.28" stroke="#ec4899" strokeWidth="1.3" strokeDasharray="5 3" />
      {/* Branding stripe on back wall */}
      <rect x="86" y="76" width="146" height="14" rx="4" fill="#c2185b" fillOpacity="0.12" />
      <text x="159" y="86" textAnchor="middle" fontSize="8" fontWeight="800" fill="#9d174d" letterSpacing="1.2">
        AIRSHIP EXPRESS
      </text>
      {/* Truck chassis & cab */}
      <rect x="246" y="176" width="104" height="14" rx="3" fill="#334155" />
      <path d="M254 96 L318 96 L348 134 L354 188 L254 188 Z" fill="#ffffff" stroke="#be185d" strokeWidth="1.6" />
      <polygon points="274,106 314,106 336,136 274,136" fill="#e0f2fe" stroke="#94a3b8" strokeWidth="1.1" />
      <rect x="256" y="156" width="96" height="10" fill="#c2185b" />
      {/* Open rear ramp */}
      <polygon points="74,162 116,190 92,208 50,180" fill="#fbcfe8" fillOpacity="0.6" stroke="#be185d" strokeWidth="1.2" />
      {/* Wheels */}
      <circle cx="144" cy="198" r="20" fill="#1e293b" />
      <circle cx="144" cy="198" r="8" fill="#f1f5f9" />
      <circle cx="188" cy="198" r="20" fill="#1e293b" />
      <circle cx="188" cy="198" r="8" fill="#f1f5f9" />
      <circle cx="316" cy="198" r="20" fill="#1e293b" />
      <circle cx="316" cy="198" r="8" fill="#f1f5f9" />
    </g>
  );
}

export default function VehicleCargoVisualizer({
  plateNumber,
  vehicleType,
  visualKind,
  cargo,
  selectedItemId,
  onSelectItem,
}: Props) {
  const [showAllStates, setShowAllStates] = useState(false);
  const [hoveredItem, setHoveredItem] = useState<FvmCargoManifestItem | null>(null);

  const bay = useMemo(() => getVehicleBayConfig(visualKind), [visualKind]);
  const slots = useMemo(
    () =>
      buildIsoGridSlots(
        bay.originX,
        bay.originY,
        bay.cols,
        bay.rows,
        bay.maxLayers,
        bay.stepX,
        bay.stepY,
        bay.boxW,
        bay.boxD,
        bay.boxH
      ),
    [bay]
  );

  const displayedItems = useMemo(() => {
    const ordered = [...cargo.items].sort((a, b) => {
      const rank = { loaded: 0, pending: 1, returned: 2, failed: 3, delivered: 4 } as const;
      return rank[a.state] - rank[b.state];
    });
    if (showAllStates) return ordered;
    return ordered.filter((item) => item.state === "loaded" || item.state === "pending");
  }, [cargo.items, showAllStates]);

  const visibleSlice = displayedItems.slice(0, MAX_RENDERED_SLOTS);
  const overflowCount = Math.max(0, displayedItems.length - visibleSlice.length);

  const utilWidth = cargo.utilizationPct != null ? Math.min(100, Math.max(0, cargo.utilizationPct)) : 0;
  const activeWeightLabel =
    cargo.remainingWeightKg != null
      ? `${cargo.remainingWeightKg.toLocaleString()} kg remaining`
      : cargo.recordedWeightKg != null
        ? `${cargo.recordedWeightKg.toLocaleString()} kg recorded`
        : "Weight not recorded";

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-pink-100 bg-white shadow-[0_10px_28px_rgba(236,72,153,0.06)]">
      {/* Visualizer Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pink-100 bg-[#fffafd] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#c2185b]">
              <Box className="h-3 w-3" />
              Recorded Cargo Load
            </span>
            <span className="text-[10px] font-semibold text-slate-500">
              {plateNumber} · {vehicleType}
            </span>
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500">
            <Info className="h-3 w-3 shrink-0 text-pink-500" />
            Derived from Supabase &amp; Driver App updates · Not a live camera feed
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAllStates((prev) => !prev)}
          className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold transition ${
            showAllStates
              ? "border-[#c2185b] bg-[#c2185b] text-white"
              : "border-pink-200 bg-white text-[#c2185b] hover:bg-pink-50"
          }`}
        >
          {showAllStates ? "Showing All States" : "Show Delivered / Failed / Returned"}
        </button>
      </div>

      {/* Interactive 3D-Style Isometric Cutaway */}
      <div className="relative bg-gradient-to-b from-[#fff7fb] via-white to-[#fdf2f8]/60 px-2 pt-2 pb-1">
        <div className="flex items-center justify-between px-2 text-[10px] font-semibold text-slate-500">
          <span>{bay.label}</span>
          <span>
            {visibleSlice.length} item{visibleSlice.length === 1 ? "" : "s"} shown
            {overflowCount > 0 ? ` (+${overflowCount} more in manifest)` : ""}
          </span>
        </div>

        <div className="relative mx-auto w-full max-w-[460px]">
          <svg
            viewBox="0 0 420 232"
            className="h-auto w-full select-none"
            role="img"
            aria-label={`Recorded cargo load illustration for ${plateNumber}`}
          >
            <VehicleShell kind={visualKind} />
            {visibleSlice.map((item, idx) => {
              const slot = slots[idx];
              if (!slot) return null;
              return (
                <IsoCargoBlock
                  key={item.id}
                  slot={slot}
                  item={item}
                  selected={selectedItemId === item.id}
                  onClick={() => onSelectItem(item)}
                  onHover={setHoveredItem}
                  onLeave={() => setHoveredItem(null)}
                />
              );
            })}
          </svg>

          {displayedItems.length === 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-pink-200 bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-600 shadow-sm">
                <Package className="h-3.5 w-3.5 text-pink-400" />
                {cargo.items.length > 0
                  ? "No active parcels remaining inside vehicle"
                  : "No recorded cargo onboard"}
              </span>
            </div>
          )}

          {hoveredItem && (
            <div className="pointer-events-none absolute right-2 top-2 max-w-[210px] rounded-xl border border-pink-200 bg-white/95 px-2.5 py-2 text-[10px] shadow-md backdrop-blur-xs">
              <p className="font-mono font-black text-[#c2185b]">{hoveredItem.displayRef}</p>
              <p className="truncate font-bold text-slate-800">{hoveredItem.title}</p>
              <p className="mt-0.5 capitalize text-slate-500">
                {hoveredItem.state}
                {hoveredItem.weightKg != null ? ` · ${hoveredItem.weightKg} kg` : ""}
                {hoveredItem.isFragileOrSpecial ? " · Fragile / Special" : ""}
              </p>
            </div>
          )}
        </div>

        {/* Compact Legend */}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pb-2 text-[9px] font-bold text-slate-500">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-[#db2777]" />Loaded / In Vehicle</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs border border-slate-400 bg-slate-200" />Pending Pickup</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-amber-500" />Fragile / Special</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-emerald-400" />Delivered</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-red-500" />Failed</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-rose-400" />Returned</span>
        </div>
      </div>

      {/* Recorded Cargo Breakdown & Capacity Bar */}
      <div className="space-y-2.5 border-t border-pink-100 bg-white px-3.5 py-3">
        <div className="grid grid-cols-5 gap-1.5 text-center">
          <div className="rounded-lg border border-pink-100 bg-pink-50/60 px-1.5 py-1.5">
            <p className="text-[8px] font-bold uppercase text-pink-700">In Vehicle</p>
            <p className="text-base font-black tabular-nums text-slate-900">{cargo.remainingInVehicleCount}</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
            <p className="text-[8px] font-bold uppercase text-slate-500">Pending</p>
            <p className="text-base font-black tabular-nums text-slate-900">{cargo.pendingCount}</p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-1.5 py-1.5">
            <p className="inline-flex items-center gap-0.5 text-[8px] font-bold uppercase text-emerald-700">
              <CheckCircle2 className="h-2.5 w-2.5" />Delivered
            </p>
            <p className="text-base font-black tabular-nums text-emerald-900">{cargo.deliveredCount}</p>
          </div>
          <div className="rounded-lg border border-red-200 bg-red-50/70 px-1.5 py-1.5">
            <p className="inline-flex items-center gap-0.5 text-[8px] font-bold uppercase text-red-700">
              <AlertTriangle className="h-2.5 w-2.5" />Failed
            </p>
            <p className="text-base font-black tabular-nums text-red-900">{cargo.failedCount}</p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-1.5 py-1.5">
            <p className="inline-flex items-center gap-0.5 text-[8px] font-bold uppercase text-rose-700">
              <RotateCcw className="h-2.5 w-2.5" />Returned
            </p>
            <p className="text-base font-black tabular-nums text-rose-900">{cargo.returnedCount}</p>
          </div>
        </div>

        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="font-bold text-slate-600">Recorded Capacity Utilization</span>
            <span className="font-semibold tabular-nums text-slate-700">
              {activeWeightLabel}
              {cargo.capacityKg != null ? ` / ${cargo.capacityKg.toLocaleString()} kg` : " · Capacity not recorded"}
              {cargo.utilizationPct != null ? ` (${cargo.utilizationPct}%)` : ""}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-pink-50">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                utilWidth >= 90 ? "bg-rose-600" : utilWidth >= 70 ? "bg-amber-500" : "bg-[#c2185b]"
              }`}
              style={{ width: `${utilWidth}%` }}
            />
          </div>
          {cargo.remainingCapacityKg != null && (
            <p className="mt-1 text-[9px] font-medium text-slate-500">
              Remaining capacity: <strong className="text-slate-700">{cargo.remainingCapacityKg.toLocaleString()} kg</strong>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
