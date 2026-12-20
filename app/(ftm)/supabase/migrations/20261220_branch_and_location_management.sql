-- Centralized Branch and Location Management for FTM
-- Establishes a 1:N relationship: public.branches -> public.branch_locations
-- Preserves historical delivery references via soft deactivation (status = 'inactive')
-- and ON DELETE RESTRICT on foreign keys.

create extension if not exists pgcrypto;

-- Shared updated_at trigger helper
create or replace function public.ftm_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Branches table
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  branch_code text not null,
  branch_name text not null,
  branch_address text not null,
  city_municipality text not null,
  barangay text not null default '',
  latitude double precision,
  longitude double precision,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint branches_lat_range check (latitude is null or (latitude >= -90 and latitude <= 90)),
  constraint branches_lng_range check (longitude is null or (longitude >= -180 and longitude <= 180)),
  constraint branches_code_nonempty check (length(trim(branch_code)) > 0),
  constraint branches_name_nonempty check (length(trim(branch_name)) > 0)
);

create unique index if not exists idx_branches_code_unique
  on public.branches (lower(trim(branch_code)));

create unique index if not exists idx_branches_name_unique
  on public.branches (lower(trim(branch_name)));

create index if not exists idx_branches_status_city
  on public.branches (status, city_municipality);

drop trigger if exists trg_branches_set_updated_at on public.branches;
create trigger trg_branches_set_updated_at
  before update on public.branches
  for each row execute function public.ftm_set_updated_at();

-- 2. Branch Locations table (1:N with branches)
create table if not exists public.branch_locations (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  location_name text not null,
  building_name text not null default '',
  floor_number text not null default '',
  room_or_department text not null default '',
  specific_address text not null default '',
  latitude double precision,
  longitude double precision,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint branch_locations_lat_range check (latitude is null or (latitude >= -90 and latitude <= 90)),
  constraint branch_locations_lng_range check (longitude is null or (longitude >= -180 and longitude <= 180)),
  constraint branch_locations_name_nonempty check (length(trim(location_name)) > 0)
);

create unique index if not exists idx_branch_locations_branch_name_unique
  on public.branch_locations (branch_id, lower(trim(location_name)));

create index if not exists idx_branch_locations_branch_status
  on public.branch_locations (branch_id, status);

drop trigger if exists trg_branch_locations_set_updated_at on public.branch_locations;
create trigger trg_branch_locations_set_updated_at
  before update on public.branch_locations
  for each row execute function public.ftm_set_updated_at();

-- 3. Row-Level Security
alter table public.branches enable row level security;
alter table public.branch_locations enable row level security;

drop policy if exists ftm_branches_service_role_all on public.branches;
create policy ftm_branches_service_role_all
  on public.branches
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists ftm_branches_authenticated_read_active on public.branches;
create policy ftm_branches_authenticated_read_active
  on public.branches
  for select
  to authenticated
  using (status = 'active');

drop policy if exists ftm_branch_locations_service_role_all on public.branch_locations;
create policy ftm_branch_locations_service_role_all
  on public.branch_locations
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists ftm_branch_locations_authenticated_read_active on public.branch_locations;
create policy ftm_branch_locations_authenticated_read_active
  on public.branch_locations
  for select
  to authenticated
  using (status = 'active');

-- 4. Seed Metro Manila Airship Express Branches & Locations (idempotent)
insert into public.branches (id, branch_code, branch_name, branch_address, city_municipality, barangay, latitude, longitude, status)
values
  ('10000000-0000-4000-8000-000000000001', 'MNL-HQ', 'Manila HQ (Binondo Hub)', 'Quintin Paredes St., Binondo, Manila, Metro Manila', 'Manila', 'Barangay 291 (Binondo)', 14.601900, 120.974900, 'active'),
  ('10000000-0000-4000-8000-000000000002', 'MKT-BR', 'Makati Branch', 'Ayala Ave. cor. Paseo de Roxas, Bel-Air, Makati City', 'Makati', 'Bel-Air', 14.554700, 121.024400, 'active'),
  ('10000000-0000-4000-8000-000000000003', 'QC-BR', 'Quezon City Branch', 'East Ave., Diliman / Cubao Corridor, Quezon City', 'Quezon City', 'Pinyahan', 14.636600, 121.046100, 'active'),
  ('10000000-0000-4000-8000-000000000004', 'PSG-BR', 'Pasig Branch', 'A. Z. Avis Sr. Ext., Bagong Ilog / Ortigas, Pasig City', 'Pasig', 'Bagong Ilog', 14.568100, 121.074400, 'active'),
  ('10000000-0000-4000-8000-000000000005', 'CAL-BR', 'Caloocan Branch', 'Rizal Ave. Ext., Grace Park / Monumento, Caloocan City', 'Caloocan', 'Barangay 73', 14.657200, 120.984100, 'active'),
  ('10000000-0000-4000-8000-000000000006', 'TGG-BR', 'Taguig BGC Branch', 'High Street South Corporate Plaza, Fort Bonifacio, Taguig City', 'Taguig', 'Fort Bonifacio', 14.549500, 121.048900, 'active')
