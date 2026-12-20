-- Department intake is accessed through authenticated, department-scoped server APIs.
-- Restrictive policies also protect it when a pre-existing policy allows all users.
BEGIN;

CREATE OR REPLACE FUNCTION public.ftm_portal_is_fleet_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid()
      AND lower(btrim(role, E' \t\n\r')) IN ('admin', 'fleet_manager', 'dispatcher', 'finance', 'driver')
      AND is_active IS DISTINCT FROM false
  );
$$;
REVOKE ALL ON FUNCTION public.ftm_portal_is_fleet_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ftm_portal_is_fleet_staff() TO authenticated, service_role;

-- If RLS was disabled, retain the previous access to unrelated booking types.
-- If it was enabled, keep every existing policy and its restrictions intact.
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bookings'::regclass) THEN
    CREATE POLICY ftm_portal_preserve_other_bookings ON public.bookings
      FOR ALL TO authenticated, anon
      USING (booking_type IS NULL OR booking_type NOT IN ('Department Delivery Request', 'Supply Chain Transport'))
      WITH CHECK (booking_type IS NULL OR booking_type NOT IN ('Department Delivery Request', 'Supply Chain Transport'));
  END IF;
END;
$$;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ftm_department_requests_fleet_read ON public.bookings;
CREATE POLICY ftm_department_requests_fleet_read ON public.bookings
  FOR SELECT TO authenticated
  USING (booking_type IN ('Department Delivery Request', 'Supply Chain Transport') AND public.ftm_portal_is_fleet_staff());

DROP POLICY IF EXISTS ftm_department_requests_staff_only ON public.bookings;
CREATE POLICY ftm_department_requests_staff_only ON public.bookings AS RESTRICTIVE
  FOR ALL TO authenticated
  USING (booking_type IS NULL OR booking_type NOT IN ('Department Delivery Request', 'Supply Chain Transport') OR public.ftm_portal_is_fleet_staff())
  WITH CHECK (booking_type IS NULL OR booking_type NOT IN ('Department Delivery Request', 'Supply Chain Transport') OR public.ftm_portal_is_fleet_staff());

DROP POLICY IF EXISTS ftm_department_requests_no_anonymous_access ON public.bookings;
CREATE POLICY ftm_department_requests_no_anonymous_access ON public.bookings AS RESTRICTIVE
  FOR ALL TO anon
  USING (booking_type IS NULL OR booking_type NOT IN ('Department Delivery Request', 'Supply Chain Transport'))
  WITH CHECK (booking_type IS NULL OR booking_type NOT IN ('Department Delivery Request', 'Supply Chain Transport'));

-- Requester profiles cannot change their own department or elevate their role.
-- Existing staff/profile policies remain responsible for other account types.
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.users'::regclass) THEN
    CREATE POLICY ftm_portal_preserve_existing_profiles ON public.users
      FOR ALL TO authenticated, anon USING (true) WITH CHECK (true);
  END IF;
END;
$$;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- A broad legacy profile policy must not permit escalation into a fleet role.
-- Ordinary name/contact edits and server-managed account updates are unchanged.
CREATE OR REPLACE FUNCTION public.ftm_portal_guard_account_authority()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE authority_changed boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    authority_changed := NEW.department_id IS NOT NULL
      OR lower(btrim(NEW.role, E' \t\n\r')) IS DISTINCT FROM 'customer';
  ELSE
    authority_changed := NEW.role IS DISTINCT FROM OLD.role
      OR NEW.department_id IS DISTINCT FROM OLD.department_id
      OR NEW.is_active IS DISTINCT FROM OLD.is_active;
  END IF;
  IF auth.role() IN ('authenticated', 'anon') THEN
    IF authority_changed THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.users WHERE id = auth.uid()
          AND lower(btrim(role, E' \t\n\r')) IN ('admin', 'fleet_manager')
          AND is_active IS DISTINCT FROM false
      ) THEN
        RAISE EXCEPTION 'Account roles and departments are managed by FTM administrators.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ftm_portal_guard_account_authority() FROM PUBLIC;
DROP TRIGGER IF EXISTS ftm_portal_guard_account_authority ON public.users;
CREATE TRIGGER ftm_portal_guard_account_authority BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.ftm_portal_guard_account_authority();

DROP POLICY IF EXISTS ftm_portal_protect_requester_profiles ON public.users;
CREATE POLICY ftm_portal_protect_requester_profiles ON public.users AS RESTRICTIVE
  FOR UPDATE TO authenticated
  USING (lower(btrim(role, E' \t\n\r')) <> 'department_requester' OR public.ftm_portal_is_fleet_staff())
  WITH CHECK (lower(btrim(role, E' \t\n\r')) <> 'department_requester' OR public.ftm_portal_is_fleet_staff());

DROP POLICY IF EXISTS ftm_portal_protect_requester_deletion ON public.users;
CREATE POLICY ftm_portal_protect_requester_deletion ON public.users AS RESTRICTIVE
  FOR DELETE TO authenticated
  USING (lower(btrim(role, E' \t\n\r')) <> 'department_requester' OR public.ftm_portal_is_fleet_staff());

NOTIFY pgrst, 'reload schema';
COMMIT;
