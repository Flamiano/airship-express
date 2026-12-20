"use client";

import { useMemo, useState } from "react";
import type { IncomingTransportRequest } from "../../../lib/incomingTransportTypes";

export function SupplyChainRequestBrowser({ requests, onSelect }: { requests: IncomingTransportRequest[]; onSelect: (request: IncomingTransportRequest) => void }) {
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const departments = useMemo(() => [...new Set(requests.map((row) => row.requesting_department))].sort(), [requests]);
  const statuses = useMemo(() => [...new Set(requests.map((row) => row.items.map((item) => item.sc_reported_status).filter(Boolean).join(", ") || "Delivery Requested"))].sort(), [requests]);
  const visible = requests.filter((row) => {
    const itemStatus = row.items.map((item) => item.sc_reported_status).filter(Boolean).join(", ") || "Delivery Requested";
    const hay = [row.sc_request_number, row.request_reference, row.requesting_department, row.requester_name, row.delivery_complete_address, ...row.items.map((item) => item.item_name)].join(" ").toLowerCase();
    return (!department || row.requesting_department === department) && (!status || itemStatus === status) && (!search || hay.includes(search.toLowerCase().trim()));
  });
  return <section className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-3"><label className="text-xs">Department<select className="mt-1 w-full rounded border p-2" value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">All departments</option>{departments.map((value) => <option key={value}>{value}</option>)}</select></label><label className="text-xs">Supply Chain status<select className="mt-1 w-full rounded border p-2" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{statuses.map((value) => <option key={value}>{value}</option>)}</select></label><label className="text-xs">Search<input className="mt-1 w-full rounded border p-2" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
    <div className="grid gap-3 lg:grid-cols-2">{visible.map((row) => <article key={row.id} className="rounded-xl border bg-white p-4"><strong>{row.sc_request_number || row.request_reference}</strong><p>{row.requesting_department} · {row.requester_name}</p><p>{row.items.length} items · {row.delivery_complete_address}</p><button type="button" className="mt-3 rounded bg-pink-700 px-3 py-2 text-xs text-white" onClick={() => onSelect(row)}>View Supply Request</button></article>)}</div>
  </section>;
}
