import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock,
  MapPin,
  Package as PackageIcon,
  Truck,
} from "lucide-react";
import { getCurrentUser } from "../../../library/auth/getCurrentUser";
import { getSLAPoliciesFromStore } from "../../../services/sla-policies.store";
import { getShipmentByRequestId } from "../../../services/shipment.service";
import { getShipmentTimeline } from "../../../services/notification.service";
import { getDocumentsByShipmentId } from "../../../services/document.service";
import {
  Panel,
  StatusPill,
  SecondaryLink,
} from "../../../components/customer/PortalUI";
import { CopyTrackingNumber } from "../../../components/customer/CopyTrackingNumber";
import type { ReactNode } from "react";

/** Date-only formatting; falls back to the raw value for non-ISO strings. */
function formatDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-PH", { dateStyle: "medium" });
}

function formatDateTime(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

/** Label-above-value block — scans better than left/right rows. */
function InfoItem({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-foreground">{children}</dd>
    </div>
  );
}

export default async function ShipmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/customerportalAuth/login");
  if (currentUser.profile.role !== "customer") redirect("/crbc/dashboard");
  const customer = currentUser.customer;
  if (!customer) notFound();
  const slaPolicies = await getSLAPoliciesFromStore();
  const shipment = await getShipmentByRequestId(id, slaPolicies);
  if (!shipment) notFound();
  if (shipment.customer_code !== customer.customer_id) notFound();
  const [timeline, documents] = await Promise.all([
    getShipmentTimeline(shipment.shipment_id),
    getDocumentsByShipmentId(shipment.shipment_id),
  ]);

  // Sender = the authenticated customer viewing this page.
  const senderName =
    customer.full_name ?? currentUser.profile.full_name ?? "—";

  // Newest first — the latest event sits at the top, highlighted.
  const events = [...timeline].reverse();
  const latestEvent = events[0] ?? null;

  const progress = Math.min(100, Math.max(0, shipment.progress));
  const isDelivered = shipment.actual_delivery !== null;

  const trackingValue =
    shipment.tracking_number ?? shipment.reference;

  // Plain-English status sentence from real shipment fields only.
  const statusLine = isDelivered
    ? `Delivered${formatDate(shipment.actual_delivery) ? ` on ${formatDate(shipment.actual_delivery)}` : ""}.`
    : shipment.current_location
      ? `Your parcel is currently ${shipment.current_location}.`
      : latestEvent
        ? latestEvent.message
        : `Your parcel is ${shipment.status.toLowerCase()}.`;

  const metaFacts = [
    {
      label: "Expected delivery",
      icon: CalendarDays,
      value: formatDate(shipment.expected_delivery) ?? "To be confirmed",
      sub: null,
    },
    {
      label: "Service",
      icon: Truck,
      value: `${shipment.platform} · ${shipment.service_type}`,
      sub: null,
    },
    {
      label: "Last updated",
      icon: Clock,
      value:
        formatDateTime(shipment.status_updated_at) ??
        formatDateTime(latestEvent?.created_at ?? null) ??
        "—",
      sub: null,
    },
    {
      label: "Shipment request",
      icon: PackageIcon,
      value: shipment.request_id,
      sub: null,
      mono: true,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5 py-6">
      <Link
        href="/customer/shipments"
        className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-foreground"
      >
        <ArrowLeft size={13} />
        Back to Shipments
      </Link>

      {/* Route hero — origin → destination with live progress */}
      <section className="rounded-lg border border-line bg-background px-5 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted">Tracking number</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <span
                className="font-mono text-base font-semibold text-foreground"
                title={trackingValue}
              >
                {trackingValue}
              </span>
              <CopyTrackingNumber value={trackingValue} />
            </div>
          </div>
          <StatusPill status={shipment.status} />
        </div>

        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          {statusLine}
        </p>

        {/* Route track */}
        <div className="mt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 max-w-[45%]">
              <p className="truncate text-sm font-medium text-foreground">
                {shipment.origin}
              </p>
              <p className="text-xs text-muted">Origin</p>
            </div>
            <div className="min-w-0 max-w-[45%] text-right">
              <p className="truncate text-sm font-medium text-foreground">
                {shipment.destination}
              </p>
              <p className="text-xs text-muted">Destination</p>
            </div>
          </div>

          <div
            className="relative mt-3"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Delivery progress"
          >
            <div className="h-2 rounded-full bg-line/60" />
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-accent transition-all"
              style={{ width: `${progress}%` }}
            />
            <span
              className="absolute top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-background text-accent shadow-sm"
              style={{ left: `${progress}%` }}
              aria-hidden="true"
            >
              <Truck size={13} />
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-3 text-xs text-muted">
            <span className="inline-flex min-w-0 items-center gap-1">
              {shipment.current_location && (
                <MapPin size={11} className="shrink-0" />
              )}
              <span className="truncate">
                {shipment.current_location
                  ? `Now at ${shipment.current_location}`
                  : shipment.origin}
              </span>
            </span>
            <span className="shrink-0 font-medium text-foreground">
              {progress}%
            </span>
          </div>
        </div>

        {/* Meta row */}
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-4 lg:grid-cols-4">
          {metaFacts.map(({ label, icon: Icon, value, sub, mono }) => (
            <div key={label} className="min-w-0">
              <dt className="flex items-center gap-1.5 text-xs text-muted">
                <Icon size={12} className="shrink-0" />
                {label}
              </dt>
              <dd
                className={`mt-0.5 truncate text-sm font-medium text-foreground ${
                  mono ? "font-mono text-xs leading-5" : ""
                }`}
                title={value}
              >
                {value}
              </dd>
              {sub && <dd className="truncate text-xs text-muted">{sub}</dd>}
            </div>
          ))}
        </dl>
      </section>

      {/* Tracking history — newest first */}
      <Panel
        title="Tracking history"
        description="Latest update first, provided by Freight Operations."
      >
        {events.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">
            No tracking events have been recorded for this shipment yet.
          </p>
        ) : (
          <ol className="px-5 py-4">
            {events.map((event, index) => {
              const isLatest = index === 0;
              return (
                <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {index < events.length - 1 && (
                    <span
                      className="absolute left-1 top-4 h-full w-px bg-line"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`relative z-10 mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2 ${
                      isLatest
                        ? "border-accent bg-accent"
                        : "border-line bg-background"
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm ${
                        isLatest ? "font-medium text-foreground" : "text-muted"
                      }`}
                    >
                      {event.status ?? event.event_type}
                    </p>
                    {event.message &&
                      event.message !== (event.status ?? event.event_type) && (
                        <p className="mt-0.5 text-xs leading-relaxed text-muted">
                          {event.message}
                        </p>
                      )}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                      <span>
                        {formatDateTime(event.created_at) ?? event.created_at}
                      </span>
                      {event.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={11} />
                          {event.location}
                        </span>
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Panel>

      {/* Receiver / sender — side by side on desktop */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Receiver">
          <dl className="space-y-4 px-5 py-4">
            <InfoItem label="Name">
              <span className="font-medium">{shipment.receiver_name}</span>
            </InfoItem>
            <InfoItem label="Address">
              <span className="leading-relaxed">
                {shipment.receiver_address || "—"}
              </span>
            </InfoItem>
          </dl>
        </Panel>

        <Panel title="Sender">
          <dl className="px-5 py-4">
            <InfoItem label="Name">
              <span className="font-medium">{senderName}</span>
            </InfoItem>
          </dl>
        </Panel>
      </div>

      {/* Package */}
      <Panel
        title="Package"
        description={`As submitted in your shipment request ${shipment.request_id}.`}
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-3">
          <InfoItem label="Quantity">
            {`${shipment.package_quantity} package${shipment.package_quantity === 1 ? "" : "s"}`}
          </InfoItem>
          <InfoItem label="Type">
            {shipment.package_type.charAt(0).toUpperCase() +
              shipment.package_type.slice(1)}
          </InfoItem>
          {shipment.item_category && (
            <InfoItem label="Category">{shipment.item_category}</InfoItem>
          )}
          {shipment.weight && (
            <InfoItem label="Weight">{`${shipment.weight} kg`}</InfoItem>
          )}
          {shipment.dimensions && (
            <InfoItem label="Dimensions">
              {`${shipment.dimensions.length_cm} × ${shipment.dimensions.width_cm} × ${shipment.dimensions.height_cm} cm`}
            </InfoItem>
          )}
          {shipment.declared_value != null && (
            <InfoItem label="Declared value">
              {`₱${Number(shipment.declared_value).toLocaleString("en-PH")}`}
            </InfoItem>
          )}
          {shipment.airship_packaging_requested && (
            <InfoItem label="Packaging">Airship packaging requested</InfoItem>
          )}
          {shipment.remarks && (
            <InfoItem label="Remarks" className="col-span-2 sm:col-span-3">
              <span className="block rounded-lg bg-foreground/5 px-3 py-2 leading-relaxed">
                {shipment.remarks}
              </span>
            </InfoItem>
          )}
        </dl>
      </Panel>

      {/* Documents */}
      {documents.length > 0 && (
        <Panel title="Documents">
          <ul className="divide-y divide-line">
            {documents.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between gap-3 px-5 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-foreground">
                    {doc.documentType}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {doc.documentId}
                    {doc.generatedDate
                      ? ` · ${new Date(doc.generatedDate).toLocaleDateString("en-PH", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}`
                      : ""}
                  </p>
                </div>
                <SecondaryLink href="/customer/documents">
                  View documents
                  <ArrowRight size={13} />
                </SecondaryLink>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
