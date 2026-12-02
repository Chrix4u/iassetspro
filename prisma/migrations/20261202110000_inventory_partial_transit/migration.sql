BEGIN;
ALTER TABLE "inventory_interplant_transfers" ADD COLUMN "settlementVersion" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "receivedQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN "returnedQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN "exceptionQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN "exceptionType" TEXT,
 ADD COLUMN "remainingValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN "custodyRevision" INTEGER NOT NULL DEFAULT 0;
-- Preserve historical terminal rows; open shipments had no partial settlements.

ALTER TABLE "inventory_interplant_transfers" ALTER COLUMN "settlementVersion" SET DEFAULT 1;
ALTER TABLE "inventory_interplant_transfers" ADD CONSTRAINT "inventory_transit_quantity_bounds" CHECK (
 "settlementVersion" IN (0,1) AND "custodyRevision">=0 AND "receivedQuantity">=0 AND "receivedQuantity"<'Infinity'::float8 AND "returnedQuantity">=0 AND "returnedQuantity"<'Infinity'::float8
 AND "exceptionQuantity">=0 AND "exceptionQuantity"<'Infinity'::float8 AND "remainingValue">=0 AND "remainingValue"<'Infinity'::float8
 AND "receivedQuantity"+"returnedQuantity"+"exceptionQuantity"<=quantity
 AND (("exceptionQuantity"=0 AND "exceptionType" IS NULL) OR ("exceptionQuantity">0 AND "exceptionType" IS NOT NULL AND "exceptionType" IN ('missing','damaged'))));
CREATE TABLE "inventory_transit_events" (
 id TEXT PRIMARY KEY,
 "transferId" TEXT NOT NULL REFERENCES "inventory_interplant_transfers"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 sequence INTEGER NOT NULL CHECK(sequence>0),
 action TEXT NOT NULL CHECK(action IN ('receipt','return','report','recover')),
 quantity DOUBLE PRECISION NOT NULL CHECK(quantity>0 AND quantity<'Infinity'::float8),
 condition TEXT,
 reason TEXT NOT NULL CHECK(length(trim(reason))>=5),
 "actorId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "inventory_transit_event_condition" CHECK ((action IN ('receipt','return') AND condition IS NULL) OR (action IN ('report','recover') AND condition IS NOT NULL AND condition IN ('missing','damaged')))
);
CREATE UNIQUE INDEX "inventory_transit_events_transferId_sequence_key" ON "inventory_transit_events"("transferId",sequence);
CREATE INDEX "inventory_transit_events_transferId_createdAt_idx" ON "inventory_transit_events"("transferId","createdAt");
CREATE UNIQUE INDEX "stock_movements_interplant_settlement_unique" ON "stock_movements"("referenceId") WHERE "referenceType"='interplant_settlement';
CREATE OR REPLACE FUNCTION inventory_validate_transit_posting() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t "inventory_interplant_transfers"%ROWTYPE;
BEGIN
 SELECT * INTO t FROM "inventory_interplant_transfers" WHERE id=NEW.id;
 IF NOT FOUND OR t."settlementVersion"=1 THEN RETURN NEW; END IF;
 IF t.status='in_transit' OR t."dispatchedAt" IS NOT NULL THEN
   IF t.status NOT IN ('in_transit','completed','cancelled') OR t."dispatchedAt" IS NULL OR t."dispatchedById" IS NULL OR t."sourceMovementId" IS NULL
      OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."sourceMovementId" AND m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=t."sourceItemId" AND m.type='out' AND m.quantity=t.quantity AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m."allocationBefore"-m."allocationAfter"=t.quantity)
      OR (t.status='in_transit' AND (t."destinationMovementId" IS NOT NULL OR t."returnMovementId" IS NOT NULL))
      OR (t.status='completed' AND (t."receivedAt" IS NULL OR t."receivedById" IS NULL OR t."returnMovementId" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."destinationMovementId" AND m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=t."destinationItemId" AND m.type='in' AND m.quantity=t.quantity AND m."allocationLocationId"=t."destinationLocationId" AND m."allocationPlantId"=t."destinationPlantId" AND m."allocationUnit"=t.unit AND m."allocationAfter"-m."allocationBefore"=t.quantity)))
      OR (t.status='cancelled' AND (t."cancelledAt" IS NULL OR t."cancelledById" IS NULL OR t."destinationMovementId" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."returnMovementId" AND m."referenceType"='interplant_transfer_return' AND m."referenceId"=t.id AND m."itemId"=t."sourceItemId" AND m.type='in' AND m.quantity=t.quantity AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m."allocationAfter"-m."allocationBefore"=t.quantity))) THEN
      RAISE EXCEPTION 'Transit custody requires verified linked movement evidence' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION inventory_guard_interplant_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR ROW(OLD."currentStock",OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."unitCost",OLD."isActive",OLD."itemCode",OLD.name,OLD.category,OLD."supplierPartNumber")
     IS DISTINCT FROM ROW(NEW."currentStock",NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."unitCost",NEW."isActive",NEW."itemCode",NEW.name,NEW.category,NEW."supplierPartNumber") THEN
    IF EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('approved','in_transit') AND (t."sourceItemId"=OLD.id OR t."destinationItemId"=OLD.id)
      AND NOT (TG_OP='UPDATE' AND pg_trigger_depth()>1 AND t.status='in_transit' AND t."settlementVersion"=1
       AND ROW(OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."unitCost",OLD."isActive",OLD."itemCode",OLD.name,OLD.category,OLD."supplierPartNumber")
           IS NOT DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."unitCost",NEW."isActive",NEW."itemCode",NEW.name,NEW.category,NEW."supplierPartNumber")
       AND EXISTS(SELECT 1 FROM "stock_movements" m JOIN "inventory_transit_events" e ON e.id=m."referenceId"
        WHERE e."transferId"=t.id AND e.sequence=t."custodyRevision" AND m."referenceType"='interplant_settlement' AND m."itemId"=OLD.id AND m.type='in'
        AND m."allocationPlantId"=OLD."plantId" AND m."allocationUnit"=t.unit AND m.quantity=e.quantity
        AND m."previousStock"=OLD."currentStock" AND m."newStock"=NEW."currentStock"
        AND ((e.action='receipt' AND OLD.id=t."destinationItemId" AND m."allocationLocationId"=t."destinationLocationId")
          OR (e.action='return' AND OLD.id=t."sourceItemId" AND m."allocationLocationId"=t."sourceLocationId"))))
      AND NOT (TG_OP='UPDATE' AND pg_trigger_depth()>1 AND t.status='in_transit' AND t."sourceItemId"=OLD.id AND t."sourceMovementId" IS NULL
       AND ROW(OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."unitCost",OLD."isActive",OLD."itemCode",OLD.name,OLD.category,OLD."supplierPartNumber")
           IS NOT DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."unitCost",NEW."isActive",NEW."itemCode",NEW.name,NEW.category,NEW."supplierPartNumber")
       AND EXISTS(SELECT 1 FROM "stock_movements" m WHERE m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=OLD.id AND m.type='out'
        AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m.quantity=t.quantity
        AND m."previousStock"=OLD."currentStock" AND m."newStock"=NEW."currentStock" AND m."allocationBefore"-m."allocationAfter"=t.quantity))) THEN
      RAISE EXCEPTION 'Complete or cancel the approved or dispatched inter-plant transfer before changing stock or identity' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION inventory_transit_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Transit custody event history is immutable' USING ERRCODE='23514'; END;
