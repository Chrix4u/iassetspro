-- Immutable first milestones; historical unknowns remain NULL.
ALTER TABLE public.maintenance_requests
  ADD COLUMN "firstApprovedAt" TIMESTAMP(3),
  ADD COLUMN "firstPlannerAssignedAt" TIMESTAMP(3);

CREATE FUNCTION public.capture_mr_first_milestones()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."firstApprovedAt" := OLD."firstApprovedAt";
  NEW."firstPlannerAssignedAt" := OLD."firstPlannerAssignedAt";
  IF OLD."firstApprovedAt" IS NULL AND NEW.status = 'approved' AND OLD.status IS DISTINCT FROM NEW.status THEN
    NEW."firstApprovedAt" := clock_timestamp();
  END IF;
  IF OLD."firstPlannerAssignedAt" IS NULL AND NEW."assignedPlannerId" IS NOT NULL
     AND NEW."assignedPlannerId" IS DISTINCT FROM OLD."assignedPlannerId" THEN
    NEW."firstPlannerAssignedAt" := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_mr_first_milestones
BEFORE UPDATE ON public.maintenance_requests FOR EACH ROW
EXECUTE FUNCTION public.capture_mr_first_milestones();

-- Propagate first approval to the linked physical outage, when known.
CREATE FUNCTION public.capture_outage_request_approval()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."firstApprovedAt" IS NOT NULL AND OLD."firstApprovedAt" IS NULL THEN
    UPDATE public.machine_outage_events SET "acknowledgedAt"=COALESCE("acknowledgedAt",NEW."firstApprovedAt")
    WHERE "maintenanceRequestId"=NEW.id AND status NOT IN ('cancelled','merged');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_outage_request_approval AFTER UPDATE ON public.maintenance_requests
FOR EACH ROW EXECUTE FUNCTION public.capture_outage_request_approval();

-- Conversion links only a confirmed outage for this exact request, asset and plant.
CREATE FUNCTION public.link_repair_outage()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."outageEventId" IS NULL AND NEW."maintenanceRequestId" IS NOT NULL AND NEW.type IN ('corrective','breakdown','emergency') THEN
    SELECT id INTO NEW."outageEventId" FROM public.machine_outage_events
      WHERE "maintenanceRequestId"=NEW."maintenanceRequestId" AND "assetId"=NEW."assetId" AND "plantId"=NEW."plantId"
      AND status NOT IN ('cancelled','merged') ORDER BY "occurredAt",id LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER link_repair_outage BEFORE INSERT ON public.work_orders
FOR EACH ROW EXECUTE FUNCTION public.link_repair_outage();

CREATE FUNCTION public.capture_outage_order_milestones()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."outageEventId" IS NOT NULL THEN
    UPDATE public.machine_outage_events SET
      "workOrderCreatedAt"=COALESCE("workOrderCreatedAt",NEW."createdAt"),
      "technicianAssignedAt"=CASE WHEN NEW."assignedTo" IS NOT NULL OR NEW."teamLeaderId" IS NOT NULL
        THEN COALESCE("technicianAssignedAt",clock_timestamp()) ELSE "technicianAssignedAt" END
    WHERE id=NEW."outageEventId" AND status NOT IN ('cancelled','merged');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_outage_order_milestones AFTER INSERT OR UPDATE OF "assignedTo","teamLeaderId","outageEventId"
ON public.work_orders FOR EACH ROW EXECUTE FUNCTION public.capture_outage_order_milestones();

CREATE FUNCTION public.capture_outage_execution_milestones()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outage_id TEXT;
BEGIN
  IF NEW.action NOT IN ('start','resume') OR NEW."loggedById" IS NOT NULL THEN RETURN NEW; END IF;
  SELECT "outageEventId" INTO outage_id FROM public.work_orders WHERE id=NEW."workOrderId";
  IF outage_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' AND NEW."endTime" IS NULL THEN
    UPDATE public.machine_outage_events SET
      "maintenanceRespondedAt"=COALESCE("maintenanceRespondedAt",COALESCE(NEW."startTime",NEW."timestamp")),
      "repairStartedAt"=COALESCE("repairStartedAt",COALESCE(NEW."startTime",NEW."timestamp")),
      "repairResumedAt"=CASE WHEN NEW.action='resume' THEN COALESCE(NEW."startTime",NEW."timestamp") ELSE "repairResumedAt" END
    WHERE id=outage_id AND status NOT IN ('cancelled','merged');
  ELSIF TG_OP='UPDATE' THEN
    IF OLD."endTime" IS NULL AND NEW."endTime" IS NOT NULL AND NEW."pauseReason" IS NOT NULL THEN
      UPDATE public.machine_outage_events SET "repairInterruptedAt"=NEW."endTime"
      WHERE id=outage_id AND status NOT IN ('cancelled','merged');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_outage_execution_milestones AFTER INSERT OR UPDATE OF "endTime"
ON public.wo_time_logs FOR EACH ROW EXECUTE FUNCTION public.capture_outage_execution_milestones();

CREATE FUNCTION public.capture_outage_order_status()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."toStatus" IN ('completed','closed') THEN
    UPDATE public.machine_outage_events o SET
      "technicalCompletionAt"=CASE WHEN NEW."toStatus"='completed' THEN NEW."createdAt" ELSE o."technicalCompletionAt" END,
      "closedAt"=CASE WHEN NEW."toStatus"='closed' THEN NEW."createdAt" ELSE o."closedAt" END
    FROM public.work_orders w WHERE w.id=NEW."workOrderId" AND w."outageEventId"=o.id
      AND o.status NOT IN ('cancelled','merged');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER capture_outage_order_status AFTER INSERT ON public.wo_status_history
FOR EACH ROW EXECUTE FUNCTION public.capture_outage_order_status();
