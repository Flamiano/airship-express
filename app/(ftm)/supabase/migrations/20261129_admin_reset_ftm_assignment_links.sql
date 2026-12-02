CREATE OR REPLACE FUNCTION public.reset_ftm_assignment_links()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  ftm_courier_ids uuid[];
  ftm_driver_ids uuid[];
  ftm_vehicle_ids text[];
  ftm_booking_ids text[];
  ftm_trip_ids text[];
  ftm_route_plan_ids uuid[];
  booking_assignment_rows integer := 0;
  driver_assignment_rows integer := 0;
  bookings_cleared integer := 0;
  trips_cleared integer := 0;
  route_plans_cleared integer := 0;
  booking_statuses_reset integer := 0;
  trip_statuses_reset integer := 0;
  route_plan_statuses_reset integer := 0;
  users_unlinked integer := 0;
  vehicles_cleared integer := 0;
BEGIN
  SELECT array_agg(id)
  INTO ftm_courier_ids
  FROM public.couriers
  WHERE lower(name) = 'airship express' OR upper(code) = 'AIRSHIP';

  IF COALESCE(cardinality(ftm_courier_ids), 0) = 0 THEN
    RETURN jsonb_build_object(
      'bookings_cleared', 0,
      'trips_cleared', 0,
      'route_plans_cleared', 0,
      'booking_assignments_deleted', 0,
      'driver_assignments_deleted', 0,
      'booking_statuses_reset', 0,
      'trip_statuses_reset', 0,
      'route_plan_statuses_reset', 0,
      'users_unlinked', 0,
      'vehicles_cleared', 0
    );
  END IF;

  SELECT array_agg(id)
  INTO ftm_driver_ids
  FROM public.users
  WHERE role = 'driver' AND courier_id = ANY(ftm_courier_ids);

  SELECT array_agg(id::text)
  INTO ftm_vehicle_ids
  FROM public.vehicles
  WHERE courier_id = ANY(ftm_courier_ids);

  SELECT array_agg(id)
  INTO ftm_route_plan_ids
  FROM public.route_plans
  WHERE courier_id = ANY(ftm_courier_ids)
     OR vehicle_id::text = ANY(COALESCE(ftm_vehicle_ids, ARRAY[]::text[]))
     OR driver_id = ANY(COALESCE(ftm_driver_ids, ARRAY[]::uuid[]));

  SELECT array_agg(id::text)
  INTO ftm_booking_ids
  FROM public.bookings
  WHERE courier_id = ANY(ftm_courier_ids)
     OR vehicle_id::text = ANY(COALESCE(ftm_vehicle_ids, ARRAY[]::text[]))
     OR driver_id = ANY(COALESCE(ftm_driver_ids, ARRAY[]::uuid[]))
     OR route_plan_id = ANY(COALESCE(ftm_route_plan_ids, ARRAY[]::uuid[]));

  SELECT array_agg(id::text)
  INTO ftm_trip_ids
  FROM public.trips
  WHERE courier_id = ANY(ftm_courier_ids)
     OR vehicle_id::text = ANY(COALESCE(ftm_vehicle_ids, ARRAY[]::text[]))
     OR driver_id = ANY(COALESCE(ftm_driver_ids, ARRAY[]::uuid[]))
     OR booking_id::text = ANY(COALESCE(ftm_booking_ids, ARRAY[]::text[]))
     OR route_plan_id = ANY(COALESCE(ftm_route_plan_ids, ARRAY[]::uuid[]));

  SELECT array_agg(DISTINCT route_plan_id)
  INTO ftm_route_plan_ids
  FROM (
    SELECT unnest(COALESCE(ftm_route_plan_ids, ARRAY[]::uuid[])) AS route_plan_id
    UNION
    SELECT route_plan_id
    FROM public.trips
    WHERE id::text = ANY(COALESCE(ftm_trip_ids, ARRAY[]::text[]))
      AND route_plan_id IS NOT NULL
  ) scoped_route_plans;

  DELETE FROM public.booking_assignments
  WHERE booking_id::text = ANY(COALESCE(ftm_booking_ids, ARRAY[]::text[]))
     OR vehicle_id::text = ANY(COALESCE(ftm_vehicle_ids, ARRAY[]::text[]))
     OR driver_id::text = ANY(COALESCE(ftm_driver_ids::text[], ARRAY[]::text[]));
  GET DIAGNOSTICS booking_assignment_rows = ROW_COUNT;

  IF to_regclass('public.driver_assignments') IS NOT NULL THEN
    EXECUTE
      'DELETE FROM public.driver_assignments
       WHERE vehicle_id::text = ANY($1)
          OR driver_id::text = ANY($2)'
    USING
      COALESCE(ftm_vehicle_ids, ARRAY[]::text[]),
      COALESCE(ftm_driver_ids::text[], ARRAY[]::text[]);
    GET DIAGNOSTICS driver_assignment_rows = ROW_COUNT;
  END IF;

  UPDATE public.bookings
  SET driver_id = NULL,
      driver_name = NULL,
      vehicle_id = NULL,
      vehicle_plate = NULL
  WHERE id::text = ANY(COALESCE(ftm_booking_ids, ARRAY[]::text[]))
    AND (driver_id IS NOT NULL OR driver_name IS NOT NULL OR vehicle_id IS NOT NULL OR vehicle_plate IS NOT NULL);
  GET DIAGNOSTICS bookings_cleared = ROW_COUNT;

  UPDATE public.trips
  SET driver_id = NULL,
      driver_name = NULL,
      vehicle_id = NULL,
      vehicle_plate = NULL
  WHERE id::text = ANY(COALESCE(ftm_trip_ids, ARRAY[]::text[]))
    AND (driver_id IS NOT NULL OR driver_name IS NOT NULL OR vehicle_id IS NOT NULL OR vehicle_plate IS NOT NULL);
  GET DIAGNOSTICS trips_cleared = ROW_COUNT;

  UPDATE public.route_plans
  SET driver_id = NULL,
      vehicle_id = NULL,
      driver_info = NULL,
      vehicle_info = NULL
  WHERE id = ANY(COALESCE(ftm_route_plan_ids, ARRAY[]::uuid[]))
    AND (driver_id IS NOT NULL OR vehicle_id IS NOT NULL OR driver_info IS NOT NULL OR vehicle_info IS NOT NULL);
  GET DIAGNOSTICS route_plans_cleared = ROW_COUNT;

  UPDATE public.bookings
  SET status = 'Pending'
  WHERE id::text = ANY(COALESCE(ftm_booking_ids, ARRAY[]::text[]))
    AND status IS DISTINCT FROM 'Pending';
  GET DIAGNOSTICS booking_statuses_reset = ROW_COUNT;

  UPDATE public.trips
  SET status = 'pending'
  WHERE id::text = ANY(COALESCE(ftm_trip_ids, ARRAY[]::text[]))
    AND status IS DISTINCT FROM 'pending';
  GET DIAGNOSTICS trip_statuses_reset = ROW_COUNT;

  UPDATE public.route_plans
  SET status = 'draft'
  WHERE id = ANY(COALESCE(ftm_route_plan_ids, ARRAY[]::uuid[]))
    AND status IS DISTINCT FROM 'draft';
  GET DIAGNOSTICS route_plan_statuses_reset = ROW_COUNT;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'vehicle_id'
  ) THEN
    EXECUTE
      'UPDATE public.users
       SET vehicle_id = NULL
       WHERE id = ANY($1) AND vehicle_id IS NOT NULL'
    USING COALESCE(ftm_driver_ids, ARRAY[]::uuid[]);
    GET DIAGNOSTICS users_unlinked = ROW_COUNT;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'vehicles'
      AND column_name = 'assignment_status'
  ) THEN
    EXECUTE
      'UPDATE public.vehicles
       SET assignment_status = NULL
       WHERE id::text = ANY($1) AND assignment_status IS NOT NULL'
    USING COALESCE(ftm_vehicle_ids, ARRAY[]::text[]);
    GET DIAGNOSTICS vehicles_cleared = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'bookings_cleared', bookings_cleared,
    'trips_cleared', trips_cleared,
    'route_plans_cleared', route_plans_cleared,
    'booking_assignments_deleted', booking_assignment_rows,
    'driver_assignments_deleted', driver_assignment_rows,
    'booking_statuses_reset', booking_statuses_reset,
    'trip_statuses_reset', trip_statuses_reset,
    'route_plan_statuses_reset', route_plan_statuses_reset,
    'users_unlinked', users_unlinked,
    'vehicles_cleared', vehicles_cleared
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reset_ftm_assignment_links() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_ftm_assignment_links() TO service_role;
