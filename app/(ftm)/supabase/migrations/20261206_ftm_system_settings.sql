CREATE TABLE IF NOT EXISTS public.ftm_system_settings (
  category text PRIMARY KEY,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT ftm_system_settings_category_check CHECK (
    category = ANY (ARRAY[
      'general', 'organization', 'fleet', 'driver', 'transportation',
      'booking_dispatch', 'maintenance', 'finance', 'notifications',
      'security', 'data', 'appearance', 'system_monitoring'
    ])
  ),
  CONSTRAINT ftm_system_settings_config_object CHECK (jsonb_typeof(config) = 'object')
);

CREATE TABLE IF NOT EXISTS public.ftm_system_settings_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category text NOT NULL,
  action text NOT NULL DEFAULT 'updated',
  old_config jsonb,
  new_config jsonb NOT NULL,
  actor_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ftm_system_settings_audit_category_created
  ON public.ftm_system_settings_audit (category, created_at DESC);

ALTER TABLE public.ftm_system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftm_system_settings_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ftm_system_settings FROM anon, authenticated;
REVOKE ALL ON public.ftm_system_settings_audit FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ftm_system_settings TO service_role;
GRANT SELECT, INSERT ON public.ftm_system_settings_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.ftm_system_settings_audit_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.ftm_save_system_setting(
  p_category text,
  p_config jsonb,
  p_actor_id uuid
)
RETURNS public.ftm_system_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  previous_config jsonb;
  saved public.ftm_system_settings;
BEGIN
  IF p_category NOT IN (
    'general', 'organization', 'fleet', 'driver', 'transportation',
    'booking_dispatch', 'maintenance', 'finance', 'notifications',
    'security', 'data', 'appearance', 'system_monitoring'
  ) THEN
    RAISE EXCEPTION 'Unsupported system settings category';
  END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RAISE EXCEPTION 'Settings must be a JSON object';
  END IF;

  SELECT config INTO previous_config
  FROM public.ftm_system_settings
  WHERE category = p_category
  FOR UPDATE;

  INSERT INTO public.ftm_system_settings (category, config, updated_at, updated_by)
  VALUES (p_category, p_config, now(), p_actor_id)
  ON CONFLICT (category) DO UPDATE
    SET config = EXCLUDED.config, updated_at = now(), updated_by = EXCLUDED.updated_by
  RETURNING * INTO saved;

  INSERT INTO public.ftm_system_settings_audit (category, action, old_config, new_config, actor_id)
  VALUES (p_category, CASE WHEN previous_config IS NULL THEN 'created' ELSE 'updated' END, previous_config, p_config, p_actor_id);

  RETURN saved;
END;
$$;

REVOKE ALL ON FUNCTION public.ftm_save_system_setting(text, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ftm_save_system_setting(text, jsonb, uuid) TO service_role;

CREATE TABLE IF NOT EXISTS public.ftm_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  head_user_id uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  contact_email text NULL,
  contact_phone text NULL,
  parent_department_id uuid NULL REFERENCES public.ftm_departments(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ftm_departments_code_format CHECK (code ~ '^[A-Z0-9_-]{2,24}$'),
  CONSTRAINT ftm_departments_name_nonempty CHECK (length(trim(name)) > 0),
  CONSTRAINT ftm_departments_not_own_parent CHECK (parent_department_id IS NULL OR parent_department_id <> id)
);

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS department_id uuid NULL;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_department_id_fkey'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_department_id_fkey
      FOREIGN KEY (department_id) REFERENCES public.ftm_departments(id) ON DELETE SET NULL;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_ftm_departments_active_name ON public.ftm_departments (is_active, name);
CREATE INDEX IF NOT EXISTS idx_ftm_users_department_id ON public.users (department_id);
ALTER TABLE public.ftm_departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ftm_departments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ftm_departments TO service_role;

CREATE OR REPLACE FUNCTION public.ftm_save_department(
  p_id uuid,
  p_code text,
  p_name text,
  p_head_user_id uuid,
  p_contact_email text,
  p_contact_phone text,
  p_parent_department_id uuid,
  p_is_active boolean,
  p_actor_id uuid
)
RETURNS public.ftm_departments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  previous_department public.ftm_departments;
  saved_department public.ftm_departments;
BEGIN
  IF p_id IS NULL THEN
    INSERT INTO public.ftm_departments(code,name,head_user_id,contact_email,contact_phone,parent_department_id,is_active)
    VALUES (upper(trim(p_code)),trim(p_name),p_head_user_id,nullif(trim(p_contact_email),''),nullif(trim(p_contact_phone),''),p_parent_department_id,coalesce(p_is_active,true))
    RETURNING * INTO saved_department;
  ELSE
    SELECT * INTO previous_department FROM public.ftm_departments WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Department not found'; END IF;
    UPDATE public.ftm_departments SET code=upper(trim(p_code)),name=trim(p_name),head_user_id=p_head_user_id,
      contact_email=nullif(trim(p_contact_email),''),contact_phone=nullif(trim(p_contact_phone),''),
      parent_department_id=p_parent_department_id,is_active=coalesce(p_is_active,true),updated_at=now()
      WHERE id=p_id RETURNING * INTO saved_department;
  END IF;
  INSERT INTO public.ftm_system_settings_audit(category,action,old_config,new_config,actor_id)
  VALUES ('organization',CASE WHEN p_id IS NULL THEN 'department_created' ELSE 'department_updated' END,
    CASE WHEN p_id IS NULL THEN NULL ELSE to_jsonb(previous_department) END,to_jsonb(saved_department),p_actor_id);
  RETURN saved_department;
END;
$$;

CREATE OR REPLACE FUNCTION public.ftm_assign_user_department(p_user_id uuid,p_department_id uuid,p_actor_id uuid)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_department_id uuid;
  saved_user public.users;
BEGIN
  SELECT department_id INTO old_department_id FROM public.users WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
  UPDATE public.users SET department_id=p_department_id,updated_at=now() WHERE id=p_user_id RETURNING * INTO saved_user;
  INSERT INTO public.ftm_system_settings_audit(category,action,old_config,new_config,actor_id)
  VALUES ('organization','user_department_assigned',jsonb_build_object('user_id',p_user_id,'department_id',old_department_id),
    jsonb_build_object('user_id',p_user_id,'department_id',p_department_id),p_actor_id);
  RETURN saved_user;
END;
$$;

REVOKE ALL ON FUNCTION public.ftm_save_department(uuid,text,text,uuid,text,text,uuid,boolean,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.ftm_assign_user_department(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ftm_save_department(uuid,text,text,uuid,text,text,uuid,boolean,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.ftm_assign_user_department(uuid,uuid,uuid) TO service_role;
