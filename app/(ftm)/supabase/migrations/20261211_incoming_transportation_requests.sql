-- Supply Chain -> FTM Incoming Transportation Requests, Cargo Items, Attachments, Item Sync Logs, and Event History.
BEGIN;

CREATE TABLE IF NOT EXISTS public.transportation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_reference text NOT NULL UNIQUE,
  idempotency_key text UNIQUE,
  source_system text NOT NULL DEFAULT 'SUPPLY_CHAIN',

  -- A. Request Information
  requesting_department text NOT NULL,
  requester_name text NOT NULL,
  requester_contact_number text NOT NULL,
  requester_email text,
  request_date timestamptz NOT NULL DEFAULT now(),
  request_priority text NOT NULL DEFAULT 'Normal'
    CHECK (request_priority IN ('Low', 'Normal', 'High', 'Urgent')),
  requested_delivery_date date NOT NULL,
  preferred_delivery_time text NOT NULL,
  purpose_of_transportation text NOT NULL,

  -- B. Pickup Information
  pickup_location_name text NOT NULL,
  pickup_complete_address text NOT NULL,
  pickup_contact_person text NOT NULL,
  pickup_contact_number text NOT NULL,
  pickup_instructions text,
  pickup_latitude numeric(10, 7),
  pickup_longitude numeric(10, 7),

  -- C. Delivery Information
  destination_branch text NOT NULL,
  delivery_complete_address text NOT NULL,
  recipient_name text NOT NULL,
  recipient_contact_number text NOT NULL,
  delivery_instructions text,
  delivery_latitude numeric(10, 7),
  delivery_longitude numeric(10, 7),

  -- E. Transportation Requirements (SC constraints only; no FTM vehicle/driver selection)
  preferred_vehicle_type text NOT NULL,
  estimated_total_weight_kg numeric(12, 3) NOT NULL DEFAULT 0 CHECK (estimated_total_weight_kg >= 0),
  total_items_packages integer NOT NULL DEFAULT 0 CHECK (total_items_packages >= 0),
  special_vehicle_requirements text,
  loading_assistance_required boolean NOT NULL DEFAULT false,
  unloading_assistance_required boolean NOT NULL DEFAULT false,

  -- G. Confirmation
  requester_confirmed boolean NOT NULL DEFAULT false,
  requester_confirmed_at timestamptz,
  additional_remarks text,

  -- FTM-only workflow & operational execution
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN (
      'pending_review',
      'approved',
      'rejected',
      'scheduled',
      'assigned',
      'partially_picked_up',
      'in_transit',
      'partially_delivered',
      'completed',
      'cancelled'
    )),
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by_name text,
  reviewed_at timestamptz,
  review_remarks text,
  rejection_reason text,

  assigned_vehicle_id text REFERENCES public.vehicles(id) ON DELETE SET NULL,
  assigned_vehicle_plate text,
  assigned_driver_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_driver_name text,
  route_plan_id uuid REFERENCES public.route_plans(id) ON DELETE SET NULL,
  booking_id text REFERENCES public.bookings(id) ON DELETE SET NULL,
  trip_id text REFERENCES public.trips(id) ON DELETE SET NULL,
  scheduled_pickup_at timestamptz,
  scheduled_delivery_at timestamptz,
  trip_status text,
  delivery_proof_url text,
  delivery_proof_notes text,
  completion_remarks text,
  completed_at timestamptz,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transportation_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transportation_requests(id) ON DELETE CASCADE,

  -- D. Cargo / Item Details preserving exact original Supply Chain identifier
  sc_item_id text NOT NULL,
  sc_source_type text NOT NULL DEFAULT 'purchase_request_item'
    CHECK (sc_source_type IN ('purchase_request_item', 'inventory_item', 'external')),
  sc_purchase_request_id text,
  sc_request_number text,
  sc_item_code text,

  item_name text NOT NULL,
  item_category text NOT NULL,
  item_description text,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  unit_of_measurement text NOT NULL,
  total_weight_kg numeric(12, 3) NOT NULL DEFAULT 0 CHECK (total_weight_kg >= 0),
  length_cm numeric(10, 2) CHECK (length_cm IS NULL OR length_cm >= 0),
  width_cm numeric(10, 2) CHECK (width_cm IS NULL OR width_cm >= 0),
  height_cm numeric(10, 2) CHECK (height_cm IS NULL OR height_cm >= 0),
  dimensions_text text,
  handling_requirements text[] NOT NULL DEFAULT '{}'::text[],

  -- FTM item-level execution state
  ftm_item_status text NOT NULL DEFAULT 'pending'
    CHECK (ftm_item_status IN ('pending', 'picked_up', 'delivered', 'failed')),
  picked_up_at timestamptz,
  picked_up_by text,
  delivered_at timestamptz,
  delivered_by text,

  -- Supply Chain status synchronization state
  sc_sync_status text NOT NULL DEFAULT 'not_synced'
    CHECK (sc_sync_status IN ('not_synced', 'synced_on_the_way', 'synced_completed', 'sync_failed')),
  sc_reported_status text,
  sc_last_synced_at timestamptz,
  sc_last_sync_error text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, sc_item_id)
);

