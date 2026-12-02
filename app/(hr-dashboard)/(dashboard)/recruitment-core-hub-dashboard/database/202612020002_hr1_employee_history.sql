-- HR1 Employee Lifecycle History
-- Additive migration: creates hr1_employee_history table, trigger, and privacy helper.
-- Does not modify hr1_employees or any HR2/HR3/HR4 table.
-- This file is not executed automatically by the application.
-- DRAFT ONLY - do not execute without Production verification.
-- Object-collision preflight included: aborts if any target object already exists.

begin;

-- =========================================================================
-- Object-collision preflight: abort if any target object already exists
-- =========================================================================

do $$
declare
  v_table_exists boolean;
  v_func_exists boolean;
  v_trigger_exists boolean;
begin
  -- Check history table
  select exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'hr1_employee_history'
  ) into v_table_exists;

  if v_table_exists then
    raise exception 'public.hr1_employee_history already exists. Aborting migration to prevent object collision.';
  end if;

  -- Check helper function
  select exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'hr1_is_employee_linked'
      and pg_get_function_identity_arguments(p.oid) = 'uuid'
  ) into v_func_exists;

  if v_func_exists then
    raise exception 'public.hr1_is_employee_linked(uuid) already exists. Aborting migration to prevent object collision.';
  end if;

  -- Check trigger function
  select exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'hr1_record_employee_history'
      and pg_get_function_identity_arguments(p.oid) = ''
  ) into v_func_exists;

  if v_func_exists then
    raise exception 'public.hr1_record_employee_history() already exists. Aborting migration to prevent object collision.';
  end if;

  -- Check trigger on hr1_employees
  select exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'hr1_employees'
      and t.tgname = 'hr1_employee_history_trigger'
  ) into v_trigger_exists;

  if v_trigger_exists then
    raise exception 'hr1_employee_history_trigger on public.hr1_employees already exists. Aborting migration to prevent object collision.';
  end if;
end; $$;

-- =========================================================================
-- Step 1: Create history table and indexes (plain CREATE, no IF NOT EXISTS)
-- =========================================================================

create table public.hr1_employee_history (
  id uuid not null default gen_random_uuid(),
  employee_id uuid null
    references public.hr1_employees(id)
    on delete set null,
  employee_id_number text null,
  first_name text null,
  last_name text null,
  department text null,
  status text null,
  action_type text not null
    check (action_type in ('INSERT', 'UPDATE', 'DELETE')),
  changed_by uuid null
    references auth.users(id)
    on delete set null,
  changed_at timestamptz not null default now(),
  old_data jsonb null,
  new_data jsonb null,
  constraint hr1_employee_history_pkey primary key (id)
);

create index hr1_employee_history_employee_idx
  on public.hr1_employee_history (employee_id, changed_at desc);
create index hr1_employee_history_changed_by_idx
  on public.hr1_employee_history (changed_by);
create index hr1_employee_history_action_idx
  on public.hr1_employee_history (action_type);

-- =========================================================================
-- Step 2: Create helper function (plain CREATE, no OR REPLACE)
-- =========================================================================

