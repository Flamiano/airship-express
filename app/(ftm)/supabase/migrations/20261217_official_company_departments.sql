-- Map and seed the 7 official Airship Express company departments into public.ftm_departments.
-- Updates existing seeded rows by code/name to preserve users.department_id foreign keys, then inserts any missing ones.

BEGIN;

WITH mapping(old_code, new_code, new_name) AS (
  VALUES
    ('HR',   'HRMS', 'Human Resource Management System (HRMS / HCM)'),
    ('FIN',  'FMS',  'Financial Management System (Transaction Core)'),
    ('SC',   'SCIM', 'Supply Chain & Inventory Management'),
    ('FTM',  'FTM',  'Fleet & Transportation Management'),
    ('OPS',  'FOSE', 'Freight Operations & Shipment Execution'),
    ('WH',   'SPNC', 'Service Provider & Network Control'),
    ('ADM',  'CRBC', 'Customer Relationship & Business Control')
)
UPDATE public.ftm_departments AS d
SET
  code = m.new_code,
  name = m.new_name,
  is_active = true,
  updated_at = now()
FROM mapping AS m
WHERE upper(trim(d.code)) = m.old_code
   OR upper(trim(d.code)) = m.new_code;

INSERT INTO public.ftm_departments (code, name, is_active)
SELECT dept_code, dept_name, true
FROM (VALUES
  ('HRMS', 'Human Resource Management System (HRMS / HCM)'),
  ('FMS',  'Financial Management System (Transaction Core)'),
  ('SCIM', 'Supply Chain & Inventory Management'),
  ('FTM',  'Fleet & Transportation Management'),
  ('FOSE', 'Freight Operations & Shipment Execution'),
  ('SPNC', 'Service Provider & Network Control'),
  ('CRBC', 'Customer Relationship & Business Control')
) AS seed(dept_code, dept_name)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.ftm_departments existing
  WHERE upper(trim(existing.code)) = seed.dept_code
     OR lower(trim(existing.name)) = lower(trim(seed.dept_name))
);

COMMIT;
