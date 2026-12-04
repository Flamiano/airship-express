"use client";

import { useState } from "react";
import { ReceiptText, WalletCards } from "lucide-react";
import MonthlyFinanceAllocation from "./MonthlyFinanceAllocation";
import DriverCostingAllocation from "./DriverCostingAllocation";

type BudgetTab = "monthly" | "driver";

export default function BudgetManagement() {
  const [tab, setTab] = useState<BudgetTab>("monthly");
  return <section aria-label="Transportation budget management" className="space-y-4 rounded-xl border border-pink-100 bg-white p-3 shadow-[0_8px_22px_rgba(15,23,42,0.03)] sm:p-4">
    <header><p className="text-[9px] font-black uppercase tracking-[0.14em] text-pink-700">Finance coordination</p><h2 className="mt-1 text-lg font-black text-slate-900">Transportation budget management</h2><p className="mt-1 max-w-3xl text-[10px] leading-4 text-slate-500">Separate monthly Finance funding from individually reviewed Driver App costs. Each workflow keeps its own records, decisions, allocations, and audit history.</p></header>
    <nav aria-label="Budget workflows" className="flex flex-wrap gap-2 border-b border-pink-100 pb-3">
      <button type="button" aria-current={tab === "monthly" ? "page" : undefined} onClick={() => setTab("monthly")} className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-bold transition ${tab === "monthly" ? "border-pink-300 bg-pink-50 text-pink-800 shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-pink-200 hover:text-pink-700"}`}><WalletCards className="h-4 w-4"/>Monthly Finance Allocation</button>
      <button type="button" aria-current={tab === "driver" ? "page" : undefined} onClick={() => setTab("driver")} className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-bold transition ${tab === "driver" ? "border-pink-300 bg-pink-50 text-pink-800 shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-pink-200 hover:text-pink-700"}`}><ReceiptText className="h-4 w-4"/>Driver Costing Allocation</button>
    </nav>
    <div key={tab} className="animate-in fade-in duration-200">{tab === "monthly" ? <MonthlyFinanceAllocation/> : <DriverCostingAllocation/>}</div>
  </section>;
}