create function public.hr1_is_employee_linked(p_employee_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_employee_id is null then
    return false;
  end if;

  return exists (
    select 1 from public.hr1_employees e
    where e.id = p_employee_id
      and e.auth_user_id = auth.uid()
  );
end;
$$;

-- =========================================================================
-- Step 3: Configure helper function privileges
-- =========================================================================

revoke all on function public.hr1_is_employee_linked(uuid) from public, anon;
grant execute on function public.hr1_is_employee_linked(uuid) to authenticated;

-- =========================================================================
-- Step 4: Configure history-table grants and RLS
-- =========================================================================

revoke all on table public.hr1_employee_history from public, anon, authenticated;
grant select on table public.hr1_employee_history to authenticated;

alter table public.hr1_employee_history enable row level security;

-- =========================================================================
-- Step 5: Create RLS policies (plain CREATE, no IF NOT EXISTS)
-- =========================================================================

-- NOTE: Admin policy removed.
-- The hr_admin table is writable by authenticated/anon in Production
-- (confirmed INSERT/UPDATE/DELETE grants with permissive RLS).
-- Trusting hr_admin for admin history access creates a privilege
-- escalation vulnerability. Admin access to history is deferred until
-- hr_admin is secured. Employee self-read policy below remains active.

create policy "Employees can read own employee history"
  on public.hr1_employee_history
  for select to authenticated
  using (
    employee_id is not null
    and public.hr1_is_employee_linked(employee_id)
  );

-- =========================================================================
-- Step 6: Create trigger function (plain CREATE, no OR REPLACE)
-- =========================================================================

create function public.hr1_record_employee_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tracked_changed boolean;
  resolved_actor uuid;
begin
  resolved_actor := null;

  if auth.uid() is not null then
    begin
      select u.id into resolved_actor
      from auth.users u
      where u.id = auth.uid();
    exception when others then
      resolved_actor := null;
    end;
  end if;

  -- INSERT: record new values only; OLD is NULL
  if tg_op = 'INSERT' then
    insert into public.hr1_employee_history (
      employee_id,
      employee_id_number,
      first_name,
      last_name,
      department,
      status,
      action_type,
      changed_by,
      old_data,
      new_data
    ) values (
      new.id,
      new.employee_id_number,
      new.first_name,
      new.last_name,
      new.department,
      new.status,
      'INSERT',
      resolved_actor,
      null,
      jsonb_build_object(
        'manager_id', new.manager_id,
        'department', new.department,
        'job_position_id', new.job_position_id,
        'status', new.status,
        'date_hired', new.date_hired,
        'employee_id_number', new.employee_id_number,
        'first_name', new.first_name,
        'last_name', new.last_name,
        'email', new.email,
        'phone', new.phone,
        'address', new.address
      )
    );
    return null;
  end if;

  -- UPDATE: only if an approved tracked field changed
  if tg_op = 'UPDATE' then
    tracked_changed :=
      old.manager_id is distinct from new.manager_id or
      old.department is distinct from new.department or
      old.job_position_id is distinct from new.job_position_id or
      old.status is distinct from new.status or
      old.date_hired is distinct from new.date_hired or
      old.employee_id_number is distinct from new.employee_id_number or
      old.first_name is distinct from new.first_name or
      old.last_name is distinct from new.last_name or
      old.email is distinct from new.email or
      old.phone is distinct from new.phone or
      old.address is distinct from new.address;

    if not tracked_changed then
      return null;
    end if;

    insert into public.hr1_employee_history (
      employee_id,
      employee_id_number,
      first_name,
      last_name,
      department,
      status,
      action_type,
      changed_by,
      old_data,
      new_data
    ) values (
      new.id,
      new.employee_id_number,
      new.first_name,
      new.last_name,
      new.department,
      new.status,
      'UPDATE',
      resolved_actor,
      jsonb_build_object(
        'manager_id', old.manager_id,
        'department', old.department,
        'job_position_id', old.job_position_id,
        'status', old.status,
        'date_hired', old.date_hired,
        'employee_id_number', old.employee_id_number,
        'first_name', old.first_name,
        'last_name', old.last_name,
        'email', old.email,
        'phone', old.phone,
        'address', old.address
      ),
      jsonb_build_object(
        'manager_id', new.manager_id,
        'department', new.department,
        'job_position_id', new.job_position_id,
        'status', new.status,
        'date_hired', new.date_hired,
        'employee_id_number', new.employee_id_number,
        'first_name', new.first_name,
        'last_name', new.last_name,
        'email', new.email,
        'phone', new.phone,
        'address', new.address
      )
    );
    return null;
  end if;

  -- DELETE: record OLD values; employee_id = NULL (FK target no longer exists)
  if tg_op = 'DELETE' then
    insert into public.hr1_employee_history (
      employee_id,
      employee_id_number,
      first_name,
      last_name,
      department,
      status,
      action_type,
      changed_by,
      old_data,
      new_data
    ) values (
      null,
      old.employee_id_number,
      old.first_name,
      old.last_name,
      old.department,
      old.status,
      'DELETE',
      resolved_actor,
      jsonb_build_object(
        'manager_id', old.manager_id,
        'department', old.department,
        'job_position_id', old.job_position_id,
        'status', old.status,
        'date_hired', old.date_hired,
        'employee_id_number', old.employee_id_number,
        'first_name', old.first_name,
        'last_name', old.last_name,
        'email', old.email,
        'phone', old.phone,
        'address', old.address
      ),
      null
    );
    return null;
  end if;

  return null;
end;
$$;

-- =========================================================================
-- Step 7: Configure trigger-function privileges
-- =========================================================================

revoke all on function public.hr1_record_employee_history() from public, anon, authenticated;

-- =========================================================================
-- Step 8: Create trigger (plain CREATE, no IF NOT EXISTS)
-- =========================================================================

create trigger hr1_employee_history_trigger
  after insert or update or delete on public.hr1_employees
  for each row
  execute function public.hr1_record_employee_history();

-- =========================================================================
-- Comments
-- =========================================================================

comment on table public.hr1_employee_history is
  'HR1-owned employee lifecycle history. Additive audit trail; does not modify hr1_employees or any HR2/HR3/HR4 table.';

comment on column public.hr1_employee_history.changed_by is
  'Actor who made the change. NULL for service-role, cron, or unauthenticated operations.';

-- =========================================================================
-- Rollback SQL (documentation only; run separately if rollback is needed)
-- =========================================================================

-- Rollback HR1 Employee Lifecycle History
-- Removes only the new history trigger, functions, and table.
-- Does NOT touch hr1_employees or any HR2/HR3/HR4 trigger.

-- drop trigger if exists hr1_employee_history_trigger on public.hr1_employees;
-- drop function if exists public.hr1_record_employee_history();
-- drop function if exists public.hr1_is_employee_linked(uuid);
-- drop table if exists public.hr1_employee_history;

commit;
