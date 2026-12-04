-- Booking intake fields, append-only assignment history, and transactional resource assignment.
BEGIN;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS route_plan_id uuid,
  ADD COLUMN IF NOT EXISTS booking_type text NOT NULL DEFAULT 'Business Parcel',
  ADD COLUMN IF NOT EXISTS customer_name text,
  ADD COLUMN IF NOT EXISTS sender_name text,
  ADD COLUMN IF NOT EXISTS sender_phone text,
  ADD COLUMN IF NOT EXISTS pickup_date date,
  ADD COLUMN IF NOT EXISTS pickup_time time,
  ADD COLUMN IF NOT EXISTS pickup_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_schedule timestamptz,
  ADD COLUMN IF NOT EXISTS cargo_type text,
  ADD COLUMN IF NOT EXISTS cargo_description text,
  ADD COLUMN IF NOT EXISTS cargo_weight numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS special_instructions text,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_route_plan_id_fkey;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_route_plan_id_fkey
  FOREIGN KEY (route_plan_id) REFERENCES public.route_plans(id) ON DELETE RESTRICT NOT VALID;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_idempotency_key_uidx
  ON public.bookings(idempotency_key) WHERE idempotency_key IS NOT NULL;

-- A saved route can produce at most one booking, including concurrent requests.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_route_plan_id_uidx
  ON public.bookings(route_plan_id) WHERE route_plan_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_ftm_booking_from_route_plan(
  p_route_plan_id uuid,
  p_payload jsonb
) RETURNS public.bookings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_plan_id uuid;
  v_existing public.bookings%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT id INTO v_plan_id FROM public.route_plans WHERE id = p_route_plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Saved Route Plan not found' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_existing FROM public.bookings WHERE route_plan_id = p_route_plan_id LIMIT 1;
  IF FOUND THEN RETURN v_existing; END IF;

  INSERT INTO public.bookings (
    id, route_plan_id, booking_type, courier, courier_id,
    pickup_location, pickup_latitude, pickup_longitude,
    dropoff_location, dropoff_latitude, dropoff_longitude,
    delivery_destinations, status, cargo_description, cargo_weight,
    pickup_date, pickup_time, pickup_at, delivery_schedule,
    idempotency_key, quantity, priority
  ) VALUES (
    coalesce(nullif(p_payload->>'id',''), 'BK-' || p_route_plan_id::text),
    p_route_plan_id,
    coalesce(nullif(p_payload->>'booking_type',''), 'Business Parcel'),
    coalesce(nullif(p_payload->>'courier',''), 'Airship Express'),
    nullif(p_payload->>'courier_id','')::uuid,
    nullif(p_payload->>'pickup_location',''),
    nullif(p_payload->>'pickup_latitude','')::numeric,
    nullif(p_payload->>'pickup_longitude','')::numeric,
    nullif(p_payload->>'dropoff_location',''),
    nullif(p_payload->>'dropoff_latitude','')::numeric,
    nullif(p_payload->>'dropoff_longitude','')::numeric,
    coalesce(p_payload->'delivery_destinations', '[]'::jsonb),
    coalesce(nullif(p_payload->>'status',''), 'Pending'),
    nullif(p_payload->>'cargo_description',''),
    coalesce(nullif(p_payload->>'cargo_weight','')::numeric, 0),
    nullif(p_payload->>'pickup_date','')::date,
    nullif(p_payload->>'pickup_time','')::time,
    nullif(p_payload->>'pickup_at','')::timestamptz,
    nullif(p_payload->>'delivery_schedule','')::timestamptz,
    coalesce(nullif(p_payload->>'idempotency_key',''), 'route-plan:' || p_route_plan_id::text),
    coalesce(nullif(p_payload->>'quantity','')::integer, 1),
    coalesce(nullif(p_payload->>'priority',''), 'normal')
  ) RETURNING * INTO v_booking;

  RETURN v_booking;
