BEGIN;

-- The courier assignment migration predates route_plans on fresh databases.
-- Add the scope column here as well so route-plan persistence can always save
-- and query the courier owner.
ALTER TABLE public.route_plans
  ADD COLUMN IF NOT EXISTS courier_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'route_plans_courier_id_fkey'
  ) THEN
    ALTER TABLE public.route_plans
      ADD CONSTRAINT route_plans_courier_id_fkey
      FOREIGN KEY (courier_id) REFERENCES public.couriers(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_route_plans_courier_id
  ON public.route_plans(courier_id);

COMMIT;
