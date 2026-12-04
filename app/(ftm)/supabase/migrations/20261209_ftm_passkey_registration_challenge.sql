-- Upgrade existing invitation tables without resetting enrollment state.
BEGIN;

ALTER TABLE public.ftm_passkey_enrollment_invites
  ADD COLUMN IF NOT EXISTS registration_challenge_id text NULL;

NOTIFY pgrst, 'reload schema';

COMMIT;
