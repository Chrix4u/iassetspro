BEGIN;
ALTER TABLE "inventory_interplant_transfers" ADD COLUMN "writtenOffQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "inventory_interplant_transfers" ADD CONSTRAINT "inventory_transit_loss_bounds" CHECK ("writtenOffQuantity">=0 AND "writtenOffQuantity"<'Infinity'::float8 AND "receivedQuantity"+"returnedQuantity"+"writtenOffQuantity"+"exceptionQuantity"<=quantity);
ALTER TABLE "inventory_transit_events" DROP CONSTRAINT "inventory_transit_events_action_check", DROP CONSTRAINT "inventory_transit_event_condition";
ALTER TABLE "inventory_transit_events" ADD CONSTRAINT "inventory_transit_events_action_check" CHECK(action IN ('receipt','return','report','recover','writeoff')), ADD CONSTRAINT "inventory_transit_event_condition" CHECK ((action IN ('receipt','return') AND condition IS NULL) OR (action IN ('report','recover','writeoff') AND condition IS NOT NULL AND condition IN ('missing','damaged')));
CREATE TABLE "inventory_transit_loss_requests" (
 id TEXT PRIMARY KEY,
 "transferId" TEXT NOT NULL REFERENCES "inventory_interplant_transfers"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "expectedRevision" INTEGER NOT NULL CHECK("expectedRevision">=0),
 quantity DOUBLE PRECISION NOT NULL CHECK(quantity>0 AND quantity<'Infinity'::float8),
 condition TEXT NOT NULL CHECK(condition IN ('missing','damaged')),
 "bookValue" DOUBLE PRECISION NOT NULL CHECK("bookValue">=0 AND "bookValue"<'Infinity'::float8),
 evidence TEXT NOT NULL CHECK(length(trim(evidence))>=10),
 "requestedById" TEXT NOT NULL,
 "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 "decidedById" TEXT,
 "decidedAt" TIMESTAMP(3),
 "decisionNotes" TEXT,
 "financeReference" TEXT,
 CONSTRAINT "inventory_transit_loss_decision" CHECK ((status='pending' AND "decidedById" IS NULL AND "decidedAt" IS NULL AND "decisionNotes" IS NULL AND "financeReference" IS NULL)
 OR (status IN ('approved','rejected') AND "decidedById" IS NOT NULL AND "decidedById"<>"requestedById" AND "decidedAt" IS NOT NULL AND "decisionNotes" IS NOT NULL AND length(trim("decisionNotes"))>=10 AND ((status='approved' AND "financeReference" IS NOT NULL AND length(trim("financeReference"))>=5) OR (status='rejected' AND "financeReference" IS NULL))))
);
CREATE UNIQUE INDEX "inventory_transit_loss_requests_financeReference_key" ON "inventory_transit_loss_requests"("financeReference");
CREATE INDEX "inventory_transit_loss_requests_transferId_status_idx" ON "inventory_transit_loss_requests"("transferId",status);
CREATE UNIQUE INDEX "inventory_transit_loss_pending_unique" ON "inventory_transit_loss_requests"("transferId") WHERE status='pending';
CREATE FUNCTION inventory_guard_loss_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t "inventory_interplant_transfers"%ROWTYPE;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Loss disposition history is immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (OLD.status<>'pending' OR ROW(OLD.id,OLD."transferId",OLD."expectedRevision",OLD.quantity,OLD.condition,OLD."bookValue",OLD.evidence,OLD."requestedById",OLD."requestedAt") IS DISTINCT FROM ROW(NEW.id,NEW."transferId",NEW."expectedRevision",NEW.quantity,NEW.condition,NEW."bookValue",NEW.evidence,NEW."requestedById",NEW."requestedAt") OR NEW.status='pending') THEN
  RAISE EXCEPTION 'Loss request may only receive one immutable decision' USING ERRCODE='23514';
 END IF;
 IF TG_OP='INSERT' OR NEW.status='approved' THEN
  SELECT * INTO t FROM "inventory_interplant_transfers" WHERE id=NEW."transferId" FOR UPDATE;
  IF NOT FOUND OR t.status<>'in_transit' OR t."settlementVersion"<>1 OR t."custodyRevision"<>NEW."expectedRevision" OR t."exceptionType" IS DISTINCT FROM NEW.condition OR t."exceptionQuantity"<NEW.quantity OR abs(NEW."bookValue"-NEW.quantity*t."unitCost")>1e-7 OR (TG_OP='INSERT' AND NEW.status<>'pending') THEN
   RAISE EXCEPTION 'Loss request requires current reported discrepancy and original book value' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_transit_loss_request_guard BEFORE INSERT OR UPDATE OR DELETE ON "inventory_transit_loss_requests" FOR EACH ROW EXECUTE FUNCTION inventory_guard_loss_request();
