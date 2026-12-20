-- Vehicle-inclusive driver incentive payouts, duplicate-credit locks, and audit logs.
-- Also ensures ftm_motorcycle_area_assignments exists idempotently.
-- Admin-configurable per-vehicle-category rules live in public.ftm_system_settings (category = 'driver').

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

CREATE TABLE IF NOT EXISTS public.ftm_driver_incentive_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_date date NOT NULL,
  driver_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id text NULL REFERENCES public.vehicles(id) ON DELETE SET NULL,
  vehicle_type text NOT NULL DEFAULT 'Van',
  vehicle_category text NOT NULL CHECK (
    vehicle_category IN ('motorcycle','car','van','pickup_truck','medium_truck','heavy_truck')
  ),
  assigned_areas jsonb NOT NULL DEFAULT '[]'::jsonb,
  verified_completed_parcels integer NOT NULL DEFAULT 0 CHECK (verified_completed_parcels >= 0),
  daily_parcel_target integer NOT NULL DEFAULT 0 CHECK (daily_parcel_target >= 0),
  excluded_parcels_count integer NOT NULL DEFAULT 0 CHECK (excluded_parcels_count >= 0),
  base_compensation numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_compensation >= 0),
  per_parcel_incentive numeric(12,2) NOT NULL DEFAULT 0 CHECK (per_parcel_incentive >= 0),
  tier_bonus numeric(12,2) NOT NULL DEFAULT 0 CHECK (tier_bonus >= 0),
  on_time_bonus numeric(12,2) NOT NULL DEFAULT 0 CHECK (on_time_bonus >= 0),
  route_distance_bonus numeric(12,2) NOT NULL DEFAULT 0 CHECK (route_distance_bonus >= 0),
  total_additional_incentives numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_additional_incentives >= 0),
  deductions_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (deductions_amount >= 0),
  adjustments_amount numeric(12,2) NOT NULL DEFAULT 0,
  adjustment_reason text NULL,
  total_calculated_payout numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_calculated_payout >= 0),
  active_tier_label text NULL,
  credited_parcel_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  calculation_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  approval_status text NOT NULL DEFAULT 'pending_approval' CHECK (
    approval_status IN ('calculated','pending_approval','approved','released','rejected')
  ),
  approved_by uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  approval_remarks text NULL,
  released_by uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  released_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payout_date, driver_id)
);

-- Idempotent column and constraint upgrades for existing installations
ALTER TABLE public.ftm_driver_incentive_payouts
  ADD COLUMN IF NOT EXISTS deductions_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (deductions_amount >= 0),
  ADD COLUMN IF NOT EXISTS adjustments_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS adjustment_reason text NULL,
  ADD COLUMN IF NOT EXISTS released_by uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS released_at timestamptz NULL;

ALTER TABLE public.ftm_driver_incentive_payouts
  DROP CONSTRAINT IF EXISTS ftm_driver_incentive_payouts_approval_status_check;
ALTER TABLE public.ftm_driver_incentive_payouts
  ADD CONSTRAINT ftm_driver_incentive_payouts_approval_status_check CHECK (
    approval_status IN ('calculated','pending_approval','approved','released','rejected')
  );

CREATE INDEX IF NOT EXISTS idx_ftm_driver_incentive_payouts_date_cat
  ON public.ftm_driver_incentive_payouts (payout_date DESC, vehicle_category, approval_status);

CREATE INDEX IF NOT EXISTS idx_ftm_driver_incentive_payouts_driver_date
  ON public.ftm_driver_incentive_payouts (driver_id, payout_date DESC);

-- Database-level duplicate-credit lock: a parcel can be credited ONCE across all payouts.
CREATE TABLE IF NOT EXISTS public.ftm_driver_incentive_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parcel_id text NOT NULL UNIQUE,
  payout_id uuid NOT NULL REFERENCES public.ftm_driver_incentive_payouts(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  trip_id text NULL,
  payout_date date NOT NULL,
  credited_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ftm_driver_incentive_credits_driver_date
  ON public.ftm_driver_incentive_credits (driver_id, payout_date DESC);

CREATE TABLE IF NOT EXISTS public.ftm_driver_incentive_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payout_id uuid NULL REFERENCES public.ftm_driver_incentive_payouts(id) ON DELETE SET NULL,
  driver_id uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (
    action IN (
      'calculated','recalculated','submitted_for_approval',
      'approved','released','rejected','adjustment_applied',
      'policy_updated','duplicate_credit_blocked'
    )
  ),
  actor_id uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  previous_total numeric(12,2) NULL,
  new_total numeric(12,2) NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ftm_driver_incentive_audit_logs
  DROP CONSTRAINT IF EXISTS ftm_driver_incentive_audit_logs_action_check;
ALTER TABLE public.ftm_driver_incentive_audit_logs
  ADD CONSTRAINT ftm_driver_incentive_audit_logs_action_check CHECK (
    action IN (
      'calculated','recalculated','submitted_for_approval',
      'approved','released','rejected','adjustment_applied',
      'policy_updated','duplicate_credit_blocked'
    )
  );

CREATE INDEX IF NOT EXISTS idx_ftm_driver_incentive_audit_created
  ON public.ftm_driver_incentive_audit_logs (created_at DESC);

ALTER TABLE public.ftm_driver_incentive_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftm_driver_incentive_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftm_driver_incentive_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ftm_driver_incentive_payouts, public.ftm_driver_incentive_credits, public.ftm_driver_incentive_audit_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.ftm_driver_incentive_payouts, public.ftm_driver_incentive_credits, public.ftm_driver_incentive_audit_logs FROM authenticated;
GRANT SELECT ON public.ftm_driver_incentive_payouts, public.ftm_driver_incentive_credits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ftm_driver_incentive_payouts, public.ftm_driver_incentive_credits, public.ftm_driver_incentive_audit_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.ftm_driver_incentive_audit_logs_id_seq TO service_role;

DROP POLICY IF EXISTS ftm_driver_incentive_payouts_select_own ON public.ftm_driver_incentive_payouts;
CREATE POLICY ftm_driver_incentive_payouts_select_own
  ON public.ftm_driver_incentive_payouts FOR SELECT TO authenticated
  USING (driver_id = auth.uid());

DROP POLICY IF EXISTS ftm_driver_incentive_credits_select_own ON public.ftm_driver_incentive_credits;
CREATE POLICY ftm_driver_incentive_credits_select_own
  ON public.ftm_driver_incentive_credits FOR SELECT TO authenticated
  USING (driver_id = auth.uid());

DROP POLICY IF EXISTS ftm_driver_incentive_payouts_service_all ON public.ftm_driver_incentive_payouts;
CREATE POLICY ftm_driver_incentive_payouts_service_all
  ON public.ftm_driver_incentive_payouts FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS ftm_driver_incentive_credits_service_all ON public.ftm_driver_incentive_credits;
CREATE POLICY ftm_driver_incentive_credits_service_all
  ON public.ftm_driver_incentive_credits FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS ftm_driver_incentive_audit_service_all ON public.ftm_driver_incentive_audit_logs;
CREATE POLICY ftm_driver_incentive_audit_service_all
  ON public.ftm_driver_incentive_audit_logs FOR ALL TO service_role
  USING (true) WITH CHECK (true);
