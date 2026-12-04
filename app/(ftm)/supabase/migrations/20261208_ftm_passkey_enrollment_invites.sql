-- Passkey enrollment is authorized by FTM administrators, but WebAuthn
-- registration must be completed by the authenticated owner of the account.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ftm_passkey_enrollment_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  registration_challenge_id text NULL,
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'pending_registration', 'registered', 'expired', 'revoked')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > sent_at)
);

-- CREATE TABLE IF NOT EXISTS does not add columns to an existing table.
ALTER TABLE public.ftm_passkey_enrollment_invites
  ADD COLUMN IF NOT EXISTS registration_challenge_id text NULL;

CREATE INDEX IF NOT EXISTS ftm_passkey_invites_user_created_idx
  ON public.ftm_passkey_enrollment_invites (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ftm_passkey_invites_one_open_per_user_idx
  ON public.ftm_passkey_enrollment_invites (user_id)
  WHERE status IN ('sent', 'pending_registration');

ALTER TABLE public.ftm_passkey_enrollment_status
  DROP CONSTRAINT IF EXISTS ftm_passkey_enrollment_status_status_check;
ALTER TABLE public.ftm_passkey_enrollment_status
  DROP CONSTRAINT IF EXISTS ftm_passkey_enrollment_status_check;

ALTER TABLE public.ftm_passkey_enrollment_status
  ADD COLUMN IF NOT EXISTS enrollment_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS current_invite_id uuid NULL REFERENCES public.ftm_passkey_enrollment_invites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS authenticator_info jsonb NULL;

UPDATE public.ftm_passkey_enrollment_status
SET status = CASE WHEN status = 'Registered' THEN 'Registered' ELSE 'Not Enabled' END,
    enrollment_enabled = CASE WHEN status = 'Registered' THEN true ELSE false END,
    registered_at = CASE WHEN status = 'Registered' THEN registered_at ELSE NULL END,
    registered_by = CASE WHEN status = 'Registered' THEN registered_by ELSE NULL END;

ALTER TABLE public.ftm_passkey_enrollment_status
  ADD CONSTRAINT ftm_passkey_enrollment_status_status_check
  CHECK (status IN ('Not Enabled', 'Invitation Sent', 'Pending Registration', 'Registered', 'Expired', 'Revoked'));

ALTER TABLE public.ftm_passkey_enrollment_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftm_passkey_enrollment_status ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ftm_passkey_enrollment_invites FROM anon, authenticated;
REVOKE ALL ON public.ftm_passkey_enrollment_status FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ftm_passkey_enrollment_invites TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ftm_passkey_enrollment_status TO service_role;

COMMIT;
