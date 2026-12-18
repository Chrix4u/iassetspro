-- Serialize live timer admission per worker across every execution client.
-- Existing historical labor and timestamps are preserved.
CREATE FUNCTION public.enforce_one_active_technician_session()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.action NOT IN ('start','resume') OR NEW."endTime" IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."endTime" IS NULL AND OLD.action IN ('start','resume')
       AND OLD."userId" = NEW."userId" AND OLD."workOrderId" = NEW."workOrderId" THEN
      RETURN NEW;
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('iassetspro-live-timer:' || NEW."userId", 0));
  IF EXISTS (
    SELECT 1 FROM public.wo_time_logs l
    JOIN public.work_orders w ON w.id = l."workOrderId"
    WHERE l."userId" = NEW."userId" AND l.id <> NEW.id
      AND l.action IN ('start','resume') AND l."endTime" IS NULL
      AND w.status = 'in_progress'
  ) THEN
    RAISE EXCEPTION 'ACTIVE_SESSION_CONFLICT: Pause or complete the active work order before starting another'
      USING ERRCODE = '23514', CONSTRAINT = 'one_active_technician_session';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER one_active_technician_session
BEFORE INSERT OR UPDATE OF "userId", "workOrderId", action, "endTime"
ON public.wo_time_logs FOR EACH ROW EXECUTE FUNCTION public.enforce_one_active_technician_session();

-- A control-state resume must not revive a stale open timer alongside a
-- different live job. Lock in a deterministic user order for team jobs.
CREATE FUNCTION public.enforce_live_session_on_order_reactivation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE worker TEXT;
BEGIN
  IF NEW.status <> 'in_progress' OR OLD.status = 'in_progress' THEN RETURN NEW; END IF;
  FOR worker IN SELECT DISTINCT "userId" FROM public.wo_time_logs
    WHERE "workOrderId"=NEW.id AND action IN ('start','resume') AND "endTime" IS NULL ORDER BY "userId"
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('iassetspro-live-timer:' || worker,0));
    IF EXISTS(SELECT 1 FROM public.wo_time_logs l JOIN public.work_orders w ON w.id=l."workOrderId"
      WHERE l."userId"=worker AND l."workOrderId"<>NEW.id AND l.action IN ('start','resume') AND l."endTime" IS NULL AND w.status='in_progress') THEN
      RAISE EXCEPTION 'ACTIVE_SESSION_CONFLICT: An execution member already has another active job'
        USING ERRCODE='23514', CONSTRAINT='one_active_technician_session';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enforce_live_session_on_order_reactivation
BEFORE UPDATE OF status ON public.work_orders FOR EACH ROW
EXECUTE FUNCTION public.enforce_live_session_on_order_reactivation();
