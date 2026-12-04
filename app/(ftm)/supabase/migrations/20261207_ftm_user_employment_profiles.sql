-- Store employment details on the FTM application profile. This deliberately
-- does not create or modify HR employee or Driver Management records.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS first_name text NULL,
  ADD COLUMN IF NOT EXISTS middle_name text NULL,
  ADD COLUMN IF NOT EXISTS last_name text NULL,
  ADD COLUMN IF NOT EXISTS suffix text NULL,
  ADD COLUMN IF NOT EXISTS employee_id_number text NULL,
  ADD COLUMN IF NOT EXISTS job_position text NULL,
  ADD COLUMN IF NOT EXISTS employment_status text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ftm_users_employee_id_number
  ON public.users (upper(trim(employee_id_number)))
  WHERE employee_id_number IS NOT NULL AND trim(employee_id_number) <> '';