END;
$$;
REVOKE ALL ON FUNCTION public.create_ftm_booking_from_route_plan(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_ftm_booking_from_route_plan(uuid, jsonb) TO service_role;

-- Route changes remain linked to their booking. Keep an unassigned booking in
-- sync; freeze route logistics once assignment or mission history exists.
CREATE OR REPLACE FUNCTION public.sync_ftm_route_plan_booking()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_route_changed boolean;
  v_cancelled boolean;
  v_details jsonb;
  v_destinations jsonb;
  v_last_stop jsonb;
  v_destination jsonb;
  v_origin jsonb;
  v_departure timestamptz;
  v_arrival timestamptz;
BEGIN
  v_route_changed := ROW(NEW.pickup_location, NEW.pickup_latitude, NEW.pickup_longitude,
      NEW.delivery_destinations, NEW.planned_delivery_date, NEW.scheduled_at, NEW.expected_arrival,
      NEW.optimized_distance_km, NEW.optimized_duration_min, NEW.route_details)
    IS DISTINCT FROM ROW(OLD.pickup_location, OLD.pickup_latitude, OLD.pickup_longitude,
      OLD.delivery_destinations, OLD.planned_delivery_date, OLD.scheduled_at, OLD.expected_arrival,
      OLD.optimized_distance_km, OLD.optimized_duration_min, OLD.route_details);
  v_cancelled := lower(coalesce(NEW.status, '')) IN ('cancelled','canceled')
    AND lower(coalesce(OLD.status, '')) NOT IN ('cancelled','canceled');

  IF (v_route_changed OR v_cancelled) AND EXISTS (
    SELECT 1 FROM public.bookings b
    LEFT JOIN public.booking_assignments ba ON ba.booking_id = b.id
    LEFT JOIN public.trips t ON t.booking_id = b.id
    WHERE b.route_plan_id = NEW.id
      AND (b.driver_id IS NOT NULL OR b.vehicle_id IS NOT NULL
        OR ba.status IN ('assigned','accepted','in_progress','completed')
        OR t.id IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'This Route Plan has assignment or mission history. Cancel or complete its booking before changing route logistics.' USING ERRCODE = '23514';
  END IF;

  IF v_route_changed OR v_cancelled THEN
    v_details := coalesce(NEW.route_details, '{}'::jsonb);
    v_destinations := coalesce(NEW.delivery_destinations, '[]'::jsonb);
    v_last_stop := v_destinations -> greatest(jsonb_array_length(v_destinations) - 1, 0);
    v_destination := coalesce(v_details -> 'destination', v_last_stop, '{}'::jsonb);
    v_origin := coalesce(v_details -> 'origin', '{}'::jsonb);
    v_departure := coalesce(NEW.scheduled_at, nullif(v_details #>> '{schedule,depart_at}', '')::timestamptz);
    v_arrival := coalesce(NEW.expected_arrival, nullif(v_details #>> '{schedule,expected_arrival}', '')::timestamptz);

    UPDATE public.bookings b SET
      pickup_location = coalesce(nullif(NEW.pickup_location, ''), nullif(v_origin ->> 'address', ''), nullif(v_origin ->> 'name', ''), b.pickup_location),
      pickup_latitude = coalesce(NEW.pickup_latitude, nullif(v_origin ->> 'lat', '')::numeric, nullif(v_origin ->> 'latitude', '')::numeric),
      pickup_longitude = coalesce(NEW.pickup_longitude, nullif(v_origin ->> 'lng', '')::numeric, nullif(v_origin ->> 'longitude', '')::numeric),
      dropoff_location = coalesce(nullif(v_destination ->> 'address', ''), nullif(v_destination ->> 'name', ''), nullif(v_destination ->> 'location', ''), b.dropoff_location),
      dropoff_latitude = coalesce(nullif(v_destination ->> 'lat', '')::numeric, nullif(v_destination ->> 'latitude', '')::numeric),
      dropoff_longitude = coalesce(nullif(v_destination ->> 'lng', '')::numeric, nullif(v_destination ->> 'longitude', '')::numeric),
      delivery_destinations = v_destinations,
      pickup_date = coalesce(v_departure::date, NEW.planned_delivery_date),
      pickup_time = v_departure::time,
      pickup_at = v_departure,
      delivery_schedule = v_arrival,
      cargo_weight = coalesce(nullif(v_details ->> 'estimated_load_kg', '')::numeric, nullif(v_details ->> 'cargo_weight_kg', '')::numeric, b.cargo_weight),
      status = CASE WHEN v_cancelled THEN 'CANCELLED' ELSE b.status END
    WHERE b.route_plan_id = NEW.id
      AND lower(coalesce(b.status, 'pending')) IN ('pending','planned','ready');
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sync_ftm_route_plan_booking_trigger ON public.route_plans;
CREATE TRIGGER sync_ftm_route_plan_booking_trigger
  AFTER UPDATE ON public.route_plans
  FOR EACH ROW EXECUTE FUNCTION public.sync_ftm_route_plan_booking();
REVOKE ALL ON FUNCTION public.sync_ftm_route_plan_booking() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS assignment_status text NOT NULL DEFAULT 'available';
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS dispatch_status text NOT NULL DEFAULT 'available';

CREATE TABLE IF NOT EXISTS public.booking_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id text NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  previous_driver_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  previous_vehicle_id text REFERENCES public.vehicles(id) ON DELETE SET NULL,
  driver_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  vehicle_id text REFERENCES public.vehicles(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('assigned','reassigned','cancelled','completed')),
  reason text,
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_assignment_history_booking_created_idx
  ON public.booking_assignment_history(booking_id, created_at DESC);
ALTER TABLE public.booking_assignment_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS booking_assignment_history_service_role ON public.booking_assignment_history;
CREATE POLICY booking_assignment_history_service_role ON public.booking_assignment_history
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.assign_ftm_booking_resources(
  p_booking_id text,
  p_driver_id uuid,
  p_vehicle_id text,
  p_driver_name text,
  p_vehicle_plate text,
  p_actor_id uuid
) RETURNS public.bookings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_driver public.users%ROWTYPE;
  v_vehicle public.vehicles%ROWTYPE;
  v_previous public.booking_assignments%ROWTYPE;
  v_start timestamptz;
  v_end timestamptz;
  v_old_vehicle text;
  v_old_driver uuid;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002'; END IF;
  IF upper(coalesce(v_booking.status, '')) IN ('CANCELLED','COMPLETED','DELIVERED') THEN
    RAISE EXCEPTION 'A completed or cancelled booking cannot be assigned' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_driver FROM public.users WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND OR coalesce(v_driver.role::text, '') <> 'driver' OR v_driver.is_active IS FALSE
     OR lower(coalesce(v_driver.dispatch_status, 'available')) IN ('unavailable','inactive','disabled','suspended','on leave','on_leave','busy','in use','on trip') THEN
    RAISE EXCEPTION 'Driver is not eligible for assignment' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_vehicle FROM public.vehicles WHERE id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not found' USING ERRCODE = 'P0002'; END IF;
  IF v_driver.courier_id IS NULL OR v_vehicle.courier_id IS NULL OR v_driver.courier_id <> v_vehicle.courier_id
     OR (v_booking.courier_id IS NOT NULL AND v_booking.courier_id <> v_vehicle.courier_id) THEN
    RAISE EXCEPTION 'Driver and vehicle must belong to the booking courier' USING ERRCODE = '23514';
  END IF;
  IF lower(coalesce(v_vehicle.status::text, '')) IN ('maintenance','under maintenance','under_repair','out of service','unavailable','breakdown','unsafe','in use','on trip','busy')
     OR lower(coalesce(v_vehicle.availability::text, '')) IN ('maintenance','under maintenance','under_repair','out of service','unavailable','breakdown','unsafe','in use','on trip','busy') THEN
    RAISE EXCEPTION 'Vehicle is unavailable' USING ERRCODE = '23514';
  END IF;
  IF coalesce(v_booking.cargo_weight, 0) > coalesce(v_vehicle.capacity_kg, 0) THEN
    RAISE EXCEPTION 'Cargo weight exceeds vehicle capacity' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_previous FROM public.booking_assignments WHERE booking_id = p_booking_id FOR UPDATE;
  v_old_vehicle := v_previous.vehicle_id;
  v_old_driver := v_previous.driver_id;
  v_start := coalesce(v_booking.pickup_at, (v_booking.pickup_date + coalesce(v_booking.pickup_time, time '00:00'))::timestamptz);
  v_end := coalesce(v_booking.delivery_schedule, v_start + interval '4 hours');

  IF EXISTS (
    SELECT 1 FROM public.booking_assignments ba
    JOIN public.bookings b ON b.id = ba.booking_id
    WHERE ba.booking_id <> p_booking_id
      AND ba.status IN ('assigned','accepted','in_progress')
      AND (ba.driver_id = p_driver_id OR ba.vehicle_id = p_vehicle_id)
      AND (v_start IS NULL OR coalesce(b.pickup_at, (b.pickup_date + coalesce(b.pickup_time, time '00:00'))::timestamptz) IS NULL
        OR tstzrange(coalesce(b.pickup_at, (b.pickup_date + coalesce(b.pickup_time, time '00:00'))::timestamptz),
             coalesce(b.delivery_schedule, coalesce(b.pickup_at, (b.pickup_date + coalesce(b.pickup_time, time '00:00'))::timestamptz) + interval '4 hours'), '[)')
           && tstzrange(v_start, v_end, '[)'))
  ) THEN RAISE EXCEPTION 'Driver or vehicle has an overlapping booking assignment' USING ERRCODE = '23505'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.trips t
    LEFT JOIN public.bookings tb ON tb.id = t.booking_id
    WHERE t.booking_id IS DISTINCT FROM p_booking_id
      AND (t.driver_id = p_driver_id OR t.vehicle_id = p_vehicle_id)
      AND lower(regexp_replace(coalesce(t.status,''), '[^a-zA-Z0-9]+', '', 'g'))
        IN ('assigned','accepted','pickupassigned','pickupconfirmed','driverassigned','vehicleassigned','scheduled','dispatching','dispatched','intransit','delivering','enroute','active','moving','delayed','late')
      AND (v_start IS NULL OR tb.id IS NULL OR coalesce(tb.pickup_at, (tb.pickup_date + coalesce(tb.pickup_time, time '00:00'))::timestamptz) IS NULL
        OR tstzrange(coalesce(tb.pickup_at, (tb.pickup_date + coalesce(tb.pickup_time, time '00:00'))::timestamptz),
             coalesce(tb.delivery_schedule, coalesce(tb.pickup_at, (tb.pickup_date + coalesce(tb.pickup_time, time '00:00'))::timestamptz) + interval '4 hours'), '[)')
           && tstzrange(v_start, v_end, '[)'))
  ) THEN RAISE EXCEPTION 'Driver or vehicle is already on an active trip' USING ERRCODE = '23505'; END IF;

  INSERT INTO public.booking_assignments (booking_id, driver_id, vehicle_id, route_plan_id, assigned_at, status, updated_at)
  VALUES (p_booking_id, p_driver_id, p_vehicle_id, v_booking.route_plan_id, now(), 'assigned', now())
  ON CONFLICT (booking_id) DO UPDATE SET driver_id = EXCLUDED.driver_id, vehicle_id = EXCLUDED.vehicle_id,
    route_plan_id = EXCLUDED.route_plan_id, assigned_at = now(), status = 'assigned', updated_at = now();

  UPDATE public.bookings SET driver_id = p_driver_id, driver_name = p_driver_name,
    vehicle_id = p_vehicle_id, vehicle_plate = p_vehicle_plate, status = 'DRIVER_VEHICLE_ASSIGNED'
  WHERE id = p_booking_id RETURNING * INTO v_booking;

  INSERT INTO public.booking_assignment_history (booking_id, previous_driver_id, previous_vehicle_id, driver_id, vehicle_id, action, actor_id)
  VALUES (p_booking_id, v_old_driver, v_old_vehicle, p_driver_id, p_vehicle_id,
    CASE WHEN v_old_driver IS NULL AND v_old_vehicle IS NULL THEN 'assigned' ELSE 'reassigned' END, p_actor_id);

  UPDATE public.vehicles SET status = 'Assigned', availability = 'assigned', assignment_status = 'assigned' WHERE id = p_vehicle_id;
  UPDATE public.users SET dispatch_status = 'assigned' WHERE id = p_driver_id;
  IF v_old_vehicle IS NOT NULL AND v_old_vehicle <> p_vehicle_id
     AND NOT EXISTS (SELECT 1 FROM public.booking_assignments WHERE vehicle_id = v_old_vehicle AND status IN ('assigned','accepted','in_progress'))
     AND NOT EXISTS (SELECT 1 FROM public.trips WHERE vehicle_id = v_old_vehicle AND lower(status) NOT IN ('completed','cancelled','canceled','delivered')) THEN
    UPDATE public.vehicles SET status = 'Available', availability = 'available', assignment_status = 'available' WHERE id = v_old_vehicle;
  END IF;
  IF v_old_driver IS NOT NULL AND v_old_driver <> p_driver_id
     AND NOT EXISTS (SELECT 1 FROM public.booking_assignments WHERE driver_id = v_old_driver AND status IN ('assigned','accepted','in_progress'))
     AND NOT EXISTS (SELECT 1 FROM public.trips WHERE driver_id = v_old_driver AND lower(status) NOT IN ('completed','cancelled','canceled','delivered')) THEN
    UPDATE public.users SET dispatch_status = 'available' WHERE id = v_old_driver;
  END IF;
  RETURN v_booking;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_ftm_booking_resources(text, uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_ftm_booking_resources(text, uuid, text, text, text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.cancel_ftm_booking(p_booking_id text, p_actor_id uuid, p_reason text DEFAULT NULL)
RETURNS public.bookings LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_assignment public.booking_assignments%ROWTYPE;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002'; END IF;
  IF upper(coalesce(v_booking.status,'')) IN ('COMPLETED','DELIVERED') THEN
    RAISE EXCEPTION 'A completed booking cannot be cancelled' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_assignment FROM public.booking_assignments WHERE booking_id = p_booking_id FOR UPDATE;
  IF FOUND THEN
    UPDATE public.booking_assignments SET status = 'cancelled', updated_at = now() WHERE booking_id = p_booking_id;
    INSERT INTO public.booking_assignment_history (booking_id, previous_driver_id, previous_vehicle_id, action, reason, actor_id)
    VALUES (p_booking_id, v_assignment.driver_id, v_assignment.vehicle_id, 'cancelled', p_reason, p_actor_id);
    UPDATE public.trips SET status = 'Cancelled', updated_at = now() WHERE booking_id = p_booking_id
      AND lower(coalesce(status,'')) NOT IN ('completed','delivered','cancelled','canceled');
    IF NOT EXISTS (SELECT 1 FROM public.booking_assignments WHERE vehicle_id = v_assignment.vehicle_id AND status IN ('assigned','accepted','in_progress'))
       AND NOT EXISTS (SELECT 1 FROM public.trips WHERE vehicle_id = v_assignment.vehicle_id AND lower(status) NOT IN ('completed','cancelled','canceled','delivered')) THEN
      UPDATE public.vehicles SET status = 'Available', availability = 'available', assignment_status = 'available' WHERE id = v_assignment.vehicle_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.booking_assignments WHERE driver_id = v_assignment.driver_id AND status IN ('assigned','accepted','in_progress'))
       AND NOT EXISTS (SELECT 1 FROM public.trips WHERE driver_id = v_assignment.driver_id AND lower(status) NOT IN ('completed','cancelled','canceled','delivered')) THEN
      UPDATE public.users SET dispatch_status = 'available' WHERE id = v_assignment.driver_id;
    END IF;
  END IF;
  UPDATE public.bookings SET status = 'CANCELLED' WHERE id = p_booking_id RETURNING * INTO v_booking;
  RETURN v_booking;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_ftm_booking(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_ftm_booking(text, uuid, text) TO service_role;

COMMIT;