CREATE TABLE IF NOT EXISTS public.transportation_request_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transportation_requests(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (
    category IN ('delivery_documents', 'packing_list', 'supporting_documents', 'additional_photos')
  ),
  file_name text NOT NULL,
  content_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0),
  storage_path text NOT NULL UNIQUE,
  uploaded_by_name text,
  uploaded_by_system text NOT NULL DEFAULT 'SUPPLY_CHAIN',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transportation_request_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transportation_requests(id) ON DELETE CASCADE,
  request_item_id uuid REFERENCES public.transportation_request_items(id) ON DELETE SET NULL,
  sc_item_id text NOT NULL,
  target_status text NOT NULL CHECK (target_status IN ('On the Way', 'Completed')),
  sync_result text NOT NULL CHECK (sync_result IN ('success', 'already_synced', 'failed')),
  http_status integer,
  endpoint text NOT NULL,
  idempotency_key text NOT NULL,
  attempt_number integer NOT NULL DEFAULT 1,
  response_payload jsonb,
  error_message text,
  triggered_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  triggered_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transportation_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transportation_requests(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  previous_status text,
  new_status text,
  remarks text,
  actor_name text,
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for FKs, request lookup, item sync, and history ordering
CREATE INDEX IF NOT EXISTS transportation_requests_status_created_idx
  ON public.transportation_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS transportation_requests_requester_email_idx
  ON public.transportation_requests (requester_email, created_at DESC);
CREATE INDEX IF NOT EXISTS transportation_requests_trip_id_idx
  ON public.transportation_requests (trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transportation_requests_booking_id_idx
  ON public.transportation_requests (booking_id) WHERE booking_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transportation_requests_route_plan_id_idx
  ON public.transportation_requests (route_plan_id) WHERE route_plan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transportation_requests_driver_id_idx
  ON public.transportation_requests (assigned_driver_id) WHERE assigned_driver_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transportation_requests_vehicle_id_idx
  ON public.transportation_requests (assigned_vehicle_id) WHERE assigned_vehicle_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS transportation_request_items_request_id_idx
  ON public.transportation_request_items (request_id, created_at ASC);
CREATE INDEX IF NOT EXISTS transportation_request_items_sc_item_id_idx
  ON public.transportation_request_items (sc_item_id);
CREATE INDEX IF NOT EXISTS transportation_request_items_sync_status_idx
  ON public.transportation_request_items (request_id, sc_sync_status);

CREATE INDEX IF NOT EXISTS transportation_request_attachments_request_id_idx
  ON public.transportation_request_attachments (request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS transportation_request_sync_logs_request_id_idx
  ON public.transportation_request_sync_logs (request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transportation_request_sync_logs_item_id_idx
  ON public.transportation_request_sync_logs (request_item_id, created_at DESC);

CREATE INDEX IF NOT EXISTS transportation_request_events_request_id_idx
  ON public.transportation_request_events (request_id, created_at DESC);

-- RLS: Service role only (browser accesses exclusively via authenticated Next.js API routes)
ALTER TABLE public.transportation_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transportation_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transportation_request_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transportation_request_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transportation_request_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.transportation_requests,
  public.transportation_request_items,
  public.transportation_request_attachments,
  public.transportation_request_sync_logs,
  public.transportation_request_events
FROM anon, authenticated;

GRANT ALL ON TABLE
  public.transportation_requests,
  public.transportation_request_items,
  public.transportation_request_attachments,
  public.transportation_request_sync_logs,
  public.transportation_request_events
TO service_role;

COMMIT;
