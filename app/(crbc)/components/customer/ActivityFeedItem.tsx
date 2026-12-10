import Link from "next/link"
import { ArrowRight } from "lucide-react"
import type { BookingRequest } from "../../services/booking-request.service"
import { REQUEST_STATUS_LABELS } from "../../types/booking-request"
import { StatusPill } from "./PortalUI"

export interface ActivityFeedItemProps {
  request: BookingRequest
}

export function ActivityFeedItem({ request }: ActivityFeedItemProps) {
  const status = request.status as keyof typeof REQUEST_STATUS_LABELS

  return (
    <Link
      href={`/customer/shipment-history/${request.request_id}`}
      className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-line/20 group"
    >
      <div className="min-w-0 flex-1">
        <p className="font-mono text-xs text-accent">{request.request_id}</p>
        <p className="mt-0.5 truncate text-xs text-muted">
          To {request.receiver.name} ·{" "}
          {request.receiver.address.city || request.receiver.address.province || "—"}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <StatusPill status={REQUEST_STATUS_LABELS[status] ?? request.status} />
        <ArrowRight size={13} className="text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>
    </Link>
  )
}
