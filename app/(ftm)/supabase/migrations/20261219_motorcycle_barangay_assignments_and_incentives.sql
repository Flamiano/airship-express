-- Motorcycle-specific daily barangay/area delivery assignments (max 2 nearby areas per driver per day)
-- Admin-configurable rules & incentive tiers are stored in public.ftm_system_settings (category = 'driver').

CREATE TABLE IF NOT EXISTS public.ftm_motorcycle_area_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_date date NOT NULL,
  driver_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id text NULL REFERENCES public.vehicles(id) ON DELETE SET NULL,
  assigned_areas jsonb NOT NULL DEFAULT '[]'::jsonb,
  planned_batches jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_assigned_parcels integer NOT NULL DEFAULT 0 CHECK (total_assigned_parcels >= 0),
  total_assigned_weight_kg numeric(10,2) NOT NULL DEFAULT 0 CHECK (total_assigned_weight_kg >= 0),
  estimated_work_minutes integer NOT NULL DEFAULT 0 CHECK (estimated_work_minutes >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','completed','cancelled')),
  assigned_by uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ftm_motorcycle_max_two_areas CHECK (
    jsonb_typeof(assigned_areas) = 'array' AND jsonb_array_length(assigned_areas) <= 2
  ),
  CONSTRAINT ftm_motorcycle_batches_array CHECK (
    jsonb_typeof(planned_batches) = 'array'
  ),
  UNIQUE (assignment_date, driver_id)
);

CREATE INDEX IF NOT EXISTS idx_ftm_motorcycle_area_assignments_date_status
  ON public.ftm_motorcycle_area_assignments (assignment_date DESC, status);

CREATE INDEX IF NOT EXISTS idx_ftm_motorcycle_area_assignments_driver_date
  ON public.ftm_motorcycle_area_assignments (driver_id, assignment_date DESC);

ALTER TABLE public.ftm_motorcycle_area_assignments ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ftm_motorcycle_area_assignments FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.ftm_motorcycle_area_assignments FROM authenticated;
GRANT SELECT ON public.ftm_motorcycle_area_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ftm_motorcycle_area_assignments TO service_role;

DROP POLICY IF EXISTS ftm_motorcycle_area_assignments_select_own ON public.ftm_motorcycle_area_assignments;
CREATE POLICY ftm_motorcycle_area_assignments_select_own
  ON public.ftm_motorcycle_area_assignments
  FOR SELECT
  TO authenticated
  USING (driver_id = auth.uid());

DROP POLICY IF EXISTS ftm_motorcycle_area_assignments_service_role_all ON public.ftm_motorcycle_area_assignments;
CREATE POLICY ftm_motorcycle_area_assignments_service_role_all
  ON public.ftm_motorcycle_area_assignments
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
