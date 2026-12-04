-- TCAO budget requests, finance decisions, allocations, and expense applications.
-- API handlers authorize every operation; direct client access is denied by RLS.
DO $$
DECLARE role_data_type text;
DECLARE role_type_schema text;
DECLARE role_type_name text;
BEGIN
  SELECT data_type, udt_schema, udt_name INTO role_data_type, role_type_schema, role_type_name
  FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='role';
  IF role_data_type = 'USER-DEFINED' AND role_type_name IS NOT NULL THEN
    EXECUTE format('ALTER TYPE %I.%I ADD VALUE IF NOT EXISTS %L', role_type_schema, role_type_name, 'finance');
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.transport_budget_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  title text NOT NULL,
  category text NOT NULL CHECK (category IN (
    'fuel', 'preventive_maintenance', 'corrective_maintenance', 'breakdown_emergency',
    'parts_tires_batteries', 'mechanic_labor', 'towing', 'vehicle_inspections',
    'driver_allowances', 'tolls_parking', 'other'
  )),
  requested_amount numeric(14,2) NOT NULL CHECK (requested_amount > 0),
  request_date date NOT NULL DEFAULT CURRENT_DATE,
  required_funding_date date NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  department text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('fleet', 'single_vehicle', 'multiple_vehicles')),
  vehicle_ids text[] NOT NULL DEFAULT '{}',
  work_order_reference text,
  breakdown_reference text,
  purpose text NOT NULL,
  justification text NOT NULL,
  priority text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')) DEFAULT 'normal',
  status text NOT NULL CHECK (status IN ('submitted', 'under_review', 'revision_requested', 'partially_approved', 'approved', 'rejected', 'cancelled')) DEFAULT 'submitted',
  requester_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_amount numeric(14,2) CHECK (approved_amount IS NULL OR approved_amount >= 0),
  assigned_reviewer_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  CHECK (scope <> 'single_vehicle' OR cardinality(vehicle_ids) = 1),
  CHECK (scope <> 'multiple_vehicles' OR cardinality(vehicle_ids) > 1)
);
CREATE INDEX IF NOT EXISTS transport_budget_requests_status_idx ON public.transport_budget_requests(status, required_funding_date);
CREATE INDEX IF NOT EXISTS transport_budget_requests_requester_idx ON public.transport_budget_requests(requester_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.transport_budget_request_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transport_budget_requests(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  uploaded_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transport_budget_approval_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transport_budget_requests(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('submitted', 'revised', 'review_started', 'revision_requested', 'approved', 'partially_approved', 'rejected', 'allocation_created', 'commented')),
  requested_amount numeric(14,2),
  approved_amount numeric(14,2),
  comment text,
  actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transport_budget_history_request_idx ON public.transport_budget_approval_history(request_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.transport_budget_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES public.transport_budget_requests(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('submitted','approved','partially_approved','rejected','revision_requested','limit_warning')),
  message text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(recipient_id, request_id, event_type)
);
CREATE INDEX IF NOT EXISTS transport_budget_notifications_recipient_idx ON public.transport_budget_notifications(recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.transport_budget_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.transport_budget_requests(id) ON DELETE RESTRICT,
  category text NOT NULL,
  department text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('fleet', 'single_vehicle', 'multiple_vehicles')),
  vehicle_ids text[] NOT NULL DEFAULT '{}',
  period_start date NOT NULL,
  period_end date NOT NULL,
  allocated_amount numeric(14,2) NOT NULL CHECK (allocated_amount > 0),
  status text NOT NULL CHECK (status IN ('active', 'closed', 'revoked')) DEFAULT 'active',
  allocated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  allocated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS transport_budget_allocations_period_idx ON public.transport_budget_allocations(status, period_start, period_end);
CREATE INDEX IF NOT EXISTS transport_budget_allocations_request_idx ON public.transport_budget_allocations(request_id);

CREATE TABLE IF NOT EXISTS public.transport_budget_expense_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_key text NOT NULL UNIQUE,
  allocation_id uuid REFERENCES public.transport_budget_allocations(id) ON DELETE RESTRICT,
  source_module text NOT NULL CHECK (source_module IN ('cost_entries', 'maintenance_history')),
  source_record_id text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL,
  applied_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  is_unallocated boolean NOT NULL DEFAULT false,
  unallocated_reason text CHECK (unallocated_reason IS NULL OR unallocated_reason IN ('no_matching_allocation','allocation_exceeded')),
  CHECK ((allocation_id IS NULL) = is_unallocated),
  CHECK (NOT is_unallocated OR unallocated_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS transport_budget_transactions_allocation_idx ON public.transport_budget_expense_transactions(allocation_id, expense_date);
CREATE INDEX IF NOT EXISTS transport_budget_transactions_source_idx ON public.transport_budget_expense_transactions(source_module, source_record_id);

CREATE OR REPLACE FUNCTION public.reject_transport_budget_history_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Budget approval history is append-only';
END;
$$;
CREATE OR REPLACE FUNCTION public.notify_transport_budget_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.transport_budget_allocations;
DECLARE used numeric;
DECLARE request_owner uuid;
BEGIN
  IF NEW.allocation_id IS NULL OR NEW.is_unallocated THEN RETURN NEW; END IF;
  SELECT * INTO a FROM public.transport_budget_allocations WHERE id=NEW.allocation_id;
  SELECT COALESCE(sum(amount),0) INTO used FROM public.transport_budget_expense_transactions WHERE allocation_id=a.id AND NOT is_unallocated;
  IF a.allocated_amount > 0 AND used >= a.allocated_amount * 0.9 THEN
    SELECT requester_id INTO request_owner FROM public.transport_budget_requests WHERE id=a.request_id;
    INSERT INTO public.transport_budget_notifications(recipient_id,request_id,event_type,message)
    VALUES(request_owner,a.request_id,'limit_warning','An active transportation budget allocation has reached at least 90% utilization.')
    ON CONFLICT(recipient_id,request_id,event_type) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS transport_budget_history_immutable ON public.transport_budget_approval_history;
CREATE TRIGGER transport_budget_history_immutable BEFORE UPDATE OR DELETE ON public.transport_budget_approval_history
FOR EACH ROW EXECUTE FUNCTION public.reject_transport_budget_history_mutation();
DROP TRIGGER IF EXISTS transport_budget_limit_notification ON public.transport_budget_expense_transactions;
CREATE TRIGGER transport_budget_limit_notification AFTER INSERT ON public.transport_budget_expense_transactions
FOR EACH ROW EXECUTE FUNCTION public.notify_transport_budget_limit();

CREATE OR REPLACE FUNCTION public.review_transport_budget_request(
  p_request_id uuid, p_actor_id uuid, p_decision text, p_approved_amount numeric, p_comment text DEFAULT NULL
) RETURNS public.transport_budget_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.transport_budget_requests;
DECLARE next_status text;
BEGIN
  SELECT * INTO r FROM public.transport_budget_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget request not found'; END IF;
  IF r.requester_id = p_actor_id THEN RAISE EXCEPTION 'Requesters cannot review their own budget requests'; END IF;
  IF r.status NOT IN ('submitted','under_review','revision_requested') THEN RAISE EXCEPTION 'Request is not available for review'; END IF;
  IF p_decision NOT IN ('under_review','revision_requested','approved','partially_approved','rejected') THEN RAISE EXCEPTION 'Invalid Finance decision'; END IF;
  IF p_decision IN ('approved','partially_approved') AND (p_approved_amount IS NULL OR p_approved_amount <= 0 OR p_approved_amount > r.requested_amount) THEN RAISE EXCEPTION 'Approved amount must be positive and cannot exceed requested amount'; END IF;
  IF p_decision = 'approved' AND p_approved_amount <> r.requested_amount THEN RAISE EXCEPTION 'Use partial approval when the approved amount is below the request'; END IF;
  IF p_decision = 'partially_approved' AND p_approved_amount >= r.requested_amount THEN RAISE EXCEPTION 'Use full approval when approving the full request'; END IF;
  next_status := p_decision;
  UPDATE public.transport_budget_requests SET status = next_status,
    approved_amount = CASE WHEN p_decision IN ('approved','partially_approved') THEN p_approved_amount ELSE approved_amount END,
    assigned_reviewer_id = p_actor_id, reviewed_at = now(), updated_at = now()
    WHERE id = p_request_id RETURNING * INTO r;
  INSERT INTO public.transport_budget_approval_history(request_id,action,requested_amount,approved_amount,comment,actor_id)
  VALUES (p_request_id,p_decision,r.requested_amount,CASE WHEN p_decision IN ('approved','partially_approved') THEN p_approved_amount ELSE NULL END,NULLIF(trim(p_comment),''),p_actor_id);
  IF p_decision IN ('revision_requested','approved','partially_approved','rejected') THEN
    INSERT INTO public.transport_budget_notifications(recipient_id,request_id,event_type,message)
    VALUES(r.requester_id,r.id,p_decision,CASE p_decision
      WHEN 'revision_requested' THEN 'Finance requested revisions to your transportation budget request.'
      WHEN 'approved' THEN 'Finance approved your transportation budget request.'
      WHEN 'partially_approved' THEN 'Finance partially approved your transportation budget request.'
      ELSE 'Finance rejected your transportation budget request.' END)
    ON CONFLICT(recipient_id,request_id,event_type) DO UPDATE SET message=EXCLUDED.message,read_at=NULL,created_at=now();
  END IF;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_transport_budget_allocation(
  p_request_id uuid, p_actor_id uuid, p_amount numeric
) RETURNS public.transport_budget_allocations LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.transport_budget_requests;
DECLARE already_allocated numeric;
DECLARE a public.transport_budget_allocations;
BEGIN
  SELECT * INTO r FROM public.transport_budget_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget request not found'; END IF;
  IF r.status NOT IN ('approved','partially_approved') OR r.approved_amount IS NULL THEN RAISE EXCEPTION 'Only approved requests can be allocated'; END IF;
  SELECT COALESCE(sum(allocated_amount),0) INTO already_allocated FROM public.transport_budget_allocations WHERE request_id = p_request_id AND status <> 'revoked';
  IF p_amount IS NULL OR p_amount <= 0 OR already_allocated + p_amount > r.approved_amount THEN RAISE EXCEPTION 'Allocation exceeds the remaining approved amount'; END IF;
  INSERT INTO public.transport_budget_allocations(request_id,category,department,scope,vehicle_ids,period_start,period_end,allocated_amount,allocated_by)
  VALUES (r.id,r.category,r.department,r.scope,r.vehicle_ids,r.period_start,r.period_end,p_amount,p_actor_id) RETURNING * INTO a;
  INSERT INTO public.transport_budget_approval_history(request_id,action,requested_amount,approved_amount,comment,actor_id)
  VALUES (r.id,'allocation_created',r.requested_amount,p_amount,'Budget allocation created: ' || a.id::text,p_actor_id);
  RETURN a;
END;
$$;
CREATE OR REPLACE FUNCTION public.apply_transport_budget_expense(
  p_source_module text, p_source_record_id text, p_amount numeric, p_expense_date date,
  p_category text, p_vehicle_id text DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record;
DECLARE left_to_apply numeric := p_amount;
DECLARE available numeric;
DECLARE portion numeric;
DECLARE applied integer := 0;
DECLARE ref text;
DECLARE found_candidate boolean := false;
BEGIN
  IF p_source_module NOT IN ('cost_entries','maintenance_history') OR p_amount IS NULL OR p_amount <= 0 OR p_expense_date IS NULL THEN
    RAISE EXCEPTION 'Invalid approved expense data';
  END IF;
  -- Serialize repeated/concurrent syncs for the same source record before testing idempotency.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_source_module || ':' || p_source_record_id, 0));
  IF EXISTS (SELECT 1 FROM public.transport_budget_expense_transactions WHERE source_module=p_source_module AND source_record_id=p_source_record_id) THEN
    RETURN 0;
  END IF;
  FOR a IN
    SELECT alloc.* FROM public.transport_budget_allocations alloc
    WHERE alloc.status='active' AND alloc.category=p_category
      AND p_expense_date BETWEEN alloc.period_start AND alloc.period_end
      AND (alloc.scope='fleet' OR (p_vehicle_id IS NOT NULL AND p_vehicle_id = ANY(alloc.vehicle_ids)))
    ORDER BY CASE WHEN alloc.scope='fleet' THEN 1 ELSE 0 END, alloc.allocated_at, alloc.id
    FOR UPDATE
  LOOP
    found_candidate := true;
    EXIT WHEN left_to_apply <= 0;
    SELECT greatest(a.allocated_amount - COALESCE(sum(tx.amount),0),0) INTO available
    FROM public.transport_budget_allocations x
    LEFT JOIN public.transport_budget_expense_transactions tx ON tx.allocation_id=x.id AND NOT tx.is_unallocated
    WHERE x.id=a.id GROUP BY a.allocated_amount;
    IF available <= 0 THEN CONTINUE; END IF;
    portion := least(left_to_apply,available);
    ref := p_source_module || ':' || p_source_record_id || ':' || a.id::text;
    INSERT INTO public.transport_budget_expense_transactions(reference_key,allocation_id,source_module,source_record_id,amount,expense_date,is_unallocated)
    VALUES(ref,a.id,p_source_module,p_source_record_id,portion,p_expense_date,false) ON CONFLICT (reference_key) DO NOTHING;
    IF FOUND THEN applied := applied + 1; left_to_apply := left_to_apply - portion; END IF;
  END LOOP;
  IF left_to_apply > 0 THEN
    ref := p_source_module || ':' || p_source_record_id || ':unallocated';
    INSERT INTO public.transport_budget_expense_transactions(reference_key,allocation_id,source_module,source_record_id,amount,expense_date,is_unallocated,unallocated_reason)
    VALUES(ref,NULL,p_source_module,p_source_record_id,left_to_apply,p_expense_date,true,CASE WHEN found_candidate THEN 'allocation_exceeded' ELSE 'no_matching_allocation' END) ON CONFLICT (reference_key) DO NOTHING;
    IF FOUND THEN applied := applied + 1; END IF;
  END IF;
  RETURN applied;
END;
$$;
REVOKE ALL ON FUNCTION public.review_transport_budget_request(uuid,uuid,text,numeric,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_transport_budget_allocation(uuid,uuid,numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_transport_budget_expense(text,text,numeric,date,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_transport_budget_request(uuid,uuid,text,numeric,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_transport_budget_allocation(uuid,uuid,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_transport_budget_expense(text,text,numeric,date,text,text) TO service_role;

ALTER TABLE public.transport_budget_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_budget_request_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_budget_approval_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_budget_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_budget_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_budget_expense_transactions ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['transport_budget_requests','transport_budget_request_attachments','transport_budget_approval_history','transport_budget_notifications','transport_budget_allocations','transport_budget_expense_transactions'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_service_role', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t || '_service_role', t);
  END LOOP;
END;
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('transport-budget-documents', 'transport-budget-documents', false, 10485760,
  ARRAY['application/pdf','image/jpeg','image/png','image/webp','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760;

DROP POLICY IF EXISTS transport_budget_documents_service_role ON storage.objects;
CREATE POLICY transport_budget_documents_service_role ON storage.objects FOR ALL TO service_role
USING (bucket_id = 'transport-budget-documents') WITH CHECK (bucket_id = 'transport-budget-documents');
