import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock,
  Truck,
  User,
} from "lucide-react";
import { getCurrentUser } from "../../../library/auth/getCurrentUser";
import { getBookingRequestById } from "../../../services/booking-request.service";
import { getSLAPoliciesFromStore } from "../../../services/sla-policies.store";
import { getShipmentByRequestId } from "../../../services/shipment.service";
import EditBookingRequestForm from "../../../components/customer/EditBookingRequestForm";
import {
  REQUEST_STATUS_LABELS,
  type BookingRequestStatus,
} from "../../../types/booking-request";
import {
  PageHeader,
  Panel,
  PrimaryLink,
  StatusPill,
} from "../../../components/customer/PortalUI";
import type { ReactNode } from "react";


/** Date-only formatting for expected-delivery values; falls back to raw text. */
function formatDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-PH", { dateStyle: "medium" });
}

/** Label-above-value block — reads better than left/right rows for addresses. */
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

export default async function BookingRequestDetailPage({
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

  const request = await getBookingRequestById(id);
  if (!request) notFound();

  if (request.customer_id !== customer.id) notFound();

  const slaPolicies = await getSLAPoliciesFromStore();
  const shipment = await getShipmentByRequestId(
    request.request_id,
    slaPolicies
  );

  const status = request.status as BookingRequestStatus;
  const label = REQUEST_STATUS_LABELS[status] ?? request.status;
  const isTerminal = status === "REJECTED" || status === "CANCELLED";

  const receiverAddress = [
    request.receiver.address.full_address,
    request.receiver.address.barangay,
    request.receiver.address.city,
    request.receiver.address.province,
  ]
    .filter(Boolean)
    .join(", ");

  const receiverPlace =
    request.receiver.address.city || request.receiver.address.province || "—";

  const senderName =
    customer.full_name ?? currentUser.profile.full_name ?? "—";

  const dims = request.package.dimensions;

  let statusMessage: string;
  switch (status) {
    case "PENDING":
    case "SUBMITTED":
      statusMessage =
        "We're reviewing your request. Once it's accepted, we'll create your shipment and you'll be able to track it here.";
      break;
    case "ACCEPTED":
      statusMessage = shipment
        ? "Your request was accepted and Freight Operations is now moving your parcel. You can follow it any time from the tracking page."
        : "Your request was accepted and sent to Freight Operations. Your shipment details will appear here once they're created.";
      break;
    case "REJECTED":
      statusMessage =
        "This request could not be accepted, so no shipment was created. Please contact Airship Express for details.";
      break;
    case "CANCELLED":
      statusMessage =
        "This request was cancelled and is no longer being processed.";
      break;
    case "DRAFT":
      statusMessage =
        "This request hasn't been submitted yet, so it isn't being processed.";
      break;
    default:
      statusMessage =
        "We'll show updates for this request here as soon as they're available.";
  }

  const trackingDisplay = !shipment
    ? isTerminal
      ? "No shipment created"
      : "No shipment yet"
    : (shipment.tracking_number ?? "Not yet assigned");

  const expectedDisplay = shipment
    ? (formatDate(shipment.expected_delivery) ?? "To be confirmed")
    : isTerminal
      ? "—"
      : "Once accepted";

  const progress = shipment
    ? Math.min(100, Math.max(0, shipment.progress))
    : null;

  const summaryFacts = [
    {
      label: "Receiver",
      icon: User,
      value: request.receiver.name,
      sub: receiverPlace,
      mono: false,
    },
    {
      label: "Tracking number",
      icon: Truck,
      value: trackingDisplay,
      sub: null,
      mono: true,
    },
    {
      label: "Expected delivery",
      icon: CalendarDays,
      value: expectedDisplay,
      sub: null,
      mono: false,
    },
    {
      label: "Submitted",
      icon: Clock,
      value: new Date(request.created_at).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      sub: null,
      mono: false,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5 py-6">
      <Link
        href="/customer/shipment-history"
        className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-foreground"
      >
        <ArrowLeft size={13} />
        Back to Shipment History
      </Link>

      <PageHeader
        title={`Shipment ${request.request_id}`}
        description={`From ${senderName} · To ${request.receiver.name} · ${receiverPlace}`}
      />

      {/* Summary — status, next step, and the key facts in one panel */}
      <section className="rounded-lg border border-line bg-background px-5 py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusPill status={label} />
          {shipment && <StatusPill status={shipment.status} />}
        </div>

        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
          {statusMessage}
        </p>

        {shipment && progress !== null && (
          <div className="mt-4">
            <div
              className="h-2 overflow-hidden rounded-full bg-line/60"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Delivery progress"
            >
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-muted">
              <span>
                {shipment.current_location
                  ? `Current location: ${shipment.current_location}`
                  : shipment.status}
              </span>
              <span>{progress}%</span>
            </div>
          </div>
        )}

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-4 lg:grid-cols-4">
          {summaryFacts.map(({ label: factLabel, icon: Icon, value, sub, mono }) => (
            <div key={factLabel} className="min-w-0">
              <dt className="flex items-center gap-1.5 text-xs text-muted">
                <Icon size={12} className="shrink-0" />
                {factLabel}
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

        {shipment && (
          <div className="mt-5">
            <PrimaryLink href={`/customer/shipments/${request.request_id}`}>
              Track your shipment
              <ArrowRight size={14} />
            </PrimaryLink>
          </div>
        )}
      </section>

      {/* Edit — only while pending; placed up top so it's discoverable */}
      {request.status === "PENDING" && (
        <Panel
          title="Edit request"
          description="Available while this request is still pending."
        >
          <div className="px-5 py-5">
            <EditBookingRequestForm
              requestId={request.request_id}
              initial={{
                receiver_name: request.receiver_name,
                receiver_contact: request.receiver_contact,
                receiver_province: request.receiver_province,
                receiver_city: request.receiver_city,
                receiver_barangay: request.receiver_barangay,
                receiver_full_address: request.receiver_full_address,
                package_quantity: request.package_quantity,
                package_type: request.package_type,
                item_category: request.item_category,
                weight: request.weight,
                dimensions: request.dimensions,
                declared_value: request.declared_value,
                airship_packaging_requested: request.airship_packaging_requested,
                remarks: request.remarks,
              }}
            />
          </div>
        </Panel>
      )}

      {/* Who's sending / receiving — side by side on desktop */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Receiver">
          <dl className="space-y-4 px-5 py-4">
            <InfoItem label="Name">
              <span className="font-medium">{request.receiver.name}</span>
            </InfoItem>
            {request.receiver.contact && (
              <InfoItem label="Phone">{request.receiver.contact}</InfoItem>
            )}
            <InfoItem label="Address">
              <span className="leading-relaxed">
                {receiverAddress || "—"}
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

      {/* Package — scannable grid instead of a thin row list */}
      <Panel title="Package" description="As submitted in your request.">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-3">
          <InfoItem label="Quantity">
            {`${request.package.quantity} package${request.package.quantity === 1 ? "" : "s"}`}
          </InfoItem>
          <InfoItem label="Type">
            {request.package.type.charAt(0).toUpperCase() +
              request.package.type.slice(1)}
          </InfoItem>
          {request.package.category && (
            <InfoItem label="Category">{request.package.category}</InfoItem>
          )}
          {request.package.weight && (
            <InfoItem label="Weight">{`${request.package.weight} kg`}</InfoItem>
          )}
          {dims && (
            <InfoItem label="Dimensions">
              {`${dims.length_cm} × ${dims.width_cm} × ${dims.height_cm} cm`}
            </InfoItem>
          )}
          {request.declared_value != null && (
            <InfoItem label="Declared value">
              {`₱${Number(request.declared_value).toLocaleString("en-PH")}`}
            </InfoItem>
          )}
          {request.airship_packaging_requested && (
            <InfoItem label="Packaging">Airship packaging requested</InfoItem>
          )}
          {request.remarks && (
            <InfoItem
              label="Remarks"
              className="col-span-2 sm:col-span-3"
            >
              <span className="block rounded-lg bg-foreground/5 px-3 py-2 leading-relaxed">
                {request.remarks}
              </span>
            </InfoItem>
          )}
        </dl>
      </Panel>
    </div>
  );
}