CREATE FUNCTION inventory_validate_loss_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='approved' AND NOT EXISTS(SELECT 1 FROM "inventory_transit_events" e WHERE e.id=NEW.id AND e."transferId"=NEW."transferId" AND e.action='writeoff' AND e.quantity=NEW.quantity AND e."actorId"=NEW."decidedById") THEN
  RAISE EXCEPTION 'Approved loss decision requires matching immutable custody event' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER inventory_transit_loss_decision_check AFTER INSERT OR UPDATE ON "inventory_transit_loss_requests" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_validate_loss_decision();
CREATE OR REPLACE FUNCTION inventory_validate_partial_transit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 t "inventory_interplant_transfers"%ROWTYPE;
 tid text;
 got double precision; returned double precision; losses double precision; exceptions double precision; n bigint; lastseq integer;
BEGIN
 IF TG_TABLE_NAME='inventory_transit_events' THEN tid:=NEW."transferId"; ELSE tid:=NEW.id; END IF;
 SELECT * INTO t FROM "inventory_interplant_transfers" WHERE id=tid;
 IF NOT FOUND OR t."settlementVersion"<>1 THEN RETURN NEW; END IF;
 SELECT coalesce(sum(quantity) FILTER(WHERE action='receipt'),0),coalesce(sum(quantity) FILTER(WHERE action='return'),0),
 coalesce(sum(quantity) FILTER(WHERE action='writeoff'),0),coalesce(sum(CASE WHEN action='report' THEN quantity WHEN action IN ('recover','writeoff') THEN -quantity ELSE 0 END),0),count(*),coalesce(max(sequence),0)
 INTO got,returned,losses,exceptions,n,lastseq FROM "inventory_transit_events" WHERE "transferId"=tid;
 IF got<>t."receivedQuantity" OR returned<>t."returnedQuantity" OR losses<>t."writtenOffQuantity" OR exceptions<>t."exceptionQuantity" OR n<>t."custodyRevision" OR lastseq<>t."custodyRevision" THEN
  RAISE EXCEPTION 'Transit event totals must match shipment revision and custody' USING ERRCODE='23514';
 END IF;
 IF t."dispatchedAt" IS NULL THEN
  IF t.status NOT IN ('pending','approved','cancelled') OR n<>0 OR t."remainingValue"<>0 OR t."sourceMovementId" IS NOT NULL THEN RAISE EXCEPTION 'Undispatched shipment cannot have stock settlement' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF t."sourceMovementId" IS NULL OR t."dispatchedById" IS NULL OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."sourceMovementId" AND m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=t."sourceItemId" AND m.type='out' AND m.quantity=t.quantity AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m."allocationBefore"-m."allocationAfter"=t.quantity) THEN
  RAISE EXCEPTION 'Dispatched shipment requires a matching source debit' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM "inventory_transit_events" e WHERE e."transferId"=tid AND (
   (e.action IN ('receipt','return') AND NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m."referenceType"='interplant_settlement' AND m."referenceId"=e.id AND m.type='in' AND m.quantity=e.quantity AND m."allocationUnit"=t.unit AND m."allocationAfter"-m."allocationBefore"=e.quantity AND m."performedById"=e."actorId"
   AND ((e.action='receipt' AND m."itemId"=t."destinationItemId" AND m."allocationPlantId"=t."destinationPlantId" AND m."allocationLocationId"=t."destinationLocationId")
     OR (e.action='return' AND m."itemId"=t."sourceItemId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationLocationId"=t."sourceLocationId"))))
   OR (e.action IN ('report','recover','writeoff') AND EXISTS(SELECT 1 FROM "stock_movements" m WHERE m."referenceType"='interplant_settlement' AND m."referenceId"=e.id))
 )) THEN RAISE EXCEPTION 'Transit events require exact linked stock evidence; discrepancies are not available stock' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM "inventory_transit_events" e WHERE e."transferId"=tid AND e.action='writeoff' AND NOT EXISTS(SELECT 1 FROM "inventory_transit_loss_requests" l WHERE l.id=e.id AND l."transferId"=tid AND l.status='approved' AND l."decidedById"=e."actorId" AND l."requestedById"<>l."decidedById" AND l.quantity=e.quantity AND l.condition=e.condition AND l."expectedRevision"+1=e.sequence AND abs(l."bookValue"-e.quantity*t."unitCost")<=1e-7)) THEN RAISE EXCEPTION 'Write-off requires separate approved loss disposition' USING ERRCODE='23514'; END IF;
 IF abs(t."remainingValue"-(t.quantity-got-returned-losses)*t."unitCost")>1e-7
 OR (t.status='in_transit' AND NOT(t.quantity-got-returned-losses>0))
 OR (t.status='completed' AND (got+losses<=0 OR got+returned+losses<>t.quantity OR exceptions<>0 OR (got>0 AND t."receivedAt" IS NULL)))
 OR (t.status='cancelled' AND (got<>0 OR losses<>0 OR returned<>t.quantity OR exceptions<>0 OR t."cancelledAt" IS NULL))
 OR t.status NOT IN ('in_transit','completed','cancelled') THEN
  RAISE EXCEPTION 'Transit stock and value must be conserved until fully settled' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;

COMMIT;