$$;
CREATE TRIGGER inventory_transit_event_history_guard BEFORE UPDATE OR DELETE ON "inventory_transit_events" FOR EACH ROW EXECUTE FUNCTION inventory_transit_event_immutable();
-- Event insert must be tied to an open shipment revision.
CREATE FUNCTION inventory_transit_event_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.id=NEW."transferId" AND t."settlementVersion"=1 AND t.status='in_transit' AND t."custodyRevision"=NEW.sequence) THEN
  RAISE EXCEPTION 'Transit event requires an active claimed shipment revision' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_transit_event_claim_guard BEFORE INSERT ON "inventory_transit_events" FOR EACH ROW EXECUTE FUNCTION inventory_transit_event_claim();
CREATE FUNCTION inventory_validate_partial_transit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 t "inventory_interplant_transfers"%ROWTYPE;
 tid text;
 got double precision; returned double precision; exceptions double precision; n bigint; lastseq integer;
BEGIN
 IF TG_TABLE_NAME='inventory_transit_events' THEN tid:=NEW."transferId"; ELSE tid:=NEW.id; END IF;
 SELECT * INTO t FROM "inventory_interplant_transfers" WHERE id=tid;
 IF NOT FOUND OR t."settlementVersion"<>1 THEN RETURN NEW; END IF;
 SELECT coalesce(sum(quantity) FILTER(WHERE action='receipt'),0),coalesce(sum(quantity) FILTER(WHERE action='return'),0),
 coalesce(sum(CASE WHEN action='report' THEN quantity WHEN action='recover' THEN -quantity ELSE 0 END),0),count(*),coalesce(max(sequence),0)
 INTO got,returned,exceptions,n,lastseq FROM "inventory_transit_events" WHERE "transferId"=tid;
 IF got<>t."receivedQuantity" OR returned<>t."returnedQuantity" OR exceptions<>t."exceptionQuantity" OR n<>t."custodyRevision" OR lastseq<>t."custodyRevision" THEN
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
   OR (e.action IN ('report','recover') AND EXISTS(SELECT 1 FROM "stock_movements" m WHERE m."referenceType"='interplant_settlement' AND m."referenceId"=e.id))
 )) THEN RAISE EXCEPTION 'Transit events require exact linked stock evidence; discrepancies are not available stock' USING ERRCODE='23514'; END IF;
 IF abs(t."remainingValue"-(t.quantity-got-returned)*t."unitCost")>1e-7
 OR (t.status='in_transit' AND NOT(t.quantity-got-returned>0))
 OR (t.status='completed' AND (got<=0 OR got+returned<>t.quantity OR exceptions<>0 OR t."receivedAt" IS NULL))
 OR (t.status='cancelled' AND (got<>0 OR returned<>t.quantity OR exceptions<>0 OR t."cancelledAt" IS NULL))
 OR t.status NOT IN ('in_transit','completed','cancelled') THEN
  RAISE EXCEPTION 'Transit stock and value must be conserved until fully settled' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER inventory_partial_transit_header_check AFTER INSERT OR UPDATE ON "inventory_interplant_transfers" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_validate_partial_transit();
CREATE CONSTRAINT TRIGGER inventory_partial_transit_event_check AFTER INSERT ON "inventory_transit_events" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_validate_partial_transit();
-- Upgrade existing open shipments only after all DDL; avoid pending deferred
-- trigger events interfering with ALTER TABLE when an installation has open rows.
UPDATE "inventory_interplant_transfers" SET "settlementVersion"=1,"remainingValue"=CASE WHEN status='in_transit' THEN "transferValue" ELSE 0 END WHERE status IN ('pending','approved','in_transit');
COMMIT;
