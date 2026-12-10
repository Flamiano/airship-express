-- Leave request supporting documents (rough patch, 2026-12-10)
-- Adds an optional attachment to hr2_leave_requests and a private storage bucket for the files.
-- Safe to run more than once.

alter table public.hr2_leave_requests
  add column if not exists document_path text null,
  add column if not exists document_name text null,
  add column if not exists document_mime text null;

-- Private bucket: files are only reachable through short-lived signed URLs created by the API.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'leave-documents',
  'leave-documents',
  false,
  5242880, -- 5 MB
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;
