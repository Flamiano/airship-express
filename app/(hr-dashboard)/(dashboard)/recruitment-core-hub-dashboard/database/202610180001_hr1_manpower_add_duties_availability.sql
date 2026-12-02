-- Add duties and responsibilities and date of availability to manpower requests
-- For manual execution in Supabase SQL Editor.

alter table public.hr1_manpower_requests
  add column if not exists duties_and_responsibilities text,
  add column if not exists date_of_availability date;

comment on column public.hr1_manpower_requests.duties_and_responsibilities is
  'Specific duties and responsibilities separate from job description.';

comment on column public.hr1_manpower_requests.date_of_availability is
  'Expected date when the requested employee needs to be available for work (not a hiring deadline).';

