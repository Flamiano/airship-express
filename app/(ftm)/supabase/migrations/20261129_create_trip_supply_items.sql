BEGIN;

CREATE TABLE IF NOT EXISTS public.trip_supply_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id text NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  item_name text NOT NULL,
  description text,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'unit',
  weight_kg numeric(12, 3) CHECK (weight_kg IS NULL OR weight_kg >= 0),
  receiving_department text,
  delivery_location text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'loaded', 'in_transit', 'delivered', 'issue')),
  notes text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.trip_supply_item_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supply_item_id uuid NOT NULL REFERENCES public.trip_supply_items(id) ON DELETE CASCADE,
  trip_id text NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending', 'loaded', 'in_transit', 'delivered', 'issue')),
  remarks text,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trip_supply_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_supply_item_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trip_supply_items, public.trip_supply_item_events FROM anon, authenticated;
GRANT ALL ON TABLE public.trip_supply_items, public.trip_supply_item_events TO service_role;

CREATE INDEX IF NOT EXISTS trip_supply_items_trip_id_idx
  ON public.trip_supply_items (trip_id, created_at);
CREATE INDEX IF NOT EXISTS trip_supply_item_events_item_created_idx
  ON public.trip_supply_item_events (supply_item_id, created_at);

COMMIT;
