-- Preserve recorded available balances, including unassigned/legacy quantities.
-- This is a single-bucket projection, not a physical count or split activation.
BEGIN;
LOCK TABLE "inventory_items" IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE "inventory_stock_allocations" (
  "id" SERIAL NOT NULL,
  "itemId" TEXT NOT NULL,
  "plantId" TEXT NOT NULL,
  "locationId" TEXT,
  "availableQty" DOUBLE PRECISION NOT NULL,
  "unitOfMeasure" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_stock_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_stock_allocations_itemId_fkey" FOREIGN KEY ("itemId")
    REFERENCES "inventory_items"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "inventory_stock_allocations_itemId_locationId_key"
  ON "inventory_stock_allocations"("itemId","locationId");
CREATE UNIQUE INDEX "inventory_stock_allocations_unassigned_key"
  ON "inventory_stock_allocations"("itemId") WHERE "locationId" IS NULL;
CREATE INDEX "inventory_stock_allocations_plantId_locationId_idx"
  ON "inventory_stock_allocations"("plantId","locationId");

INSERT INTO "inventory_stock_allocations"
  ("itemId","plantId","locationId","availableQty","unitOfMeasure","isActive","updatedAt")
SELECT id,"plantId","locationId","currentStock","unitOfMeasure","isActive","updatedAt"
FROM "inventory_items";

-- Reject accidental independent allocation writes. Nested stock projection and
-- foreign-key cascade writes are permitted. Database owners remain privileged.
CREATE FUNCTION inventory_guard_allocation_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'Inventory allocations are maintained by the stock projection'
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_allocation_projection_guard
BEFORE INSERT OR UPDATE OR DELETE ON "inventory_stock_allocations"
FOR EACH ROW EXECUTE FUNCTION inventory_guard_allocation_projection();

CREATE FUNCTION inventory_sync_single_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bucket_count bigint;
  matching_count bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO "inventory_stock_allocations"
      ("itemId","plantId","locationId","availableQty","unitOfMeasure","isActive","updatedAt")
    VALUES (NEW.id,NEW."plantId",NEW."locationId",NEW."currentStock",NEW."unitOfMeasure",NEW."isActive",NEW."updatedAt");
    RETURN NEW;
  END IF;
  IF OLD.id IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'Inventory identity cannot be changed' USING ERRCODE = '23514';
  END IF;
  SELECT count(*), count(*) FILTER (
    WHERE ROW(a."plantId",a."locationId",a."availableQty",a."unitOfMeasure",a."isActive")
      IS NOT DISTINCT FROM ROW(OLD."plantId",OLD."locationId",OLD."currentStock",OLD."unitOfMeasure",OLD."isActive")
  ) INTO bucket_count,matching_count
  FROM "inventory_stock_allocations" a WHERE a."itemId"=OLD.id;
  IF bucket_count<>1 OR matching_count<>1 THEN
    RAISE EXCEPTION 'Inventory allocation does not match the recorded balance; reconcile before changing stock'
      USING ERRCODE = '23514';
  END IF;
  IF ROW(OLD."plantId",OLD."locationId",OLD."currentStock",OLD."unitOfMeasure",OLD."isActive")
    IS DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."currentStock",NEW."unitOfMeasure",NEW."isActive") THEN
    UPDATE "inventory_stock_allocations"
      SET "plantId"=NEW."plantId","locationId"=NEW."locationId","availableQty"=NEW."currentStock",
          "unitOfMeasure"=NEW."unitOfMeasure","isActive"=NEW."isActive","updatedAt"=NEW."updatedAt"
      WHERE "itemId"=OLD.id;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_sync_allocation_projection
AFTER INSERT OR UPDATE ON "inventory_items"
FOR EACH ROW EXECUTE FUNCTION inventory_sync_single_allocation();
COMMIT;
