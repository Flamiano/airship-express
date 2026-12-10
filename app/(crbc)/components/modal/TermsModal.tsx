"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, ShieldCheck } from "lucide-react";

const SECTIONS: { title: string; items: string[] }[] = [
  {
    title: "I. Inspection of Items",
    items: [
      "All parcels must be inspected by the pick-up rider and admin to ensure that items are in good condition.",
      "Pre-packed items are strictly prohibited, including those with insufficient packaging such as thin bubble wrap or loose wrapping.",
    ],
  },
  {
    title: "II. PROPER PACKAGING BASED ON ITEM TYPE",
    items: [
      "After inspection, items must be packed according to their type:",
      "- Non-fragile items – must be placed in a pouch",
      "- Fragile items – must be placed in a box",
    ],
  },
  {
    title: "III. STANDARD WRAPPING PROCEDURE",
    items: [
      "All items must be wrapped with at least four (4) layers of bubble wrap to ensure protection during handling and transit.",
    ],
  },
  {
    title: "IV. LABELING",
    items: [
      "The waybill or label sticker must be securely attached after packing.",
    ],
  },
  {
    title: "V. HIGH-VALUE ITEMS DOCUMENTATION",
    items: [
      "All high-value items must be recorded during the packing process by the seller.",
      "The pick-up rider is also required to record the item upon pick-up as proof of its condition.",
      "Upon arrival at the hub, the rider must take a photo of the high-value item as additional documentation.",
      "All recordings and photos must be saved and shared in the designated group chat for reference in case of disputes or claims.",
    ],
  },
  {
    title: "VI. DECLARATION OF ITEM VALUE",
    items: [
      "All items must have a clearly declared or tagged value.",
      "Regular items must be separated from High Value (HV) parcels. Items valued at Three Thousand Pesos (₱3,000.00) and above shall be classified as High Value parcels.",
      "Failure to declare or incorrect declaration of item value may result in non-liability in case of loss or damage.",
    ],
  },
  {
    title: "VII. GUIDELINES FOR RIDERS",
    items: [
      "Riders have the right to refuse items that are not properly packaged",
      "Riders must verify that all items have proper packaging and a declared value upon pick-up. They must also remind the seller that the declared value indicated on the parcel shall be followed as the basis, regardless of the actual value of the item.",
      "If the seller refuses to declare the value of the parcel, the seller must sign a waiver stating that the company will not be held liable for any loss or damage.",
    ],
  },
  {
    title: "VIII. LIABILITY",
    items: [
      "Airship Express shall not be held liable for any loss, damage, or related issues resulting from improper packaging or failure to declare the item's value.",
      "In cases involving improper packaging resulting in loss or damage, the personnel who handled the transaction may be held liable, subject to proper investigation.",
      "Only items with properly declared and tagged values shall be evaluated for possible claims or liability.",
      "The declared value shall serve as the basis for determining the claim amount.",
    ],
  },
];

export default function TermsModal({
  open,
  onClose,
  onAgree,
}: {
  open: boolean;
  onClose: () => void;
  onAgree: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-title"
        tabIndex={-1}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-background shadow-xl outline-none sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
              <ShieldCheck size={16} />
            </span>
            <div>
              <h2
                id="terms-title"
                className="font-bricolage text-[15px] font-semibold text-foreground"
              >
                Terms and Conditions
              </h2>
              <p className="text-xs text-muted">
                Packaging, inspection, and declaration of item value
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close terms and conditions"
            className="cursor-pointer rounded-lg p-1.5 text-muted transition-colors hover:bg-accent/10 hover:text-accent"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm sm:px-6 scrollbar-thumb-gray-500 scrollbar-track-transparent scrollbar-thin">
          <p className="text-muted">
            R.E.T. Airship Courier Services, Memo No. 2026002MC (March 25,
            2026). All items scheduled for pick-up must be properly packed,
            securely sealed, and accompanied by a declared value prior to
            collection to ensure safe handling and proper classification during
            transit.
          </p>

          {SECTIONS.map((s) => (
            <section key={s.title} className="space-y-2">
              <h3 className="font-semibold text-foreground">{s.title}</h3>
              <ul className="list-disc space-y-1.5 pl-5 text-muted marker:text-accent">
                {s.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-background/50"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onAgree();
              onClose();
            }}
            className="cursor-pointer rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-dark"
          >
            I Understand &amp; Agree
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}