on conflict (id) do nothing;

insert into public.branch_locations (id, branch_id, location_name, building_name, floor_number, room_or_department, specific_address, latitude, longitude, status)
values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Bldg A - Main Receiving Dock', 'Building A', 'Ground Floor', 'Central Receiving & Dispatch', 'Loading Bay 1-3, Quintin Paredes St., Binondo, Manila', 14.601900, 120.974900, 'active'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Bldg A - Admin & HR Office', 'Building A', '3rd Floor', 'Administration / HRMS', 'Suite 301, Building A, Binondo, Manila', 14.602050, 120.975050, 'active'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'Bldg B - Supply Chain Warehouse', 'Building B', 'Ground Floor', 'Supply Chain & Inventory', 'Warehouse Annex, Binondo, Manila', 14.601720, 120.974680, 'active'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'Bldg A - Finance Core', 'Building A', '4th Floor', 'Financial Management System', 'Suite 402, Building A, Binondo, Manila', 14.602120, 120.975100, 'active'),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 'Tower 1 - Receiving Desk', 'Tower 1', 'Ground Floor', 'Operations & Parcel Desk', 'Paseo Entrance, Ayala Ave., Makati City', 14.554700, 121.024400, 'active'),
  ('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002', 'Tower 1 - Executive & CRM Floor', 'Tower 1', '7th Floor', 'Customer Relationship & Business Control', 'Unit 704, Ayala Ave., Makati City', 14.554850, 121.024550, 'active'),
  ('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000003', 'QC Hub - Dispatch Bay', 'Main Hub Building', 'Ground Floor', 'Fleet & Dispatch Staging', 'Gate 2, East Ave., Quezon City', 14.636600, 121.046100, 'active'),
  ('20000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000003', 'QC Hub - Supply Storage Room', 'Main Hub Building', '2nd Floor', 'Regional Supply Stockroom', 'Room 205, East Ave., Quezon City', 14.636740, 121.046280, 'active'),
  ('20000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000004', 'Pasig Annex - Loading Dock', 'Warehouse Annex', 'Ground Floor', 'Freight Staging & Receiving', 'A. Z. Avis Sr. Ext., Bagong Ilog, Pasig City', 14.568100, 121.074400, 'active'),
  ('20000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000004', 'Pasig Annex - Branch Admin', 'Office Wing', '2nd Floor', 'Branch Operations & Admin', 'Unit 202, Bagong Ilog, Pasig City', 14.568220, 121.074520, 'active'),
  ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000005', 'Monumento Depot - Parcel Bay', 'North Depot', 'Ground Floor', 'Last-Mile Sorting & Receiving', 'Rizal Ave. Ext., Brgy. 73, Caloocan City', 14.657200, 120.984100, 'active'),
  ('20000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000005', 'Monumento Depot - Fleet Support', 'North Depot', '2nd Floor', 'Fleet & Transportation Management', 'Room 201, Brgy. 73, Caloocan City', 14.657340, 120.984210, 'active'),
  ('20000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000006', 'BGC Plaza - Mailroom & Receiving', 'High Street South Plaza', 'Basement 1', 'Service Dock & Mailroom', 'Service Ramp B1, Fort Bonifacio, Taguig City', 14.549500, 121.048900, 'active'),
  ('20000000-0000-4000-8000-000000000014', '10000000-0000-4000-8000-000000000006', 'BGC Plaza - Network Control', 'High Street South Plaza', '5th Floor', 'Service Provider & Network Control', 'Unit 508, Fort Bonifacio, Taguig City', 14.549610, 121.049020, 'active')
on conflict (id) do nothing;
