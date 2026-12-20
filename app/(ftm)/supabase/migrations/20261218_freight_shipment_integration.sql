-- FTM-only Freight & Shipment Integration Tables (`ftm_freight_shipments` and `ftm_freight_sync_logs`)
-- Stores preserved external Freight identifiers, extended cargo metadata, inbound acknowledgements,
-- and idempotent outbound status synchronization logs.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ftm_freight_shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  freight_dispatch_id text UNIQUE,
  freight_shipment_id text NOT NULL UNIQUE,
  target_code text,
  freight_external_reference text,
  dispatch_sent_at timestamptz,
  freight_reference text,
  tracking_number text NOT NULL,
  ftm_parcel_id text NOT NULL UNIQUE REFERENCES public.parcels(id) ON DELETE CASCADE,
  source_channel text NOT NULL DEFAULT 'freight_supabase',
  freight_status text NOT NULL DEFAULT 'Ready for Dispatch',
  ftm_status text NOT NULL DEFAULT 'picked_up',
  sender_name text,
  sender_phone text,
  recipient_name text,
  recipient_phone text,
  pickup_address text,
  delivery_address text NOT NULL,
  parcel_description text,
  package_count integer NOT NULL DEFAULT 1 CHECK (package_count >= 1),
  weight_kg numeric(10, 2) NOT NULL DEFAULT 0 CHECK (weight_kg >= 0),
  dimensions text,
  delivery_priority text NOT NULL DEFAULT 'Normal',
  special_instructions text,
  requested_delivery_date text,
  ack_status text NOT NULL DEFAULT 'pending'
    CHECK (ack_status IN ('pending', 'acknowledged', 'failed', 'not_applicable')),
  ack_at timestamptz,
  ack_error text,
  last_outbound_status text,
  last_outbound_synced_at timestamptz,
  last_outbound_error text,
  outbound_retry_count integer NOT NULL DEFAULT 0 CHECK (outbound_retry_count >= 0),
  raw_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ftm_freight_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  freight_link_id uuid REFERENCES public.ftm_freight_shipments(id) ON DELETE CASCADE,
  freight_shipment_id text NOT NULL,
  freight_dispatch_id text,
  ftm_parcel_id text,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  event_key text NOT NULL UNIQUE,
  event_type text NOT NULL,
  target_status text,
  endpoint_used text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed', 'pending_retry', 'skipped_duplicate')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  http_status integer,
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb,
  error_message text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ftm_freight_shipments_tracking_idx
  ON public.ftm_freight_shipments (tracking_number);

ALTER TABLE public.ftm_freight_shipments
  ADD COLUMN IF NOT EXISTS target_code text,
  ADD COLUMN IF NOT EXISTS freight_external_reference text,
  ADD COLUMN IF NOT EXISTS dispatch_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS ftm_freight_shipments_status_idx
  ON public.ftm_freight_shipments (ftm_status, ack_status, updated_at DESC);

CREATE INDEX IF NOT EXISTS ftm_freight_sync_logs_status_idx
  ON public.ftm_freight_sync_logs (status, next_retry_at, created_at DESC);

CREATE INDEX IF NOT EXISTS ftm_freight_sync_logs_shipment_idx
  ON public.ftm_freight_sync_logs (freight_shipment_id, created_at DESC);

ALTER TABLE public.ftm_freight_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftm_freight_sync_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ftm_freight_shipments FROM anon, authenticated;
REVOKE ALL ON TABLE public.ftm_freight_sync_logs FROM anon, authenticated;

GRANT ALL ON TABLE public.ftm_freight_shipments TO service_role;
GRANT ALL ON TABLE public.ftm_freight_sync_logs TO service_role;

COMMIT;
