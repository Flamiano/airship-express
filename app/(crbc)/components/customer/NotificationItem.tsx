import Link from "next/link"
import { Clock } from "lucide-react"
import type { CustomerNotification } from "../../services/notification.service"

export interface NotificationItemProps {
  notification: CustomerNotification
}

export function NotificationItem({ notification }: NotificationItemProps) {
  return (
    <Link
      href={notification.href}
      className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-line/20"
    >
      <div
        className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${
          notification.read ? "bg-line" : "bg-accent"
        }`}
      />
      <div className="min-w-0 flex-1">
        <p
          className={`text-xs font-medium leading-snug ${
            notification.read ? "text-muted" : "text-foreground"
          }`}
        >
          {notification.title}
        </p>
        <p className="mt-0.5 text-[11px] text-muted flex items-center gap-1">
          <Clock size={10} />
          {new Date(notification.at).toLocaleDateString("en-PH", {
            month: "short",
            day: "numeric",
          })}
        </p>
      </div>
    </Link>
  )
}
