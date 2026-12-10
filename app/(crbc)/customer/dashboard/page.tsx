import { redirect } from "next/navigation";
import {
  Package,
  FileText,
  Truck,
  PlusCircle,
  Bell,
  CheckCircle2,
} from "lucide-react";
import { getCurrentUser } from "../../library/auth/getCurrentUser";
import { getBookingRequests } from "../../services/booking-request.service";
import { getSLAPoliciesFromStore } from "../../services/sla-policies.store";
import { getShipmentsByCustomerId } from "../../services/shipment.service";
import { getDocumentsByCustomerId } from "../../services/document.service";
import { getCustomerNotifications } from "../../services/notification.service";
import {
  PageHeader,
  Panel,
  EmptyState,
  PrimaryLink,
  SecondaryLink,
} from "../../components/customer/PortalUI";
import { TrackingSearchInput } from "../../components/customer/TrackingSearchInput";
import { ActivityFeedItem } from "../../components/customer/ActivityFeedItem";
import { NotificationItem } from "../../components/customer/NotificationItem";

export default async function CustomerDashboard() {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/customerportalAuth/login");
  if (currentUser.profile.role !== "customer") redirect("/crbc/dashboard");

  const customer = currentUser.customer;

  if (!customer) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 py-6">
        <PageHeader
          title="Welcome,"
          description={`${
            currentUser.profile.full_name ?? currentUser.profile.email
          } — your Airship Express customer account.`}
        />
        <Panel>
          <EmptyState
            icon={<Package size={16} />}
            title="No requests yet"
            description="Submit a Shipment Request to send a parcel, or visit one of our hubs and our team will record it for you."
            action={
              <PrimaryLink href="/customer/shipments/new">
                <PlusCircle size={14} />
                Create a Shipment Request
              </PrimaryLink>
            }
          />
        </Panel>
      </div>
    );
  }

  const [requests, slaPolicies] = await Promise.all([
    getBookingRequests({ customerUuid: customer.id }),
    getSLAPoliciesFromStore(),
  ]);

  const [shipments, documents, notifications] = await Promise.all([
    getShipmentsByCustomerId(customer.customer_id, slaPolicies),
    getDocumentsByCustomerId(customer.customer_id),
    getCustomerNotifications(customer.id, requests),
  ]);

  const activeRequests = requests.filter(
    (r) => r.status === "PENDING" || r.status === "ACCEPTED" || r.status === "SUBMITTED"
  );
  const inTransit = shipments.filter(
    (s) => s.status === "In Transit" || s.status === "Batched" || s.status === "Handed Over"
  );
  const delivered = shipments.filter((s) => s.actual_delivery !== null);

  const stats = [
    {
      label: "Active Requests",
      value: activeRequests.length,
      icon: Package,
      iconColor: "text-blue-500",
      iconBg: "bg-blue-50 dark:bg-blue-950/40",
    },
    {
      label: "In Transit",
      value: inTransit.length,
      icon: Truck,
      iconColor: "text-amber-500",
      iconBg: "bg-amber-50 dark:bg-amber-950/40",
    },
    {
      label: "Delivered",
      value: delivered.length,
      icon: CheckCircle2,
      iconColor: "text-emerald-500",
      iconBg: "bg-emerald-50 dark:bg-emerald-950/40",
    },
    {
      label: "Documents",
      value: documents.length,
      icon: FileText,
      iconColor: "text-foreground/50",
      iconBg: "bg-foreground/5",
    },
  ];

  const hasActivity = stats.some((s) => s.value > 0);

  const recentRequests = requests.slice(0, 5);
  const recentNotifications = notifications.slice(0, 5);

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-6">
      {/* Header */}
      <PageHeader
        title={`Welcome, ${customer.full_name ?? currentUser.profile.full_name}`}
        description={customer.customer_id}
        action={
          <PrimaryLink href="/customer/shipments/new">
            <PlusCircle size={14} />
            Create a Shipment Request
          </PrimaryLink>
        }
      />

      {/* Stats — 2-col mobile, 4-col desktop */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, iconColor, iconBg }) => (
          <div
            key={label}
            className="rounded-lg border border-line bg-background px-4 py-3 flex items-center gap-3"
          >
            <div className={`w-8 h-8 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}>
              <Icon size={15} className={iconColor} />
            </div>
            <div>
              <p className="text-xs text-muted">{label}</p>
              <p className="text-xl font-semibold text-foreground">{value}</p>
            </div>
          </div>
        ))}
      </div>
      {!hasActivity && (
        <p className="text-xs text-muted">
          No activity yet — create your first shipment request to get started.
        </p>
      )}

      {/* Tracking panel — full width, after stats */}
      <Panel
        title="Track a Shipment"
        description="Enter your tracking number to check the status of your parcel."
      >
        <TrackingSearchInput />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Recent Activity — 2/3 desktop, full width mobile */}
        <Panel
          title="Recent shipment requests"
          className="lg:col-span-2"
          action={<SecondaryLink href="/customer/shipment-history">View all</SecondaryLink>}
        >
          {recentRequests.length === 0 ? (
            <EmptyState
              icon={<Package size={16} />}
              title="No shipment history yet"
              description="Submit a Shipment Request, or ask our team at the counter."
            />
          ) : (
            <ul className="divide-y divide-line">
              {recentRequests.map((r) => (
                <li key={r.id}>
                  <ActivityFeedItem request={r} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* Notifications — 1/3 desktop, full width mobile */}
        <Panel title="Recent updates">
          {recentNotifications.length === 0 ? (
            <EmptyState
              icon={<Bell size={16} />}
              title="No updates yet"
              description="We'll let you know when a request is accepted or a shipment moves."
            />
          ) : (
            <ul className="divide-y divide-line">
              {recentNotifications.map((n) => (
                <li key={n.id}>
                  <NotificationItem notification={n} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
