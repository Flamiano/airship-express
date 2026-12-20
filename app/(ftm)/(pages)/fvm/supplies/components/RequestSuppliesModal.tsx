"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Maximize2, Minimize2, RefreshCw, ShoppingCart, X } from "lucide-react";

interface RequestSuppliesModalProps {
  open: boolean;
  onClose: () => void;
}

function resolveSupplyChainRequestPortalUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SUPPLYCHAIN_REQUEST_PORTAL_URL || "").trim();
  if (configured) return configured;

  if (typeof window === "undefined") {
    return "http://sc.localhost:3000/request-portal";
  }

  const { protocol, hostname, port, origin } = window.location;
  const portSuffix = port ? `:${port}` : "";

  if (hostname.toLowerCase().startsWith("ftm.")) {
    const scHost = `sc.${hostname.slice(4)}`;
    return `${protocol}//${scHost}${portSuffix}/request-portal`;
  }

  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return `${protocol}//sc.localhost${portSuffix}/request-portal`;
  }

  return `${origin}/request-portal`;
}

export function RequestSuppliesModal({ open, onClose }: RequestSuppliesModalProps) {
  const portalUrl = useMemo(
    () => (open ? resolveSupplyChainRequestPortalUrl() : ""),
    [open]
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState(-1);
  const [expanded, setExpanded] = useState(false);

  if (!open) return null;

  const isLoading = loadedKey !== reloadKey;

  const handleReload = () => {
    setReloadKey((prev) => prev + 1);
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 1750 }}
      className="fixed inset-0 z-[1750] flex items-center justify-center bg-slate-950/55 p-2 backdrop-blur-[2px] sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="request-supplies-portal-title"
        style={{
          width: expanded ? "98vw" : "min(96vw, 1440px)",
          height: expanded ? "95vh" : "88vh",
          maxHeight: "96vh",
          display: "flex",
          flexDirection: "column",
        }}
        className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
              <ShoppingCart className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-rose-700">
                Supply Chain Request Portal
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="request-supplies-portal-title"
                  className="truncate text-sm font-bold text-slate-950 sm:text-base"
                >
                  Department Item Request Portal
                </h2>
                <span className="hidden rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-500 sm:inline-block">
                  {portalUrl}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleReload}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title="Reload portal"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Reload</span>
            </button>
            <a
              href={portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-700"
              title="Open Supply Chain Request Portal in a new tab"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open Tab</span>
            </a>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              aria-label={expanded ? "Restore modal size" : "Expand modal"}
              title={expanded ? "Restore size" : "Expand"}
            >
              {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Supply Chain Request Portal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div
          style={{ flex: "1 1 0%", minHeight: 0, position: "relative" }}
          className="relative min-h-0 flex-1 bg-[#ebf0f7]"
        >
          {isLoading && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/80 backdrop-blur-[1px]">
              <RefreshCw className="h-6 w-6 animate-spin text-rose-700" />
              <p className="text-xs font-semibold text-slate-600">
                Loading Supply Chain Request Portal…
              </p>
            </div>
          )}

          <iframe
            key={reloadKey}
            src={portalUrl}
            title="Supply Chain Department Item Request Portal"
            style={{ width: "100%", height: "100%", border: 0, display: "block" }}
            className="h-full w-full border-0 bg-[#ebf0f7]"
            onLoad={() => setLoadedKey(reloadKey)}
          />
        </div>
      </section>
    </div>
  );
}
