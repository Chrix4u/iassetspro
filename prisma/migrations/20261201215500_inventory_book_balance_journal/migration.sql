-- Record book quantities without changing them or asserting physical verification.
-- A lock and transaction prevent a gap between the opening snapshot and capture.
BEGIN;
LOCK TABLE "inventory_items" IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE "inventory_balance_events" (
  "id" SERIAL NOT NULL,
  "itemId" TEXT NOT NULL,
  "itemCode" TEXT NOT NULL,
  "plantId" TEXT NOT NULL,
  "locationId" TEXT,
  "eventType" TEXT NOT NULL,
  "quantityBefore" DOUBLE PRECISION,
  "quantityAfter" DOUBLE PRECISION,
  "unitBefore" TEXT,
  "unitAfter" TEXT,
  "activeBefore" BOOLEAN,
  "activeAfter" BOOLEAN,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_balance_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventory_balance_events_plantId_locationId_id_idx" ON "inventory_balance_events"("plantId", "locationId", "id");
CREATE INDEX "inventory_balance_events_itemId_id_idx" ON "inventory_balance_events"("itemId", "id");

INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityAfter","unitAfter","activeAfter")
SELECT id,"itemCode","plantId","locationId",'opening_snapshot',"currentStock","unitOfMeasure","isActive"
FROM "inventory_items";

CREATE FUNCTION inventory_capture_book_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityAfter","unitAfter","activeAfter")
    VALUES (NEW.id,NEW."itemCode",NEW."plantId",NEW."locationId",'created',NEW."currentStock",NEW."unitOfMeasure",NEW."isActive");
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","unitBefore","activeBefore")
    VALUES (OLD.id,OLD."itemCode",OLD."plantId",OLD."locationId",'removed',OLD."currentStock",OLD."unitOfMeasure",OLD."isActive");
    RETURN OLD;
  END IF;
  IF ROW(OLD."plantId",OLD."locationId") IS DISTINCT FROM ROW(NEW."plantId",NEW."locationId") THEN
    -- Separate buckets protect plant isolation. A missing row is not a stock issue.
    INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","unitBefore","activeBefore")
    VALUES (OLD.id,OLD."itemCode",OLD."plantId",OLD."locationId",'left_bucket',OLD."currentStock",OLD."unitOfMeasure",OLD."isActive");
    INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityAfter","unitAfter","activeAfter")
    VALUES (NEW.id,NEW."itemCode",NEW."plantId",NEW."locationId",'entered_bucket',NEW."currentStock",NEW."unitOfMeasure",NEW."isActive");
  ELSIF ROW(OLD."currentStock",OLD."unitOfMeasure",OLD."isActive",OLD."itemCode") IS DISTINCT FROM ROW(NEW."currentStock",NEW."unitOfMeasure",NEW."isActive",NEW."itemCode") THEN
    INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","quantityAfter","unitBefore","unitAfter","activeBefore","activeAfter")
    VALUES (NEW.id,NEW."itemCode",NEW."plantId",NEW."locationId",'updated',OLD."currentStock",NEW."currentStock",OLD."unitOfMeasure",NEW."unitOfMeasure",OLD."isActive",NEW."isActive");
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_book_balance_capture
AFTER INSERT OR UPDATE OR DELETE ON "inventory_items"
FOR EACH ROW EXECUTE FUNCTION inventory_capture_book_balance();
COMMIT;
