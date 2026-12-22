-- FTM delivery slot settings are stored in ftm_system_settings.transportation.
-- Serialize booking slot claims with an advisory lock so simultaneous submissions
-- cannot exceed the configured capacity.
CREATE OR REPLACE FUNCTION public.ftm_safe_booking_envelope(raw_value text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  RETURN COALESCE(raw_value::jsonb, '{}'::jsonb);
EXCEPTION WHEN OTHERS THEN
  RETURN '{}'::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION public.ftm_check_department_delivery_slot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  schedule_config jsonb;
  envelope jsonb;
  requested_date date;
  requested_slot text;
  opening_time time;
  closing_time time;
  slot_minutes integer;
  slot_capacity integer;
  operation_days integer[];
  start_at time;
  end_at time;
  slot_label text;
  used_capacity integer;
BEGIN
  IF NEW.booking_type NOT IN ('Department Delivery Request', 'Business Parcel') THEN
    RETURN NEW;
  END IF;

  envelope := public.ftm_safe_booking_envelope(NEW.special_instructions);

  envelope := COALESCE(envelope->'data', envelope);
  IF envelope->>'source_system' <> 'DEPARTMENT_PORTAL' THEN
    RETURN NEW;
  END IF;
  BEGIN
    requested_date := COALESCE(envelope->>'requested_delivery_date', NEW.pickup_date::text)::date;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'A valid delivery date is required.' USING ERRCODE = '22007';
  END;
  requested_slot := COALESCE(envelope->>'preferred_delivery_time', '');

  SELECT config INTO schedule_config
  FROM public.ftm_system_settings
  WHERE category = 'transportation';
  schedule_config := COALESCE(schedule_config, '{}'::jsonb);
  opening_time := COALESCE(NULLIF(schedule_config->>'startTime', '')::time, time '08:00');
  closing_time := COALESCE(NULLIF(schedule_config->>'endTime', '')::time, time '17:00');
  slot_minutes := COALESCE(NULLIF(schedule_config->>'slotDurationMinutes', '')::integer, 120);
  slot_capacity := COALESCE(NULLIF(schedule_config->>'capacityPerSlot', '')::integer, 4);
  SELECT COALESCE(array_agg(value::integer), ARRAY[1,2,3,4,5,6]) INTO operation_days
  FROM jsonb_array_elements_text(COALESCE(schedule_config->'operatingDays', '[1,2,3,4,5,6]'::jsonb));

  PERFORM pg_advisory_xact_lock(hashtext('ftm-delivery-slot'), hashtext(requested_date::text || ':' || requested_slot));

  IF requested_date < (now() AT TIME ZONE 'Asia/Manila')::date
    OR NOT (extract(dow FROM requested_date)::integer = ANY(operation_days))
    OR requested_slot IN (SELECT jsonb_array_elements_text(COALESCE(schedule_config->'blockedSlots', '[]'::jsonb)))
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(COALESCE(schedule_config->'blockedDates', '[]'::jsonb)) AS blocked(date_value)
      WHERE blocked.date_value = requested_date::text
    )
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(COALESCE(schedule_config->'holidays', '[]'::jsonb)) AS holiday(value)
      WHERE holiday.value->>'date' = requested_date::text
    )
  THEN
    RAISE EXCEPTION 'DELIVERY_SLOT_UNAVAILABLE';
  END IF;

  start_at := opening_time;
  WHILE start_at + make_interval(mins => slot_minutes) <= closing_time LOOP
    end_at := start_at + make_interval(mins => slot_minutes);
    slot_label := to_char(start_at, 'HH24:MI') || '-' || to_char(end_at, 'HH24:MI');
    IF slot_label = requested_slot THEN EXIT; END IF;
    start_at := end_at;
  END LOOP;
  IF slot_label IS DISTINCT FROM requested_slot THEN
    RAISE EXCEPTION 'DELIVERY_SLOT_UNAVAILABLE';
  END IF;

  SELECT count(*)::integer INTO used_capacity
  FROM public.bookings existing
  WHERE existing.booking_type IN ('Department Delivery Request', 'Business Parcel')
    AND lower(COALESCE(existing.status, '')) NOT IN ('cancelled', 'canceled', 'rejected', 'declined')
    AND COALESCE(
      NULLIF(public.ftm_safe_booking_envelope(existing.special_instructions)->'data'->>'requested_delivery_date', '')::date,
      existing.pickup_date
    ) = requested_date
    AND COALESCE(public.ftm_safe_booking_envelope(existing.special_instructions)->'data'->>'preferred_delivery_time', '') = requested_slot;
  IF used_capacity >= slot_capacity THEN
    RAISE EXCEPTION 'DELIVERY_SLOT_UNAVAILABLE';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ftm_department_delivery_slot_capacity ON public.bookings;
CREATE TRIGGER ftm_department_delivery_slot_capacity
BEFORE INSERT ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.ftm_check_department_delivery_slot();
