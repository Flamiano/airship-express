BEGIN;

-- Bring existing FTM route_plans tables up to the schema expected by route
-- planning persistence. Earlier courier migrations can run before this table
-- exists, and older deployments may not have applied the calculation fields.
ALTER TABLE public.route_plans
  ADD COLUMN IF NOT EXISTS trip_id text,
  ADD COLUMN IF NOT EXISTS bulk_qr_code text,
  ADD COLUMN IF NOT EXISTS courier text,
  ADD COLUMN IF NOT EXISTS courier_id uuid,
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS route_type text,
  ADD COLUMN IF NOT EXISTS vehicle_type text,
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS expected_arrival timestamptz,
  ADD COLUMN IF NOT EXISTS pickup_location text,
  ADD COLUMN IF NOT EXISTS pickup_latitude numeric,
  ADD COLUMN IF NOT EXISTS pickup_longitude numeric,
  ADD COLUMN IF NOT EXISTS delivery_destinations jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS route_geojson jsonb,
  ADD COLUMN IF NOT EXISTS distance_km numeric,
  ADD COLUMN IF NOT EXISTS estimated_duration_min numeric,
  ADD COLUMN IF NOT EXISTS planned_delivery_date date,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS generated_by text DEFAULT 'OR-Tools',
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS baseline_route jsonb,
  ADD COLUMN IF NOT EXISTS optimized_route jsonb,
  ADD COLUMN IF NOT EXISTS stop_sequence jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS depot jsonb,
  ADD COLUMN IF NOT EXISTS vehicle_id text,
  ADD COLUMN IF NOT EXISTS driver_id uuid,
  ADD COLUMN IF NOT EXISTS vehicle_info jsonb,
  ADD COLUMN IF NOT EXISTS driver_info jsonb,
  ADD COLUMN IF NOT EXISTS baseline_distance_km numeric,
  ADD COLUMN IF NOT EXISTS baseline_duration_min numeric,
  ADD COLUMN IF NOT EXISTS optimized_distance_km numeric,
  ADD COLUMN IF NOT EXISTS optimized_duration_min numeric,
  ADD COLUMN IF NOT EXISTS distance_saved_km numeric,
  ADD COLUMN IF NOT EXISTS fuel_efficiency_km_per_l numeric,
  ADD COLUMN IF NOT EXISTS baseline_fuel_liters numeric,
  ADD COLUMN IF NOT EXISTS optimized_fuel_liters numeric,
  ADD COLUMN IF NOT EXISTS fuel_saved_liters numeric,
  ADD COLUMN IF NOT EXISTS fuel_savings numeric,
  ADD COLUMN IF NOT EXISTS eta_impact_min numeric,
  ADD COLUMN IF NOT EXISTS optimization_result jsonb,
  ADD COLUMN IF NOT EXISTS route_details jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'route_plans_courier_id_fkey') THEN
    ALTER TABLE public.route_plans
      ADD CONSTRAINT route_plans_courier_id_fkey
      FOREIGN KEY (courier_id) REFERENCES public.couriers(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'route_plans_vehicle_id_fkey') THEN
    ALTER TABLE public.route_plans
      ADD CONSTRAINT route_plans_vehicle_id_fkey
      FOREIGN KEY (vehicle_id) REFERENCES public.vehicles(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'route_plans_driver_id_fkey') THEN
    ALTER TABLE public.route_plans
      ADD CONSTRAINT route_plans_driver_id_fkey
      FOREIGN KEY (driver_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS route_plans_idempotency_key_uidx
  ON public.route_plans(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_route_plans_courier_id
  ON public.route_plans(courier_id);

COMMIT;
