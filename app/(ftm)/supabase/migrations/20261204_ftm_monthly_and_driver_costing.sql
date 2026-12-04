-- Separate monthly Finance budgets from individual Driver App costing decisions.
-- Existing transport_budget_* tables are retained for legacy records and audit history.

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  department text NOT NULL DEFAULT 'Fleet & Transportation',
  period_start date NOT NULL,
  period_end date NOT NULL,
  requested_total numeric(14,2) NOT NULL CHECK (requested_total > 0),
  approved_total numeric(14,2) CHECK (approved_total IS NULL OR approved_total >= 0),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','under_review','revision_requested','partially_approved','approved','rejected')),
  requester_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reviewer_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  UNIQUE (department, period_start, period_end, requester_id)
);
CREATE INDEX IF NOT EXISTS ftm_monthly_budget_period_idx ON public.ftm_monthly_budget_requests(period_start DESC, status);

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_request_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.ftm_monthly_budget_requests(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('fuel','preventive_maintenance','corrective_maintenance','breakdown_emergency','parts_tires_batteries','vehicle_servicing','driver_allowances','tolls_parking','other')),
  requested_amount numeric(14,2) NOT NULL CHECK (requested_amount > 0),
  approved_amount numeric(14,2) CHECK (approved_amount IS NULL OR (approved_amount >= 0 AND approved_amount <= requested_amount)),
  justification text,
  UNIQUE (request_id, category)
);

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.ftm_monthly_budget_requests(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  uploaded_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.ftm_monthly_budget_requests(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('submitted','revised','under_review','revision_requested','approved','partially_approved','rejected','allocation_created')),
  requested_total numeric(14,2),
  approved_total numeric(14,2),
  comment text,
  category_decisions jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ftm_monthly_budget_history_idx ON public.ftm_monthly_budget_history(request_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.ftm_monthly_budget_requests(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('submitted','approved','partially_approved','rejected','revision_requested','limit_warning')),
  message text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(request_id, recipient_id, event_type)
);

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.ftm_monthly_budget_requests(id) ON DELETE RESTRICT,
  request_line_id uuid NOT NULL REFERENCES public.ftm_monthly_budget_request_lines(id) ON DELETE RESTRICT,
  category text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  allocated_amount numeric(14,2) NOT NULL CHECK (allocated_amount > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed','revoked')),
  allocated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  allocated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS ftm_monthly_allocations_active_idx ON public.ftm_monthly_budget_allocations(status, category, period_start, period_end);

CREATE TABLE IF NOT EXISTS public.ftm_monthly_budget_expense_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_key text NOT NULL UNIQUE,
  allocation_id uuid REFERENCES public.ftm_monthly_budget_allocations(id) ON DELETE RESTRICT,
  source_module text NOT NULL CHECK (source_module IN ('cost_entries','maintenance_history','driver_costing')),
  source_record_id text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL,
  is_unallocated boolean NOT NULL DEFAULT false,
  unallocated_reason text CHECK (unallocated_reason IS NULL OR unallocated_reason IN ('no_matching_allocation','allocation_exceeded')),
  applied_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((allocation_id IS NULL) = is_unallocated),
  CHECK (NOT is_unallocated OR unallocated_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ftm_monthly_expense_source_idx ON public.ftm_monthly_budget_expense_transactions(source_module, source_record_id);
CREATE INDEX IF NOT EXISTS ftm_monthly_expense_allocation_idx ON public.ftm_monthly_budget_expense_transactions(allocation_id, expense_date);

CREATE OR REPLACE FUNCTION public.notify_ftm_monthly_budget_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.ftm_monthly_budget_allocations; DECLARE owner_id uuid; DECLARE used numeric;
BEGIN
  IF NEW.allocation_id IS NULL OR NEW.is_unallocated THEN RETURN NEW; END IF;
  SELECT * INTO a FROM public.ftm_monthly_budget_allocations WHERE id=NEW.allocation_id;
  SELECT COALESCE(sum(amount),0) INTO used FROM public.ftm_monthly_budget_expense_transactions WHERE allocation_id=a.id AND NOT is_unallocated;
  IF a.allocated_amount>0 AND used>=a.allocated_amount*0.9 THEN
    SELECT requester_id INTO owner_id FROM public.ftm_monthly_budget_requests WHERE id=a.request_id;
    INSERT INTO public.ftm_monthly_budget_notifications(request_id,recipient_id,event_type,message)
      VALUES(a.request_id,owner_id,'limit_warning','Monthly FTM category allocation ' || a.category || ' reached at least 90% utilization.')
      ON CONFLICT(request_id,recipient_id,event_type) DO NOTHING;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS ftm_monthly_budget_limit_notification ON public.ftm_monthly_budget_expense_transactions;
CREATE TRIGGER ftm_monthly_budget_limit_notification AFTER INSERT ON public.ftm_monthly_budget_expense_transactions FOR EACH ROW EXECUTE FUNCTION public.notify_ftm_monthly_budget_limit();

CREATE TABLE IF NOT EXISTS public.ftm_driver_costing_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  source_record_id text NOT NULL UNIQUE,
  driver_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  vehicle_id text REFERENCES public.vehicles(id) ON DELETE SET NULL,
  trip_id text,
  category text NOT NULL CHECK (category IN ('driver_allowances','fuel','tolls_parking','breakdown_emergency','other')),
  submitted_amount numeric(14,2) NOT NULL CHECK (submitted_amount > 0),
  submitted_at timestamptz NOT NULL,
  receipt_reference text,
  validation_status text NOT NULL DEFAULT 'pending' CHECK (validation_status IN ('pending','validated','rejected')),
  processing_status text NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending','approved','partially_approved','rejected','allocated','partially_allocated','unprocessed')),
  approved_amount numeric(14,2) CHECK (approved_amount IS NULL OR (approved_amount >= 0 AND approved_amount <= submitted_amount)),
  funding_source text CHECK (funding_source IS NULL OR funding_source IN ('monthly_ftm','separate')),
  monthly_allocation_id uuid REFERENCES public.ftm_monthly_budget_allocations(id) ON DELETE RESTRICT,
  reviewer_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((funding_source = 'monthly_ftm' AND monthly_allocation_id IS NOT NULL) OR funding_source IS DISTINCT FROM 'monthly_ftm')
);
CREATE INDEX IF NOT EXISTS ftm_driver_costing_status_idx ON public.ftm_driver_costing_records(processing_status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS ftm_driver_costing_trip_idx ON public.ftm_driver_costing_records(trip_id, driver_id);
DO $$ BEGIN
  IF to_regclass('public.trips') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname='ftm_driver_costing_trip_id_fkey'
      AND conrelid='public.ftm_driver_costing_records'::regclass
  ) THEN
    ALTER TABLE public.ftm_driver_costing_records
      ADD CONSTRAINT ftm_driver_costing_trip_id_fkey FOREIGN KEY (trip_id)
      REFERENCES public.trips(id) ON DELETE SET NULL;
  END IF;
END; $$;

CREATE TABLE IF NOT EXISTS public.ftm_driver_costing_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  costing_id uuid NOT NULL REFERENCES public.ftm_driver_costing_records(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('submitted','validated','approved','partially_approved','rejected','allocated','commented')),
  requested_amount numeric(14,2),
  approved_amount numeric(14,2),
  funding_source text CHECK (funding_source IS NULL OR funding_source IN ('monthly_ftm','separate')),
  comment text,
  actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ftm_driver_costing_history_idx ON public.ftm_driver_costing_history(costing_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ftm_driver_cost_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  costing_id uuid NOT NULL REFERENCES public.ftm_driver_costing_records(id) ON DELETE RESTRICT,
  reference text NOT NULL UNIQUE,
  funding_source text NOT NULL CHECK (funding_source IN ('monthly_ftm','separate')),
  monthly_allocation_id uuid REFERENCES public.ftm_monthly_budget_allocations(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'allocated' CHECK (status IN ('allocated','reversed')),
  allocated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  allocated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((funding_source = 'monthly_ftm' AND monthly_allocation_id IS NOT NULL) OR (funding_source = 'separate' AND monthly_allocation_id IS NULL))
);

CREATE OR REPLACE FUNCTION public.reject_ftm_budget_history_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Budget history is append-only'; END; $$;
DROP TRIGGER IF EXISTS ftm_monthly_budget_history_immutable ON public.ftm_monthly_budget_history;
CREATE TRIGGER ftm_monthly_budget_history_immutable BEFORE UPDATE OR DELETE ON public.ftm_monthly_budget_history FOR EACH ROW EXECUTE FUNCTION public.reject_ftm_budget_history_mutation();
DROP TRIGGER IF EXISTS ftm_driver_costing_history_immutable ON public.ftm_driver_costing_history;
CREATE TRIGGER ftm_driver_costing_history_immutable BEFORE UPDATE OR DELETE ON public.ftm_driver_costing_history FOR EACH ROW EXECUTE FUNCTION public.reject_ftm_budget_history_mutation();

CREATE OR REPLACE FUNCTION public.review_ftm_monthly_budget_request(
  p_request_id uuid, p_actor_id uuid, p_decision text, p_approved_by_category jsonb DEFAULT '{}'::jsonb, p_comment text DEFAULT NULL
) RETURNS public.ftm_monthly_budget_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.ftm_monthly_budget_requests;
DECLARE line_row public.ftm_monthly_budget_request_lines;
DECLARE total_approved numeric := 0;
DECLARE line_amount numeric;
DECLARE approvals jsonb := '{}'::jsonb;
BEGIN
  SELECT * INTO r FROM public.ftm_monthly_budget_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Monthly Finance request not found'; END IF;
  IF r.requester_id=p_actor_id THEN RAISE EXCEPTION 'Requesters cannot approve their own monthly budget'; END IF;
  IF r.status NOT IN ('submitted','under_review','revision_requested') THEN RAISE EXCEPTION 'Monthly request is not open for review'; END IF;
  IF p_decision NOT IN ('under_review','revision_requested','approved','partially_approved','rejected') THEN RAISE EXCEPTION 'Invalid Finance decision'; END IF;
  FOR line_row IN SELECT * FROM public.ftm_monthly_budget_request_lines WHERE request_id=p_request_id FOR UPDATE LOOP
    IF p_decision='approved' THEN line_amount := line_row.requested_amount;
    ELSIF p_decision='partially_approved' THEN line_amount := COALESCE((p_approved_by_category->>line_row.category)::numeric,0);
    ELSE line_amount := 0; END IF;
    IF line_amount < 0 OR line_amount > line_row.requested_amount THEN RAISE EXCEPTION 'Approved amount for % is outside the requested amount', line_row.category; END IF;
    UPDATE public.ftm_monthly_budget_request_lines SET approved_amount=CASE WHEN p_decision IN ('approved','partially_approved') THEN line_amount ELSE NULL END WHERE id=line_row.id;
    total_approved := total_approved + line_amount;
    approvals := approvals || jsonb_build_object(line_row.category,line_amount);
  END LOOP;
  IF p_decision='approved' AND total_approved <> r.requested_total THEN RAISE EXCEPTION 'Full approval must cover the entire requested monthly total'; END IF;
  IF p_decision='partially_approved' AND (total_approved <= 0 OR total_approved >= r.requested_total) THEN RAISE EXCEPTION 'Partial approval must be positive and below the requested total'; END IF;
  UPDATE public.ftm_monthly_budget_requests SET status=p_decision,
    approved_total=CASE WHEN p_decision IN ('approved','partially_approved') THEN total_approved ELSE approved_total END,
    reviewer_id=p_actor_id, reviewed_at=now() WHERE id=p_request_id RETURNING * INTO r;
  INSERT INTO public.ftm_monthly_budget_history(request_id,action,requested_total,approved_total,comment,category_decisions,actor_id)
    VALUES(p_request_id,p_decision,r.requested_total,CASE WHEN p_decision IN ('approved','partially_approved') THEN total_approved ELSE NULL END,NULLIF(trim(p_comment),''),approvals,p_actor_id);
  IF p_decision IN ('approved','partially_approved','rejected','revision_requested') THEN
    INSERT INTO public.ftm_monthly_budget_notifications(request_id,recipient_id,event_type,message)
    VALUES(r.id,r.requester_id,p_decision,'Monthly Finance budget request ' || r.reference || ' was ' || replace(p_decision,'_',' ') || '.')
    ON CONFLICT(request_id,recipient_id,event_type) DO UPDATE SET message=EXCLUDED.message,read_at=NULL,created_at=now();
  END IF;
  RETURN r;
END; $$;

CREATE OR REPLACE FUNCTION public.create_ftm_monthly_budget_allocation(p_line_id uuid,p_actor_id uuid,p_amount numeric)
RETURNS public.ftm_monthly_budget_allocations LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.ftm_monthly_budget_request_lines;
DECLARE r public.ftm_monthly_budget_requests;
DECLARE already_allocated numeric;
DECLARE a public.ftm_monthly_budget_allocations;
BEGIN
  SELECT * INTO l FROM public.ftm_monthly_budget_request_lines WHERE id=p_line_id FOR UPDATE;
  IF NOT FOUND OR l.approved_amount IS NULL OR l.approved_amount<=0 THEN RAISE EXCEPTION 'Only Finance approved category lines can be allocated'; END IF;
  SELECT * INTO r FROM public.ftm_monthly_budget_requests WHERE id=l.request_id FOR UPDATE;
  SELECT COALESCE(sum(allocated_amount),0) INTO already_allocated FROM public.ftm_monthly_budget_allocations WHERE request_line_id=l.id AND status<>'revoked';
  IF p_amount IS NULL OR p_amount<=0 OR already_allocated+p_amount>l.approved_amount THEN RAISE EXCEPTION 'Allocation exceeds this approved category amount'; END IF;
  INSERT INTO public.ftm_monthly_budget_allocations(request_id,request_line_id,category,period_start,period_end,allocated_amount,allocated_by)
    VALUES(r.id,l.id,l.category,r.period_start,r.period_end,p_amount,p_actor_id) RETURNING * INTO a;
  INSERT INTO public.ftm_monthly_budget_history(request_id,action,requested_total,approved_total,comment,actor_id)
    VALUES(r.id,'allocation_created',r.requested_total,p_amount,'Category allocation created: ' || a.id::text || ' (' || l.category || ')',p_actor_id);
  RETURN a;
END; $$;

CREATE OR REPLACE FUNCTION public.revise_ftm_monthly_budget_request(
  p_request_id uuid,p_actor_id uuid,p_department text,p_period_start date,p_period_end date,p_lines jsonb
) RETURNS public.ftm_monthly_budget_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r public.ftm_monthly_budget_requests; DECLARE item jsonb; DECLARE new_total numeric:=0; DECLARE line_amount numeric;
BEGIN
  SELECT * INTO r FROM public.ftm_monthly_budget_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND OR r.requester_id<>p_actor_id OR r.status<>'revision_requested' THEN RAISE EXCEPTION 'This monthly request is not available for revision'; END IF;
  IF p_period_start IS NULL OR p_period_end<p_period_start OR jsonb_typeof(p_lines)<>'array' OR jsonb_array_length(p_lines)=0 THEN RAISE EXCEPTION 'A valid period and category breakdown are required'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    line_amount:=(item->>'requested_amount')::numeric;
    IF item->>'category' NOT IN ('fuel','preventive_maintenance','corrective_maintenance','breakdown_emergency','parts_tires_batteries','vehicle_servicing','driver_allowances','tolls_parking','other') OR line_amount<=0 THEN RAISE EXCEPTION 'Invalid monthly budget category or amount'; END IF;
    new_total:=new_total+line_amount;
  END LOOP;
  IF new_total<=0 THEN RAISE EXCEPTION 'The revised monthly amount must be positive'; END IF;
  DELETE FROM public.ftm_monthly_budget_request_lines WHERE request_id=p_request_id;
  FOR item IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO public.ftm_monthly_budget_request_lines(request_id,category,requested_amount,justification)
      VALUES(p_request_id,item->>'category',(item->>'requested_amount')::numeric,NULLIF(item->>'justification',''));
  END LOOP;
  UPDATE public.ftm_monthly_budget_requests SET department=COALESCE(NULLIF(trim(p_department),''),department),period_start=p_period_start,period_end=p_period_end,requested_total=new_total,approved_total=NULL,status='submitted',reviewer_id=NULL,reviewed_at=NULL WHERE id=p_request_id RETURNING * INTO r;
  INSERT INTO public.ftm_monthly_budget_history(request_id,action,requested_total,comment,actor_id)
    VALUES(p_request_id,'revised',new_total,'Monthly operating budget revised and resubmitted to Finance.',p_actor_id);
  INSERT INTO public.ftm_monthly_budget_notifications(request_id,recipient_id,event_type,message)
    SELECT p_request_id,u.id,'submitted','A revised monthly FTM budget request ' || r.reference || ' is ready for Finance review.' FROM public.users u WHERE lower(u.role::text) IN ('finance','admin') AND u.id<>p_actor_id
    ON CONFLICT(request_id,recipient_id,event_type) DO UPDATE SET message=EXCLUDED.message,read_at=NULL,created_at=now();
  RETURN r;
END; $$;

CREATE OR REPLACE FUNCTION public.apply_ftm_monthly_budget_expense(
  p_source_module text,p_source_record_id text,p_amount numeric,p_expense_date date,p_category text,p_vehicle_id text DEFAULT NULL,p_allocation_id uuid DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a record; DECLARE left_to_apply numeric:=p_amount; DECLARE available numeric; DECLARE portion numeric; DECLARE applied integer:=0; DECLARE ref text; DECLARE found_candidate boolean:=false;
BEGIN
  IF p_source_module NOT IN ('cost_entries','maintenance_history','driver_costing') OR p_amount IS NULL OR p_amount<=0 OR p_expense_date IS NULL THEN RAISE EXCEPTION 'Invalid monthly expense'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('monthly:' || p_source_module || ':' || p_source_record_id,0));
  IF EXISTS(SELECT 1 FROM public.ftm_monthly_budget_expense_transactions WHERE source_module=p_source_module AND source_record_id=p_source_record_id) THEN RETURN 0; END IF;
  FOR a IN SELECT * FROM public.ftm_monthly_budget_allocations x WHERE x.status='active' AND x.category=p_category AND p_expense_date BETWEEN x.period_start AND x.period_end AND (p_allocation_id IS NULL OR x.id=p_allocation_id) ORDER BY x.allocated_at,x.id FOR UPDATE LOOP
    found_candidate:=true;
    SELECT greatest(a.allocated_amount-COALESCE(sum(t.amount),0),0) INTO available FROM public.ftm_monthly_budget_expense_transactions t WHERE t.allocation_id=a.id;
    IF available<=0 THEN CONTINUE; END IF;
    portion:=least(left_to_apply,available); ref:=p_source_module || ':' || p_source_record_id || ':' || a.id::text;
    INSERT INTO public.ftm_monthly_budget_expense_transactions(reference_key,allocation_id,source_module,source_record_id,amount,expense_date,is_unallocated) VALUES(ref,a.id,p_source_module,p_source_record_id,portion,p_expense_date,false) ON CONFLICT(reference_key) DO NOTHING;
    IF FOUND THEN applied:=applied+1; left_to_apply:=left_to_apply-portion; END IF;
    EXIT WHEN left_to_apply<=0;
  END LOOP;
  IF left_to_apply>0 THEN
    ref:=p_source_module || ':' || p_source_record_id || ':unallocated';
    INSERT INTO public.ftm_monthly_budget_expense_transactions(reference_key,source_module,source_record_id,amount,expense_date,is_unallocated,unallocated_reason)
    VALUES(ref,p_source_module,p_source_record_id,left_to_apply,p_expense_date,true,CASE WHEN found_candidate THEN 'allocation_exceeded' ELSE 'no_matching_allocation' END) ON CONFLICT(reference_key) DO NOTHING;
    IF FOUND THEN applied:=applied+1; END IF;
  END IF;
  RETURN applied;
END; $$;

CREATE OR REPLACE FUNCTION public.decide_ftm_driver_cost(
  p_source_record_id text,p_actor_id uuid,p_decision text,p_approved_amount numeric DEFAULT NULL,p_funding_source text DEFAULT NULL,p_monthly_allocation_id uuid DEFAULT NULL,p_comment text DEFAULT NULL
) RETURNS public.ftm_driver_costing_records LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e record; DECLARE c public.ftm_driver_costing_records; DECLARE allocation_ref text; DECLARE remaining_monthly numeric;
BEGIN
  SELECT * INTO e FROM public.cost_entries WHERE id::text=p_source_record_id FOR UPDATE;
  IF NOT FOUND OR e.driver_id IS NULL THEN RAISE EXCEPTION 'Driver App expense record not found'; END IF;
  IF EXISTS(SELECT 1 FROM public.ftm_driver_costing_records WHERE source_record_id=p_source_record_id AND processing_status IN ('approved','partially_approved','allocated','partially_allocated')) THEN RAISE EXCEPTION 'This driver expense has already been financially processed'; END IF;
  IF p_decision NOT IN ('validated','approved','partially_approved','rejected') THEN RAISE EXCEPTION 'Invalid driver cost decision'; END IF;
  IF p_decision IN ('approved','partially_approved') AND (p_approved_amount IS NULL OR p_approved_amount<=0 OR p_approved_amount>e.amount) THEN RAISE EXCEPTION 'Approved amount must be positive and no greater than the submission'; END IF;
  IF p_decision='approved' AND p_approved_amount<>e.amount THEN RAISE EXCEPTION 'Use partial approval for a reduced amount'; END IF;
  IF p_decision='partially_approved' AND p_approved_amount>=e.amount THEN RAISE EXCEPTION 'Partial approval must be below submitted amount'; END IF;
  IF p_decision IN ('approved','partially_approved') AND p_funding_source NOT IN ('monthly_ftm','separate') THEN RAISE EXCEPTION 'Choose monthly or separate funding'; END IF;
  IF p_decision IN ('rejected') AND NULLIF(trim(p_comment),'') IS NULL THEN RAISE EXCEPTION 'A reason is required for rejection'; END IF;
  IF p_funding_source='monthly_ftm' THEN
    IF p_monthly_allocation_id IS NULL THEN RAISE EXCEPTION 'Choose an active monthly category allocation'; END IF;
    PERFORM 1 FROM public.ftm_monthly_budget_allocations a WHERE a.id=p_monthly_allocation_id AND a.status='active' AND a.category=CASE WHEN lower(e.category)='fuel' THEN 'fuel' WHEN lower(e.category) IN ('toll','parking','tolls_parking') THEN 'tolls_parking' WHEN lower(e.category) IN ('salary','driver','driver_allowances','allowance') OR lower(COALESCE(e.remarks,'')) LIKE '%allowance%' THEN 'driver_allowances' WHEN lower(COALESCE(e.remarks,'')) LIKE '%breakdown%' OR lower(COALESCE(e.remarks,'')) LIKE '%emergency%' THEN 'breakdown_emergency' ELSE 'other' END AND COALESCE(e.entry_date,CURRENT_DATE) BETWEEN a.period_start AND a.period_end FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Monthly allocation is not active for this cost category and date'; END IF;
    SELECT a.allocated_amount-COALESCE(sum(t.amount),0) INTO remaining_monthly FROM public.ftm_monthly_budget_allocations a LEFT JOIN public.ftm_monthly_budget_expense_transactions t ON t.allocation_id=a.id AND NOT t.is_unallocated WHERE a.id=p_monthly_allocation_id GROUP BY a.id,a.allocated_amount;
    IF remaining_monthly<p_approved_amount THEN RAISE EXCEPTION 'Approved driver cost exceeds the selected monthly allocation remaining balance'; END IF;
  ELSIF p_funding_source='separate' AND p_decision IN ('approved','partially_approved') AND p_monthly_allocation_id IS NOT NULL THEN RAISE EXCEPTION 'Separate funding cannot be linked to a monthly allocation';
  END IF;
  INSERT INTO public.ftm_driver_costing_records(reference,source_record_id,driver_id,vehicle_id,trip_id,category,submitted_amount,submitted_at,receipt_reference,validation_status,processing_status,approved_amount,funding_source,monthly_allocation_id,reviewer_id,reviewed_at,review_reason)
  VALUES('DRV-' || to_char(now(),'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),p_source_record_id,e.driver_id,e.vehicle_id,e.trip_id,
    CASE WHEN lower(e.category)='fuel' THEN 'fuel' WHEN lower(e.category) IN ('toll','parking','tolls_parking') THEN 'tolls_parking' WHEN lower(e.category) IN ('salary','driver','driver_allowances','allowance') OR lower(COALESCE(e.remarks,'')) LIKE '%allowance%' THEN 'driver_allowances' WHEN lower(COALESCE(e.remarks,'')) LIKE '%breakdown%' OR lower(COALESCE(e.remarks,'')) LIKE '%emergency%' THEN 'breakdown_emergency' ELSE 'other' END,
    e.amount,COALESCE(e.entry_date::timestamptz,e.created_at,now()),e.receipt_image,
    CASE WHEN p_decision='rejected' THEN 'rejected' ELSE 'validated' END,
    CASE WHEN p_decision='rejected' THEN 'rejected' WHEN p_decision='validated' THEN 'pending' WHEN p_decision='partially_approved' THEN 'partially_allocated' ELSE 'allocated' END,
    CASE WHEN p_decision IN ('approved','partially_approved') THEN p_approved_amount ELSE NULL END,
    CASE WHEN p_decision IN ('approved','partially_approved') THEN p_funding_source ELSE NULL END,
    CASE WHEN p_decision IN ('approved','partially_approved') THEN p_monthly_allocation_id ELSE NULL END,
    p_actor_id,now(),NULLIF(trim(p_comment),''))
  ON CONFLICT(source_record_id) DO UPDATE SET validation_status=EXCLUDED.validation_status,processing_status=EXCLUDED.processing_status,approved_amount=EXCLUDED.approved_amount,funding_source=EXCLUDED.funding_source,monthly_allocation_id=EXCLUDED.monthly_allocation_id,reviewer_id=EXCLUDED.reviewer_id,reviewed_at=now(),review_reason=EXCLUDED.review_reason
  RETURNING * INTO c;
  INSERT INTO public.ftm_driver_costing_history(costing_id,action,requested_amount,approved_amount,funding_source,comment,actor_id)
  VALUES(c.id,p_decision,e.amount,p_approved_amount,p_funding_source,NULLIF(trim(p_comment),''),p_actor_id);
  IF p_decision IN ('approved','partially_approved') THEN
    allocation_ref:='DRV-ALLOC-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    INSERT INTO public.ftm_driver_cost_allocations(costing_id,reference,funding_source,monthly_allocation_id,amount,allocated_by)
      VALUES(c.id,allocation_ref,p_funding_source,p_monthly_allocation_id,p_approved_amount,p_actor_id);
    IF p_funding_source='monthly_ftm' THEN
      PERFORM public.apply_ftm_monthly_budget_expense('driver_costing',p_source_record_id,p_approved_amount,COALESCE(e.entry_date,CURRENT_DATE),c.category,e.vehicle_id,p_monthly_allocation_id);
    END IF;
  END IF;
  RETURN c;
END; $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ftm_monthly_budget_requests','ftm_monthly_budget_request_lines','ftm_monthly_budget_attachments','ftm_monthly_budget_history','ftm_monthly_budget_notifications','ftm_monthly_budget_allocations','ftm_monthly_budget_expense_transactions','ftm_driver_costing_records','ftm_driver_costing_history','ftm_driver_cost_allocations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t || '_service_role',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',t || '_service_role',t);
  END LOOP;
END; $$;

REVOKE ALL ON FUNCTION public.review_ftm_monthly_budget_request(uuid,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.create_ftm_monthly_budget_allocation(uuid,uuid,numeric) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.revise_ftm_monthly_budget_request(uuid,uuid,text,date,date,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.apply_ftm_monthly_budget_expense(text,text,numeric,date,text,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.decide_ftm_driver_cost(text,uuid,text,numeric,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_ftm_monthly_budget_request(uuid,uuid,text,jsonb,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_ftm_monthly_budget_allocation(uuid,uuid,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.revise_ftm_monthly_budget_request(uuid,uuid,text,date,date,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_ftm_monthly_budget_expense(text,text,numeric,date,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.decide_ftm_driver_cost(text,uuid,text,numeric,text,uuid,text) TO service_role;
