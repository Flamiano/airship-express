-- Dedicated FTM Delivery Request Portal for Departments:
-- 1. Seed approved company departments into public.ftm_departments.
-- Requesters use the existing users.role and department_id fields. No duplicate request tables are needed.

BEGIN;

INSERT INTO public.ftm_departments (code, name, is_active)
SELECT dept_code, dept_name, true
FROM (VALUES
  ('SC', 'Supply Chain'),
  ('WH', 'Warehousing'),
  ('OPS', 'Operations'),
  ('ADM', 'Administration'),
  ('FIN', 'Finance'),
  ('HR', 'Human Resources'),
  ('FTM', 'Fleet & Transportation')
) AS seed(dept_code, dept_name)
WHERE NOT EXISTS (
  SELECT 1 FROM public.ftm_departments existing
  WHERE lower(trim(existing.name)) = lower(trim(seed.dept_name))
     OR upper(trim(existing.code)) = seed.dept_code
);

COMMIT;
