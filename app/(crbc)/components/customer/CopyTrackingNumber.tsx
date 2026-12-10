"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyTrackingNumber({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard.writeText(value).then(() => setCopied(true));
      }}
      aria-label={copied ? "Copied" : "Copy tracking number"}
      title={copied ? "Copied" : "Copy tracking number"}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-background px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-line/50 hover:text-foreground"
    >
      {copied ? (
        <Check size={13} className="text-emerald-500" />
      ) : (
        <Copy size={13} />
      )}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
