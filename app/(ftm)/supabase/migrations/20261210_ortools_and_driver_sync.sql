BEGIN;

ALTER TABLE IF EXISTS public.trip_stops
  ADD COLUMN IF NOT EXISTS stop_type text,
  ADD COLUMN IF NOT EXISTS stop_role text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS instructions text,
  ADD COLUMN IF NOT EXISTS proof_url text,
  ADD COLUMN IF NOT EXISTS signature_url text,
  ADD COLUMN IF NOT EXISTS receiver_name text,
  ADD COLUMN IF NOT EXISTS failure_reason text,
  ADD COLUMN IF NOT EXISTS issue_type text,
  ADD COLUMN IF NOT EXISTS distance_from_stop_km numeric,
  ADD COLUMN IF NOT EXISTS skip_reason text,
  ADD COLUMN IF NOT EXISTS scanned_barcodes text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS remarks text,
  ADD COLUMN IF NOT EXISTS service_time_min integer,
  ADD COLUMN IF NOT EXISTS time_window_start_min integer,
  ADD COLUMN IF NOT EXISTS time_window_end_min integer;

ALTER TABLE IF EXISTS public.users
  ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS location_sharing_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_online_at timestamptz;

ALTER TABLE IF EXISTS public.route_plans
  ADD COLUMN IF NOT EXISTS solver_status text,
  ADD COLUMN IF NOT EXISTS is_ortools_optimized boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS manually_adjusted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS route_revision integer NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS public.optimized_routes
  ADD COLUMN IF NOT EXISTS solver_status text,
  ADD COLUMN IF NOT EXISTS objective_value numeric,
  ADD COLUMN IF NOT EXISTS constraints_json jsonb,
  ADD COLUMN IF NOT EXISTS input_hash text,
  ADD COLUMN IF NOT EXISTS is_fallback boolean NOT NULL DEFAULT false;

ALTER TABLE IF EXISTS public.maintenance_history
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_trip_stops_trip_status
  ON public.trip_stops (trip_id, status);

CREATE INDEX IF NOT EXISTS idx_users_role_online
  ON public.users (role, is_online)
  WHERE role = 'driver';

COMMIT;

NOTIFY pgrst, 'reload schema';
