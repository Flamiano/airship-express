-- ============================================================
-- HR1 Employee Document Repository (201 File) Migration
-- File: 202612070001_hr1_employee_documents.sql
-- Scope: HR1 ONLY. Shared Supabase project.
-- Status: PREPARED ONLY - DO NOT EXECUTE WITHOUT REVIEW
-- ============================================================
-- IMPORTANT: Review and run manually in the shared Supabase SQL Editor.
-- This migration extends hr1_applicant_documents to support employee-owned documents.
-- It does NOT create a new table. It does NOT modify HR2/HR3/HR4.
-- ============================================================

begin;

-- =========================================================================
-- STEP 1: Preflight checks
-- =========================================================================

-- Verify hr1_employees exists
do $$
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'hr1_employees'
  ) then
    raise exception 'public.hr1_employees does not exist. Aborting.';
  end if;

  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'hr1_applicant_documents'
  ) then
    raise exception 'public.hr1_applicant_documents does not exist. Aborting.';
  end if;
end; $$;

-- =========================================================================
-- STEP 2: Add employee_id column
-- =========================================================================

alter table public.hr1_applicant_documents
  add column if not exists employee_id uuid
    references public.hr1_employees(id) on delete restrict;

-- =========================================================================
-- STEP 3: Make applicant_id nullable
-- =========================================================================

alter table public.hr1_applicant_documents
  alter column applicant_id drop not null;

-- =========================================================================
-- STEP 4: Add owner constraint (at least one of applicant_id or employee_id)
-- =========================================================================

-- Drop if exists (idempotent)
alter table public.hr1_applicant_documents
  drop constraint if exists hr1_applicant_documents_owner_check;

alter table public.hr1_applicant_documents
  add constraint hr1_applicant_documents_owner_check
  check (applicant_id is not null or employee_id is not null);

-- =========================================================================
-- STEP 5: Add index for employee document retrieval
-- =========================================================================

create index if not exists hr1_applicant_documents_employee_idx
  on public.hr1_applicant_documents(employee_id, created_at desc)
  where employee_id is not null;

-- =========================================================================
-- STEP 6: Storage policy for employee documents
-- =========================================================================

-- Allow HR1 admins to upload files under employees/{employee_id}/ in resumes bucket
drop policy if exists "HR1 recruitment admins can upload employee documents"
  on storage.objects;
create policy "HR1 recruitment admins can upload employee documents"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = 'employees'
    and exists (
      select 1 from public.hr_admin h
      where h.id = auth.uid()
        and h.role in ('super_admin', 'hr_recruitment_admin')
    )
  );

-- Allow HR1 admins to delete employee documents
drop policy if exists "HR1 recruitment admins can delete employee documents"
  on storage.objects;
create policy "HR1 recruitment admins can delete employee documents"
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = 'employees'
    and exists (
      select 1 from public.hr_admin h
      where h.id = auth.uid()
        and h.role in ('super_admin', 'hr_recruitment_admin')
    )
  );

-- =========================================================================
-- STEP 7: Comments
-- =========================================================================

comment on column public.hr1_applicant_documents.employee_id is
  'Links a document to an employee record (for HR-uploaded 201 file documents). Null for applicant-submitted documents.';

commit;

-- ============================================================
-- ROLLBACK SQL (run manually if needed)
-- ============================================================
-- WARNING: If employee documents have been uploaded after migration,
-- rollback will fail due to NOT NULL constraint on applicant_id.
-- Before rollback: delete all rows where employee_id IS NOT NULL AND applicant_id IS NULL.
-- ============================================================
--
-- begin;
--   -- Remove employee documents first
--   delete from public.hr1_applicant_documents where employee_id is not null and applicant_id is null;
--   -- Drop storage policies
--   drop policy if exists "HR1 recruitment admins can upload employee documents" on storage.objects;
--   drop policy if exists "HR1 recruitment admins can delete employee documents" on storage.objects;
--   -- Drop index
--   drop index if exists public.hr1_applicant_documents_employee_idx;
--   -- Drop constraint
--   alter table public.hr1_applicant_documents drop constraint if exists hr1_applicant_documents_owner_check;
--   -- Restore NOT NULL on applicant_id
--   alter table public.hr1_applicant_documents alter column applicant_id set not null;
--   -- Drop employee_id column
--   alter table public.hr1_applicant_documents drop column if exists employee_id;
-- commit;
--
-- ============================================================
-- POST-MIGRATION VERIFICATION QUERIES
-- ============================================================
--
-- 1. Verify column exists:
--    select column_name, data_type, is_nullable
--    from information_schema.columns
--    where table_name = 'hr1_applicant_documents' and column_name in ('applicant_id', 'employee_id');
--
-- 2. Verify constraint exists:
--    select constraint_name, check_clause
--    from information_schema.check_constraints
--    where constraint_name = 'hr1_applicant_documents_owner_check';
--
-- 3. Verify index exists:
--    select indexname from pg_indexes
--    where tablename = 'hr1_applicant_documents' and indexname = 'hr1_applicant_documents_employee_idx';
--
-- 4. Verify existing records still valid:
--    select count(*) from public.hr1_applicant_documents where applicant_id is null and employee_id is null;
--    -- Should return 0
--
-- 5. Verify storage policies:
--    select policyname from pg_policies
--    where schemaname = 'storage' and tablename = 'objects'
--    and policyname like '%employee documents%';
--
-- ============================================================
-- SOURCE FILES TO UPDATE AFTER MIGRATION
-- ============================================================
-- 1. employees/[id]/page.tsx — query docs by employee_id, add upload UI
-- 2. (Optional) employees/edit/[id]/page.tsx — document management section
-- ============================================================
